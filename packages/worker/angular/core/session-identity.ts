/**
 * Browser document identity tracking, server-side actor verification, and
 * actor-change cache isolation (logout / account switch).
 */

import { isolateState } from '@kody-internal/shared/isolate-state.ts'
import { routeRedirect } from './route-errors.ts'

export const documentActorMetaName = 'kody:actor'
export const legacyDocumentActorMetaName = 'kody-document-actor'
export const documentActorHeader = 'x-kody-document-actor'
export const documentDestinationHeader = 'x-kody-document-destination'

export class ActorChangedError extends Error {
	readonly previousActorKey: string | null
	readonly nextActorKey: string | null

	constructor(previousActorKey: string | null, nextActorKey: string | null) {
		super('The document actor changed')
		this.name = 'ActorChangedError'
		this.previousActorKey = previousActorKey
		this.nextActorKey = nextActorKey
	}
}

export function isActorChangedError(
	error: unknown,
): error is ActorChangedError {
	return (
		error instanceof ActorChangedError ||
		(error instanceof Error && error.name === 'ActorChangedError')
	)
}

export function parseDocumentActor(value: string): string | null {
	let actor: unknown
	try {
		actor = JSON.parse(value)
	} catch {
		throw new Error('Invalid document identity')
	}
	if (actor !== null && (typeof actor !== 'string' || !actor)) {
		throw new Error('Invalid document identity')
	}
	return actor
}

/**
 * Minimal QueryClient surface required for actor cache isolation.
 * Compatible with `@tanstack/angular-query` and `@tanstack/query-core` QueryClient.
 */
export type ActorCacheClient = {
	cancelQueries: (filters?: {
		predicate?: (query: {
			queryKey: ReadonlyArray<unknown>
			meta?: Record<string, unknown>
		}) => boolean
	}) => Promise<void>
	removeQueries: (filters?: {
		predicate?: (query: {
			queryKey: ReadonlyArray<unknown>
			meta?: Record<string, unknown>
		}) => boolean
	}) => void
}

// A browser module belongs to one document. SSR never reads or assigns this.
const capturedDocumentActor = isolateState((): string | undefined => undefined)

let serverDocumentActorResolver: (() => string | null) | null = null

/**
 * Register a server-only per-request resolver (backed by `AsyncLocalStorage`
 * in `angular/server.ts`) so `readDocumentActorKey()` on SSR returns the exact
 * same `actorKey` baked into `<meta name="kody:actor">` for browser hydration.
 */
export function setServerDocumentActorResolver(
	resolver: (() => string | null) | null,
): void {
	serverDocumentActorResolver = resolver
}

/** Reset the cached document actor marker (for tests). */
export function resetDocumentActorCache(): void {
	capturedDocumentActor.current = undefined
}

/**
 * Read the serialized actor identity baked into `<meta name="kody:actor">`
 * (with fallback to `<meta name="kody-document-actor">`).
 * Returns the canonical JSON-encoded actor string (e.g. `"user-1"` or `"null"`).
 */
export function readDocumentActor(
	doc: Pick<Document, 'querySelector'> | null | undefined = typeof document ===
	'undefined'
		? null
		: document,
): string {
	if (!doc) {
		if (serverDocumentActorResolver) {
			return JSON.stringify(serverDocumentActorResolver())
		}
		throw new Error('Document identity is only available in the browser')
	}
	if (capturedDocumentActor.current === undefined) {
		const marker =
			doc.querySelector<HTMLMetaElement>(
				`meta[name="${documentActorMetaName}"]`,
			) ??
			doc.querySelector<HTMLMetaElement>(
				`meta[name="${legacyDocumentActorMetaName}"]`,
			)
		if (!marker) throw new Error('Missing document identity')
		const raw = marker.getAttribute('content') ?? marker.content ?? ''
		capturedDocumentActor.current = JSON.stringify(parseDocumentActor(raw))
	}
	return capturedDocumentActor.current
}

/** Convenience helper returning the parsed actor key (`string | null`) for the current document. */
export function readDocumentActorKey(
	doc?: Pick<Document, 'querySelector'> | null,
): string | null {
	if (
		(doc === undefined ? typeof document === 'undefined' : !doc) &&
		serverDocumentActorResolver
	) {
		return serverDocumentActorResolver()
	}
	return parseDocumentActor(readDocumentActor(doc))
}

function hasUnsafeDestinationChar(value: string): boolean {
	for (let i = 0; i < value.length; i++) {
		const code = value.charCodeAt(i)
		if (code <= 0x20 || code === 0x7f || code === 0x5c /* backslash */) {
			return true
		}
	}
	return false
}

/** Binds response ownership, never grants authorization to the caller. */
export function verifyDocumentActor(input: {
	headers: Headers
	actor: string | null
	requestUrl: string
}): void {
	const expected = input.headers.get(documentActorHeader)
	// SSR and direct RPC callers have no browser document cache to bind.
	// Their handlers still authenticate and authorize the actual request.
	if (expected === null) return
	const actor = parseDocumentActor(expected)
	const destination = input.headers.get(documentDestinationHeader)
	if (
		!destination ||
		!destination.startsWith('/') ||
		destination.startsWith('//') ||
		hasUnsafeDestinationChar(destination) ||
		new URL(destination, input.requestUrl).origin !==
			new URL(input.requestUrl).origin
	) {
		throw new Error('Invalid document destination')
	}
	if (actor !== input.actor) {
		throw routeRedirect({
			href: destination,
			reloadDocument: true,
			replace: true,
		})
	}
}

/**
 * Determine whether a cached query belongs to a previous/mismatched actor and
 * must be evicted on logout or account switch.
 */
function shouldWipeQueryForActorChange(
	query: { queryKey: ReadonlyArray<unknown>; meta?: Record<string, unknown> },
	previousActorKey: string | null,
	nextActorKey: string | null,
): boolean {
	if (query.meta && 'actorKey' in query.meta) {
		const queryActor = query.meta.actorKey
		if (queryActor === previousActorKey) return true
		if (queryActor !== null && queryActor !== nextActorKey) return true
	}
	const [prefix, keyActor] = query.queryKey
	if (
		(prefix === 'page' || prefix === 'shell') &&
		(keyActor === previousActorKey ||
			(keyActor !== null && keyActor !== nextActorKey))
	) {
		return true
	}
	return false
}

/**
 * Cancel in-flight reads and wipe all private/actor-scoped queries for the
 * previous actor so logout or account switches can never render stale data.
 */
export async function wipeActorCaches(
	client: ActorCacheClient,
	previousActorKey: string | null,
	nextActorKey: string | null = null,
): Promise<void> {
	const predicate = (query: {
		queryKey: ReadonlyArray<unknown>
		meta?: Record<string, unknown>
	}) => shouldWipeQueryForActorChange(query, previousActorKey, nextActorKey)
	await client.cancelQueries({ predicate })
	client.removeQueries({ predicate })
}

/**
 * Respond to a verified actor mismatch (logout or account switch): wipe stale
 * caches immediately and trigger a hard document reload to re-establish clean
 * SSR/browser identity.
 */
export async function handleActorChange(options: {
	client: ActorCacheClient
	previousActorKey: string | null
	nextActorKey: string | null
	destination?: string
	reload?: (href: string) => void
}): Promise<void> {
	await wipeActorCaches(
		options.client,
		options.previousActorKey,
		options.nextActorKey,
	)
	resetDocumentActorCache()
	const href =
		options.destination ??
		(typeof window !== 'undefined'
			? `${window.location.pathname}${window.location.search}${window.location.hash}`
			: '/')
	if (options.reload) {
		options.reload(href)
	} else if (typeof window !== 'undefined') {
		window.location.replace(href)
	}
}
