/**
 * Shell query options and loader integration built on `@tanstack/angular-query`.
 *
 * Each matched organization scope gets its own shell entry because session
 * feature flags apply that organization's flag rows.
 */

import { inject, InjectionToken } from '@angular/core'
import {
	injectQuery,
	queryOptions,
	type QueryClient,
} from '@tanstack/angular-query'
import type { OrgRole } from '@kody-internal/shared/request-context.ts'
import { createRpcClient, injectRpcCaller } from './rpc-client.ts'

export type ShellLoadInput = {
	pathname: string
	search: string
}

export type ShellData = {
	actorKey: string | null
	session: {
		username?: string | null
		email?: string | null
		avatarUrl?: string | null
		roles?: ReadonlyArray<string>
		featureFlags?: Record<string, boolean>
		organizations: ReadonlyArray<{
			slug: string
			displayName?: string | null
			personal?: boolean
			role?: OrgRole | null
		}>
	} | null
	buildId: string | null
	sentryConfig: unknown
	fathomSiteId: string | null
	youtubeWatch?: unknown
	blackFridayBanner?: { audience: 'signed-out' } | null
	canonicalOrigin: string
}

export type ShellLoaderFn = (options: {
	data: ShellLoadInput
	signal?: AbortSignal
}) => Promise<ShellData>

/**
 * Default RPC client matching the `shell/loadShell` server function id.
 * Can be overridden via `SHELL_LOADER` DI token or passed directly to `shellQuery`.
 */
export const loadShellRpc = createRpcClient<ShellLoadInput, ShellData>({
	id: 'shell/loadShell',
	method: 'GET',
})

export const SHELL_LOADER = new InjectionToken<ShellLoaderFn>(
	'KODY_SHELL_LOADER',
)

/** Retain only search parameters that affect shell presentation. */
export function shellSearch(search: string): string {
	const input = new URLSearchParams(search)
	const output = new URLSearchParams()
	for (const key of ['youtubeId']) {
		const value = input.get(key)
		if (value !== null) output.set(key, value)
	}
	const value = output.toString()
	return value ? `?${value}` : ''
}

/**
 * `orgSlug` is the matched route's org scope. Session feature flags apply
 * that org's flag rows, so each org gets its own shell entry.
 */
export function shellQuery(
	actorKey: string | null,
	search: string,
	orgSlug: string | null = null,
	loader: ShellLoaderFn = loadShellRpc,
) {
	const relevantSearch = shellSearch(search)
	const pathname = orgSlug ? `/@${encodeURIComponent(orgSlug)}` : '/'
	return queryOptions({
		meta: { actorKey },
		queryKey: ['shell', actorKey, relevantSearch, orgSlug] as const,
		queryFn: ({ signal }) =>
			loader({ data: { pathname, search: relevantSearch }, signal }),
		staleTime: 60_000,
		gcTime: 5 * 60_000,
		retry: false,
	})
}

export async function ensureShellQuery(
	client: QueryClient,
	actorKey: string | null,
	search: string,
	orgSlug: string | null,
	revalidateIfStale = true,
	loader: ShellLoaderFn = loadShellRpc,
): Promise<ShellData> {
	const options = shellQuery(actorKey, search, orgSlug, loader)
	return client.ensureQueryData({ ...options, revalidateIfStale })
}

export function invalidateShellQueries(
	client: QueryClient,
	actorKey: string | null,
): Promise<void> {
	return client.invalidateQueries({ queryKey: ['shell', actorKey] })
}

/** Inject the reactive shell query bound to the current SSR/browser RPC invoker. */
export function injectShellQuery(
	paramsFn: () => {
		actorKey: string | null
		search: string
		orgSlug?: string | null
	},
) {
	const customLoader = inject(SHELL_LOADER, { optional: true })
	const rpc = injectRpcCaller()
	const loader: ShellLoaderFn =
		customLoader ??
		rpc.bind<ShellLoadInput, ShellData>({
			id: 'shell/loadShell',
			method: 'GET',
		})
	return injectQuery(() => {
		const { actorKey, search, orgSlug = null } = paramsFn()
		return shellQuery(actorKey, search, orgSlug, loader)
	})
}
