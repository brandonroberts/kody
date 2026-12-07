import '@angular/compiler'
import { UrlSegment, UrlSegmentGroup } from '@angular/router'
import { expect, test } from 'vitest'
import { filesRoutes, matchOrgFilesRoute } from '../../routes/files.routes.ts'

function toSegments(path: string): Array<UrlSegment> {
	return path
		.split('/')
		.filter(Boolean)
		.map((part) => new UrlSegment(part, {}))
}

function runMatch(path: string) {
	const segments = toSegments(path)
	const group = new UrlSegmentGroup(segments, {})
	return matchOrgFilesRoute(segments, group, filesRoutes[0]!)
}

test('matchOrgFilesRoute matches /@acme/-/files and extracts orgSlug', () => {
	const match = runMatch('/@acme/-/files')
	expect(match).not.toBeNull()
	expect(match?.consumed).toHaveLength(3)
	expect(match?.posParams?.['orgSlug']?.path).toBe('acme')
	expect(match?.posParams?.['fileId']).toBeUndefined()
})

test('matchOrgFilesRoute matches /@acme/-/files/f_123 and extracts orgSlug + fileId', () => {
	const match = runMatch('/@acme/-/files/f_123')
	expect(match).not.toBeNull()
	expect(match?.consumed).toHaveLength(4)
	expect(match?.posParams?.['orgSlug']?.path).toBe('acme')
	expect(match?.posParams?.['fileId']?.path).toBe('f_123')
})

test('matchOrgFilesRoute matches UUID file IDs and hyphenated org slugs', () => {
	const uuid = '550e8400-e29b-41d4-a716-446655440000'
	const match = runMatch(`/@my_org-1/-/files/${uuid}`)
	expect(match).not.toBeNull()
	expect(match?.posParams?.['orgSlug']?.path).toBe('my_org-1')
	expect(match?.posParams?.['fileId']?.path).toBe(uuid)
})

test('matchOrgFilesRoute rejects paths missing @ prefix, empty slug, wrong section, or extra segments', () => {
	expect(runMatch('/acme/-/files')).toBeNull()
	expect(runMatch('/@/-/files')).toBeNull()
	expect(runMatch('/@acme/files')).toBeNull()
	expect(runMatch('/@acme/-/jobs')).toBeNull()
	expect(runMatch('/@acme/-/files/f_123/extra')).toBeNull()
	expect(runMatch('/@bad!slug/-/files')).toBeNull()
	expect(runMatch('/files/invites/tok_123')).toBeNull()
})

test('filesRoutes registers lazy-loaded org files, invites, and shared-files routes', () => {
	expect(filesRoutes).toHaveLength(3)

	const orgRoute = filesRoutes[0]!
	expect(orgRoute.matcher).toBe(matchOrgFilesRoute)
	expect(orgRoute.canActivate?.length).toBe(1)
	expect(orgRoute.data).toMatchObject({
		sessionVerification: 'page-data',
		orgScope: { section: 'files' },
	})
	expect(typeof orgRoute.loadComponent).toBe('function')

	const inviteRoute = filesRoutes[1]!
	expect(inviteRoute.path).toBe('files/invites/:token')
	expect(typeof inviteRoute.loadComponent).toBe('function')

	const sharedRoute = filesRoutes[2]!
	expect(sharedRoute.path).toBe('shared-files/:orgSlug/:rootId/:token')
	expect(typeof sharedRoute.loadComponent).toBe('function')
})
