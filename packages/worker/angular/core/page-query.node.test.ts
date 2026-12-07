import '@angular/compiler'
import { afterEach, expect, test, vi } from 'vitest'
import { QueryObserver, type QueryClient } from '@tanstack/angular-query'
import {
	createAppQueryClient,
	createPageQuery,
	dehydrateAppQueryClient,
	ensurePageQuery,
	filteredPageQueryOptions,
	forcedPageSectionDelayMs,
	freshAuthorizationWindowMs,
	hydrateAppQueryClient,
	loadPageQuery,
	pageRenderBudgetMs,
	shouldDehydrateAppQuery,
} from './page-query.ts'
import {
	ensureShellQuery,
	invalidateShellQueries,
	shellQuery,
	shellSearch,
	type ShellData,
} from './shell-query.ts'

const clients: Array<QueryClient> = []

function makeClient() {
	const value = createAppQueryClient()
	clients.push(value)
	return value
}

function deferred<T>() {
	let resolve!: (value: T) => void
	let reject!: (reason?: unknown) => void
	const promise = new Promise<T>((res, rej) => {
		resolve = res
		reject = rej
	})
	return { promise, resolve, reject }
}

afterEach(() => {
	for (const value of clients.splice(0)) value.clear()
	vi.useRealTimers()
})

test('page-query: creates query options with actor/resource/input key, Kody defaults, and meta', () => {
	const read = vi.fn(async () => ({ ok: true }))
	const query = createPageQuery('loadCredentials', read, {
		freshAuthorization: true,
	})('user-1', { orgSlug: 'acme' })

	expect(query.queryKey).toEqual([
		'page',
		'user-1',
		'loadCredentials',
		{ orgSlug: 'acme' },
	])
	expect(query.staleTime).toBe(30_000)
	expect(query.gcTime).toBe(5 * 60_000)
	expect(query.retry).toBe(false)
	expect(query.meta).toEqual({
		actorKey: 'user-1',
		freshAuthorization: true,
	})
})

test('page-query: reuses a freshAuthorization read sent within the 5s window (in-flight hover -> click and cached)', async () => {
	vi.useFakeTimers()
	const cache = makeClient()
	const response = deferred<{ forbidden: boolean }>()
	const read = vi.fn(() => response.promise)
	const query = createPageQuery('loadAdminUsers', read, {
		freshAuthorization: true,
	})('actor-a', '/admin/users')

	// Hover preload starts the read.
	const preload = ensurePageQuery(cache, query, true)
	vi.advanceTimersByTime(freshAuthorizationWindowMs - 1)
	// Click arrives within the 5s window while hover is still in flight.
	const click = ensurePageQuery(cache, query, false)
	response.resolve({ forbidden: false })

	expect(await click).toEqual({ forbidden: false })
	await preload
	// Immediate follow-up navigation still within 5s window reuses cached read.
	expect(await ensurePageQuery(cache, query, false)).toEqual({
		forbidden: false,
	})
	expect(read).toHaveBeenCalledTimes(1)
})

test('page-query: measures the 5s freshAuthorization window from when the read was sent and rechecks once expired', async () => {
	vi.useFakeTimers()
	const cache = makeClient()
	const read = vi.fn(async () => {
		await new Promise((done) => setTimeout(done, 100))
		return { allowed: true }
	})
	const query = createPageQuery('loadSecrets', read, {
		freshAuthorization: true,
	})('actor-a', { orgSlug: 'team' })

	const first = ensurePageQuery(cache, query, false)
	await vi.advanceTimersByTimeAsync(100)
	await first

	// 4,999 ms after send -> reused
	await vi.advanceTimersByTimeAsync(freshAuthorizationWindowMs - 101)
	await ensurePageQuery(cache, query, false)
	expect(read).toHaveBeenCalledTimes(1)

	// 5,000 ms after send -> expired -> fresh server read
	await vi.advanceTimersByTimeAsync(1)
	const second = ensurePageQuery(cache, query, false)
	await vi.advanceTimersByTimeAsync(100)
	await second
	expect(read).toHaveBeenCalledTimes(2)
})

test('page-query: rechecks an explicitly invalidated freshAuthorization query even inside the 5s window', async () => {
	const cache = makeClient()
	const read = vi.fn(async () => ({ forbidden: false }))
	const query = createPageQuery('loadAdminUsers', read, {
		freshAuthorization: true,
	})('actor-a', '/admin/users')

	await ensurePageQuery(cache, query, true)
	await cache.invalidateQueries({
		queryKey: query.queryKey,
		refetchType: 'none',
	})
	await ensurePageQuery(cache, query, false)
	expect(read).toHaveBeenCalledTimes(2)
})

test('page-query: cancels an older in-flight preload outside the 5s window so a stale response cannot satisfy foreground authorization', async () => {
	vi.useFakeTimers()
	const cache = makeClient()
	const oldResponse = deferred<{ forbidden: boolean }>()
	const started = deferred<void>()
	let readCount = 0
	let oldSignal: AbortSignal | undefined
	const query = createPageQuery(
		'loadAdminUsers',
		({ signal }: { data: string; signal: AbortSignal }) => {
			if (++readCount === 1) {
				oldSignal = signal
				started.resolve()
				return oldResponse.promise
			}
			return Promise.resolve({ forbidden: true })
		},
		{ freshAuthorization: true },
	)('actor-a', '/admin/users')

	const preload = ensurePageQuery(cache, query, true).catch(
		(error: unknown) => error,
	)
	await started.promise
	vi.advanceTimersByTime(freshAuthorizationWindowMs)

	expect(await ensurePageQuery(cache, query, false)).toEqual({
		forbidden: true,
	})
	expect(oldSignal?.aborted).toBe(true)
	oldResponse.resolve({ forbidden: false })
	await preload
	expect(cache.getQueryData(query.queryKey)).toEqual({ forbidden: true })
	expect(readCount).toBe(2)
})

test('page-query: does not re-fetch when hovering a link to an already mounted freshAuthorization page', async () => {
	vi.useFakeTimers()
	const cache = makeClient()
	const read = vi.fn(async () => ({ ok: true }))
	const query = createPageQuery('loadSkills', read, {
		freshAuthorization: true,
	})('actor-a', '/skills')

	await ensurePageQuery(cache, query, false)
	const unsubscribe = new QueryObserver(cache, query).subscribe(() => {})
	vi.advanceTimersByTime(freshAuthorizationWindowMs)
	await ensurePageQuery(cache, query, true)
	expect(read).toHaveBeenCalledTimes(1)

	unsubscribe()
	await ensurePageQuery(cache, query, true)
	expect(read).toHaveBeenCalledTimes(2)
})

test('page-query: isolates cached entries across actors and inputs, and revalidates stale data in background', async () => {
	const cache = makeClient()
	const next = deferred<{ revision: number }>()
	let calls = 0
	const read = vi.fn(
		async ({ data }: { data: string; signal: AbortSignal }) => {
			calls++
			if (data === 'stale-test') return next.promise
			return { revision: calls }
		},
	)
	const factory = createPageQuery('loadDoc', read, { staleTime: 60_000 })
	const actorA = factory('actor-a', 'doc-1')
	const actorB = factory('actor-b', 'doc-1')
	const first = await ensurePageQuery(cache, actorA, false)
	const second = await ensurePageQuery(cache, actorB, false)
	expect(second).not.toEqual(first)

	const staleQuery = factory('actor-a', 'stale-test')
	cache.setQueryData(
		staleQuery.queryKey,
		{ revision: 10 },
		{ updatedAt: Date.now() - 61_000 },
	)
	expect(await ensurePageQuery(cache, staleQuery, false)).toEqual({
		revision: 10,
	})
	await vi.waitFor(() =>
		expect(cache.getQueryState(staleQuery.queryKey)?.fetchStatus).toBe(
			'fetching',
		),
	)
	next.resolve({ revision: 11 })
	await vi.waitFor(() =>
		expect(cache.getQueryData(staleQuery.queryKey)).toEqual({ revision: 11 }),
	)
})

test('page-query: respects marketing (300ms) render budget in loadPageQuery and records streamed sections', async () => {
	vi.useFakeTimers()
	const cache = makeClient()
	const sectionDeferred = deferred<{ items: number }>()
	const page = createPageQuery('loadOverview', async () => ({
		head: { title: 'Overview' },
	}))('actor-a', {})
	const section = createPageQuery('loadBilling', () => sectionDeferred.promise)(
		'actor-a',
		{},
	)
	const streamed: Array<unknown> = []

	let settled = false
	const loading = loadPageQuery(cache, page, false, {
		sections: [section],
		anonymousDocumentCache: 'marketing',
		serverHooks: {
			recordStreamedQuery: (key) => streamed.push(key),
		},
	}).then((res) => {
		settled = true
		return res
	})

	await vi.advanceTimersByTimeAsync(pageRenderBudgetMs.marketing - 1)
	expect(settled).toBe(false)
	await vi.advanceTimersByTimeAsync(1)
	const result = await loading
	expect(result).toEqual({
		head: { title: 'Overview' },
		pageHeadQueryKey: page.queryKey,
	})
	expect(streamed).toEqual([section.queryKey])

	sectionDeferred.resolve({ items: 3 })
	await vi.advanceTimersByTimeAsync(0)
	expect(cache.getQueryData(section.queryKey)).toEqual({ items: 3 })
})

test('page-query: delays forced streaming sections when perf probe hook requests streaming', async () => {
	vi.useFakeTimers()
	const cache = makeClient()
	const read = vi.fn(async () => ({ ready: true }))
	const page = createPageQuery('loadPage', async () => ({ ready: true }))(
		'actor-a',
		{},
	)
	const section = createPageQuery('loadSection', read)('actor-a', {})
	const streamed: Array<unknown> = []

	const loading = loadPageQuery(cache, page, false, {
		sections: [section],
		serverHooks: {
			shouldForceStream: () => true,
			recordStreamedQuery: (key) => streamed.push(key),
		},
	})
	await vi.advanceTimersByTimeAsync(0)
	expect(streamed).toEqual([section.queryKey])
	expect(read).not.toHaveBeenCalled()

	await vi.advanceTimersByTimeAsync(forcedPageSectionDelayMs)
	await loading
	expect(read).toHaveBeenCalledTimes(1)
})

test('page-query: dehydrates successful and pending queries while excluding settled errors, and round-trips safely through JSON TransferState', () => {
	const serverClient = makeClient()
	const pending = deferred<{ streamed: boolean }>()
	serverClient.setQueryData(['page', 'actor-a', 'ok', {}], { title: 'Hello' })
	void serverClient.prefetchQuery({
		queryKey: ['page', 'actor-a', 'pending', {}],
		queryFn: () => pending.promise,
	})
	const errQuery = serverClient.getQueryCache().build(serverClient, {
		queryKey: ['page', 'actor-a', 'denied', {}],
	})
	errQuery.setState({
		status: 'error',
		error: new Error('Forbidden'),
	})

	expect(shouldDehydrateAppQuery(errQuery)).toBe(false)

	const dehydrated = dehydrateAppQueryClient(serverClient)
	pending.resolve({ streamed: true })

	const keys = dehydrated.queries.map((q) => q.queryKey)
	expect(keys).toContainEqual(['page', 'actor-a', 'ok', {}])
	expect(keys).toContainEqual(['page', 'actor-a', 'pending', {}])
	expect(keys).not.toContainEqual(['page', 'actor-a', 'denied', {}])

	// Simulate Angular TransferState JSON round-trip.
	const wire = JSON.parse(JSON.stringify(dehydrated))
	const browserClient = makeClient()
	expect(() => hydrateAppQueryClient(browserClient, wire)).not.toThrow()
	expect(browserClient.getQueryData(['page', 'actor-a', 'ok', {}])).toEqual({
		title: 'Hello',
	})
	expect(
		browserClient.getQueryState(['page', 'actor-a', 'pending', {}])?.status,
	).toBe('pending')
	expect(
		browserClient.getQueryState(['page', 'actor-a', 'denied', {}]),
	).toBeUndefined()
})

test('page-query: retains filter placeholder data only within the same actor/org scope', async () => {
	const cache = makeClient()
	const waiting = deferred<{ rows: Array<string> }>()
	const read = vi.fn(
		async ({ data }: { data: { q: string }; signal: AbortSignal }) =>
			data.q === 'slow' ? waiting.promise : { rows: [data.q] },
	)
	const query = createPageQuery('filtered', read)
	const first = filteredPageQueryOptions(query('actor-a', { q: 'first' }), [
		'actor-a',
		'org-a',
	])
	await cache.fetchQuery(first)
	const observer = new QueryObserver(cache, first)
	const stop = observer.subscribe(() => {})

	observer.setOptions(
		filteredPageQueryOptions(query('actor-a', { q: 'slow' }), [
			'actor-a',
			'org-a',
		]),
	)
	expect(observer.getCurrentResult().data).toEqual({ rows: ['first'] })

	observer.setOptions(
		filteredPageQueryOptions(query('actor-a', { q: 'slow' }), [
			'actor-a',
			'org-b',
		]),
	)
	expect(observer.getCurrentResult().data).toBeUndefined()

	waiting.resolve({ rows: ['slow'] })
	stop()
	observer.destroy()
})

test('shell-query: preserves only youtubeId in shellSearch and scopes shell cache by actor and orgSlug', async () => {
	expect(shellSearch('?q=abc&youtubeId=xyz&tab=1')).toBe('?youtubeId=xyz')
	expect(shellSearch('?q=abc')).toBe('')

	const cache = makeClient()
	const loader = vi.fn(
		async ({
			data,
		}: {
			data: { pathname: string; search: string }
		}): Promise<ShellData> => ({
			actorKey: 'actor-a',
			session: { organizations: [{ slug: 'team', personal: true }] },
			buildId: null,
			sentryConfig: null,
			fathomSiteId: null,
			canonicalOrigin: `https://kody.codes${data.pathname}`,
		}),
	)

	await ensureShellQuery(cache, 'actor-a', '?tab=1', 'team', true, loader)
	await ensureShellQuery(cache, 'actor-a', '?tab=2', 'team', true, loader)
	expect(loader).toHaveBeenCalledTimes(1)

	await ensureShellQuery(cache, 'actor-a', '?tab=1', 'other-org', true, loader)
	expect(loader).toHaveBeenCalledTimes(2)

	await invalidateShellQueries(cache, 'actor-a')
	const teamState = cache.getQueryState(
		shellQuery('actor-a', '', 'team', loader).queryKey,
	)
	expect(teamState?.isInvalidated).toBe(true)
})
