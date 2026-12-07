import '@angular/compiler'
import { UrlSegment } from '@angular/router'
import { expect, test } from 'vitest'
import {
	matchPublicPackageUrl,
	matchPublicProfileUrl,
	publicRoutes,
} from '../../routes/public.routes.ts'

test('publicRoutes uses lazy loadComponent on every route and child route', () => {
	const stack = [...publicRoutes]
	let count = 0
	while (stack.length > 0) {
		const route = stack.pop()!
		count += 1
		expect(route.component).toBeUndefined()
		expect(typeof route.loadComponent).toBe('function')
		if (route.children) {
			stack.push(...route.children)
		}
	}
	expect(count).toBeGreaterThanOrEqual(45)
})

test('publicRoutes registers all required public, marketing, docs, blog, community, legal, error, and dev UI paths', () => {
	const paths = new Set<string>()
	const collect = (routes: typeof publicRoutes) => {
		for (const route of routes) {
			if (typeof route.path === 'string') {
				paths.add(route.path)
			}
			if (route.children) collect(route.children)
		}
	}
	collect(publicRoutes)

	for (const required of [
		'',
		'pricing',
		'docs',
		'docs/connect',
		'docs/:slug',
		'blog',
		'blog/technical',
		'blog/category/:category',
		'blog/series/:series',
		'blog/:slug',
		'community',
		'community/:listingId',
		'features',
		'features/files',
		'features/memory',
		'features/packages',
		'features/triggers',
		'features/credentials',
		'features/apps',
		'features/skills',
		'features/agent-profiles',
		'features/context',
		'features/email',
		'about',
		'believe',
		'brand-guide',
		'case-studies',
		'compare/composio-alternatives',
		'compare/n8n-alternatives',
		'contact',
		'discord',
		'download',
		'faq',
		'for/business',
		'newsletter',
		'newsletter/confirm',
		'use-cases',
		'privacy',
		'terms',
		'404',
		'500',
		'dev/ui',
	]) {
		expect(paths.has(required), `missing route path: "${required}"`).toBe(true)
	}
})

test('matchPublicProfileUrl matches /@:username and rejects non-profile paths', () => {
	const matched = matchPublicProfileUrl([new UrlSegment('@alice', {})])
	expect(matched?.posParams?.['username']?.path).toBe('alice')

	expect(matchPublicProfileUrl([new UrlSegment('alice', {})])).toBeNull()
	expect(matchPublicProfileUrl([new UrlSegment('@', {})])).toBeNull()
	expect(
		matchPublicProfileUrl([
			new UrlSegment('@alice', {}),
			new UrlSegment('weather', {}),
		]),
	).toBeNull()
})

test('matchPublicPackageUrl matches /@:username/:kodyId and excludes /@:orgSlug/-', () => {
	const matched = matchPublicPackageUrl([
		new UrlSegment('@alice', {}),
		new UrlSegment('weather', {}),
	])
	expect(matched?.posParams?.['username']?.path).toBe('alice')
	expect(matched?.posParams?.['kodyId']?.path).toBe('weather')

	// Must NOT intercept org workspace prefix `/@:orgSlug/-`
	expect(
		matchPublicPackageUrl([
			new UrlSegment('@acme', {}),
			new UrlSegment('-', {}),
		]),
	).toBeNull()
	expect(matchPublicPackageUrl([new UrlSegment('@alice', {})])).toBeNull()
})
