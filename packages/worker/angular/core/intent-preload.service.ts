/**
 * Hover/focus intent preloader warming the `@tanstack/angular-query` cache
 * before navigation commits.
 *
 * Uses `ensurePageQuery(queryClient, options, true)` so permission-sensitive
 * reads (`freshAuthorization: true`) enter the 5-second window and are reused
 * by the click that follows without duplicate server round trips.
 */

import {
	Directive,
	HostListener,
	inject,
	Injectable,
	input,
	PLATFORM_ID,
} from '@angular/core'
import { isPlatformBrowser } from '@angular/common'
import { QueryClient } from '@tanstack/angular-query'
import { ensurePageQuery, type PageSectionQueryOptions } from './page-query.ts'
import {
	parsePageLocation,
	type PageLocation,
} from './presentation-navigation.ts'
import { readDocumentActorKey } from './session-identity.ts'

export type RoutePreloadEntry = {
	/** Return `true` if this preloader matches `location`. */
	match: (location: PageLocation) => boolean
	/** Return the page query options (and optional section queries) to warm. */
	queries: (context: {
		location: PageLocation
		actorKey: string | null
	}) => ReadonlyArray<PageSectionQueryOptions>
	/** Optional lazy route chunk loader to warm alongside query data. */
	loadChunk?: () => Promise<unknown>
}

function isSaveDataEnabled(): boolean {
	if (typeof navigator === 'undefined') return false
	const connection = (
		navigator as Navigator & { connection?: { saveData?: boolean } }
	).connection
	return connection?.saveData === true
}

function isSameOriginInternalHref(href: string): boolean {
	const trimmed = href.trim()
	if (!trimmed) return false
	const base =
		typeof window !== 'undefined' && window.location?.href
			? window.location.href
			: 'https://kody.local/'
	try {
		const baseUrl = new URL(base)
		const target = new URL(trimmed, baseUrl)
		if (target.origin !== baseUrl.origin) return false
		// Hash-only change on the same document does not preload a route.
		if (
			target.pathname === baseUrl.pathname &&
			target.search === baseUrl.search &&
			target.hash !== ''
		) {
			return false
		}
		return true
	} catch {
		return false
	}
}

/**
 * Service managing hover/focus intent preloading for Angular routes.
 * Warms both lazy route chunks and `@tanstack/angular-query` entries using
 * `ensurePageQuery(..., preload = true)`.
 */
@Injectable({ providedIn: 'root' })
export class IntentPreloadService {
	private readonly queryClient = inject(QueryClient)
	private readonly platformId = inject(PLATFORM_ID)
	private readonly entries: Array<RoutePreloadEntry> = []
	private readonly inFlightUrls = new Map<string, Promise<void>>()

	/** Register a route preloader. Returns an unregister callback. */
	register(entry: RoutePreloadEntry): () => void {
		this.entries.push(entry)
		return () => {
			const idx = this.entries.indexOf(entry)
			if (idx >= 0) this.entries.splice(idx, 1)
		}
	}

	/** Clear all registered preloaders (useful in tests). */
	clear(): void {
		this.entries.length = 0
		this.inFlightUrls.clear()
	}

	/**
	 * Warm the `@tanstack/angular-query` cache (and optional lazy chunk) for
	 * `href`. Safe to call on hover/focus; deduplicates concurrent triggers and
	 * swallows errors silently so preloading never breaks the mounted UI.
	 */
	async preloadUrl(
		href: string,
		options?: { actorKey?: string | null },
	): Promise<void> {
		if (
			!isPlatformBrowser(this.platformId) &&
			options?.actorKey === undefined
		) {
			return
		}
		if (isSaveDataEnabled() || !isSameOriginInternalHref(href)) {
			return
		}
		const location = parsePageLocation(href)
		const normalizedKey = location.href ?? href
		const existing = this.inFlightUrls.get(normalizedKey)
		if (existing) return existing

		const matching = this.entries.filter((entry) => entry.match(location))
		if (matching.length === 0) return

		let actorKey: string | null
		if (options?.actorKey !== undefined) {
			actorKey = options.actorKey
		} else {
			try {
				actorKey = readDocumentActorKey()
			} catch {
				actorKey = null
			}
		}

		const work = Promise.all(
			matching.map(async (entry) => {
				const tasks: Array<Promise<unknown>> = []
				if (entry.loadChunk) {
					tasks.push(entry.loadChunk().catch(() => undefined))
				}
				const queries = entry.queries({ location, actorKey })
				for (const query of queries) {
					tasks.push(
						ensurePageQuery(this.queryClient, query, true).catch(
							() => undefined,
						),
					)
				}
				await Promise.all(tasks)
			}),
		)
			.then(() => undefined)
			.finally(() => {
				this.inFlightUrls.delete(normalizedKey)
			})

		this.inFlightUrls.set(normalizedKey, work)
		return work
	}
}

/**
 * Standalone directive warming the destination's `@tanstack/angular-query`
 * cache on hover (`pointerenter`) and keyboard `focus`.
 *
 * Usage: `<a [routerLink]="href" [kodyPreload]="href">Overview</a>`
 */
@Directive({
	selector: '[kodyPreload]',
	standalone: true,
})
export class KodyIntentPreloadDirective {
	private readonly preloader = inject(IntentPreloadService)

	readonly kodyPreload = input<string | null | undefined>(undefined)

	@HostListener('pointerenter')
	onPointerEnter(): void {
		this.trigger()
	}

	@HostListener('focus')
	onFocus(): void {
		this.trigger()
	}

	private trigger(): void {
		const href = this.kodyPreload()
		if (href) {
			void this.preloader.preloadUrl(href)
		}
	}
}
