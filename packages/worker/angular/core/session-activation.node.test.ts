import '@angular/compiler'
import { afterEach, expect, test, vi } from 'vitest'
import {
	QueryClient,
	QueryObserver,
	type QueryKey,
} from '@tanstack/angular-query'
import {
	refreshActiveQueries,
	refreshOnActivation,
} from './refresh-on-activation.ts'
import { isRouteRedirectError } from './route-errors.ts'
import {
	ActorChangedError,
	documentActorHeader,
	documentActorMetaName,
	documentDestinationHeader,
	legacyDocumentActorMetaName,
	readDocumentActor,
	readDocumentActorKey,
	resetDocumentActorCache,
	verifyDocumentActor,
	wipeActorCaches,
} from './session-identity.ts'

const clients: Array<QueryClient> = []
const unsubscribes: Array<() => void> = []

afterEach(() => {
	unsubscribes.splice(0).forEach((fn) => fn())
	clients.splice(0).forEach((client) => client.clear())
	resetDocumentActorCache()
	vi.useRealTimers()
})

function setupClient() {
	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	})
	clients.push(client)

	function seedQuery(
		queryKey: QueryKey,
		{
			active = true,
			stale = false,
			freshAuthorization = false,
			actorKey = queryKey[1] as string | null,
		} = {},
	) {
		const read = vi.fn(async () => 'updated')
		const options = {
			queryKey,
			queryFn: read,
			staleTime: stale ? 0 : 60_000,
			meta: { actorKey, freshAuthorization },
		}
		client.setQueryData(queryKey, 'cached')
		if (active) {
			const observer = new QueryObserver(client, {
				...options,
				refetchOnMount: false,
			})
			unsubscribes.push(observer.subscribe(() => {}))
		}
		return read
	}

	return { client, seedQuery }
}

function mockMetaDoc(metaMap: Record<string, string>) {
	return {
		querySelector(selector: string) {
			const match = /meta\[name="([^"]+)"\]/.exec(selector)
			if (!match) return null
			const name = match[1]!
			if (!(name in metaMap)) return null
			return {
				content: metaMap[name]!,
				getAttribute: (attr: string) =>
					attr === 'content' ? metaMap[name]! : null,
			} as unknown as HTMLMetaElement
		},
	}
}

test('session-identity: reads <meta name="kody:actor"> and falls back to legacy kody-document-actor', () => {
	const doc = mockMetaDoc({ [documentActorMetaName]: '"user-42"' })
	expect(readDocumentActor(doc)).toBe('"user-42"')
	expect(readDocumentActorKey(doc)).toBe('user-42')

	resetDocumentActorCache()
	const legacyDoc = mockMetaDoc({ [legacyDocumentActorMetaName]: '"user-99"' })
	expect(readDocumentActorKey(legacyDoc)).toBe('user-99')

	resetDocumentActorCache()
	const anonDoc = mockMetaDoc({ [documentActorMetaName]: 'null' })
	expect(readDocumentActorKey(anonDoc)).toBeNull()
})

test('session-identity: verifyDocumentActor allows matching actor and redirects with reloadDocument on actor mismatch', () => {
	const verify = (
		expected: string | undefined,
		actor: string | null,
		destination = '/account?tab=profile#name',
	) => {
		const headers = new Headers()
		if (expected !== undefined) {
			headers.set(documentActorHeader, expected)
			headers.set(documentDestinationHeader, destination)
		}
		return verifyDocumentActor({
			headers,
			actor,
			requestUrl: 'https://kody.example/_rpc/shell%2FloadShell',
		})
	}

	expect(() => verify('"actor-a"', 'actor-a')).not.toThrow()
	expect(() => verify('null', null)).not.toThrow()
	expect(() => verify(undefined, 'actor-a')).not.toThrow()

	for (const [expected, actor] of [
		['"actor-a"', 'actor-b'],
		['"actor-a"', null],
		['null', 'actor-a'],
	] as const) {
		try {
			verify(expected, actor)
			throw new Error('Expected redirect')
		} catch (error) {
			expect(isRouteRedirectError(error)).toBe(true)
			if (!isRouteRedirectError(error)) throw error
			expect(error.options).toMatchObject({
				href: '/account?tab=profile#name',
				reloadDocument: true,
				replace: true,
			})
		}
	}

	for (const badActor of ['undefined', '{}', '42', '""']) {
		expect(() => verify(badActor, null)).toThrow(/Invalid|Unexpected/)
	}
	for (const badDest of [
		'',
		'//evil.example',
		'/\\evil.example',
		'https://evil.example',
		'/bad\tpath',
	]) {
		expect(() => verify('"actor-a"', 'actor-b', badDest)).toThrow(
			/Invalid document destination/,
		)
	}
})

test('session-identity: wipes all private/actor-scoped caches on logout or account switch while leaving public queries intact', async () => {
	const { client } = setupClient()
	client.setQueryData(['page', 'actor-a', 'credentials', {}], { secret: 'a' })
	client.setQueryData(['shell', 'actor-a', '', 'org-a'], { user: 'a' })
	const customPrivate = client.getQueryCache().build(client, {
		queryKey: ['email', 'org-a', 'inbox'],
		meta: { actorKey: 'actor-a' },
	})
	customPrivate.setData({ messages: ['private'] })
	const publicDoc = client.getQueryCache().build(client, {
		queryKey: ['docs', 'intro'],
		meta: { actorKey: null },
	})
	publicDoc.setData({ title: 'Public Docs' })

	await wipeActorCaches(client, 'actor-a', 'actor-b')

	expect(
		client.getQueryData(['page', 'actor-a', 'credentials', {}]),
	).toBeUndefined()
	expect(client.getQueryData(['shell', 'actor-a', '', 'org-a'])).toBeUndefined()
	expect(client.getQueryData(['email', 'org-a', 'inbox'])).toBeUndefined()
	expect(client.getQueryData(['docs', 'intro'])).toEqual({
		title: 'Public Docs',
	})
})

test('refresh-on-activation: verifies identity before starting any active query refresh and wipes caches on actor change (logout / account switch)', async () => {
	const { client, seedQuery } = setupClient()
	const staleA = seedQuery(['page', 'actor-a', 'credentials'], {
		stale: true,
		actorKey: 'actor-a',
	})
	const freshSensitiveA = seedQuery(['page', 'actor-a', 'admin'], {
		stale: false,
		freshAuthorization: true,
		actorKey: 'actor-a',
	})

	// 1. Identity verification gates query reads (nothing starts before verify resolves).
	let release!: () => void
	const gate = new Promise<{ actorKey: string | null }>((resolve) => {
		release = () => resolve({ actorKey: 'actor-a' })
	})
	const pending = refreshActiveQueries(client, 'actor-a', () => gate)
	await Promise.resolve()
	expect(staleA).not.toHaveBeenCalled()
	expect(freshSensitiveA).not.toHaveBeenCalled()
	release()
	await pending
	expect(staleA).toHaveBeenCalledTimes(1)
	expect(freshSensitiveA).toHaveBeenCalledTimes(1)

	// 2. Account switch (actor-a -> actor-b): wipes actor-a caches and NEVER refreshes actor-a queries.
	const onActorChange = vi.fn()
	await refreshActiveQueries(
		client,
		'actor-a',
		async () => ({ actorKey: 'actor-b' }),
		{ onActorChange },
	)
	expect(onActorChange).toHaveBeenCalledWith('actor-a', 'actor-b')
	expect(staleA).toHaveBeenCalledTimes(1)
	expect(freshSensitiveA).toHaveBeenCalledTimes(1)
	expect(
		client.getQueryData(['page', 'actor-a', 'credentials']),
	).toBeUndefined()
	expect(client.getQueryData(['page', 'actor-a', 'admin'])).toBeUndefined()

	// 3. Logout (actor-a -> null) without onActorChange callback wipes caches and throws ActorChangedError.
	client.setQueryData(['page', 'actor-a', 'profile'], { name: 'Alice' })
	await expect(
		refreshActiveQueries(client, 'actor-a', async () => ({ actorKey: null })),
	).rejects.toBeInstanceOf(ActorChangedError)
	expect(client.getQueryData(['page', 'actor-a', 'profile'])).toBeUndefined()
})

test('refresh-on-activation: recomputes wall-clock staleness on activation without relying on throttled background timers', async () => {
	const { client, seedQuery } = setupClient()
	const read = seedQuery(['page', 'actor-a', 'overview'], {
		stale: false,
		actorKey: 'actor-a',
	})
	const now = Date.now()
	const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
	try {
		await refreshActiveQueries(client, 'actor-a', async () => ({
			actorKey: 'actor-a',
		}))
		expect(read).toHaveBeenCalledTimes(1)
	} finally {
		clock.mockRestore()
	}
})

test('refresh-on-activation: coalesces focus/visibilitychange/online events without overlapping refresh generations', async () => {
	vi.useFakeTimers()
	const win = new EventTarget()
	const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
	let release!: () => void
	let runs = 0
	const refresh = vi.fn(
		() =>
			new Promise<void>((resolve) => {
				runs++
				release = resolve
			}),
	)
	const onError = vi.fn()
	const stop = refreshOnActivation({
		window: win,
		document: doc,
		refresh,
		onError,
	})

	win.dispatchEvent(new Event('focus'))
	doc.dispatchEvent(new Event('visibilitychange'))
	win.dispatchEvent(new Event('online'))
	await vi.advanceTimersByTimeAsync(50)
	expect(runs).toBe(1)

	win.dispatchEvent(new Event('focus'))
	await vi.advanceTimersByTimeAsync(100)
	expect(runs).toBe(1)

	release()
	await vi.advanceTimersByTimeAsync(50)
	expect(runs).toBe(2)

	release()
	stop()
})
