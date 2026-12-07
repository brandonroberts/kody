import '@angular/compiler'
import {
	createEnvironmentInjector,
	PLATFORM_ID,
	runInInjectionContext,
} from '@angular/core'
import { QueryClient } from '@tanstack/angular-query'
import { afterEach, expect, test, vi } from 'vitest'
import { IntentPreloadService } from './intent-preload.service.ts'
import {
	createMatchedPageScope,
	injectMatchedPageScope,
	MATCHED_PAGE_SCOPE,
	MatchedPageScopeStore,
} from './matched-page-scope.ts'
import { createPageQuery, ensurePageQuery } from './page-query.ts'
import {
	buildPresentationSearchUrl,
	isPresentationNavigation,
	orgNavigationScope,
	parsePageLocation,
	requiresSessionVerification,
	type CommittedPage,
	type RouteMatchSnapshot,
} from './presentation-navigation.ts'
import { runConcurrentNoFlashLoad } from './route-access-guard.ts'

afterEach(() => {
	vi.useRealTimers()
})

test('matched-page-scope: retains the departing page committed location, orgSlug, and actorKey while the next navigation is pending', () => {
	const store = new MatchedPageScopeStore()
	const departingScope = createMatchedPageScope({
		actorKey: 'actor-a',
		location: '/@org-alpha/-/credentials?q=github',
		orgSlug: 'org-alpha',
		orgScope: { orgSlug: 'org-alpha', section: 'credentials' },
		routeId: 'org-credentials',
	})
	const committedPage: CommittedPage = {
		location: departingScope.pageLocation,
		actorKey: 'actor-a',
		matches: [
			{
				id: 'org-credentials:org-alpha',
				routeId: 'org-credentials',
				status: 'success',
				staticData: {
					orgScope: { section: 'credentials' },
					presentationSearchKeys: ['q', 'provider'],
				},
				params: { orgSlug: 'org-alpha' },
			},
		],
	}
	store.commitNavigation(committedPage, departingScope)
	const departingView = store.createRetainedViewScope(departingScope)

	// Begin navigation to a completely different org & route.
	store.beginPendingNavigation('/@org-beta/-/jobs?view=failed')

	// Pending state reflects destination, while departing view AND committedScope stay pinned to org-alpha.
	expect(store.pendingNavigation()?.targetLocation.pathname).toBe(
		'/@org-beta/-/jobs',
	)
	expect(store.committedScope()?.orgSlug).toBe('org-alpha')
	expect(store.committedScope()?.pageLocation.pathname).toBe(
		'/@org-alpha/-/credentials',
	)
	expect(departingView.scope().orgSlug).toBe('org-alpha')
	expect(departingView.scope().actorKey).toBe('actor-a')
	expect(departingView.scope().pageLocation.href).toBe(
		'/@org-alpha/-/credentials?q=github',
	)

	// Only when navigation commits does the store advance; departing view stays frozen until destroyed.
	const nextScope = createMatchedPageScope({
		actorKey: 'actor-a',
		location: '/@org-beta/-/jobs?view=failed',
		orgSlug: 'org-beta',
		orgScope: { orgSlug: 'org-beta', section: 'jobs' },
		routeId: 'org-jobs',
	})
	store.commitNavigation(
		{
			location: nextScope.pageLocation,
			actorKey: 'actor-a',
			matches: [],
		},
		nextScope,
	)
	expect(store.committedScope()?.orgSlug).toBe('org-beta')
	expect(store.pendingNavigation()).toBeNull()
	expect(departingView.scope().orgSlug).toBe('org-alpha')
})

test('matched-page-scope: resolves MATCHED_PAGE_SCOPE inside an Angular injection context', () => {
	const store = new MatchedPageScopeStore()
	const initial = createMatchedPageScope({
		actorKey: 'actor-1',
		location: '/@team/-/jobs',
		orgSlug: 'team',
	})
	const view = store.createRetainedViewScope(initial)
	const injector = createEnvironmentInjector(
		[
			{ provide: MatchedPageScopeStore, useValue: store },
			{ provide: MATCHED_PAGE_SCOPE, useValue: view.scope },
		],
		{ get: () => null } as never,
	)
	try {
		const injected = runInInjectionContext(injector, () =>
			injectMatchedPageScope(),
		)
		expect(injected().orgSlug).toBe('team')
		expect(injected().actorKey).toBe('actor-1')
		expect(injected().pageLocation.pathname).toBe('/@team/-/jobs')
	} finally {
		injector.destroy()
	}
})

test('presentation-navigation: allows declared presentation/filter and attribution param changes without re-verifying, but rejects unknown keys, org changes, loaderDeps changes, or actor changes', () => {
	const match: RouteMatchSnapshot = {
		id: 'jobs:team',
		routeId: 'jobs',
		loaderDeps: { selected: undefined },
		invalid: false,
		status: 'success',
		error: undefined,
		actorKey: 'actor-a',
		params: { orgSlug: 'team' },
		staticData: {
			orgScope: { section: 'jobs' },
			presentationSearchKeys: ['q', 'view'],
		},
	}
	const committed: CommittedPage = {
		location: parsePageLocation('/@team/-/jobs'),
		matches: [match],
		actorKey: 'actor-a',
	}

	expect(
		isPresentationNavigation({
			committed,
			location: parsePageLocation('/@team/-/jobs?q=deploy&view=all'),
			matches: [match],
			actorKey: 'actor-a',
		}),
	).toBe(true)

	expect(
		isPresentationNavigation({
			committed,
			location: parsePageLocation('/@team/-/jobs?q=deploy&utm_source=email'),
			matches: [match],
			actorKey: 'actor-a',
		}),
	).toBe(true)

	expect(
		isPresentationNavigation({
			committed,
			location: parsePageLocation('/@team/-/jobs?unknown=1'),
			matches: [match],
			actorKey: 'actor-a',
		}),
	).toBe(false)

	expect(
		isPresentationNavigation({
			committed,
			location: parsePageLocation('/@team/-/jobs?q=deploy'),
			matches: [match],
			actorKey: 'actor-b',
		}),
	).toBe(false)

	expect(
		isPresentationNavigation({
			committed,
			location: parsePageLocation('/@other/-/jobs?q=deploy'),
			matches: [match],
			actorKey: 'actor-a',
		}),
	).toBe(false)

	expect(
		isPresentationNavigation({
			committed,
			location: parsePageLocation('/@team/-/jobs?q=deploy'),
			matches: [{ ...match, loaderDeps: { selected: 'job-1' } }],
			actorKey: 'actor-a',
		}),
	).toBe(false)

	expect(orgNavigationScope([match])).toEqual({
		orgSlug: 'team',
		section: 'jobs',
	})
	expect(requiresSessionVerification([match])).toBe(true)
	expect(
		requiresSessionVerification([
			{ staticData: { sessionVerification: 'public' } },
		]),
	).toBe(false)
	expect(
		requiresSessionVerification([
			{ staticData: { sessionVerification: 'public' }, globalNotFound: true },
		]),
	).toBe(true)
})

test('presentation-navigation: buildPresentationSearchUrl updates and removes params cleanly', () => {
	const next = buildPresentationSearchUrl(
		'/@team/-/credentials?q=old&tab=keys#top',
		{
			q: 'stripe',
			tab: null,
			provider: 'oauth',
		},
	)
	expect(next.pathname).toBe('/@team/-/credentials')
	expect(next.queryParams).toEqual({ q: 'stripe', provider: 'oauth' })
	expect(next.fragment).toBe('top')
	expect(next.href).toBe('/@team/-/credentials?q=stripe&provider=oauth#top')
})

test('no-flash navigation: runs session verification and primary destination query concurrently and waits for both before resolving', async () => {
	const events: Array<string> = []
	let resolveVerify!: (v: { actorKey: string }) => void
	let resolveQuery!: (v: { rows: Array<string> }) => void

	const loading = runConcurrentNoFlashLoad<{ rows: Array<string> }>({
		verifyAccess: true,
		inPlaceNavigation: false,
		actorKey: 'actor-a',
		verify: () => {
			events.push('verify:start')
			return new Promise((r) => {
				resolveVerify = r
			})
		},
		loadPrimary: () => {
			events.push('query:start')
			return new Promise<{ rows: Array<string> }>((r) => {
				resolveQuery = r
			})
		},
	})

	expect(events).toEqual(['verify:start', 'query:start'])

	let settled = false
	void loading.then(() => {
		settled = true
	})

	resolveVerify({ actorKey: 'actor-a' })
	await Promise.resolve()
	await Promise.resolve()
	expect(settled).toBe(false)

	resolveQuery({ rows: ['cred-1'] })
	const result = await loading
	expect(settled).toBe(true)
	expect(result).toEqual({
		actorKey: 'actor-a',
		data: { rows: ['cred-1'] },
		skipped: false,
	})
})

test('no-flash navigation: skips both verification and primary query on confirmed in-place presentation navigation', async () => {
	const verify = vi.fn(async () => ({ actorKey: 'actor-a' }))
	const loadPrimary = vi.fn(async () => ({ ok: true }))
	const result = await runConcurrentNoFlashLoad({
		verifyAccess: true,
		inPlaceNavigation: true,
		actorKey: 'actor-a',
		verify,
		loadPrimary,
	})
	expect(result).toEqual({ actorKey: 'actor-a', data: null, skipped: true })
	expect(verify).not.toHaveBeenCalled()
	expect(loadPrimary).not.toHaveBeenCalled()
})

test('intent-preload: IntentPreloadService warms @tanstack/angular-query so hover read is reused by click within 5s window', async () => {
	vi.useFakeTimers()
	const queryClient = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	})
	const read = vi.fn(async () => ({ items: ['secret-1'] }))
	const credentialsQuery = createPageQuery('credentials', read, {
		freshAuthorization: true,
	})

	const injector = createEnvironmentInjector(
		[
			{ provide: QueryClient, useValue: queryClient },
			{ provide: PLATFORM_ID, useValue: 'browser' },
			IntentPreloadService,
		],
		{ get: () => null } as never,
	)
	try {
		const preloader = injector.get(IntentPreloadService)
		preloader.register({
			match: (loc) => loc.pathname === '/@acme/-/credentials',
			queries: ({ actorKey }) => [
				credentialsQuery(actorKey, { orgSlug: 'acme' }),
			],
		})

		await preloader.preloadUrl('/@acme/-/credentials', {
			actorKey: 'actor-a',
		})
		expect(read).toHaveBeenCalledTimes(1)

		vi.advanceTimersByTime(1_000)
		const clicked = await ensurePageQuery(
			queryClient,
			credentialsQuery('actor-a', { orgSlug: 'acme' }),
			false,
		)
		expect(clicked).toEqual({ items: ['secret-1'] })
		expect(read).toHaveBeenCalledTimes(1)
	} finally {
		injector.destroy()
		queryClient.clear()
	}
})
