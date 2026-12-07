import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
	signal,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyMenuComponent,
	KodyMenuItemComponent,
	KodySelectComponent,
	KodySwitchComponent,
	KodyToolbarComponent,
	type IconName,
} from '#angular/components/index.ts'
import { fileAssetUrl } from '#universal/file-assets.ts'
import {
	buildFileTree,
	computeStorageUsageSummary,
	filterAndSortFiles,
	formatFileSize,
	getFileBreadcrumbs,
	isFolderItem,
	isWorkspacePageItem,
	type FileBrowserPreferencesRecord,
	type FileBrowserSortDirection,
	type FileBrowserSortField,
	type FileBrowserViewMode,
	type FileTreeNode,
	type WorkspaceFileRecord,
} from './file-collection.store.ts'
import type { FileActionDialogRequest } from './file-action-dialog.component.ts'
import type { FileStorageUsage } from './files-rpc.ts'
import { resolveFileViewerDescriptor } from './viewers/viewer-routing.ts'

type FlattenedTreeRow = {
	node: FileTreeNode
	hasChildren: boolean
	expanded: boolean
}

function flattenTree(
	nodes: ReadonlyArray<FileTreeNode>,
	expandedIds: ReadonlySet<string>,
): Array<FlattenedTreeRow> {
	const rows: Array<FlattenedTreeRow> = []
	const walk = (branch: ReadonlyArray<FileTreeNode>) => {
		for (const node of branch) {
			const hasChildren = node.children.length > 0
			const expanded = hasChildren && expandedIds.has(node.file.id)
			rows.push({ node, hasChildren, expanded })
			if (expanded) walk(node.children)
		}
	}
	walk(nodes)
	return rows
}

@Component({
	selector: 'kody-workspace-file-browser',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyMenuComponent,
		KodyMenuItemComponent,
		KodySelectComponent,
		KodySwitchComponent,
		KodyToolbarComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			min-height: 0;
			gap: var(--spacing-sm, 0.75rem);
		}
		.browser-frame {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			gap: var(--spacing-md, 1rem);
			min-height: 0;
		}
		@media (min-width: 56rem) {
			.browser-frame {
				grid-template-columns: 15.5rem minmax(0, 1fr);
				align-items: start;
			}
		}
		.tree-panel {
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
			padding: var(--spacing-sm, 0.75rem);
			display: grid;
			gap: var(--spacing-sm, 0.75rem);
		}
		.tree-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: 0.125rem;
			max-height: 24rem;
			overflow-y: auto;
		}
		.tree-row {
			display: flex;
			align-items: center;
			gap: 0.25rem;
		}
		.tree-btn {
			all: unset;
			display: flex;
			align-items: center;
			gap: 0.4rem;
			flex: 1;
			min-width: 0;
			padding: 0.3rem 0.5rem;
			border-radius: 0.45rem;
			cursor: pointer;
			font-size: 0.84rem;
			color: var(--color-text);
		}
		.tree-btn:hover {
			background: var(--color-primary-softest);
		}
		.tree-btn[data-active='true'] {
			background: var(--color-primary-soft);
			font-weight: 600;
		}
		.tree-label {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
		.tree-chevron {
			all: unset;
			width: 1.15rem;
			height: 1.15rem;
			display: inline-grid;
			place-items: center;
			cursor: pointer;
			color: var(--color-text-muted);
			font-size: 0.75rem;
		}
		.storage-box {
			border-top: 1px solid var(--color-border-subtle);
			padding-top: var(--spacing-sm, 0.75rem);
			display: grid;
			gap: 0.375rem;
		}
		.storage-bar {
			height: 0.45rem;
			border-radius: 999px;
			background: var(--color-border-subtle);
			overflow: hidden;
		}
		.storage-fill {
			height: 100%;
			background: var(--color-primary);
			transition: width 180ms ease;
		}
		.storage-fill--warn {
			background: #d97706;
		}
		.storage-fill--danger {
			background: var(--color-danger, #dc2626);
		}
		.storage-caption {
			font-size: 0.75rem;
			color: var(--color-text-muted);
		}
		.main-browser {
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
			padding: var(--spacing-md, 1rem);
			display: grid;
			gap: var(--spacing-sm, 0.75rem);
			transition: border-color 140ms ease;
		}
		.main-browser--drag {
			border-color: var(--color-primary);
			background: var(--color-primary-softest);
		}
		.breadcrumbs {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 0.25rem;
			font-size: 0.84rem;
		}
		.item-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: 0.25rem;
		}
		.item-row {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto auto auto;
			align-items: center;
			gap: var(--spacing-sm, 0.75rem);
			padding: 0.45rem 0.65rem;
			border: 1px solid transparent;
			border-radius: 0.5rem;
		}
		.item-row:hover {
			background: var(--color-primary-softest);
		}
		.item-row[data-selected='true'] {
			border-color: var(--color-primary);
			background: var(--color-primary-soft);
		}
		.item-open-btn {
			all: unset;
			display: flex;
			align-items: center;
			gap: 0.5rem;
			min-width: 0;
			cursor: pointer;
			font-size: 0.875rem;
		}
		.item-name {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
			font-weight: 500;
		}
		.item-meta {
			font-size: 0.75rem;
			color: var(--color-text-muted);
			white-space: nowrap;
		}
		.item-grid {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
			gap: var(--spacing-sm, 0.75rem);
		}
		.item-card {
			border: 1px solid var(--color-border-subtle);
			border-radius: 0.625rem;
			background: var(--color-background);
			padding: var(--spacing-sm, 0.75rem);
			display: grid;
			gap: 0.5rem;
		}
		.item-card[data-selected='true'] {
			border-color: var(--color-primary);
		}
		.item-card-thumb {
			aspect-ratio: 4 / 3;
			border-radius: 0.45rem;
			background: var(--color-surface);
			border: 1px solid var(--color-border-subtle);
			display: grid;
			place-items: center;
			overflow: hidden;
		}
		.item-card-thumb img {
			width: 100%;
			height: 100%;
			object-fit: cover;
		}
		.columns-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
			gap: var(--spacing-sm, 0.75rem);
		}
		.column-pane {
			border: 1px solid var(--color-border-subtle);
			border-radius: 0.625rem;
			background: var(--color-background);
			padding: 0.4rem;
			max-height: 24rem;
			overflow-y: auto;
		}
		.hidden-file-input {
			display: none;
		}
	`,
	template: `
		<div class="browser-frame">
			<aside class="tree-panel" aria-label="Workspace folders">
				<kody-inline justify="between" align="center" gap="xs">
					<button
						type="button"
						class="tree-btn"
						[attr.data-active]="
							activeParentId() === null && !preferences().showTrash
						"
						(click)="selectRoot()"
					>
						<kody-icon name="folder" size="15px" />
						<span class="tree-label">All Files</span>
					</button>
					<kody-badge tone="neutral">{{ activeFiles().length }}</kody-badge>
				</kody-inline>

				<ul class="tree-list" role="tree" aria-label="Folder tree">
					@for (row of flattenedTree(); track row.node.file.id) {
						<li
							class="tree-row"
							role="treeitem"
							[attr.aria-expanded]="row.hasChildren ? row.expanded : null"
							[style.padding-left.rem]="row.node.depth * 0.85"
						>
							@if (row.hasChildren) {
								<button
									type="button"
									class="tree-chevron"
									[attr.aria-label]="
										(row.expanded ? 'Collapse ' : 'Expand ') +
										row.node.file.name
									"
									(click)="toggleExpand(row.node.file.id)"
								>
									{{ row.expanded ? '▾' : '▸' }}
								</button>
							} @else {
								<span class="tree-chevron" aria-hidden="true"></span>
							}
							<button
								type="button"
								class="tree-btn"
								[attr.data-active]="
									selectedFileId() === row.node.file.id ||
									activeParentId() === row.node.file.id
								"
								(click)="onOpenItem(row.node.file)"
							>
								<kody-icon [name]="iconForFile(row.node.file)" size="14px" />
								<span class="tree-label">{{ row.node.file.name }}</span>
							</button>
						</li>
					}
				</ul>

				<div class="storage-box" aria-label="Storage quota">
					<kody-inline justify="between" align="center" gap="xs">
						<span class="storage-caption">{{ storageSummary().label }}</span>
						@if (canManageStorage()) {
							<kody-button
								size="xs"
								variant="ghost"
								(clicked)="openStorageSettings.emit()"
							>
								Manage
							</kody-button>
						}
					</kody-inline>
					@if (!storageSummary().external) {
						<div
							class="storage-bar"
							role="progressbar"
							[attr.aria-valuenow]="storageSummary().percentUsed"
							aria-valuemin="0"
							aria-valuemax="100"
						>
							<div
								class="storage-fill"
								[class.storage-fill--warn]="storageSummary().nearLimit"
								[class.storage-fill--danger]="storageSummary().atLimit"
								[style.width.%]="storageSummary().percentUsed"
							></div>
						</div>
					}
				</div>
			</aside>

			<section
				class="main-browser"
				[class.main-browser--drag]="dragActive()"
				aria-label="Workspace file browser"
				(dragover)="onDragOver($event)"
				(dragleave)="dragActive.set(false)"
				(drop)="onDrop($event)"
			>
				<kody-toolbar [count]="visibleItems().length + ' items'">
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Search files…"
							ariaLabel="Search workspace files"
							[value]="preferences().searchQuery"
							(valueChange)="updatePref({ searchQuery: $event })"
						/>
					</div>
					<div kodyToolbarControls>
						<kody-inline gap="xs" align="center">
							<kody-select
								size="sm"
								ariaLabel="Browser layout"
								[value]="preferences().viewMode"
								(valueChange)="setViewMode($event)"
							>
								<option value="columns">Columns</option>
								<option value="list">List</option>
								<option value="icons">Icons</option>
								<option value="gallery">Gallery</option>
							</kody-select>

							<kody-select
								size="sm"
								ariaLabel="Sort files by"
								[value]="preferences().sortField"
								(valueChange)="setSortField($event)"
							>
								<option value="name">Name</option>
								<option value="updatedAt">Updated</option>
								<option value="size">Size</option>
								<option value="type">Type</option>
							</kody-select>

							<kody-button
								size="xs"
								variant="secondary"
								[ariaLabel]="
									preferences().sortDirection === 'asc'
										? 'Sort descending'
										: 'Sort ascending'
								"
								(clicked)="toggleSortDirection()"
							>
								{{ preferences().sortDirection === 'asc' ? '↑' : '↓' }}
							</kody-button>

							<kody-inline gap="xs" align="center">
								<kody-switch
									[checked]="preferences().showTrash"
									ariaLabel="Show Trash"
									(checkedChange)="toggleTrash($event)"
								/>
								<span class="item-meta">Trash</span>
							</kody-inline>

							@if (canCreate()) {
								<kody-menu
									ariaLabel="Create item"
									triggerLabel="New"
									triggerVariant="primary"
									triggerSize="sm"
								>
									<kody-menu-item
										value="page"
										(selected)="
											actionRequested.emit({
												kind: 'create-page',
												parentId: activeParentId(),
											})
										"
									>
										New collaborative page
									</kody-menu-item>
									<kody-menu-item
										value="file"
										(selected)="
											actionRequested.emit({
												kind: 'create-file',
												parentId: activeParentId(),
											})
										"
									>
										New text / markdown file
									</kody-menu-item>
									<kody-menu-item
										value="folder"
										(selected)="
											actionRequested.emit({
												kind: 'create-folder',
												parentId: activeParentId(),
											})
										"
									>
										New folder
									</kody-menu-item>
								</kody-menu>

								<input
									#fileInput
									type="file"
									multiple
									class="hidden-file-input"
									(change)="onFileInputChange($event)"
								/>
								<kody-button
									size="sm"
									variant="secondary"
									[pending]="uploading()"
									pendingLabel="Uploading…"
									(clicked)="fileInput.click()"
								>
									Upload
								</kody-button>
							}
						</kody-inline>
					</div>
				</kody-toolbar>

				<nav class="breadcrumbs" aria-label="Folder breadcrumbs">
					<kody-button size="xs" variant="ghost" (clicked)="selectRoot()">
						Files
					</kody-button>
					@for (crumb of breadcrumbs(); track crumb.id) {
						<kody-icon name="chevron-right" size="12px" />
						<kody-button
							size="xs"
							variant="ghost"
							(clicked)="folderSelected.emit(crumb.id)"
						>
							{{ crumb.name }}
						</kody-button>
					}
					@if (preferences().showTrash) {
						<kody-badge tone="warning">Trash</kody-badge>
					}
				</nav>

				@if (visibleItems().length === 0) {
					<kody-alert tone="info">
						@if (preferences().showTrash) {
							Trash is empty.
						} @else if (preferences().searchQuery.trim()) {
							No files match “{{ preferences().searchQuery }}”.
						} @else {
							This folder is empty. Create a page or drag and drop files here to
							upload.
						}
					</kody-alert>
				} @else if (
					preferences().viewMode === 'icons' ||
					preferences().viewMode === 'gallery'
				) {
					<ul class="item-grid" aria-label="Workspace files grid">
						@for (item of visibleItems(); track item.id) {
							<li
								class="item-card"
								[attr.data-selected]="selectedFileId() === item.id"
							>
								<button
									type="button"
									class="item-open-btn"
									style="flex-direction: column; align-items: stretch;"
									(click)="onOpenItem(item)"
								>
									<div class="item-card-thumb">
										@if (isImageItem(item)) {
											<img
												[src]="thumbnailUrl(item)"
												[alt]="item.name"
												loading="lazy"
											/>
										} @else {
											<kody-icon [name]="iconForFile(item)" size="28px" />
										}
									</div>
									<span class="item-name">{{ item.name }}</span>
								</button>
								<kody-inline justify="between" align="center" gap="xs">
									<span class="item-meta">{{ formatSize(item.byteSize) }}</span>
									<kody-menu
										[ariaLabel]="'Actions for ' + item.name"
										triggerLabel="⋯"
										triggerVariant="ghost"
										triggerSize="xs"
									>
										@if (!item.isTrashed) {
											<kody-menu-item
												value="rename"
												(selected)="
													actionRequested.emit({ kind: 'rename', file: item })
												"
											>
												Rename
											</kody-menu-item>
											<kody-menu-item
												value="move"
												(selected)="
													actionRequested.emit({ kind: 'move', file: item })
												"
											>
												Move
											</kody-menu-item>
											<kody-menu-item
												value="duplicate"
												(selected)="
													actionRequested.emit({
														kind: 'duplicate',
														file: item,
													})
												"
											>
												Duplicate
											</kody-menu-item>
											@if (item.access.manage_access) {
												<kody-menu-item
													value="share"
													(selected)="shareRequested.emit(item)"
												>
													Share & permissions
												</kody-menu-item>
											}
											@if (item.access.delete) {
												<kody-menu-item
													value="trash"
													tone="danger"
													(selected)="
														actionRequested.emit({ kind: 'trash', file: item })
													"
												>
													Move to Trash
												</kody-menu-item>
											}
										} @else {
											<kody-menu-item
												value="restore"
												(selected)="
													actionRequested.emit({ kind: 'restore', file: item })
												"
											>
												Restore
											</kody-menu-item>
											<kody-menu-item
												value="delete"
												tone="danger"
												(selected)="
													actionRequested.emit({
														kind: 'delete-permanent',
														file: item,
													})
												"
											>
												Delete permanently
											</kody-menu-item>
										}
									</kody-menu>
								</kody-inline>
							</li>
						}
					</ul>
				} @else if (preferences().viewMode === 'columns') {
					<div class="columns-grid" aria-label="Column browser">
						@for (pane of columnPanes(); track pane.parentKey) {
							<div class="column-pane">
								<ul class="item-list">
									@for (item of pane.items; track item.id) {
										<li
											class="item-row"
											style="grid-template-columns: minmax(0, 1fr) auto;"
											[attr.data-selected]="
												selectedFileId() === item.id ||
												activeParentId() === item.id
											"
										>
											<button
												type="button"
												class="item-open-btn"
												(click)="onOpenItem(item)"
											>
												<kody-icon [name]="iconForFile(item)" size="15px" />
												<span class="item-name">{{ item.name }}</span>
											</button>
											@if (isFolder(item)) {
												<kody-icon name="chevron-right" size="13px" />
											}
										</li>
									}
								</ul>
							</div>
						}
					</div>
				} @else {
					<ul class="item-list" aria-label="Workspace files list">
						@for (item of visibleItems(); track item.id) {
							<li
								class="item-row"
								[attr.data-selected]="selectedFileId() === item.id"
							>
								<button
									type="button"
									class="item-open-btn"
									(click)="onOpenItem(item)"
								>
									<kody-icon [name]="iconForFile(item)" size="16px" />
									<span class="item-name">{{ item.name }}</span>
								</button>
								<span class="item-meta">{{ formatSize(item.byteSize) }}</span>
								<span class="item-meta">{{ formatDate(item.updatedAt) }}</span>
								<kody-menu
									[ariaLabel]="'Actions for ' + item.name"
									triggerLabel="⋯"
									triggerVariant="ghost"
									triggerSize="xs"
								>
									@if (!item.isTrashed) {
										<kody-menu-item
											value="rename"
											(selected)="
												actionRequested.emit({ kind: 'rename', file: item })
											"
										>
											Rename
										</kody-menu-item>
										<kody-menu-item
											value="move"
											(selected)="
												actionRequested.emit({ kind: 'move', file: item })
											"
										>
											Move
										</kody-menu-item>
										<kody-menu-item
											value="duplicate"
											(selected)="
												actionRequested.emit({ kind: 'duplicate', file: item })
											"
										>
											Duplicate
										</kody-menu-item>
										@if (item.access.manage_access) {
											<kody-menu-item
												value="share"
												(selected)="shareRequested.emit(item)"
											>
												Share & permissions
											</kody-menu-item>
										}
										@if (item.access.delete) {
											<kody-menu-item
												value="trash"
												tone="danger"
												(selected)="
													actionRequested.emit({ kind: 'trash', file: item })
												"
											>
												Move to Trash
											</kody-menu-item>
										}
									} @else {
										<kody-menu-item
											value="restore"
											(selected)="
												actionRequested.emit({ kind: 'restore', file: item })
											"
										>
											Restore
										</kody-menu-item>
										<kody-menu-item
											value="delete"
											tone="danger"
											(selected)="
												actionRequested.emit({
													kind: 'delete-permanent',
													file: item,
												})
											"
										>
											Delete permanently
										</kody-menu-item>
									}
								</kody-menu>
							</li>
						}
					</ul>
				}
			</section>
		</div>
	`,
})
export class WorkspaceFileBrowserComponent {
	readonly orgSlug = input.required<string>()
	readonly allFiles = input.required<ReadonlyArray<WorkspaceFileRecord>>()
	readonly activeFiles = input.required<ReadonlyArray<WorkspaceFileRecord>>()
	readonly preferences = input.required<FileBrowserPreferencesRecord>()
	readonly activeParentId = input<string | null>(null)
	readonly selectedFileId = input<string | null>(null)
	readonly storage = input<FileStorageUsage | null>(null)
	readonly canCreate = input<boolean>(false)
	readonly canManageStorage = input<boolean>(false)
	readonly uploading = input<boolean>(false)

	readonly folderSelected = output<string | null>()
	readonly fileSelected = output<WorkspaceFileRecord>()
	readonly preferencesChanged =
		output<Partial<Omit<FileBrowserPreferencesRecord, 'id'>>>()
	readonly trashToggled = output<boolean>()
	readonly filesUploaded = output<Array<File>>()
	readonly actionRequested = output<FileActionDialogRequest>()
	readonly shareRequested = output<WorkspaceFileRecord>()
	readonly openStorageSettings = output<void>()

	protected readonly dragActive = signal(false)
	private readonly expandedFolderIds = signal<ReadonlySet<string>>(new Set())

	protected readonly storageSummary = computed(() =>
		computeStorageUsageSummary(this.storage()),
	)

	protected readonly fileTree = computed(() =>
		buildFileTree(this.activeFiles()),
	)

	protected readonly flattenedTree = computed(() =>
		flattenTree(this.fileTree(), this.expandedFolderIds()),
	)

	protected readonly breadcrumbs = computed(() =>
		getFileBreadcrumbs(this.allFiles(), this.activeParentId()),
	)

	protected readonly visibleItems = computed(() => {
		const pref = this.preferences()
		return filterAndSortFiles(this.allFiles(), {
			parentId: this.activeParentId(),
			showTrash: pref.showTrash,
			searchQuery: pref.searchQuery,
			sortField: pref.sortField,
			sortDirection: pref.sortDirection,
		})
	})

	protected readonly columnPanes = computed(() => {
		const pref = this.preferences()
		const crumbs = this.breadcrumbs()
		const parentChain: Array<string | null> = [
			null,
			...crumbs.map((crumb) => crumb.id),
		]
		return parentChain.map((parentId) => ({
			parentKey: parentId ?? '__root__',
			items: filterAndSortFiles(this.allFiles(), {
				parentId,
				showTrash: pref.showTrash,
				searchQuery: pref.searchQuery,
				sortField: pref.sortField,
				sortDirection: pref.sortDirection,
			}),
		}))
	})

	protected isFolder(file: WorkspaceFileRecord): boolean {
		return isFolderItem(file)
	}

	protected isImageItem(file: WorkspaceFileRecord): boolean {
		return (
			resolveFileViewerDescriptor(file.name, file.mediaType, file.encoding)
				.kind === 'image'
		)
	}

	protected thumbnailUrl(file: WorkspaceFileRecord): string {
		return fileAssetUrl(this.orgSlug(), file.id, file.revisionId)
	}

	protected iconForFile(file: WorkspaceFileRecord): IconName {
		if (isFolderItem(file)) return 'folder'
		if (isWorkspacePageItem(file)) return 'book'
		const kind = resolveFileViewerDescriptor(
			file.name,
			file.mediaType,
			file.encoding,
		).kind
		if (kind === 'image') return 'photo'
		if (kind === 'code' || kind === 'json' || kind === 'html') return 'code'
		if (kind === 'video' || kind === 'audio') return 'play'
		return 'file'
	}

	protected formatSize(bytes: number): string {
		return formatFileSize(bytes)
	}

	protected formatDate(iso: string): string {
		const parsed = Date.parse(iso)
		if (Number.isNaN(parsed)) return ''
		return new Date(parsed).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
		})
	}

	protected selectRoot(): void {
		if (this.preferences().showTrash) {
			this.toggleTrash(false)
		}
		this.folderSelected.emit(null)
	}

	protected onOpenItem(item: WorkspaceFileRecord): void {
		if (isFolderItem(item)) {
			this.expandedFolderIds.update((prev) => {
				const next = new Set(prev)
				next.add(item.id)
				return next
			})
			this.folderSelected.emit(item.id)
			return
		}
		this.fileSelected.emit(item)
	}

	protected toggleExpand(folderId: string): void {
		this.expandedFolderIds.update((prev) => {
			const next = new Set(prev)
			if (next.has(folderId)) next.delete(folderId)
			else next.add(folderId)
			return next
		})
	}

	protected updatePref(
		patch: Partial<Omit<FileBrowserPreferencesRecord, 'id'>>,
	): void {
		this.preferencesChanged.emit(patch)
	}

	protected setViewMode(mode: string): void {
		if (
			mode === 'columns' ||
			mode === 'icons' ||
			mode === 'list' ||
			mode === 'gallery'
		) {
			this.updatePref({ viewMode: mode as FileBrowserViewMode })
		}
	}

	protected setSortField(field: string): void {
		if (
			field === 'name' ||
			field === 'updatedAt' ||
			field === 'size' ||
			field === 'type'
		) {
			this.updatePref({ sortField: field as FileBrowserSortField })
		}
	}

	protected toggleSortDirection(): void {
		const next: FileBrowserSortDirection =
			this.preferences().sortDirection === 'asc' ? 'desc' : 'asc'
		this.updatePref({ sortDirection: next })
	}

	protected toggleTrash(showTrash: boolean): void {
		this.updatePref({ showTrash })
		this.trashToggled.emit(showTrash)
	}

	protected onDragOver(event: DragEvent): void {
		if (!this.canCreate()) return
		event.preventDefault()
		this.dragActive.set(true)
	}

	protected onDrop(event: DragEvent): void {
		this.dragActive.set(false)
		if (!this.canCreate()) return
		event.preventDefault()
		const files = Array.from(event.dataTransfer?.files ?? [])
		if (files.length > 0) {
			this.filesUploaded.emit(files)
		}
	}

	protected onFileInputChange(event: Event): void {
		const input = event.target as HTMLInputElement | null
		const files = Array.from(input?.files ?? [])
		if (files.length > 0) {
			this.filesUploaded.emit(files)
		}
		if (input) input.value = ''
	}
}
