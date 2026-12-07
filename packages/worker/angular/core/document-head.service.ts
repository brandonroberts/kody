/**
 * SSR + Client Document Head Service for Angular v22.
 *
 * Sets `<title>`, `<meta name="description">`, `<meta name="robots">`,
 * canonical `<link>`, Open Graph / article / Twitter meta tags, route-owned
 * `<link>` tags, and JSON-LD `<script type="application/ld+json">` (with
 * `CSP_NONCE` when configured) cleanly on every route navigation without
 * disturbing shell-owned tags (favicons, fonts, manifest, theme-color,
 * `kody:actor`, `kody:build`, `kody:canonical-origin`).
 */

import {
	CSP_NONCE,
	DOCUMENT,
	inject,
	Injectable,
	signal,
	type Signal,
} from '@angular/core'
import { Meta, Title } from '@angular/platform-browser'
import {
	hashKey,
	notifyManager,
	type QueryClient,
	type QueryKey,
} from '@tanstack/angular-query'
import {
	absolutizeDocumentHead,
	DEFAULT_DOCUMENT_TITLE,
	NOT_FOUND_DOCUMENT_TITLE,
	resolveDocumentHead,
	type DocumentHeadKey,
	type ResolvedDocumentHead,
} from '#universal/document-head.ts'
import { CANONICAL_ORIGIN_META_NAME } from '#universal/document-head-markers.ts'
import { isRouteNotFoundError } from './route-errors.ts'

export type DocumentHeadInput = ResolvedDocumentHead & {
	/** Optional robots meta directive (e.g. `"noindex, nofollow"`). */
	robots?: string
	/**
	 * Optional JSON-LD structured data payload(s). Passing a string writes it
	 * verbatim (e.g. `homeSoftwareApplicationJsonLdScriptText()`); passing an
	 * object serializes it safely via `JSON.stringify` with `<` escaped.
	 */
	jsonLd?:
		| string
		| Record<string, unknown>
		| ReadonlyArray<string | Record<string, unknown>>
}

const ROUTE_MANAGED_ATTR = 'data-kody-head'

const MANAGED_NAME_METAS = [
	'description',
	'robots',
	'twitter:card',
	'twitter:title',
	'twitter:description',
	'twitter:image',
] as const

const MANAGED_PROPERTY_METAS = [
	'og:title',
	'og:description',
	'og:image',
	'og:type',
	'og:url',
	'article:published_time',
	'article:modified_time',
	'article:section',
	'article:author',
] as const

function serializeJsonLd(payload: string | Record<string, unknown>): string {
	if (typeof payload === 'string') return payload
	// Escape `<` so serialized JSON-LD can never break out of a `<script>` tag.
	return JSON.stringify(payload).replaceAll('<', '\\u003c')
}

/**
 * Manages document `<head>` metadata consistently across Cloudflare Workers
 * Angular SSR (Domino) and browser SPA navigations.
 */
@Injectable({ providedIn: 'root' })
export class DocumentHeadService {
	private readonly doc = inject(DOCUMENT)
	private readonly titleService = inject(Title, { optional: true })
	private readonly metaService = inject(Meta, { optional: true })
	private readonly cspNonce = inject(CSP_NONCE, { optional: true })

	private readonly _currentHead = signal<DocumentHeadInput>({
		title: DEFAULT_DOCUMENT_TITLE,
	})
	readonly currentHead: Signal<DocumentHeadInput> =
		this._currentHead.asReadonly()

	/** Read the canonical origin baked into `<meta name="kody:canonical-origin">`. */
	readCanonicalOrigin(): string | undefined {
		const meta = this.doc.querySelector(
			`meta[name="${CANONICAL_ORIGIN_META_NAME}"]`,
		)
		const content = meta?.getAttribute('content')?.trim()
		if (content) return content
		if (typeof window !== 'undefined' && window.location?.origin) {
			return window.location.origin
		}
		return undefined
	}

	/** Apply a resolved Kody document head descriptor to `<head>`. */
	applyHead(head: DocumentHeadInput | undefined): void {
		const resolved: DocumentHeadInput = head ?? {
			title: NOT_FOUND_DOCUMENT_TITLE,
		}
		this._currentHead.set(resolved)

		// 1. <title>
		this.setTitle(resolved.title || DEFAULT_DOCUMENT_TITLE)

		// 2. Remove stale route-managed name/property meta tags, then write current ones
		this.setNamedMeta('description', resolved.description)
		this.setNamedMeta('robots', resolved.robots)

		if (resolved.og) {
			this.setPropertyMeta('og:title', resolved.og.title)
			this.setPropertyMeta('og:description', resolved.og.description)
			this.setPropertyMeta('og:image', resolved.og.imageUrl)
			this.setPropertyMeta('og:type', resolved.article ? 'article' : 'website')
			this.setPropertyMeta('og:url', resolved.canonicalUrl)
			this.setNamedMeta('twitter:card', 'summary_large_image')
			this.setNamedMeta('twitter:title', resolved.og.title)
			this.setNamedMeta('twitter:description', resolved.og.description)
			this.setNamedMeta('twitter:image', resolved.og.imageUrl)
		} else {
			this.setPropertyMeta('og:title', undefined)
			this.setPropertyMeta('og:description', undefined)
			this.setPropertyMeta('og:image', undefined)
			this.setPropertyMeta('og:type', undefined)
			this.setPropertyMeta('og:url', undefined)
			this.setNamedMeta('twitter:card', undefined)
			this.setNamedMeta('twitter:title', undefined)
			this.setNamedMeta('twitter:description', undefined)
			this.setNamedMeta('twitter:image', undefined)
		}

		if (resolved.article) {
			this.setPropertyMeta(
				'article:published_time',
				resolved.article.publishedTime,
			)
			this.setPropertyMeta(
				'article:modified_time',
				resolved.article.modifiedTime,
			)
			this.setPropertyMeta('article:section', resolved.article.section)
			this.setPropertyMeta('article:author', resolved.article.author)
		} else {
			this.setPropertyMeta('article:published_time', undefined)
			this.setPropertyMeta('article:modified_time', undefined)
			this.setPropertyMeta('article:section', undefined)
			this.setPropertyMeta('article:author', undefined)
		}

		// 3. Canonical <link rel="canonical"> & route-managed <link> tags
		this.syncRouteLinks(resolved)

		// 4. JSON-LD <script type="application/ld+json">
		this.syncJsonLd(resolved.jsonLd)
	}

	/** Resolve a static route head key from `#universal/document-head.ts` and apply it. */
	applyRouteHeadKey(
		key: DocumentHeadKey,
		options: {
			pathname: string
			search?: string
			params?: Record<string, string | undefined>
			origin?: string
			robots?: string
			jsonLd?: DocumentHeadInput['jsonLd']
		},
	): DocumentHeadInput {
		const descriptor = resolveDocumentHead(
			key,
			options.pathname,
			undefined,
			options.search ?? '',
			options.params ?? {},
		)
		const origin = options.origin ?? this.readCanonicalOrigin()
		const resolved: DocumentHeadInput = {
			...(origin
				? absolutizeDocumentHead(descriptor, origin)
				: {
						title: descriptor.title,
						description: descriptor.description,
					}),
			...(options.robots ? { robots: options.robots } : {}),
			...(options.jsonLd ? { jsonLd: options.jsonLd } : {}),
		}
		this.applyHead(resolved)
		return resolved
	}

	/**
	 * Subscribe to a page's `QueryClient` entry (matching Start's `PageHead`) so
	 * background refetches update document metadata without starting another
	 * request or duplicating data. Returns an unsubscribe callback.
	 */
	bindPageHeadQuery(
		client: QueryClient,
		queryKey: QueryKey,
		options?: {
			fallbackHead?: DocumentHeadInput
			robots?: string
			jsonLd?: DocumentHeadInput['jsonLd']
		},
	): () => void {
		const targetHash = hashKey(queryKey)
		const syncFromCache = () => {
			const state = client.getQueryState<{
				head?: ResolvedDocumentHead
				pages?: Array<{ head?: ResolvedDocumentHead }>
			}>(queryKey)
			if (!state || isRouteNotFoundError(state.error)) {
				this.applyHead({ title: NOT_FOUND_DOCUMENT_TITLE })
				return
			}
			const nextHead =
				state.data?.head ??
				state.data?.pages?.[0]?.head ??
				options?.fallbackHead
			if (nextHead) {
				this.applyHead({
					...nextHead,
					...(options?.robots ? { robots: options.robots } : {}),
					...(options?.jsonLd ? { jsonLd: options.jsonLd } : {}),
				})
			}
		}

		syncFromCache()
		const notify = notifyManager.batchCalls(syncFromCache)
		return client.getQueryCache().subscribe((event) => {
			if (event.query.queryHash === targetHash) notify()
		})
	}

	/** Remove all route-managed head tags and reset title to default. */
	reset(): void {
		this.setTitle(DEFAULT_DOCUMENT_TITLE)
		for (const name of MANAGED_NAME_METAS) this.setNamedMeta(name, undefined)
		for (const prop of MANAGED_PROPERTY_METAS) {
			this.setPropertyMeta(prop, undefined)
		}
		this.removeElements('link[rel="canonical"]')
		this.removeElements(`link[${ROUTE_MANAGED_ATTR}]`)
		this.removeElements(`script[${ROUTE_MANAGED_ATTR}="json-ld"]`)
		this._currentHead.set({ title: DEFAULT_DOCUMENT_TITLE })
	}

	private setTitle(title: string): void {
		if (this.titleService) {
			this.titleService.setTitle(title)
		} else {
			this.doc.title = title
		}
	}

	private setNamedMeta(name: string, content: string | undefined): void {
		const selector = `meta[name="${name}"]`
		if (!content) {
			if (this.metaService) {
				this.metaService.removeTag(`name="${name}"`)
			} else {
				this.removeElements(selector)
			}
			return
		}
		if (this.metaService) {
			this.metaService.updateTag({ name, content })
			return
		}
		const headEl = this.doc.head
		if (!headEl) return
		let el = headEl.querySelector(selector)
		if (!el) {
			el = this.doc.createElement('meta')
			el.setAttribute('name', name)
			headEl.appendChild(el)
		}
		el.setAttribute('content', content)
	}

	private setPropertyMeta(property: string, content: string | undefined): void {
		const selector = `meta[property="${property}"]`
		if (!content) {
			if (this.metaService) {
				this.metaService.removeTag(`property="${property}"`)
			} else {
				this.removeElements(selector)
			}
			return
		}
		if (this.metaService) {
			this.metaService.updateTag({ property, content })
			return
		}
		const headEl = this.doc.head
		if (!headEl) return
		let el = headEl.querySelector(selector)
		if (!el) {
			el = this.doc.createElement('meta')
			el.setAttribute('property', property)
			headEl.appendChild(el)
		}
		el.setAttribute('content', content)
	}

	private syncRouteLinks(head: DocumentHeadInput): void {
		const headEl = this.doc.head
		if (!headEl) return

		// Always replace canonical link cleanly.
		this.removeElements('link[rel="canonical"]')
		this.removeElements(`link[${ROUTE_MANAGED_ATTR}="link"]`)

		const links: Array<{
			rel: string
			href: string
			type?: string
			title?: string
		}> = []
		if (head.canonicalUrl) {
			links.push({ rel: 'canonical', href: head.canonicalUrl })
		}
		if (head.links) {
			for (const link of head.links) {
				if (
					!links.some(
						(existing) =>
							existing.rel === link.rel && existing.href === link.href,
					)
				) {
					links.push(link)
				}
			}
		}

		for (const link of links) {
			const el = this.doc.createElement('link')
			el.setAttribute('rel', link.rel)
			el.setAttribute('href', link.href)
			if (link.type) el.setAttribute('type', link.type)
			if (link.title) el.setAttribute('title', link.title)
			if (link.rel !== 'canonical') {
				el.setAttribute(ROUTE_MANAGED_ATTR, 'link')
			}
			headEl.appendChild(el)
		}
	}

	private syncJsonLd(jsonLd: DocumentHeadInput['jsonLd']): void {
		const headEl = this.doc.head
		if (!headEl) return

		this.removeElements(`script[${ROUTE_MANAGED_ATTR}="json-ld"]`)
		if (!jsonLd) return

		const items = Array.isArray(jsonLd) ? jsonLd : [jsonLd]
		for (const item of items) {
			const script = this.doc.createElement('script')
			script.setAttribute('type', 'application/ld+json')
			script.setAttribute(ROUTE_MANAGED_ATTR, 'json-ld')
			if (this.cspNonce) {
				script.setAttribute('nonce', this.cspNonce)
			}
			script.textContent = serializeJsonLd(item)
			headEl.appendChild(script)
		}
	}

	private removeElements(selector: string): void {
		const headEl = this.doc.head
		if (!headEl) return
		for (const node of Array.from(headEl.querySelectorAll(selector))) {
			node.parentNode?.removeChild(node)
		}
	}
}
