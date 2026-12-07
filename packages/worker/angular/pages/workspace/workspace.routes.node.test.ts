import '@angular/compiler'
import { UrlSegment } from '@angular/router'
import { expect, test } from 'vitest'
import {
	orgPackageDetailMatcher,
	orgWorkspacePrefixMatcher,
	workspaceRoutes,
} from '../../routes/workspace.routes.ts'

function segments(path: string): Array<UrlSegment> {
	return path
		.split('/')
		.filter(Boolean)
		.map((part) => new UrlSegment(part, {}))
}

test('orgWorkspacePrefixMatcher matches /@org/-/* and extracts orgSlug without @', () => {
	const matched = orgWorkspacePrefixMatcher(
		segments('/@acme/-/overview'),
		null as never,
		null as never,
	)
	expect(matched).not.toBeNull()
	expect(matched?.consumed.map((s) => s.path)).toEqual(['@acme', '-'])
	expect(matched?.posParams?.['orgSlug']?.path).toBe('acme')
})

test('orgWorkspacePrefixMatcher does not swallow public /@username profiles or invalid slugs', () => {
	expect(
		orgWorkspacePrefixMatcher(
			segments('/@alice'),
			null as never,
			null as never,
		),
	).toBeNull()
	expect(
		orgWorkspacePrefixMatcher(
			segments('/@alice/my-pkg'),
			null as never,
			null as never,
		),
	).toBeNull()
	expect(
		orgWorkspacePrefixMatcher(
			segments('/@bad.slug/-/overview'),
			null as never,
			null as never,
		),
	).toBeNull()
})

test('orgPackageDetailMatcher matches package detail tabs and nested file paths', () => {
	const filesMatch = orgPackageDetailMatcher(
		segments('/@acme/my-pkg/files/src/index.ts'),
		null as never,
		null as never,
	)
	expect(filesMatch).not.toBeNull()
	expect(filesMatch?.posParams?.['orgSlug']?.path).toBe('acme')
	expect(filesMatch?.posParams?.['packageName']?.path).toBe('my-pkg')
	expect(filesMatch?.posParams?.['tab']?.path).toBe('files')
	expect(filesMatch?.posParams?.['filePath']?.path).toBe('src/index.ts')

	expect(
		orgPackageDetailMatcher(
			segments('/@acme/-/settings'),
			null as never,
			null as never,
		),
	).toBeNull()
	expect(
		orgPackageDetailMatcher(
			segments('/@acme/my-pkg/unknown-tab'),
			null as never,
			null as never,
		),
	).toBeNull()
})

test('workspaceRoutes lazy-loads every component and disables preload on billing/success', () => {
	const layoutRoute = workspaceRoutes[0]!
	expect(typeof layoutRoute.loadComponent).toBe('function')
	expect(layoutRoute.component).toBeUndefined()

	const children = layoutRoute.children ?? []
	for (const child of children) {
		if (!child.redirectTo) {
			expect(typeof child.loadComponent).toBe('function')
			expect(child.component).toBeUndefined()
		}
	}

	const billingSuccess = children.find((r) => r.path === 'billing/success')
	expect(billingSuccess?.data?.['preload']).toBe(false)
})
