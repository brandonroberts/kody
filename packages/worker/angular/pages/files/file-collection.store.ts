import { Injectable } from '@angular/core'
import {
	createCollection,
	eq,
	injectLiveQuery,
	localOnlyCollectionOptions,
} from '@tanstack/angular-db'
import {
	isWorkspaceContainer,
	workspaceDirectoryMediaType,
	workspacePageMediaType,
} from '#universal/workspace-page.ts'
import type { FileListItem, FileStorageUsage } from './files-rpc.ts'

export type FileBrowserViewMode = 'columns' | 'icons' | 'list' | 'gallery'
export type FileBrowserSortField = 'name' | 'updatedAt' | 'size' | 'type'
export type FileBrowserSortDirection = 'asc' | 'desc'

export type WorkspaceFileRecord = FileListItem & {
	isTrashed: boolean
	parentKey: string
	byteSize: number
}

export type FileBrowserPreferencesRecord = {
	id: 'default'
	viewMode: FileBrowserViewMode
	sortField: FileBrowserSortField
	sortDirection: FileBrowserSortDirection
	showTrash: boolean
	searchQuery: string
	thumbnailSize: number
}

export type FileTreeNode = {
	file: WorkspaceFileRecord
	children: Array<FileTreeNode>
	depth: number
}

export type StorageUsageSummary = {
	usedBytes: number
	includedBytes: number
	external: boolean
	percentUsed: number
	nearLimit: boolean
	atLimit: boolean
	label: string
}

export const ROOT_PARENT_KEY = '__root__'

export const DEFAULT_FILE_BROWSER_PREFERENCES: FileBrowserPreferencesRecord = {
	id: 'default',
	viewMode: 'columns',
	sortField: 'name',
	sortDirection: 'asc',
	showTrash: false,
	searchQuery: '',
	thumbnailSize: 160,
}

// ---------- Pure Collection, Tree, Sort & Quota Helpers (Node-testable) ----------

export function toWorkspaceFileRecord(
	item: FileListItem,
	isTrashed = Boolean(item.trashedAt),
): WorkspaceFileRecord {
	const latestRevision = item.revisions[0]
	const byteSize = item.headBytes ?? latestRevision?.bytes ?? 0
	return {
		...item,
		isTrashed,
		parentKey: item.parentId ?? ROOT_PARENT_KEY,
		byteSize,
	}
}

export function formatFileSize(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
	if (bytes < 1024) return `${Math.round(bytes)} B`
	if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
	if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`
	return `${(bytes / 1024 ** 3).toFixed(2)} GB`
}

export function computeStorageUsageSummary(
	storage: FileStorageUsage | null | undefined,
): StorageUsageSummary {
	if (!storage) {
		return {
			usedBytes: 0,
			includedBytes: 0,
			external: false,
			percentUsed: 0,
			nearLimit: false,
			atLimit: false,
			label: 'Storage usage unavailable',
		}
	}
	if (storage.external) {
		const used = storage.usedBytes ?? 0
		return {
			usedBytes: used,
			includedBytes: storage.includedBytes,
			external: true,
			percentUsed: 0,
			nearLimit: false,
			atLimit: false,
			label:
				storage.usedBytes !== null
					? `External bucket · ${formatFileSize(used)} stored`
					: 'External bucket connected',
		}
	}
	const used = storage.usedBytes ?? 0
	const included = Math.max(1, storage.includedBytes)
	const percentUsed = Math.min(100, Math.round((used / included) * 100))
	return {
		usedBytes: used,
		includedBytes: storage.includedBytes,
		external: false,
		percentUsed,
		nearLimit: percentUsed >= 85 && percentUsed < 100,
		atLimit: used >= storage.includedBytes && storage.includedBytes > 0,
		label: `${formatFileSize(used)} of ${formatFileSize(storage.includedBytes)} included`,
	}
}

export function isFolderItem(file: Pick<FileListItem, 'mediaType'>): boolean {
	return file.mediaType === workspaceDirectoryMediaType
}

export function isWorkspacePageItem(
	file: Pick<FileListItem, 'mediaType'>,
): boolean {
	return file.mediaType === workspacePageMediaType
}

export function isContainerItem(
	file: Pick<FileListItem, 'mediaType'>,
): boolean {
	return isWorkspaceContainer(file.mediaType)
}

/** Build a sorted hierarchical tree of active workspace files/folders. */
export function buildFileTree(
	files: ReadonlyArray<WorkspaceFileRecord>,
): Array<FileTreeNode> {
	const activeFiles = files.filter((file) => !file.isTrashed)
	const byId = new Map<string, WorkspaceFileRecord>()
	for (const file of activeFiles) byId.set(file.id, file)

	const childrenByParent = new Map<string, Array<WorkspaceFileRecord>>()
	for (const file of activeFiles) {
		const parentKey =
			file.parentId && byId.has(file.parentId) ? file.parentId : ROOT_PARENT_KEY
		const list = childrenByParent.get(parentKey)
		if (list) list.push(file)
		else childrenByParent.set(parentKey, [file])
	}

	const compareNodes = (a: WorkspaceFileRecord, b: WorkspaceFileRecord) => {
		const aFolder = isFolderItem(a) ? 0 : 1
		const bFolder = isFolderItem(b) ? 0 : 1
		if (aFolder !== bFolder) return aFolder - bFolder
		return a.name.localeCompare(b.name, undefined, {
			sensitivity: 'base',
			numeric: true,
		})
	}

	const visited = new Set<string>()
	const buildBranch = (
		parentKey: string,
		depth: number,
	): Array<FileTreeNode> => {
		const items = (childrenByParent.get(parentKey) ?? [])
			.slice()
			.sort(compareNodes)
		const nodes: Array<FileTreeNode> = []
		for (const item of items) {
			if (visited.has(item.id)) continue
			visited.add(item.id)
			nodes.push({
				file: item,
				depth,
				children: isContainerItem(item) ? buildBranch(item.id, depth + 1) : [],
			})
		}
		return nodes
	}

	return buildBranch(ROOT_PARENT_KEY, 0)
}

/** Resolve breadcrumb path from root to `activeParentId`. */
export function getFileBreadcrumbs(
	files: ReadonlyArray<WorkspaceFileRecord>,
	activeParentId: string | null,
): Array<WorkspaceFileRecord> {
	if (!activeParentId) return []
	const byId = new Map<string, WorkspaceFileRecord>()
	for (const file of files) byId.set(file.id, file)

	const trail: Array<WorkspaceFileRecord> = []
	const seen = new Set<string>()
	let cursor: string | undefined = activeParentId
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor)
		const current = byId.get(cursor)
		if (!current) break
		trail.unshift(current)
		cursor = current.parentId
	}
	return trail
}

/** Check whether `candidateParentId` is `movingFileId` or a descendant of it. */
export function isDescendantFolder(
	files: ReadonlyArray<Pick<WorkspaceFileRecord, 'id' | 'parentId'>>,
	candidateParentId: string | null,
	movingFileId: string,
): boolean {
	if (!candidateParentId) return false
	if (candidateParentId === movingFileId) return true
	const byId = new Map<string, Pick<WorkspaceFileRecord, 'id' | 'parentId'>>()
	for (const file of files) byId.set(file.id, file)

	const seen = new Set<string>()
	let cursor: string | undefined = candidateParentId
	while (cursor && !seen.has(cursor)) {
		seen.add(cursor)
		if (cursor === movingFileId) return true
		cursor = byId.get(cursor)?.parentId
	}
	return false
}

export function filterAndSortFiles(
	files: ReadonlyArray<WorkspaceFileRecord>,
	options: {
		parentId: string | null
		showTrash: boolean
		searchQuery: string
		sortField: FileBrowserSortField
		sortDirection: FileBrowserSortDirection
	},
): Array<WorkspaceFileRecord> {
	const query = options.searchQuery.trim().toLowerCase()
	const filtered = files.filter((file) => {
		if (options.showTrash) {
			if (!file.isTrashed) return false
		} else {
			if (file.isTrashed) return false
			if (!query) {
				const expectedParent = options.parentId ?? ROOT_PARENT_KEY
				if (file.parentKey !== expectedParent) return false
			}
		}
		if (query) {
			return (
				file.name.toLowerCase().includes(query) ||
				file.mediaType.toLowerCase().includes(query)
			)
		}
		return true
	})

	const direction = options.sortDirection === 'asc' ? 1 : -1
	return filtered.slice().sort((a, b) => {
		// Folders stay ahead of files in ascending order for natural browsing.
		const aFolder = isFolderItem(a) ? 0 : 1
		const bFolder = isFolderItem(b) ? 0 : 1
		if (aFolder !== bFolder) return aFolder - bFolder

		let comparison = 0
		switch (options.sortField) {
			case 'name':
				comparison = a.name.localeCompare(b.name, undefined, {
					sensitivity: 'base',
					numeric: true,
				})
				break
			case 'updatedAt':
				comparison = Date.parse(a.updatedAt) - Date.parse(b.updatedAt)
				break
			case 'size':
				comparison = a.byteSize - b.byteSize
				break
			case 'type':
				comparison = a.mediaType.localeCompare(b.mediaType)
				break
		}
		if (comparison !== 0) return comparison * direction
		return a.name.localeCompare(b.name, undefined, {
			sensitivity: 'base',
			numeric: true,
		})
	})
}

/**
 * Create a standalone TanStack DB file + preferences collection pair.
 * Exported as a factory so unit tests can exercise collection mutations directly.
 */
export function createWorkspaceFileCollections(scopeId = 'workspace-files') {
	const filesCollection = createCollection(
		localOnlyCollectionOptions<WorkspaceFileRecord, string>({
			id: `${scopeId}:files`,
			getKey: (item) => item.id,
			initialData: [],
		}),
	)

	const preferencesCollection = createCollection(
		localOnlyCollectionOptions<FileBrowserPreferencesRecord, 'default'>({
			id: `${scopeId}:preferences`,
			getKey: (item) => item.id,
			initialData: [{ ...DEFAULT_FILE_BROWSER_PREFERENCES }],
		}),
	)

	function syncFiles(
		activeFiles: ReadonlyArray<FileListItem>,
		trashedFiles: ReadonlyArray<FileListItem>,
	): void {
		const nextRecords = new Map<string, WorkspaceFileRecord>()
		for (const file of activeFiles) {
			nextRecords.set(file.id, toWorkspaceFileRecord(file, false))
		}
		for (const file of trashedFiles) {
			nextRecords.set(file.id, toWorkspaceFileRecord(file, true))
		}

		for (const existing of filesCollection.toArray) {
			if (!nextRecords.has(existing.id)) {
				filesCollection.delete(existing.id)
			}
		}

		for (const [id, record] of nextRecords) {
			if (filesCollection.has(id)) {
				filesCollection.update(id, (draft) => {
					Object.assign(draft, record)
				})
			} else {
				filesCollection.insert(record)
			}
		}
	}

	function upsertFile(record: WorkspaceFileRecord): void {
		if (filesCollection.has(record.id)) {
			filesCollection.update(record.id, (draft) => {
				Object.assign(draft, record)
			})
		} else {
			filesCollection.insert(record)
		}
	}

	function removeFile(fileId: string): void {
		if (filesCollection.has(fileId)) {
			filesCollection.delete(fileId)
		}
	}

	function updatePreferences(
		patch: Partial<Omit<FileBrowserPreferencesRecord, 'id'>>,
	): void {
		if (!preferencesCollection.has('default')) {
			preferencesCollection.insert({
				...DEFAULT_FILE_BROWSER_PREFERENCES,
				...patch,
			})
			return
		}
		preferencesCollection.update('default', (draft) => {
			Object.assign(draft, patch)
		})
	}

	return {
		filesCollection,
		preferencesCollection,
		syncFiles,
		upsertFile,
		removeFile,
		updatePreferences,
	}
}

/**
 * Angular service backed by `@tanstack/angular-db` collections + `injectLiveQuery`.
 * Provided at the `FilesPageComponent` level so each mounted workspace files
 * screen owns its reactive file collection and browser preferences.
 */
@Injectable()
export class WorkspaceFilesCollectionStore {
	private readonly collections = createWorkspaceFileCollections(
		`files-${crypto.randomUUID()}`,
	)

	readonly filesCollection = this.collections.filesCollection
	readonly preferencesCollection = this.collections.preferencesCollection

	readonly allFilesQuery = injectLiveQuery((q) =>
		q.from({ file: this.filesCollection }),
	)

	readonly activeFilesQuery = injectLiveQuery((q) =>
		q
			.from({ file: this.filesCollection })
			.where(({ file }) => eq(file.isTrashed, false)),
	)

	readonly trashedFilesQuery = injectLiveQuery((q) =>
		q
			.from({ file: this.filesCollection })
			.where(({ file }) => eq(file.isTrashed, true)),
	)

	readonly preferencesQuery = injectLiveQuery((q) =>
		q
			.from({ pref: this.preferencesCollection })
			.where(({ pref }) => eq(pref.id, 'default'))
			.findOne(),
	)

	syncFiles(
		activeFiles: ReadonlyArray<FileListItem>,
		trashedFiles: ReadonlyArray<FileListItem>,
	): void {
		this.collections.syncFiles(activeFiles, trashedFiles)
	}

	upsertFile(record: WorkspaceFileRecord): void {
		this.collections.upsertFile(record)
	}

	removeFile(fileId: string): void {
		this.collections.removeFile(fileId)
	}

	updatePreferences(
		patch: Partial<Omit<FileBrowserPreferencesRecord, 'id'>>,
	): void {
		this.collections.updatePreferences(patch)
	}
}
