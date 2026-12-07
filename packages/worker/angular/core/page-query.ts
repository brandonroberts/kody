/**
 * Page & section server-state queries built on `@tanstack/angular-query`.
 *
 * Preserves every Kody invariant from `docs/contributing/tanstack-start.md`:
 * - Keys: `['page', actorKey, resource, input]`
 * - Defaults: `staleTime: 30_000`, `gcTime: 5 * 60_000`, `retry: false`,
 *   `refetchOnWindowFocus: false`, `refetchOnReconnect: false`
 * - `meta: { actorKey, freshAuthorization }`
 * - `freshAuthorizationWindowMs` (5,000 ms hover-to-click reuse window)
 * - `trackPageRead`, `recentAuthorizedRead`, `ensurePageQuery`, `loadPageQuery`
 *   with `pageRenderBudgetMs` (`app: 1_000`, `marketing: 300`)
 * - `shouldDehydrateAppQuery` (keeps successful & pending queries; excludes
 *   settled errors) + JSON-safe Angular `TransferState` hydration bridge
 */

import {
	DOCUMENT,
	effect,
	inject,
	InjectionToken,
	makeEnvironmentProviders,
	makeStateKey,
	PLATFORM_ID,
	provideEnvironmentInitializer,
	TransferState,
	type EnvironmentProviders,
} from '@angular/core'
import { isPlatformBrowser, isPlatformServer } from '@angular/common'
import {
	dehydrate,
	hashKey,
	hydrate,
	injectQuery,
	provideTanStackQuery,
	QueryClient,
	queryOptions,
	withNoQueryHydration,
	type CreateQueryOptions,
	type CreateQueryResult,
	type DehydratedState,
	type FetchQueryOptions,
	type Query,
	type QueryFunctionContext,
	type QueryKey,
} from '@tanstack/angular-query'
import type { ResolvedDocumentHead } from '#universal/document-head.ts'
import { isPermissionDeniedError } from '#universal/permission-denied.ts'
import { isRouteNotFoundError, isRouteRedirectError } from './route-errors.ts'

export type PageQueryPolicy<TInput = unknown> = {
	/** How long Query considers the data fresh. Defaults to 30,000 ms. */
	staleTime?: number
	/** Inactive cache retention. Defaults to 5 minutes. */
	gcTime?: number
	/** Automatic retries. Defaults to `false`. */
	retry?: boolean | number
	/** Entry requires a recent server read for this query key. */
	freshAuthorization?: boolean | ((input: TInput) => boolean)
}

export type PageSectionQueryOptions = Pick<
	FetchQueryOptions<unknown, Error, unknown, QueryKey>,
	'queryKey' | 'meta'
> & {
	queryFn?: {
		bivarianceHack(context: QueryFunctionContext<QueryKey>): unknown
	}['bivarianceHack']
}

/**
 * Optional server-only hooks injected via DI on SSR so client bundles never
 * import `node:async_hooks` / `#worker/request-context.ts`.
 */
export type PageQueryServerHooks = {
	getRequestReceivedAt?: () => number | undefined
	shouldForceStream?: () => boolean
	recordStreamedQuery?: (queryKey: QueryKey) => void
}

export const PAGE_QUERY_SERVER_HOOKS = new InjectionToken<PageQueryServerHooks>(
	'KODY_PAGE_QUERY_SERVER_HOOKS',
)

/**
 * How recently a permission-sensitive read must have been sent to the server
 * for a navigation to accept it. Covers the gap between hovering a link and
 * clicking it, so the hover's read is the click's read.
 */
export const freshAuthorizationWindowMs = 5_000
export const pageRenderBudgetMs = { app: 1_000, marketing: 300 } as const
export const forcedPageSectionDelayMs = 750

export const KODY_QUERY_TRANSFER_STATE_KEY = makeStateKey<DehydratedState>(
	'kody:tanstack-query-state',
)

/** Router owns route failures. Failed queries can contain nonserializable Responses or auth redirects. */
export function shouldDehydrateAppQuery(
	query: Pick<Query<unknown, Error, unknown, QueryKey>, 'state'>,
): boolean {
	return query.state.status !== 'error'
}

/** Create a fresh Kody `QueryClient` with Kody's default cache and activation policies. */
export function createAppQueryClient(): QueryClient {
	return new QueryClient({
		defaultOptions: {
			queries: {
				staleTime: 30_000,
				gcTime: 5 * 60_000,
				retry: false,
				// Root activation verifies identity before refreshing private queries.
				refetchOnWindowFocus: false,
				refetchOnReconnect: false,
			},
			mutations: { retry: false },
			dehydrate: {
				shouldDehydrateQuery: shouldDehydrateAppQuery,
			},
		},
	})
}

/**
 * Dehydrate `QueryClient` using `shouldDehydrateAppQuery`, producing a
 * JSON-safe payload for Angular `TransferState`.
 *
 * Pending queries remain in the dehydrated array (preserving streaming/pending
 * metadata), while non-JSON-serializable `promise` instances are omitted so
 * `hydrate()` on the client never crashes on `{}` promises.
 */
export function dehydrateAppQueryClient(client: QueryClient): DehydratedState {
	const dehydrated = dehydrate(client, {
		shouldDehydrateQuery: shouldDehydrateAppQuery,
	})
	return {
		...dehydrated,
		queries: dehydrated.queries.map((entry) => {
			if (!('promise' in entry)) return entry
			const { promise: _omitted, ...rest } = entry as typeof entry & {
				promise?: unknown
			}
			return rest
		}),
	}
}

/**
 * Hydrate a `QueryClient` from a `TransferState` snapshot, defensively
 * sanitizing any non-thenable `promise` fields that survived JSON serialization.
 */
export function hydrateAppQueryClient(
	client: QueryClient,
	state: DehydratedState | null | undefined,
): void {
	if (!state) return
	const sanitized: DehydratedState = {
		...state,
		queries: state.queries.map((entry) => {
			const maybePromise = (entry as { promise?: unknown }).promise
			if (
				maybePromise !== undefined &&
				typeof (maybePromise as { then?: unknown })?.then !== 'function'
			) {
				const { promise: _omitted, ...rest } = entry as typeof entry & {
					promise?: unknown
				}
				return rest
			}
			return entry
		}),
	}
	hydrate(client, sanitized)
}

/**
 * Angular environment providers that install a per-request (SSR) or singleton
 * (browser) `QueryClient` with Kody's `shouldDehydrateAppQuery` + `TransferState`
 * hydration bridge.
 */
export function provideKodyQueryClient(
	factory: () => QueryClient = createAppQueryClient,
): EnvironmentProviders {
	return makeEnvironmentProviders([
		provideTanStackQuery(factory, withNoQueryHydration()),
		provideEnvironmentInitializer(() => {
			const queryClient = inject(QueryClient)
			const platformId = inject(PLATFORM_ID)
			const hasDocument = Boolean(inject(DOCUMENT, { optional: true }))
			if (!hasDocument) return
			const transferState = inject(TransferState, { optional: true })
			if (!transferState) return
			if (isPlatformServer(platformId)) {
				transferState.onSerialize(KODY_QUERY_TRANSFER_STATE_KEY, () =>
					dehydrateAppQueryClient(queryClient),
				)
			} else if (isPlatformBrowser(platformId)) {
				const dehydrated = transferState.get(
					KODY_QUERY_TRANSFER_STATE_KEY,
					null,
				)
				if (dehydrated) {
					hydrateAppQueryClient(queryClient, dehydrated)
					transferState.remove(KODY_QUERY_TRANSFER_STATE_KEY)
				}
			}
		}),
	])
}

type ReadTimes = {
	/** When the read now in flight was sent. */
	inFlight?: number
	/** When the read that produced the cached data was sent. */
	arrived?: number
}

const readTimesByClient = new WeakMap<QueryClient, Map<string, ReadTimes>>()

function readTimesFor(client: QueryClient, queryKey: QueryKey): ReadTimes {
	let all = readTimesByClient.get(client)
	if (!all) readTimesByClient.set(client, (all = new Map()))
	const now = Date.now()
	if (all.size > 100) {
		for (const [key, times] of all) {
			const latest = Math.max(times.inFlight ?? 0, times.arrived ?? 0)
			if (now - latest >= freshAuthorizationWindowMs) all.delete(key)
		}
	}
	const key = hashKey(queryKey)
	let times = all.get(key)
	if (!times) all.set(key, (times = {}))
	return times
}

/** Query owns transport cancellation, independently of an individual navigation. */
export function createPageQuery<TInput, TData>(
	resource: string,
	read: (options: { data: TInput; signal: AbortSignal }) => Promise<TData>,
	policy: PageQueryPolicy<TInput> = {},
) {
	return (actorKey: string | null, input: TInput) =>
		queryOptions({
			queryKey: ['page', actorKey, resource, input] as const,
			queryFn: ({ signal, client, queryKey }) =>
				trackPageRead(client, queryKey, signal, () =>
					read({ data: input, signal }),
				),
			staleTime: policy.staleTime ?? 30_000,
			gcTime: policy.gcTime ?? 5 * 60_000,
			retry: policy.retry ?? false,
			meta: {
				actorKey,
				freshAuthorization:
					typeof policy.freshAuthorization === 'function'
						? policy.freshAuthorization(input)
						: policy.freshAuthorization === true,
			},
		})
}

/**
 * Run a page read and remember when it was sent, so a navigation moments
 * later can reuse it under {@link recentAuthorizedRead}.
 */
export async function trackPageRead<TData>(
	client: QueryClient,
	queryKey: QueryKey,
	signal: AbortSignal,
	read: () => Promise<TData>,
): Promise<TData> {
	const times = readTimesFor(client, queryKey)
	const sentAt = Date.now()
	times.inFlight = sentAt
	try {
		const data = await read()
		// An aborted read can leave older data in Query's cache. Do not let
		// recentAuthorizedRead treat that data as freshly authorized.
		if (!signal.aborted) times.arrived = sentAt
		return data
	} finally {
		if (times.inFlight === sentAt) times.inFlight = undefined
	}
}

/**
 * Whether this query has a recent server read: `fetching` while it is in
 * flight, `cached` when a successful result is available for reuse.
 */
export function recentAuthorizedRead(
	client: QueryClient,
	queryKey: QueryKey,
): 'fetching' | 'cached' | null {
	const state = client.getQueryState(queryKey)
	if (state?.isInvalidated) return null
	const times = readTimesByClient.get(client)?.get(hashKey(queryKey))
	const now = Date.now()
	const recent = (sentAt: number | undefined) =>
		sentAt !== undefined && now - sentAt < freshAuthorizationWindowMs
	if (state?.fetchStatus === 'fetching' && recent(times?.inFlight)) {
		return 'fetching'
	}
	if (
		state?.fetchStatus === 'idle' &&
		state.status === 'success' &&
		recent(times?.arrived) &&
		// Data restored after a canceled refetch predates the timed read.
		state.dataUpdatedAt >= (times?.arrived ?? Infinity)
	) {
		return 'cached'
	}
	return null
}

/**
 * Apply the page's freshness and authorization policy to a navigation or
 * preload. Access can change even when the actor stays the same.
 */
export async function ensurePageQuery<TData, TKey extends QueryKey>(
	client: QueryClient,
	options: FetchQueryOptions<TData, Error, TData, TKey>,
	preload: boolean,
): Promise<TData> {
	const state = client.getQueryState(options.queryKey)
	if (options.meta?.freshAuthorization === true) {
		const recent = recentAuthorizedRead(client, options.queryKey)
		// The server is authorizing this read right now: wait for it. Cached
		// data from an older read must not answer in its place.
		if (recent === 'fetching') {
			return client.fetchQuery({ ...options, staleTime: 0 })
		}
		// The cached data came from a read the server authorized moments ago.
		if (recent === 'cached') {
			return client.fetchQuery({ ...options, staleTime: Infinity })
		}
		if (preload) {
			// Hovering a link back to the mounted page uses ordinary freshness
			// rules instead of forcing another authorization read.
			const mounted = client
				.getQueryCache()
				.find({ queryKey: options.queryKey, exact: true })
				?.isActive()
			if (mounted && !state?.isInvalidated) {
				return client.ensureQueryData({ ...options, revalidateIfStale: true })
			}
			// Otherwise a preload repeats an older read so the click that
			// follows finds one inside the window. It leaves a read in flight
			// alone, since a navigation may be waiting on it.
			if (state?.fetchStatus === 'fetching') return client.fetchQuery(options)
		}
		// An older read may predate a revocation. Its late result must not
		// satisfy the foreground authorization check.
		await client.cancelQueries({ queryKey: options.queryKey, exact: true })
		return client.fetchQuery({ ...options, staleTime: 0 })
	}
	return client.ensureQueryData({ ...options, revalidateIfStale: true })
}

export type LoadPageQueryOptions = {
	sections?: ReadonlyArray<PageSectionQueryOptions>
	/** Route cache tier (`'marketing'` uses 300 ms budget; default app uses 1,000 ms). */
	anonymousDocumentCache?: string
	/** Optional server hooks (request start timestamp, forced-stream probe, Server-Timing). */
	serverHooks?: PageQueryServerHooks
}

export type LoadPageQueryResult<TKey extends QueryKey = QueryKey> = {
	head: ResolvedDocumentHead | undefined
	pageHeadQueryKey?: TKey
}

/**
 * Load the main page and return its document-head fallback and key, if present.
 * Optional section reads run in parallel and wait only up to the render budget
 * (`1,000 ms` app / `300 ms` marketing).
 */
export async function loadPageQuery<
	TData extends object,
	TKey extends QueryKey,
>(
	client: QueryClient,
	options: FetchQueryOptions<TData, Error, TData, TKey>,
	preload: boolean,
	pageOptions: LoadPageQueryOptions = {},
): Promise<LoadPageQueryResult<TKey>> {
	const hooks = pageOptions.serverHooks
	const startedAt = hooks?.getRequestReceivedAt?.() ?? Date.now()
	const sections = pageOptions.sections ?? []
	const forceStream = hooks?.shouldForceStream?.() ?? false
	const sectionReads = sections.map((section) => {
		const queryFn = section.queryFn
		const sectionOptions =
			forceStream && typeof queryFn === 'function'
				? {
						...section,
						queryFn: async (context: Parameters<typeof queryFn>[0]) => {
							await new Promise<void>((resolve) =>
								setTimeout(resolve, forcedPageSectionDelayMs),
							)
							return queryFn(context)
						},
					}
				: section
		return ensurePageQuery(client, sectionOptions, preload).then(
			() => undefined,
			(error: unknown) => {
				console.error('page section read failed', section.queryKey[2], error)
			},
		)
	})
	const sectionSettled = Promise.all(sectionReads).then(() => true)
	const marketing = pageOptions.anonymousDocumentCache === 'marketing'
	const budgetMs = forceStream
		? 0
		: marketing
			? pageRenderBudgetMs.marketing
			: pageRenderBudgetMs.app
	const deadline = startedAt + budgetMs
	const dataPromise = ensurePageQuery(client, options, preload)
	if (sections.length > 0) {
		let timeout: ReturnType<typeof setTimeout> | undefined
		try {
			await Promise.all([
				dataPromise,
				Promise.race([
					sectionSettled,
					new Promise<void>((resolve) => {
						timeout = setTimeout(
							() => {
								for (const section of sections) {
									const state = client.getQueryState(section.queryKey)
									if (
										state?.fetchStatus === 'fetching' &&
										state.data === undefined
									) {
										hooks?.recordStreamedQuery?.(section.queryKey)
									}
								}
								resolve()
							},
							Math.max(0, deadline - Date.now()),
						)
					}),
				]),
			])
		} finally {
			if (timeout) clearTimeout(timeout)
		}
	} else {
		await dataPromise
	}
	const data = await dataPromise
	const head = ('head' in data ? data.head : undefined) as
		| ResolvedDocumentHead
		| undefined
	// Only content resources own reactive metadata. Shared resources leave it
	// to the matched route, such as Profile, Security and Data using one account read.
	return { head, ...(head ? { pageHeadQueryKey: options.queryKey } : {}) }
}

/** Previous rows belong only to the same account and mounted resource scope. */
export function filteredPageQueryOptions<TData, TKey extends QueryKey>(
	options: CreateQueryOptions<TData, Error, TData, TKey>,
	scope: QueryKey,
): CreateQueryOptions<TData, Error, TData, TKey> {
	const filterScope = hashKey(scope)
	return {
		...options,
		meta: { ...options.meta, filterScope },
		placeholderData: (data, previous) =>
			previous?.meta?.filterScope === filterScope ? data : undefined,
	}
}

/**
 * Check whether a query error represents a route-level access/navigation outcome
 * (404 Not Found, 403 Permission Denied, or Redirect) that must surface even
 * when stale data is cached.
 */
export function isAccessOutcomeError(error: unknown): boolean {
	return (
		isRouteNotFoundError(error) ||
		isPermissionDeniedError(error) ||
		isRouteRedirectError(error)
	)
}

/**
 * Inject a page query inside an Angular component using `@tanstack/angular-query`.
 * Surfaces access failures (`RouteNotFoundError`, `PermissionDeniedError`,
 * `RouteRedirectError`) on background reads via `onAccessError` (or rethrow).
 */
export function injectPageQuery<TData, TKey extends QueryKey>(
	optionsFn: () => CreateQueryOptions<TData, Error, TData, TKey>,
	config?: { onAccessError?: (error: Error) => void },
): CreateQueryResult<TData, Error> {
	const result = injectQuery(optionsFn)
	if (config?.onAccessError) {
		effect(() => {
			const error = result.error()
			if (error && isAccessOutcomeError(error)) {
				config.onAccessError!(error)
			}
		})
	}
	return result
}

/** Filter changes stay inside Query rather than unmounting/flashing the mounted page. */
export function injectFilteredPageQuery<TData, TKey extends QueryKey>(
	optionsFn: () => CreateQueryOptions<TData, Error, TData, TKey>,
	scopeFn: () => QueryKey,
): CreateQueryResult<TData, Error> {
	return injectQuery(() => filteredPageQueryOptions(optionsFn(), scopeFn()))
}
