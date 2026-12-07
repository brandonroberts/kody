/**
 * No-Flash Navigation, Concurrent Access Verification + Primary Query Resolution,
 * Presentation-Only Query Param Helper, and Angular Router Lifecycle Wiring.
 *
 * Key invariants preserved:
 * 1. Departing route component stays mounted until BOTH concurrent session/org
 *    access verification AND the primary destination page query resolve.
 * 2. Presentation-only query param updates (Credentials, Jobs, Values) update
 *    the URL without triggering `verifySession` or refetching page payloads.
 * 3. Actor mismatch redirects trigger `wipeActorCaches` and hard reload so no
 *    unauthorized or cross-account frame can ever render.
 * 4. Navigation lifecycle events arm deploy-skew & stale-chunk recovery and
 *    keep `X-Kody-Document-Destination` synchronized with the target URL.
 */

import { inject, Injectable, InjectionToken, PLATFORM_ID } from '@angular/core'
import { isPlatformBrowser, isPlatformServer } from '@angular/common'
import {
	NavigationCancel,
	NavigationEnd,
	NavigationError,
	NavigationStart,
	Router,
	type ActivatedRoute,
	type ActivatedRouteSnapshot,
	type CanActivateFn,
	type ResolveFn,
	type RouterStateSnapshot,
	type UrlTree,
} from '@angular/router'
import {
	QueryClient,
	type FetchQueryOptions,
	type QueryKey,
} from '@tanstack/angular-query'
import type { ResolvedDocumentHead } from '#universal/document-head.ts'
import {
	createNavigationLoadBridge,
	reloadOnStaleRouteChunk,
} from './deploy-skew-client.ts'
import {
	createMatchedPageScope,
	MATCHED_PAGE_SCOPE_DATA_KEY,
	MatchedPageScopeStore,
	type MatchedPageScope,
} from './matched-page-scope.ts'
import {
	loadPageQuery,
	PAGE_QUERY_SERVER_HOOKS,
	type LoadPageQueryResult,
	type PageSectionQueryOptions,
} from './page-query.ts'
import {
	buildPresentationSearchUrl,
	isPresentationNavigation,
	orgNavigationScope,
	parsePageLocation,
	requiresSessionVerification,
	type CommittedPage,
	type OrgNavigationScope,
	type PageLocation,
	type RouteMatchSnapshot,
	type RouteStaticPolicy,
} from './presentation-navigation.ts'
import {
	classifyRouteError,
	isRouteNotFoundError,
	isRouteRedirectError,
	type ClassifiedRouteError,
	type RouteRedirectOptions,
} from './route-errors.ts'
import { injectRpcCaller, setRpcNavigationDestination } from './rpc-client.ts'
import {
	handleActorChange,
	readDocumentActorKey,
	wipeActorCaches,
} from './session-identity.ts'
import { KODY_RESPONSE_STATE } from './ssr-response-state.ts'

export type SessionVerificationResult = {
	actorKey: string | null
}

export type SessionVerifierFn = (
	orgScope: OrgNavigationScope | undefined,
	signal: AbortSignal,
) => Promise<SessionVerificationResult>

/**
 * Optional DI token to supply or override the session/org verification call
 * (`shell/verifySession`).
 */
export const SESSION_VERIFIER = new InjectionToken<SessionVerifierFn>(
	'KODY_SESSION_VERIFIER',
)

export type PendingAccessVerification = {
	readonly actorKey: string | null
	readonly orgScope: OrgNavigationScope | undefined
	readonly location: PageLocation
	readonly matches: ReadonlyArray<RouteMatchSnapshot>
	readonly inPlaceNavigation: boolean
	readonly verifyAccess: boolean
	readonly abortController: AbortController
	readonly promise: Promise<SessionVerificationResult>
}

export type ResolvedPageRouteData<TKey extends QueryKey = QueryKey> = {
	readonly [MATCHED_PAGE_SCOPE_DATA_KEY]: MatchedPageScope
	readonly head?: ResolvedDocumentHead
	readonly pageHeadQueryKey?: TKey
	readonly inPlaceNavigation: boolean
	readonly error?: ClassifiedRouteError
}

/** Extract Kody static route policy from an Angular `ActivatedRouteSnapshot`. */
export function extractRouteMatchChain(
	root: ActivatedRouteSnapshot,
	actorKey: string | null,
): Array<RouteMatchSnapshot> {
	const chain: Array<RouteMatchSnapshot> = []
	let current: ActivatedRouteSnapshot | null = root
	while (current) {
		const routeConfig = current.routeConfig
		const data = (current.data ?? {}) as Record<string, unknown>
		const staticData: RouteStaticPolicy = {
			sessionVerification: data['sessionVerification'] as
				| RouteStaticPolicy['sessionVerification']
				| undefined,
			orgScope: data['orgScope'] as RouteStaticPolicy['orgScope'] | undefined,
			presentationSearchKeys: data['presentationSearchKeys'] as
				| ReadonlyArray<string>
				| undefined,
			filterSearchKeys: data['filterSearchKeys'] as
				| ReadonlyArray<string>
				| undefined,
			anonymousDocumentCache: data['anonymousDocumentCache'] as
				| string
				| undefined,
		}
		const loaderDepsFn = data['loaderDeps'] as
			| ((snapshot: ActivatedRouteSnapshot) => unknown)
			| undefined
		const routeId =
			(typeof data['routeId'] === 'string' ? data['routeId'] : undefined) ??
			routeConfig?.path ??
			'__root__'
		const params: Record<string, unknown> = { ...current.params }
		chain.push({
			id: `${routeId}:${JSON.stringify(params)}`,
			routeId,
			params,
			loaderDeps: loaderDepsFn ? loaderDepsFn(current) : undefined,
			invalid: false,
			status: 'success',
			error: undefined,
			actorKey,
			globalNotFound: data['globalNotFound'] === true,
			staticData,
		})
		current = current.firstChild
	}
	return chain
}

/**
 * Coordinates concurrent session/org access verification alongside destination
 * page query resolvers, ensuring zero loading flashes and zero serial
 * waterfalls.
 */
@Injectable({ providedIn: 'root' })
export class RouteAccessCoordinator {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly scopeStore = inject(MatchedPageScopeStore)
	private readonly customVerifier = inject(SESSION_VERIFIER, { optional: true })
	private readonly rpc = injectRpcCaller()
	private readonly inFlightByState = new WeakMap<
		object,
		PendingAccessVerification
	>()
	private activeAbortController: AbortController | null = null

	private getVerifier(): SessionVerifierFn {
		if (this.customVerifier) return this.customVerifier
		const callVerify = this.rpc.bind<
			OrgNavigationScope | undefined,
			SessionVerificationResult
		>({
			id: 'shell/verifySession',
			method: 'GET',
		})
		return (orgScope, signal) => callVerify({ data: orgScope, signal })
	}

	/**
	 * Begin (or retrieve the already-started) access verification for a
	 * navigation `RouterStateSnapshot`. Starts `verifySession` immediately so
	 * child resolvers run concurrently with it.
	 */
	beginVerification(
		state: RouterStateSnapshot,
		options?: { preload?: boolean },
	): PendingAccessVerification {
		const existing = this.inFlightByState.get(state)
		if (existing) return existing

		const isServer = isPlatformServer(this.platformId)
		const location = parsePageLocation(state.url)
		const actorKey = readDocumentActorKey()
		const matches = extractRouteMatchChain(state.root, actorKey)
		const orgScope = orgNavigationScope(matches)

		const inPlaceNavigation =
			!isServer &&
			isPresentationNavigation({
				committed: this.scopeStore.getCommittedPage(),
				location,
				matches,
				actorKey,
			})

		const verifyAccess =
			isServer ||
			(!options?.preload &&
				requiresSessionVerification(matches) &&
				!inPlaceNavigation)

		// Cancel any superseded navigation's verification signal.
		if (!isServer && !options?.preload && this.activeAbortController) {
			this.activeAbortController.abort()
		}
		const abortController = new AbortController()
		if (!isServer && !options?.preload) {
			this.activeAbortController = abortController
		}

		const verifier = this.getVerifier()
		const promise: Promise<SessionVerificationResult> = verifyAccess
			? verifier(orgScope, abortController.signal)
			: Promise.resolve({ actorKey })

		// Prevent unhandled rejection noise before a resolver awaits `promise`.
		promise.catch(() => {})

		const entry: PendingAccessVerification = {
			actorKey,
			orgScope,
			location,
			matches,
			inPlaceNavigation,
			verifyAccess,
			abortController,
			promise,
		}
		this.inFlightByState.set(state, entry)
		return entry
	}

	/** Abort any in-flight verification when navigation cancels. */
	cancelActiveVerification(): void {
		if (this.activeAbortController) {
			this.activeAbortController.abort()
			this.activeAbortController = null
		}
	}
}

async function applyNavigationRedirect(options: {
	redirect: RouteRedirectOptions
	router: Router
	queryClient: QueryClient
	previousActorKey: string | null
	isBrowser: boolean
}): Promise<UrlTree | false> {
	if (options.redirect.reloadDocument) {
		await handleActorChange({
			client: options.queryClient,
			previousActorKey: options.previousActorKey,
			nextActorKey: null,
			destination: options.redirect.href,
		})
		return false
	}
	if (options.isBrowser && /^https?:\/\//i.test(options.redirect.href)) {
		window.location.assign(options.redirect.href)
		return false
	}
	return options.router.parseUrl(options.redirect.href)
}

/**
 * Angular route guard that kicks off concurrent session/org verification.
 *
 * When a route also uses `createKodyPageResolver` (indicated by
 * `data.hasPageResolver = true`), this guard starts `verifySession` immediately
 * and returns `true` so Angular Router invokes the route resolver in parallel —
 * avoiding a serial waterfall while still blocking route activation until BOTH
 * verification and primary data resolve!
 *
 * For routes without a page resolver, the guard awaits `verifySession` directly
 * so the departing view stays mounted until authorization settles.
 */
export const kodyRouteAccessGuard: CanActivateFn = async (route, state) => {
	const coordinator = inject(RouteAccessCoordinator)
	const router = inject(Router)
	const queryClient = inject(QueryClient)
	const platformId = inject(PLATFORM_ID)
	const responseState = inject(KODY_RESPONSE_STATE, { optional: true })

	const pending = coordinator.beginVerification(state)

	// Let `createKodyPageResolver` await `pending.promise` concurrently with `loadPageQuery`.
	if (route.data?.['hasPageResolver'] === true) {
		return true
	}

	try {
		const verified = await pending.promise
		if (isPlatformServer(platformId)) {
			const needsAuth =
				route.data?.['sessionVerification'] === 'required' ||
				pending.orgScope !== undefined
			if (needsAuth && !verified.actorKey) {
				if (responseState) {
					responseState.redirectTo = {
						href: `/login?redirectTo=${encodeURIComponent(state.url)}`,
						status: 302,
					}
				}
				return false
			}
			return true
		}
		if (
			isPlatformBrowser(platformId) &&
			pending.verifyAccess &&
			verified.actorKey !== pending.actorKey
		) {
			await handleActorChange({
				client: queryClient,
				previousActorKey: pending.actorKey,
				nextActorKey: verified.actorKey,
				destination: pending.location.href ?? state.url,
			})
			return false
		}
		return true
	} catch (error) {
		if (isRouteRedirectError(error)) {
			if (isPlatformServer(platformId)) {
				if (responseState) {
					responseState.redirectTo = {
						href: error.href,
						status: error.status ?? 302,
					}
				}
				return false
			}
			if (error.reloadDocument) {
				await wipeActorCaches(queryClient, pending.actorKey, null)
			}
			return applyNavigationRedirect({
				redirect: error.options,
				router,
				queryClient,
				previousActorKey: pending.actorKey,
				isBrowser: isPlatformBrowser(platformId),
			})
		}
		if (isPlatformServer(platformId) && isRouteNotFoundError(error)) {
			if (responseState && responseState.status === 200) {
				responseState.status = 404
			}
			return true
		}
		throw error
	}
}

export type PageRouteResolverConfig<
	TData extends object,
	TKey extends QueryKey = QueryKey,
> = {
	/** Build the primary page query options for the destination route. */
	query: (context: {
		route: ActivatedRouteSnapshot
		state: RouterStateSnapshot
		actorKey: string | null
		location: PageLocation
		orgScope: OrgNavigationScope | undefined
	}) => FetchQueryOptions<TData, Error, TData, TKey>
	/** Optional section queries started in parallel up to the render budget. */
	sections?: (context: {
		route: ActivatedRouteSnapshot
		state: RouterStateSnapshot
		actorKey: string | null
		location: PageLocation
		orgScope: OrgNavigationScope | undefined
	}) => ReadonlyArray<PageSectionQueryOptions>
}

/**
 * Create an Angular route resolver that keeps the departing component mounted
 * until BOTH concurrent session/org verification AND primary destination query
 * resolve (zero loading flashes, zero serial round trips).
 *
 * Also skips both access verification and payload reloads on confirmed
 * presentation-only query parameter navigations (Credentials, Jobs, Values).
 */
export function createKodyPageResolver<
	TData extends object,
	TKey extends QueryKey = QueryKey,
>(
	config: PageRouteResolverConfig<TData, TKey>,
): ResolveFn<ResolvedPageRouteData<TKey>> {
	return async (route, state) => {
		const coordinator = inject(RouteAccessCoordinator)
		const queryClient = inject(QueryClient)
		const scopeStore = inject(MatchedPageScopeStore)
		const platformId = inject(PLATFORM_ID)
		const serverHooks = inject(PAGE_QUERY_SERVER_HOOKS, { optional: true })
		const responseState = inject(KODY_RESPONSE_STATE, { optional: true })

		const pending = coordinator.beginVerification(state)
		const isBrowser = isPlatformBrowser(platformId)

		// Confirmed presentation-only filter change: skip access check and payload reload!
		if (pending.inPlaceNavigation) {
			const existing = scopeStore.getCommittedScope()
			const nextScope = createMatchedPageScope({
				actorKey: pending.actorKey,
				location: pending.location,
				orgSlug:
					pending.orgScope?.orgSlug ??
					(typeof route.params['orgSlug'] === 'string'
						? route.params['orgSlug']
						: (existing?.orgSlug ?? null)),
				orgScope: pending.orgScope ?? existing?.orgScope,
				routeId: pending.matches.at(-1)?.routeId,
			})
			return {
				[MATCHED_PAGE_SCOPE_DATA_KEY]: nextScope,
				inPlaceNavigation: true,
			}
		}

		// On SSR, `verifySession` supplies the authoritative actorKey first;
		// on the browser, document actorKey is known upfront so both run concurrently!
		let verifiedActorKey = pending.actorKey
		let pageResult: LoadPageQueryResult<TKey>

		try {
			if (isPlatformServer(platformId)) {
				const verified = await pending.promise
				verifiedActorKey = verified.actorKey
				const queryOptions = config.query({
					route,
					state,
					actorKey: verifiedActorKey,
					location: pending.location,
					orgScope: pending.orgScope,
				})
				const sections = config.sections?.({
					route,
					state,
					actorKey: verifiedActorKey,
					location: pending.location,
					orgScope: pending.orgScope,
				})
				pageResult = await loadPageQuery(queryClient, queryOptions, false, {
					sections,
					anonymousDocumentCache: route.data?.['anonymousDocumentCache'] as
						| string
						| undefined,
					serverHooks: serverHooks ?? undefined,
				})
			} else {
				const queryOptions = config.query({
					route,
					state,
					actorKey: pending.actorKey,
					location: pending.location,
					orgScope: pending.orgScope,
				})
				const sections = config.sections?.({
					route,
					state,
					actorKey: pending.actorKey,
					location: pending.location,
					orgScope: pending.orgScope,
				})
				const isInitialHydration = scopeStore.getCommittedPage() === null
				const hydratedState = isInitialHydration
					? queryClient.getQueryState(queryOptions.queryKey)
					: undefined
				if (
					isInitialHydration &&
					hydratedState?.status === 'success' &&
					hydratedState.data !== undefined &&
					!hydratedState.isInvalidated
				) {
					const hydratedData = hydratedState.data as Record<string, unknown>
					const head = (
						'head' in hydratedData ? hydratedData['head'] : undefined
					) as ResolvedDocumentHead | undefined
					pageResult = {
						head,
						...(head ? { pageHeadQueryKey: queryOptions.queryKey } : {}),
					}
				} else {
					const [verified, loaded] = await Promise.all([
						pending.promise,
						loadPageQuery(queryClient, queryOptions, false, {
							sections,
							anonymousDocumentCache: route.data?.['anonymousDocumentCache'] as
								| string
								| undefined,
							serverHooks: serverHooks ?? undefined,
						}),
					])
					verifiedActorKey = verified.actorKey
					if (pending.verifyAccess && verifiedActorKey !== pending.actorKey) {
						await handleActorChange({
							client: queryClient,
							previousActorKey: pending.actorKey,
							nextActorKey: verifiedActorKey,
							destination: pending.location.href ?? state.url,
						})
						return new Promise<ResolvedPageRouteData<TKey>>(() => {})
					}
					pageResult = loaded
				}
			}
		} catch (error) {
			if (isRouteRedirectError(error)) {
				if (isPlatformServer(platformId) && responseState) {
					responseState.redirectTo = {
						href: error.href,
						status: error.status ?? 302,
					}
				}
				if (error.reloadDocument && isBrowser) {
					await handleActorChange({
						client: queryClient,
						previousActorKey: pending.actorKey,
						nextActorKey: null,
						destination: error.href,
					})
					return new Promise<ResolvedPageRouteData<TKey>>(() => {})
				}
			}
			const classified = classifyRouteError(error)
			if (isPlatformServer(platformId) && responseState) {
				if (classified.kind === 'not-found' && responseState.status === 200) {
					responseState.status = 404
				} else if (classified.kind === 'permission-denied') {
					responseState.status = 403
					if (!responseState.errors.includes(error)) {
						responseState.errors.push(error)
					}
				}
			}
			if (classified.kind === 'redirect') {
				throw error
			}
			const fallbackScope = createMatchedPageScope({
				actorKey: verifiedActorKey,
				location: pending.location,
				orgSlug:
					pending.orgScope?.orgSlug ??
					(typeof route.params['orgSlug'] === 'string'
						? route.params['orgSlug']
						: null),
				orgScope: pending.orgScope,
				routeId: pending.matches.at(-1)?.routeId,
			})
			return {
				[MATCHED_PAGE_SCOPE_DATA_KEY]: fallbackScope,
				inPlaceNavigation: false,
				error: classified,
			}
		}

		const scope = createMatchedPageScope({
			actorKey: verifiedActorKey,
			location: pending.location,
			orgSlug:
				pending.orgScope?.orgSlug ??
				(typeof route.params['orgSlug'] === 'string'
					? route.params['orgSlug']
					: null),
			orgScope: pending.orgScope,
			routeId: pending.matches.at(-1)?.routeId,
		})

		return {
			[MATCHED_PAGE_SCOPE_DATA_KEY]: scope,
			head: pageResult.head,
			pageHeadQueryKey: pageResult.pageHeadQueryKey,
			inPlaceNavigation: false,
		}
	}
}

/**
 * Presentation-only query parameter update helper for Credentials, Jobs, and
 * Values filters. Updates URL query parameters without triggering session
 * re-verification or payload reloads.
 */
export function navigatePresentationParams(
	router: Router,
	route: ActivatedRoute,
	updates: Record<string, string | null | undefined>,
	options?: { replaceUrl?: boolean; preserveFragment?: boolean },
): Promise<boolean> {
	const currentUrl = router.url
	const next = buildPresentationSearchUrl(currentUrl, updates)
	return router.navigate([], {
		relativeTo: route,
		queryParams: next.queryParams,
		fragment: options?.preserveFragment === false ? undefined : next.fragment,
		replaceUrl: options?.replaceUrl ?? true,
		state: { kodyPresentationNav: true },
	})
}

/**
 * Pure coordination helper usable in unit tests or non-DI harnesses to verify
 * that access verification and primary page query start concurrently and both
 * must settle before navigation commits.
 */
export async function runConcurrentNoFlashLoad<TData extends object>(input: {
	verifyAccess: boolean
	inPlaceNavigation: boolean
	verify: () => Promise<SessionVerificationResult>
	loadPrimary: () => Promise<TData>
	actorKey: string | null
	onActorMismatch?: (
		previousActorKey: string | null,
		nextActorKey: string | null,
	) => Promise<void> | void
}): Promise<{
	actorKey: string | null
	data: TData | null
	skipped: boolean
}> {
	if (input.inPlaceNavigation) {
		return { actorKey: input.actorKey, data: null, skipped: true }
	}
	const verifyPromise = input.verifyAccess
		? input.verify()
		: Promise.resolve({ actorKey: input.actorKey })
	const dataPromise = input.loadPrimary()
	const [verified, data] = await Promise.all([verifyPromise, dataPromise])
	if (input.verifyAccess && verified.actorKey !== input.actorKey) {
		await input.onActorMismatch?.(input.actorKey, verified.actorKey)
		return { actorKey: verified.actorKey, data: null, skipped: false }
	}
	return { actorKey: verified.actorKey, data, skipped: false }
}

/**
 * Connect Angular Router events to Kody's MatchedPageScopeStore,
 * deploy-skew/stale-chunk navigation-load arming, RPC destination tracking,
 * and SPA entrance-motion suppression.
 */
export function installKodyNavigationCoordinator(options: {
	router: Router
	scopeStore: MatchedPageScopeStore
	coordinator: RouteAccessCoordinator
	isBrowser: boolean
}): () => void {
	const { router, scopeStore, coordinator, isBrowser } = options
	const loadBridge = isBrowser ? createNavigationLoadBridge() : null
	let committedLocation: PageLocation | null = null

	const subscription = router.events.subscribe((event) => {
		if (event instanceof NavigationStart) {
			const nextLocation = parsePageLocation(event.url)
			const hrefChanged =
				!committedLocation || committedLocation.href !== nextLocation.href
			setRpcNavigationDestination(nextLocation.href ?? event.url)
			scopeStore.beginPendingNavigation(event.url)
			loadBridge?.onNavigationStart(hrefChanged)
			return
		}

		if (event instanceof NavigationEnd) {
			const nextLocation = parsePageLocation(event.urlAfterRedirects)
			const actorKey = readDocumentActorKey()
			const matches = extractRouteMatchChain(
				router.routerState.snapshot.root,
				actorKey,
			)
			const orgScope = orgNavigationScope(matches)
			const committedPage: CommittedPage = {
				location: nextLocation,
				matches,
				actorKey,
			}
			const scope = createMatchedPageScope({
				actorKey,
				location: nextLocation,
				orgSlug: orgScope?.orgSlug ?? null,
				orgScope,
				routeId: matches.at(-1)?.routeId,
			})
			if (
				isBrowser &&
				committedLocation &&
				(committedLocation.pathname !== nextLocation.pathname ||
					committedLocation.searchStr !== nextLocation.searchStr) &&
				typeof document !== 'undefined'
			) {
				document.documentElement.setAttribute('data-spa-nav', '')
			}
			committedLocation = nextLocation
			scopeStore.commitNavigation(committedPage, scope)
			setRpcNavigationDestination(null)
			loadBridge?.onNavigationSettled()
			return
		}

		if (event instanceof NavigationCancel) {
			coordinator.cancelActiveVerification()
			scopeStore.clearPendingNavigation()
			setRpcNavigationDestination(null)
			loadBridge?.onNavigationSettled()
			return
		}

		if (event instanceof NavigationError) {
			coordinator.cancelActiveVerification()
			scopeStore.clearPendingNavigation()
			setRpcNavigationDestination(null)
			if (isBrowser) {
				reloadOnStaleRouteChunk(event.error)
			}
			loadBridge?.onNavigationSettled()
		}
	})

	let restorePushState: (() => void) | null = null
	if (isBrowser && typeof window !== 'undefined' && window.history) {
		const origPushState = window.history.pushState.bind(window.history)
		let syncingExternalPush = false
		window.history.pushState = function kodyPushState(
			data: unknown,
			unused: string,
			url?: string | URL | null,
		) {
			origPushState(data, unused, url)
			if (syncingExternalPush || !url) return
			// Angular Router stores a numeric `navigationId` on history state when it calls pushState itself.
			if (typeof data === 'object' && data !== null && 'navigationId' in data) {
				return
			}
			try {
				const target = new URL(String(url), window.location.href)
				if (target.origin !== window.location.origin) return
				const nextUrl = `${target.pathname}${target.search}${target.hash}`
				if (nextUrl === router.url) return
				syncingExternalPush = true
				void router.navigateByUrl(nextUrl, { replaceUrl: true }).finally(() => {
					syncingExternalPush = false
				})
			} catch {
				// Ignore malformed URLs passed directly to pushState.
			}
		}
		restorePushState = () => {
			window.history.pushState = origPushState
		}
	}

	return () => {
		subscription.unsubscribe()
		restorePushState?.()
		loadBridge?.dispose()
		setRpcNavigationDestination(null)
	}
}
