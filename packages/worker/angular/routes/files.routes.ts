import {
	UrlSegment,
	type Routes,
	type UrlMatchResult,
	type UrlMatcher,
} from '@angular/router'
import { kodyRouteAccessGuard } from '#angular/core/index.ts'

const ORG_SLUG_PATTERN = /^[a-zA-Z0-9_-]+$/
const FILE_ID_SEGMENT_PATTERN = /^[a-zA-Z0-9_-]+$/

/**
 * Custom Angular `UrlMatcher` for `/@:orgSlug/-/files` and
 * `/@:orgSlug/-/files/:fileId`.
 *
 * Angular Router cannot match a literal `@` prefix glued to a route param
 * (`@:orgSlug`) in a single path segment. This matcher validates the leading
 * `@`, checks the `orgSlug` format, matches `/-/files` (with optional
 * `/:fileId`), and exposes `orgSlug` and optional `fileId` via `posParams`.
 */
export const matchOrgFilesRoute: UrlMatcher = (
	segments: Array<UrlSegment>,
): UrlMatchResult | null => {
	if (segments.length !== 3 && segments.length !== 4) return null

	const orgSegment = segments[0]
	const dashSegment = segments[1]
	const filesSegment = segments[2]
	if (!orgSegment || !dashSegment || !filesSegment) return null

	if (!orgSegment.path.startsWith('@') || orgSegment.path.length <= 1) {
		return null
	}
	const orgSlug = orgSegment.path.slice(1)
	if (!ORG_SLUG_PATTERN.test(orgSlug)) return null

	if (dashSegment.path !== '-' || filesSegment.path !== 'files') {
		return null
	}

	const posParams: Record<string, UrlSegment> = {
		orgSlug: new UrlSegment(orgSlug, orgSegment.parameters),
	}

	if (segments.length === 4) {
		const fileSegment = segments[3]
		if (!fileSegment || !FILE_ID_SEGMENT_PATTERN.test(fileSegment.path)) {
			return null
		}
		posParams['fileId'] = new UrlSegment(
			fileSegment.path,
			fileSegment.parameters,
		)
	}

	return {
		consumed: segments,
		posParams,
	}
}

/**
 * Lazy-loaded routes for Collaborative Workspace Files, file invitation
 * acceptance, and public shared file views.
 *
 * Every route uses `loadComponent` so Tiptap, Yjs, lib0, and rich file viewers
 * stay strictly inside lazy route chunks and never enter the shared entry chunk.
 */
export const filesRoutes: Routes = [
	{
		matcher: matchOrgFilesRoute,
		canActivate: [kodyRouteAccessGuard],
		data: {
			routeId: '/@:orgSlug/-/files',
			sessionVerification: 'page-data',
			orgScope: { section: 'files' },
		},
		loadComponent: () =>
			import('../pages/files/files-page.component.ts').then(
				(m) => m.FilesPageComponent,
			),
	},
	{
		path: 'files/invites/:token',
		data: {
			routeId: '/files/invites/:token',
			sessionVerification: 'page-data',
		},
		loadComponent: () =>
			import('../pages/files/file-invite-accept-page.component.ts').then(
				(m) => m.FileInviteAcceptPageComponent,
			),
	},
	{
		path: 'shared-files/:orgSlug/:rootId/:token',
		data: {
			routeId: '/shared-files/:orgSlug/:rootId/:token',
			sessionVerification: 'page-data',
			shell: { mode: 'standalone', gutters: 'page' },
		},
		loadComponent: () =>
			import('../pages/files/shared-files-page.component.ts').then(
				(m) => m.SharedFilesPageComponent,
			),
	},
]
