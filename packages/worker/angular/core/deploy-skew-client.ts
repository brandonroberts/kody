/**
 * Deploy-skew and stale lazy-route-chunk recovery for Angular client RPCs and
 * Router navigations. Reuses `#client/reload-on-deploy-skew.ts`,
 * `#client/reload-on-stale-route-chunk.ts`, and `#client/navigation-load.ts`
 * directly so production recovery invariants stay unified.
 */

import {
	armNavigationLoads,
	isNavigationLoadArmed,
	isRouterRefreshLoad,
	setNavigationLoadArmed,
} from '#client/navigation-load.ts'
import {
	clearDeploySkewReloadFlag,
	createDeploySkewRecoveryError,
	isDeploySkewRecoveryError,
	isDeploySkewReloadPending,
	readClientBuildId,
	reloadOnDeploySkew,
} from '#client/reload-on-deploy-skew.ts'
import {
	clearStaleRouteChunkReloadFlag,
	isStaleRouteChunkLoadError,
	onVitePreloadError,
	reloadOnStaleRouteChunk,
	shouldSuppressStaleRouteChunkFollowOnError,
	wasStaleRouteChunkReloadTriggered,
} from '#client/reload-on-stale-route-chunk.ts'
import {
	deploySkewBuildHeader,
	isDeploySkewMismatch,
} from '#universal/deploy-skew.ts'

export {
	clearDeploySkewReloadFlag,
	clearStaleRouteChunkReloadFlag,
	createDeploySkewRecoveryError,
	isDeploySkewRecoveryError,
	isDeploySkewReloadPending,
	isNavigationLoadArmed,
	isRouterRefreshLoad,
	isStaleRouteChunkLoadError,
	onVitePreloadError,
	readClientBuildId,
	reloadOnDeploySkew,
	reloadOnStaleRouteChunk,
	setNavigationLoadArmed,
	shouldSuppressStaleRouteChunkFollowOnError,
	wasStaleRouteChunkReloadTriggered,
}

/**
 * Compare `X-Kody-Build` to the boot build (`__KODY_APP_COMMIT_SHA__` or
 * `<meta name="kody:build">`). On mismatch:
 * - Writes (`POST`/`PUT`/`PATCH`/`DELETE`) already ran on the server, so they
 *   pass through instead of reporting a failure that invites duplicate retries.
 * - A same-URL router refresh passes through so the page keeps work in progress.
 * - A navigation read triggers a one-shot hard reload and returns a pending
 *   promise so stale components never render new payload shapes before unload.
 * - Any other read (tab activation, polling, background refetch) throws
 *   `DeploySkewRecovery` so the page keeps its current data and input.
 * No-ops when either build id is missing (local/dev) or they match.
 */
export async function fetchWithDeploySkewCheck(
	input: RequestInfo | URL,
	init?: RequestInit,
	fetchImpl: typeof fetch = fetch,
): Promise<Response> {
	const response = await fetchImpl(input, init)
	const serverBuild = response.headers.get(deploySkewBuildHeader)
	if (!serverBuild || !isDeploySkewMismatch(readClientBuildId(), serverBuild)) {
		return response
	}
	const isRead = (init?.method ?? 'GET').toUpperCase() === 'GET'
	if (!isRead || isRouterRefreshLoad()) return response
	if (
		isNavigationLoadArmed() &&
		(reloadOnDeploySkew(serverBuild) || isDeploySkewReloadPending())
	) {
		return new Promise<Response>(() => {})
	}
	throw createDeploySkewRecoveryError()
}

/**
 * Wrap a lazy Angular route `loadComponent` / `loadChildren` dynamic import so
 * a post-deploy missing chunk triggers the one-shot hard reload via
 * `#client/reload-on-stale-route-chunk.ts` and stalls resolution while the
 * browser unloads.
 */
export function wrapLazyRouteImport<T>(
	loader: () => Promise<T>,
): () => Promise<T> {
	return async () => {
		try {
			return await loader()
		} catch (error) {
			if (reloadOnStaleRouteChunk(error)) {
				return new Promise<T>(() => {})
			}
			throw error
		}
	}
}

/** Install the Vite dynamic-import preload error listener on `window`. */
export function installStaleRouteChunkListener(
	target: Pick<
		EventTarget,
		'addEventListener' | 'removeEventListener'
	> | null = typeof window === 'undefined' ? null : window,
): () => void {
	if (!target) return () => {}
	target.addEventListener('vite:preloadError', onVitePreloadError)
	return () => {
		target.removeEventListener('vite:preloadError', onVitePreloadError)
	}
}

/** Clear one-shot reload flags after a healthy client hydration / boot. */
export function clearReloadFlagsAfterHealthyBoot(): void {
	clearDeploySkewReloadFlag()
	clearStaleRouteChunkReloadFlag()
}

export type NavigationLoadBridge = {
	onNavigationStart: (hrefChanged: boolean) => void
	onNavigationSettled: () => void
	dispose: () => void
}

/**
 * Bridge Angular Router navigation lifecycle events into `#client/navigation-load.ts`
 * without modifying `#client/*`. Supports both href-changing navigations (which
 * arm deploy-skew & stale-chunk reloads) and same-URL refreshes (which pass through).
 */
export function createNavigationLoadBridge(): NavigationLoadBridge {
	const listeners = new Map<string, Set<(event: unknown) => void>>()
	const fakeRouter = {
		subscribe(eventType: string, cb: (event: unknown) => void) {
			let set = listeners.get(eventType)
			if (!set) {
				set = new Set()
				listeners.set(eventType, set)
			}
			set.add(cb)
			return () => {
				set?.delete(cb)
			}
		},
	}
	const stop = armNavigationLoads(
		fakeRouter as unknown as Parameters<typeof armNavigationLoads>[0],
	)
	const emit = (eventType: string, payload: unknown) => {
		for (const cb of listeners.get(eventType) ?? []) cb(payload)
	}
	return {
		onNavigationStart(hrefChanged: boolean) {
			emit('onBeforeLoad', { hrefChanged })
		},
		onNavigationSettled() {
			emit('onResolved', {})
		},
		dispose() {
			emit('onResolved', {})
			stop()
			listeners.clear()
		},
	}
}
