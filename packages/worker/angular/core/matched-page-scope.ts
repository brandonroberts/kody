/**
 * Route-scoped Matched Page Scope for Angular Router.
 *
 * Keeps a departing page anchored to its own committed `pageLocation`,
 * `orgSlug`, and `actorKey` while a new navigation is pending, preventing
 * cross-organization reads or mutations during no-flash transitions.
 */

import {
	DestroyRef,
	inject,
	Injectable,
	InjectionToken,
	signal,
	type Signal,
	type WritableSignal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	parsePageLocation,
	type CommittedPage,
	type OrgNavigationScope,
	type PageLocation,
} from './presentation-navigation.ts'

export const MATCHED_PAGE_SCOPE_DATA_KEY = '__kodyMatchedPageScope'

export type MatchedPageScope = {
	readonly actorKey: string | null
	readonly pageLocation: PageLocation
	readonly orgSlug: string | null
	readonly orgScope?: OrgNavigationScope
	readonly routeId?: string
	readonly committedAt: number
}

export type PendingNavigationState = {
	readonly targetLocation: PageLocation
	readonly startedAt: number
}

/**
 * Route-level DI token providing a signal with the matched route's committed
 * `MatchedPageScope`. Components read this instead of global `Router.url` so
 * retained departing views never observe a pending destination's org or URL.
 */
export const MATCHED_PAGE_SCOPE = new InjectionToken<Signal<MatchedPageScope>>(
	'KODY_MATCHED_PAGE_SCOPE',
)

export function createMatchedPageScope(input: {
	actorKey: string | null
	location: PageLocation | string
	orgSlug?: string | null
	orgScope?: OrgNavigationScope
	routeId?: string
	committedAt?: number
}): MatchedPageScope {
	const pageLocation =
		typeof input.location === 'string'
			? parsePageLocation(input.location)
			: input.location
	const orgSlug = input.orgSlug ?? input.orgScope?.orgSlug ?? null
	return Object.freeze({
		actorKey: input.actorKey,
		pageLocation: Object.freeze({ ...pageLocation }),
		orgSlug,
		orgScope: input.orgScope ? Object.freeze({ ...input.orgScope }) : undefined,
		routeId: input.routeId,
		committedAt: input.committedAt ?? Date.now(),
	})
}

/**
 * Framework-agnostic tracker for committed vs. pending navigation state.
 * Each mounted route view holds its own `Signal<MatchedPageScope>` created via
 * `bindViewScope`, which stays frozen at the departing page's committed scope
 * throughout any pending navigation until a new commit explicitly updates it.
 */
@Injectable({ providedIn: 'root' })
export class MatchedPageScopeStore {
	private readonly _committedPage: WritableSignal<CommittedPage | null> =
		signal(null)
	private readonly _committedScope: WritableSignal<MatchedPageScope | null> =
		signal(null)
	private readonly _pendingNavigation: WritableSignal<PendingNavigationState | null> =
		signal(null)

	readonly committedPage: Signal<CommittedPage | null> =
		this._committedPage.asReadonly()
	readonly committedScope: Signal<MatchedPageScope | null> =
		this._committedScope.asReadonly()
	readonly pendingNavigation: Signal<PendingNavigationState | null> =
		this._pendingNavigation.asReadonly()

	getCommittedPage(): CommittedPage | null {
		return this._committedPage()
	}

	getCommittedScope(): MatchedPageScope | null {
		return this._committedScope()
	}

	/**
	 * Record that a navigation has started. Does NOT mutate `committedPage` or
	 * `committedScope`, so departing components keep their committed identity.
	 */
	beginPendingNavigation(targetUrl: string): void {
		this._pendingNavigation.set({
			targetLocation: parsePageLocation(targetUrl),
			startedAt: Date.now(),
		})
	}

	/** Clear pending navigation state (e.g. on cancel or error). */
	clearPendingNavigation(): void {
		this._pendingNavigation.set(null)
	}

	/** Commit a completed navigation as the new active page scope. */
	commitNavigation(committed: CommittedPage, scope: MatchedPageScope): void {
		this._committedPage.set(committed)
		this._committedScope.set(scope)
		this._pendingNavigation.set(null)
	}

	/**
	 * Create an isolated view-scoped signal frozen to a specific route match.
	 * Pending navigations to other destinations never mutate this signal.
	 */
	createRetainedViewScope(initial: MatchedPageScope): {
		readonly scope: Signal<MatchedPageScope>
		updateOnSameRouteCommit: (next: MatchedPageScope) => void
	} {
		const viewScope = signal<MatchedPageScope>(initial)
		return {
			scope: viewScope.asReadonly(),
			updateOnSameRouteCommit(next: MatchedPageScope) {
				viewScope.set(next)
			},
		}
	}

	reset(): void {
		this._committedPage.set(null)
		this._committedScope.set(null)
		this._pendingNavigation.set(null)
	}
}

function readScopeFromRouteSnapshot(
	route: ActivatedRoute,
): MatchedPageScope | null {
	let current: ActivatedRoute | null = route
	while (current) {
		const resolved = current.snapshot.data?.[MATCHED_PAGE_SCOPE_DATA_KEY] as
			| MatchedPageScope
			| undefined
		if (resolved) return resolved
		current = current.parent
	}
	return null
}

/**
 * Inject the matched page scope for the nearest rendered route component.
 *
 * During a pending navigation, Angular Router does not emit on the departing
 * route's `ActivatedRoute.data` until navigation commits, so a departing page
 * always retains its own committed `actorKey`, `pageLocation`, and `orgSlug`.
 */
export function injectMatchedPageScope(): Signal<MatchedPageScope> {
	const provided = inject(MATCHED_PAGE_SCOPE, { optional: true })
	if (provided) return provided

	const route = inject(ActivatedRoute, { optional: true })
	const store = inject(MatchedPageScopeStore)
	const destroyRef = inject(DestroyRef, { optional: true })

	const initial =
		(route ? readScopeFromRouteSnapshot(route) : null) ??
		store.getCommittedScope()

	if (!initial) {
		throw new Error(
			'A rendered page requires its matched identity and location.',
		)
	}

	const scopeSignal = signal<MatchedPageScope>(initial)

	if (route) {
		const subscription = route.data.subscribe((data) => {
			const next = data[MATCHED_PAGE_SCOPE_DATA_KEY] as
				| MatchedPageScope
				| undefined
			if (next) {
				scopeSignal.set(next)
			}
		})
		destroyRef?.onDestroy(() => subscription.unsubscribe())
	}

	return scopeSignal.asReadonly()
}
