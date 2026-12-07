/**
 * Tab activation / reconnect refresh handler with identity-first verification
 * and actor-change cache isolation.
 *
 * Mirrors `docs/contributing/tanstack-start.md` & `tanstack-start-flows.md`:
 * - Default Query window-focus and reconnect refetches are disabled.
 * - On tab activation (`focus`, `online`, `visibilitychange`), events are
 *   coalesced over 50 ms without overlapping refresh generations.
 * - Current identity is verified BEFORE refreshing any `meta.actorKey`-scoped
 *   private queries.
 * - If the verified actor differs from the document's actor (logout or account
 *   switch), stale caches are wiped immediately and private queries are NEVER
 *   refreshed into the previous account's document.
 */

import { DestroyRef, inject, Injectable, PLATFORM_ID } from '@angular/core'
import { isPlatformBrowser } from '@angular/common'
import { QueryClient } from '@tanstack/angular-query'
import { isBrowserFetchNetworkError } from '#client/browser-fetch-network-error.ts'
import { captureClientException } from '#client/sentry-client.ts'
import { isRouteRedirectError } from './route-errors.ts'
import {
	ActorChangedError,
	handleActorChange,
	wipeActorCaches,
} from './session-identity.ts'

/** Coalesce browser lifecycle events, without overlapping refresh generations. */
export function refreshOnActivation({
	window: win,
	document: doc,
	refresh,
	onError,
	debounceMs = 50,
}: {
	window: EventTarget
	document: EventTarget & { readonly visibilityState: string }
	refresh: () => Promise<unknown>
	onError: (error: unknown) => void
	debounceMs?: number
}): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined
	let running = false
	let queued = false
	let disposed = false

	function schedule() {
		if (disposed || doc.visibilityState !== 'visible') return
		queued = true
		if (running || timer !== undefined) return
		// Focus and visibility events can arrive in separate browser tasks.
		timer = setTimeout(() => {
			timer = undefined
			if (disposed || doc.visibilityState !== 'visible') return
			queued = false
			running = true
			void Promise.resolve()
				.then(refresh)
				.catch(onError)
				.finally(() => {
					running = false
					// A reconnect or later activation during the read needs fresh work.
					if (queued) schedule()
				})
		}, debounceMs)
	}

	win.addEventListener('focus', schedule)
	win.addEventListener('online', schedule)
	doc.addEventListener('visibilitychange', schedule)

	return () => {
		disposed = true
		clearTimeout(timer)
		win.removeEventListener('focus', schedule)
		win.removeEventListener('online', schedule)
		doc.removeEventListener('visibilitychange', schedule)
	}
}

export type VerifyIdentityResult = void | { actorKey?: string | null } | unknown

export type RefreshActiveQueriesOptions = {
	/**
	 * Invoked after stale caches are wiped when identity verification reports a
	 * different actor (logout or account switch). If omitted, `ActorChangedError`
	 * is thrown after wiping caches.
	 */
	onActorChange?: (
		previousActorKey: string | null,
		nextActorKey: string | null,
	) => Promise<void> | void
}

/**
 * Verify the document actor BEFORE refreshing only the active queries belonging
 * to `actorKey`.
 *
 * - If `verify()` rejects (e.g. actor mismatch redirect or network error), no
 *   private query read starts; redirect/actor-change failures wipe stale caches.
 * - If `verify()` resolves with `{ actorKey: nextActorKey }` and
 *   `nextActorKey !== actorKey`, all stale actor caches are wiped immediately
 *   and no private query is refreshed.
 */
export async function refreshActiveQueries(
	client: QueryClient,
	actorKey: string | null,
	verify: () => Promise<VerifyIdentityResult>,
	options: RefreshActiveQueriesOptions = {},
): Promise<void> {
	let verified: VerifyIdentityResult
	try {
		verified = await verify()
	} catch (error) {
		if (
			(isRouteRedirectError(error) && error.reloadDocument) ||
			error instanceof ActorChangedError
		) {
			await wipeActorCaches(client, actorKey, null)
		}
		throw error
	}

	if (
		verified !== null &&
		typeof verified === 'object' &&
		'actorKey' in verified &&
		verified.actorKey !== undefined
	) {
		const nextActorKey = verified.actorKey as string | null
		if (nextActorKey !== actorKey) {
			await wipeActorCaches(client, actorKey, nextActorKey)
			if (options.onActorChange) {
				await options.onActorChange(actorKey, nextActorKey)
				return
			}
			throw new ActorChangedError(actorKey, nextActorKey)
		}
	}

	await client.refetchQueries({
		type: 'active',
		predicate: (query) => {
			if (query.meta?.actorKey !== actorKey) return false
			// Recompute age at activation. A hidden tab can defer the observer's
			// stale timer, leaving its cached result.isStale behind wall-clock time.
			const stale = query.observers.some(({ options: observerOptions }) => {
				const enabled =
					typeof observerOptions.enabled === 'function'
						? observerOptions.enabled(query)
						: observerOptions.enabled
				const staleTime =
					typeof observerOptions.staleTime === 'function'
						? observerOptions.staleTime(query)
						: observerOptions.staleTime
				return enabled !== false && query.isStaleByTime(staleTime)
			})
			return stale || query.meta?.freshAuthorization === true
		},
	})
}

/**
 * Angular service that installs tab activation / reconnect refresh on the
 * browser with automatic `DestroyRef` cleanup.
 */
@Injectable({ providedIn: 'root' })
export class ActivationRefreshService {
	private readonly queryClient = inject(QueryClient)
	private readonly platformId = inject(PLATFORM_ID)
	private readonly destroyRef = inject(DestroyRef)
	private stopListening: (() => void) | null = null

	start(options: {
		getActorKey: () => string | null
		verify: () => Promise<VerifyIdentityResult>
		onRedirect?: (href: string, reloadDocument: boolean) => Promise<void> | void
		onError?: (error: unknown) => void
	}): () => void {
		this.stop()
		if (
			!isPlatformBrowser(this.platformId) ||
			typeof window === 'undefined' ||
			typeof document === 'undefined'
		) {
			return () => {}
		}
		const dispose = refreshOnActivation({
			window,
			document,
			refresh: async () => {
				const actorKey = options.getActorKey()
				try {
					await refreshActiveQueries(
						this.queryClient,
						actorKey,
						options.verify,
						{
							onActorChange: async (prev, next) => {
								await handleActorChange({
									client: this.queryClient,
									previousActorKey: prev,
									nextActorKey: next,
								})
							},
						},
					)
				} catch (error) {
					if (isRouteRedirectError(error)) {
						if (error.reloadDocument) {
							await handleActorChange({
								client: this.queryClient,
								previousActorKey: actorKey,
								nextActorKey: null,
								destination: error.href,
							})
							return
						}
						await options.onRedirect?.(error.href, false)
						return
					}
					throw error
				}
			},
			onError:
				options.onError ??
				((error) => {
					if (isBrowserFetchNetworkError(error)) return
					captureClientException(error)
				}),
		})
		this.stopListening = dispose
		this.destroyRef.onDestroy(() => this.stop())
		return () => this.stop()
	}

	stop(): void {
		if (this.stopListening) {
			this.stopListening()
			this.stopListening = null
		}
	}
}
