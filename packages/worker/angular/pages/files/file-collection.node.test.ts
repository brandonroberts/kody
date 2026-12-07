import { expect, test } from 'vitest'
import {
	workspaceDirectoryMediaType,
	workspacePageMediaType,
} from '#universal/workspace-page.ts'
import {
	buildFileTree,
	computeStorageUsageSummary,
	createWorkspaceFileCollections,
	filterAndSortFiles,
	formatFileSize,
	getFileBreadcrumbs,
	isDescendantFolder,
	toWorkspaceFileRecord,
} from './file-collection.store.ts'
import type { FileListItem } from './files-rpc.ts'

function makeFileItem(
	overrides: Partial<FileListItem> & { id: string; name: string },
): FileListItem {
	return {
		mediaType: 'text/markdown',
		revisionId: '550e8400-e29b-41d4-a716-446655440099',
		createdAt: '2026-01-01T00:00:00.000Z',
		updatedAt: '2026-01-02T00:00:00.000Z',
		revisions: [
			{
				id: '550e8400-e29b-41d4-a716-446655440099',
				bytes: 128,
				sha256: 'abc',
				createdAt: '2026-01-02T00:00:00.000Z',
				author: 'alice',
			},
		],
		access: {
			comment: true,
			write: true,
			delete: true,
			manage_access: true,
		},
		...overrides,
	}
}

const folderA = makeFileItem({
	id: '550e8400-e29b-41d4-a716-446655440001',
	name: 'Docs',
	mediaType: workspaceDirectoryMediaType,
	updatedAt: '2026-01-05T00:00:00.000Z',
})
const folderB = makeFileItem({
	id: '550e8400-e29b-41d4-a716-446655440002',
	name: 'Specs',
	mediaType: workspaceDirectoryMediaType,
	parentId: folderA.id,
	updatedAt: '2026-01-06T00:00:00.000Z',
})
const pageInSpecs = makeFileItem({
	id: '550e8400-e29b-41d4-a716-446655440003',
	name: 'Architecture',
	mediaType: workspacePageMediaType,
	parentId: folderB.id,
	headBytes: 2048,
	updatedAt: '2026-01-10T00:00:00.000Z',
})
const rootReadme = makeFileItem({
	id: '550e8400-e29b-41d4-a716-446655440004',
	name: 'README.md',
	mediaType: 'text/markdown',
	headBytes: 512,
	updatedAt: '2026-01-03T00:00:00.000Z',
})
const trashedFile = makeFileItem({
	id: '550e8400-e29b-41d4-a716-446655440005',
	name: 'old.txt',
	mediaType: 'text/plain',
	trashedAt: '2026-01-04T00:00:00.000Z',
})

test('TanStack DB collections sync active/trashed records and update browser preferences', () => {
	const store = createWorkspaceFileCollections('test-sync')
	store.syncFiles([folderA, folderB, pageInSpecs, rootReadme], [trashedFile])

	expect(store.filesCollection.toArray).toHaveLength(5)
	expect(store.filesCollection.get(trashedFile.id)?.isTrashed).toBe(true)
	expect(store.filesCollection.get(pageInSpecs.id)?.byteSize).toBe(2048)

	store.updatePreferences({
		viewMode: 'gallery',
		sortField: 'updatedAt',
		sortDirection: 'desc',
		showTrash: true,
	})
	const prefs = store.preferencesCollection.get('default')
	expect(prefs?.viewMode).toBe('gallery')
	expect(prefs?.sortField).toBe('updatedAt')
	expect(prefs?.sortDirection).toBe('desc')
	expect(prefs?.showTrash).toBe(true)

	store.removeFile(rootReadme.id)
	expect(store.filesCollection.has(rootReadme.id)).toBe(false)
})

test('file tree builds nested branches, breadcrumbs, and prevents descendant move cycles', () => {
	const records = [folderA, folderB, pageInSpecs, rootReadme].map((item) =>
		toWorkspaceFileRecord(item, false),
	)

	const tree = buildFileTree(records)
	expect(tree.map((n) => n.file.name)).toEqual(['Docs', 'README.md'])
	expect(tree[0]?.children.map((n) => n.file.name)).toEqual(['Specs'])
	expect(tree[0]?.children[0]?.children.map((n) => n.file.name)).toEqual([
		'Architecture',
	])

	const crumbs = getFileBreadcrumbs(records, folderB.id)
	expect(crumbs.map((c) => c.name)).toEqual(['Docs', 'Specs'])

	expect(isDescendantFolder(records, folderA.id, folderA.id)).toBe(true)
	expect(isDescendantFolder(records, folderB.id, folderA.id)).toBe(true)
	expect(isDescendantFolder(records, pageInSpecs.id, folderA.id)).toBe(true)
	expect(isDescendantFolder(records, folderA.id, folderB.id)).toBe(false)
	expect(isDescendantFolder(records, null, folderA.id)).toBe(false)
})

test('filterAndSortFiles filters by folder, search query, trash toggle, and sorts folders-first', () => {
	const records = [
		toWorkspaceFileRecord(folderA, false),
		toWorkspaceFileRecord(folderB, false),
		toWorkspaceFileRecord(pageInSpecs, false),
		toWorkspaceFileRecord(rootReadme, false),
		toWorkspaceFileRecord(trashedFile, true),
	]

	const rootItems = filterAndSortFiles(records, {
		parentId: null,
		showTrash: false,
		searchQuery: '',
		sortField: 'name',
		sortDirection: 'asc',
	})
	expect(rootItems.map((item) => item.name)).toEqual(['Docs', 'README.md'])

	const searchItems = filterAndSortFiles(records, {
		parentId: null,
		showTrash: false,
		searchQuery: 'arch',
		sortField: 'name',
		sortDirection: 'asc',
	})
	expect(searchItems.map((item) => item.name)).toEqual(['Architecture'])

	const trashItems = filterAndSortFiles(records, {
		parentId: null,
		showTrash: true,
		searchQuery: '',
		sortField: 'name',
		sortDirection: 'asc',
	})
	expect(trashItems.map((item) => item.name)).toEqual(['old.txt'])
})

test('formatFileSize and computeStorageUsageSummary compute quota percentages and labels', () => {
	expect(formatFileSize(0)).toBe('0 B')
	expect(formatFileSize(512)).toBe('512 B')
	expect(formatFileSize(2048)).toBe('2.0 KB')
	expect(formatFileSize(5 * 1024 * 1024)).toBe('5.0 MB')

	const nearQuota = computeStorageUsageSummary({
		includedBytes: 1000,
		usedBytes: 900,
		external: false,
	})
	expect(nearQuota.percentUsed).toBe(90)
	expect(nearQuota.nearLimit).toBe(true)
	expect(nearQuota.atLimit).toBe(false)

	const external = computeStorageUsageSummary({
		includedBytes: 1000,
		usedBytes: 4096,
		external: true,
	})
	expect(external.external).toBe(true)
	expect(external.label).toContain('External bucket')
})
