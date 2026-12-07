/**
 * Presentation-only navigation classification, organization navigation scoping,
 * and session verification policy for Angular Router.
 *
 * Preserves Kody's exact invariants:
 * - Credentials, Jobs, and Values presentation/filter query-param updates
 *   reuse the committed page authorization without re-running `verifySession`
 *   or refetching payloads.
 * - Attribution query params (`ref`, `referrer`, `landing_path`, `utm_*`) stay
 *   in the URL without forcing a new access check.
 * - Actor changes, pathname/hash changes, invalidation, or `loaderDeps` changes
 *   always require fresh verification.
 */

import type { OrgOwnedAccountSection } from '#universal/org-pages.ts'

export type SessionVerificationPolicy = 'required' | 'public' | 'page-data'

export type OrgNavigationPolicy = {
	section?: OrgOwnedAccountSection
}

export type OrgNavigationScope = {
	orgSlug: string
	section?: OrgOwnedAccountSection
}

export type PageLocation = {
	pathname: string
	searchStr: string
	hash: string
	href?: string
}

export type RouteStaticPolicy = {
	sessionVerification?: SessionVerificationPolicy
	orgScope?: OrgNavigationPolicy
	presentationSearchKeys?: ReadonlyArray<string>
	filterSearchKeys?: ReadonlyArray<string>
	anonymousDocumentCache?: string
}

export type RouteMatchSnapshot = {
	id: string
	routeId: string
	params?: Record<string, unknown>
	loaderDeps?: unknown
	invalid?: boolean
	status?: 'success' | 'pending' | 'error' | 'notFound'
	error?: unknown
	actorKey?: string | null
	globalNotFound?: boolean
	staticData: RouteStaticPolicy
}

export type CommittedPage = {
	location: PageLocation
	matches: ReadonlyArray<RouteMatchSnapshot>
	actorKey: string | null
}

/** Structural equality helper for loaderDeps and search param value arrays. */
export function deepEqual(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) return true
	if (
		typeof a !== 'object' ||
		typeof b !== 'object' ||
		a === null ||
		b === null
	) {
		return false
	}
	if (Array.isArray(a) || Array.isArray(b)) {
		if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
			return false
		}
		for (let i = 0; i < a.length; i++) {
			if (!deepEqual(a[i], b[i])) return false
		}
		return true
	}
	const keysA = Object.keys(a)
	const keysB = Object.keys(b)
	if (keysA.length !== keysB.length) return false
	for (const key of keysA) {
		if (!Object.prototype.hasOwnProperty.call(b, key)) return false
		if (
			!deepEqual(
				(a as Record<string, unknown>)[key],
				(b as Record<string, unknown>)[key],
			)
		) {
			return false
		}
	}
	return true
}

/** Parse a URL or path+search+hash into a normalized `PageLocation`. */
export function parsePageLocation(url: string): PageLocation {
	const parsed = new URL(url, 'https://kody.local')
	return {
		pathname: parsed.pathname,
		searchStr: parsed.search,
		hash: parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash,
		href: `${parsed.pathname}${parsed.search}${parsed.hash}`,
	}
}

/** Tracking and return-path keys stay in the URL; they do not authorize a new read. */
export function isAttributionSearchKey(key: string): boolean {
	return (
		key === 'ref' ||
		key === 'referrer' ||
		key === 'landing_path' ||
		key.startsWith('utm_')
	)
}

/**
 * Reuse the mounted page scope for declared presentation or filter search keys
 * (e.g. Credentials, Jobs, Values). New reads still authorize themselves.
 */
export function isPresentationNavigation(input: {
	committed: CommittedPage | null
	location: PageLocation
	matches: ReadonlyArray<RouteMatchSnapshot>
	actorKey: string | null
}): boolean {
	const { committed, location, matches, actorKey } = input
	if (!committed || committed.matches.length !== matches.length) return false
	if (
		committed.location.pathname !== location.pathname ||
		committed.location.hash !== location.hash ||
		committed.location.searchStr === location.searchStr ||
		committed.actorKey !== actorKey
	) {
		return false
	}
	if (
		committed.matches.some((previous, index) => {
			const next = matches[index]!
			return (
				previous.status !== 'success' ||
				previous.error != null ||
				previous.invalid === true ||
				next.invalid === true ||
				previous.id !== next.id ||
				previous.routeId !== next.routeId ||
				!deepEqual(previous.loaderDeps ?? {}, next.loaderDeps ?? {})
			)
		})
	) {
		return false
	}
	const leaf = matches.at(-1)?.staticData
	const keys = [
		...(leaf?.presentationSearchKeys ?? []),
		...(leaf?.filterSearchKeys ?? []),
	]
	if (!keys.length) return false
	const before = new URLSearchParams(committed.location.searchStr)
	const after = new URLSearchParams(location.searchStr)
	for (const key of new Set([...before.keys(), ...after.keys()])) {
		if (deepEqual(before.getAll(key), after.getAll(key))) continue
		if (isAttributionSearchKey(key)) continue
		if (!keys.includes(key)) return false
	}
	return true
}

/** The matched route owns its authorization scope. Route names and URLs do not. */
export function orgNavigationScope(
	matches: ReadonlyArray<{
		staticData: { orgScope?: OrgNavigationPolicy }
		params?: Record<string, unknown>
	}>,
): OrgNavigationScope | undefined {
	for (const match of [...matches].reverse()) {
		const policy = match.staticData.orgScope
		if (!policy) continue
		const orgSlug = match.params?.orgSlug
		if (typeof orgSlug !== 'string' || !orgSlug) continue
		return { orgSlug, section: policy.section }
	}
	return undefined
}

/**
 * Only the destination may opt out of the separate browser check.
 * A `page-data` route authorizes its own requests and can reuse actor-scoped data.
 * Direct document requests still verify access at the server boundary.
 */
export function requiresSessionVerification(
	matches: ReadonlyArray<{
		staticData: { sessionVerification?: SessionVerificationPolicy }
		globalNotFound?: boolean
	}>,
): boolean {
	if (matches.some((match) => match.globalNotFound)) return true
	const match = matches.at(-1)
	switch (match?.staticData.sessionVerification) {
		case 'public':
		case 'page-data':
			return false
		default:
			return true
	}
}

/**
 * Build a next URL for presentation-only query parameter updates (Credentials,
 * Jobs, Values) without losing unrelated search params or hash.
 */
export function buildPresentationSearchUrl(
	currentUrl: string,
	updates: Record<string, string | null | undefined>,
): {
	pathname: string
	queryParams: Record<string, string | null>
	fragment: string | undefined
	href: string
} {
	const parsed = new URL(currentUrl, 'https://kody.local')
	for (const [key, value] of Object.entries(updates)) {
		if (value === null || value === undefined || value === '') {
			parsed.searchParams.delete(key)
		} else {
			parsed.searchParams.set(key, value)
		}
	}
	const queryParams: Record<string, string | null> = {}
	for (const [key, value] of parsed.searchParams.entries()) {
		queryParams[key] = value
	}
	const fragment = parsed.hash ? parsed.hash.slice(1) : undefined
	return {
		pathname: parsed.pathname,
		queryParams,
		fragment,
		href: `${parsed.pathname}${parsed.search}${parsed.hash}`,
	}
}
