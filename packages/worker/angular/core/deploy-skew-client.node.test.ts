import '@angular/compiler'
import { resetIsolateState } from '@kody-internal/shared/isolate-state-test-support.ts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
	deploySkewReloadFlag,
	isDeploySkewRecoveryError,
} from '#client/reload-on-deploy-skew.ts'
import {
	resetStaleRouteChunkReloadTriggered,
	staleRouteChunkReloadFlag,
} from '#client/reload-on-stale-route-chunk.ts'
import {
	isPermissionDeniedError,
	PermissionDeniedError,
} from '#universal/permission-denied.ts'
import {
	createNavigationLoadBridge,
	fetchWithDeploySkewCheck,
	setNavigationLoadArmed,
	wrapLazyRouteImport,
} from './deploy-skew-client.ts'
import { isRouteNotFoundError, isRouteRedirectError } from './route-errors.ts'
import {
	callRpc,
	createRpcClient,
	RPC_PROTOCOL_HEADER,
	setRpcNavigationDestination,
	setServerDirectRpcInvokerResolver,
} from './rpc-client.ts'
import {
	documentActorHeader,
	documentActorMetaName,
	documentDestinationHeader,
	resetDocumentActorCache,
} from './session-identity.ts'

const bootSha = 'a'.repeat(40)
const deployedSha = 'b'.repeat(40)

let store = new Map<string, string>()
let mockLocation = {
	href: 'https://kody.test/docs',
	pathname: '/docs',
	search: '',
	hash: '',
	reload: vi.fn(),
}

beforeEach(() => {
	store = new Map()
	mockLocation = {
		href: 'https://kody.test/docs',
		pathname: '/docs',
		search: '',
		hash: '',
		reload: vi.fn(),
	}
	vi.stubGlobal('__KODY_APP_COMMIT_SHA__', bootSha)
	vi.stubGlobal('sessionStorage', {
		getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
		setItem: (key: string, value: string) => {
			store.set(key, value)
		},
		removeItem: (key: string) => {
			store.delete(key)
		},
	})
	vi.stubGlobal(
		'window',
		Object.assign(new EventTarget(), { location: mockLocation }),
	)
	resetIsolateState()
	resetDocumentActorCache()
	resetStaleRouteChunkReloadTriggered()
	setRpcNavigationDestination(null)
})

afterEach(() => {
	setNavigationLoadArmed(false)
	setRpcNavigationDestination(null)
	setServerDirectRpcInvokerResolver(null)
	vi.unstubAllGlobals()
	resetIsolateState()
	resetDocumentActorCache()
	resetStaleRouteChunkReloadTriggered()
})

test('deploy-skew-client: passes through same-build responses without reloading', async () => {
	const fetchMock = vi.fn(
		async () =>
			new Response(JSON.stringify({ ok: true, data: 1 }), {
				headers: { 'X-Kody-Build': bootSha },
			}),
	)
	const response = await fetchWithDeploySkewCheck(
		'/_rpc/shell%2FloadShell',
		{ method: 'GET' },
		fetchMock,
	)
	expect(response.status).toBe(200)
	expect(mockLocation.reload).not.toHaveBeenCalled()
})

test('deploy-skew-client: triggers a one-shot hard reload on navigation deploy skew and stalls resolution so stale UI never renders new payloads', async () => {
	const bridge = createNavigationLoadBridge()
	const fetchMock = vi.fn(
		async () =>
			new Response(JSON.stringify({ ok: true, data: { v: 2 } }), {
				headers: { 'X-Kody-Build': deployedSha },
			}),
	)

	try {
		bridge.onNavigationStart(true)
		let settled = false
		void fetchWithDeploySkewCheck(
			'/_rpc/page',
			{ method: 'GET' },
			fetchMock,
		).then(
			() => {
				settled = true
			},
			() => {
				settled = true
			},
		)
		await vi.waitFor(() => expect(mockLocation.reload).toHaveBeenCalledTimes(1))
		expect(store.get(deploySkewReloadFlag)).toBe(
			`${deployedSha}\nhttps://kody.test/docs`,
		)
		let siblingSettled = false
		void fetchWithDeploySkewCheck(
			'/_rpc/sibling',
			{ method: 'GET' },
			fetchMock,
		).then(
			() => {
				siblingSettled = true
			},
			() => {
				siblingSettled = true
			},
		)
		await new Promise((r) => setTimeout(r, 20))
		expect(settled).toBe(false)
		expect(siblingSettled).toBe(false)
		expect(mockLocation.reload).toHaveBeenCalledTimes(1)
	} finally {
		bridge.dispose()
	}
})

test('deploy-skew-client: throws DeploySkewRecovery on background reads without reloading, and passes POST writes & same-URL refreshes through', async () => {
	const fetchMock = vi.fn(
		async () =>
			new Response(JSON.stringify({ ok: true, data: 'saved' }), {
				headers: { 'X-Kody-Build': deployedSha },
			}),
	)

	await expect(
		fetchWithDeploySkewCheck('/_rpc/poll', { method: 'GET' }, fetchMock),
	).rejects.toSatisfy(isDeploySkewRecoveryError)
	expect(mockLocation.reload).not.toHaveBeenCalled()

	const writeRes = await fetchWithDeploySkewCheck(
		'/_rpc/save',
		{ method: 'POST' },
		fetchMock,
	)
	expect(writeRes.status).toBe(200)
	expect(mockLocation.reload).not.toHaveBeenCalled()

	const bridge = createNavigationLoadBridge()
	try {
		bridge.onNavigationStart(false)
		const refreshRes = await fetchWithDeploySkewCheck(
			'/_rpc/refresh',
			{ method: 'GET' },
			fetchMock,
		)
		expect(refreshRes.status).toBe(200)
		expect(mockLocation.reload).not.toHaveBeenCalled()
	} finally {
		bridge.dispose()
	}
})

test('deploy-skew-client: triggers one-shot hard reload on lazy route chunk dynamic-import error during navigation', async () => {
	const bridge = createNavigationLoadBridge()
	try {
		bridge.onNavigationStart(true)
		const load = wrapLazyRouteImport(async () => {
			throw new TypeError(
				'Failed to fetch dynamically imported module: https://kody.test/assets/chunk-old.js',
			)
		})
		let settled = false
		void load().then(
			() => {
				settled = true
			},
			() => {
				settled = true
			},
		)
		await vi.waitFor(() => expect(mockLocation.reload).toHaveBeenCalledTimes(1))
		expect(store.get(staleRouteChunkReloadFlag)).toBe('1')
		await new Promise((r) => setTimeout(r, 20))
		expect(settled).toBe(false)
	} finally {
		bridge.dispose()
	}
})

test('rpc-client: invokes handlers directly in-process during SSR with zero fetch calls', async () => {
	const fetchSpy = vi.fn()
	vi.stubGlobal('fetch', fetchSpy)
	const directInvoker = vi.fn(async (id: string, input: unknown) => ({
		id,
		input,
		fromSsr: true,
	}))

	const fn = createRpcClient<{ orgSlug: string }, { fromSsr: boolean }>({
		id: 'org/overview',
		method: 'GET',
	})
	const result = await fn({
		data: { orgSlug: 'acme' },
		directInvoker: directInvoker as typeof directInvoker &
			(<I, O>(id: string, input: I) => Promise<O>),
	})
	expect(result).toEqual({
		id: 'org/overview',
		input: { orgSlug: 'acme' },
		fromSsr: true,
	})
	expect(fetchSpy).not.toHaveBeenCalled()
})

test('rpc-client: uses serverDirectRpcInvokerResolver when called outside Angular DI (e.g. TanStack Query queryFn on SSR)', async () => {
	const fetchSpy = vi.fn()
	vi.stubGlobal('fetch', fetchSpy)
	const ssrInvoker = vi.fn(async (id: string, input: unknown) => ({
		id,
		input,
		resolvedViaAls: true,
	}))
	setServerDirectRpcInvokerResolver(
		() =>
			ssrInvoker as typeof ssrInvoker &
				(<I, O>(id: string, input: I) => Promise<O>),
	)

	const fn = createRpcClient<{ slug: string }, { resolvedViaAls: boolean }>({
		id: 'org/loadOrgOverview',
		method: 'GET',
	})
	const result = await fn({ data: { slug: 'kody' } })
	expect(result).toEqual({
		id: 'org/loadOrgOverview',
		input: { slug: 'kody' },
		resolvedViaAls: true,
	})
	expect(fetchSpy).not.toHaveBeenCalled()
})

test('rpc-client: attaches X-Kody-Document-Actor, X-Kody-Document-Destination, and x-kody-rpc on client RPCs and deserializes errors/redirects', async () => {
	const fakeDoc = {
		querySelector: (selector: string) =>
			selector.includes(documentActorMetaName)
				? ({
						content: '"user-7"',
						getAttribute: () => '"user-7"',
					} as unknown as HTMLMetaElement)
				: null,
	}
	setRpcNavigationDestination('/@acme/-/credentials?q=stripe')

	let capturedRequest: { url: string; init?: RequestInit } | undefined
	const okFetch = vi.fn(
		async (input: RequestInfo | URL, init?: RequestInit) => {
			capturedRequest = { url: String(input), init }
			return new Response(JSON.stringify({ ok: true, data: { count: 3 } }), {
				status: 200,
				headers: { 'X-Kody-Build': bootSha },
			})
		},
	)

	const data = await callRpc(
		'credentials/list',
		'GET',
		{ orgSlug: 'acme' },
		{ fetch: okFetch, document: fakeDoc },
	)
	expect(data).toEqual({ count: 3 })
	expect(capturedRequest?.url).toBe(
		'/_rpc/credentials%2Flist?input=%7B%22orgSlug%22%3A%22acme%22%7D',
	)
	const sentHeaders = new Headers(capturedRequest?.init?.headers)
	expect(sentHeaders.get(documentActorHeader)).toBe('"user-7"')
	expect(sentHeaders.get(documentDestinationHeader)).toBe(
		'/@acme/-/credentials?q=stripe',
	)
	expect(sentHeaders.get(RPC_PROTOCOL_HEADER)).toBe('1')

	// PermissionDeniedError deserialization
	const deniedFetch = vi.fn(
		async () =>
			new Response(
				JSON.stringify({
					ok: false,
					error: {
						name: 'PermissionDeniedError',
						code: 'PERMISSION_DENIED',
						status: 403,
						message: 'Missing billing:read',
						permission: 'billing:read',
					},
				}),
				{ status: 403, headers: { 'X-Kody-Build': bootSha } },
			),
	)
	try {
		await callRpc('billing/read', 'GET', undefined, {
			fetch: deniedFetch,
			document: fakeDoc,
		})
		throw new Error('Expected PermissionDeniedError')
	} catch (error) {
		expect(isPermissionDeniedError(error)).toBe(true)
		expect(error).toBeInstanceOf(PermissionDeniedError)
		expect((error as PermissionDeniedError).permission).toBe('billing:read')
	}

	// Redirect envelope deserialization (e.g. actor mismatch)
	const redirectFetch = vi.fn(
		async () =>
			new Response(
				JSON.stringify({
					ok: false,
					redirect: {
						href: '/@acme/-/credentials',
						status: 302,
						reloadDocument: true,
						replace: true,
					},
				}),
				{ status: 200, headers: { 'X-Kody-Build': bootSha } },
			),
	)
	try {
		await callRpc('credentials/list', 'GET', undefined, {
			fetch: redirectFetch,
			document: fakeDoc,
		})
		throw new Error('Expected redirect')
	} catch (error) {
		expect(isRouteRedirectError(error)).toBe(true)
		if (isRouteRedirectError(error)) {
			expect(error.reloadDocument).toBe(true)
			expect(error.href).toBe('/@acme/-/credentials')
		}
	}

	// 404 NotFound deserialization
	const notFoundFetch = vi.fn(
		async () =>
			new Response(
				JSON.stringify({
					ok: false,
					error: {
						name: 'RpcError',
						code: 'NOT_FOUND',
						status: 404,
						message: 'Workspace not found',
					},
				}),
				{ status: 404, headers: { 'X-Kody-Build': bootSha } },
			),
	)
	await expect(
		callRpc('org/get', 'GET', undefined, {
			fetch: notFoundFetch,
			document: fakeDoc,
		}),
	).rejects.toSatisfy(isRouteNotFoundError)
})
