import { isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	PLATFORM_ID,
	signal,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute, Router } from '@angular/router'
import { QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodySectionComponent,
	KodyStackComponent,
	KodyTextareaComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import { fileAssetUrl } from '#universal/file-assets.ts'
import type {
	CommentAnchor,
	CommentCommand,
} from '#universal/file-collaboration.ts'
import { detectFileMediaType } from '#universal/file-viewers.ts'
import { fileByteLimit } from '#universal/files.ts'
import {
	workspaceDirectoryMediaType,
	workspacePageMediaType,
	writeWorkspacePage,
} from '#universal/workspace-page.ts'
import { KodyCollaborativeEditorComponent } from './collaborative-editor.component.ts'
import {
	FileActionDialogComponent,
	type FileActionDialogRequest,
	type FileActionDialogSubmission,
} from './file-action-dialog.component.ts'
import {
	DEFAULT_FILE_BROWSER_PREFERENCES,
	WorkspaceFilesCollectionStore,
	type FileBrowserPreferencesRecord,
	type WorkspaceFileRecord,
} from './file-collection.store.ts'
import { FileCommentsPanelComponent } from './file-comments-panel.component.ts'
import { FileHistoryDrawerComponent } from './file-history-drawer.component.ts'
import { FilePermissionsDialogComponent } from './file-permissions-dialog.component.ts'
import { AngularFileRoomClient } from './file-room-client.ts'
import { FileStorageSettingsDialogComponent } from './file-storage-settings-dialog.component.ts'
import {
	callFilesRpc,
	filesPageQuery,
	manageWorkspaceFileRpc,
	readFilePreviewRpc,
	saveFileRpc,
	type SelectedFilePreview,
} from './files-rpc.ts'
import { FileViewerHostComponent } from './viewers/file-viewer-host.component.ts'
import { resolveFileViewerDescriptor } from './viewers/viewer-routing.ts'
import { WorkspaceFileBrowserComponent } from './workspace-file-browser.component.ts'

function encodeBytesBase64(bytes: Uint8Array): string {
	let binary = ''
	const chunkSize = 0x8000
	for (let i = 0; i < bytes.length; i += chunkSize) {
		binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
	}
	return btoa(binary)
}

function isEditableTextMediaType(mediaType: string): boolean {
	return (
		mediaType.startsWith('text/') ||
		mediaType === 'application/json' ||
		mediaType.endsWith('+json') ||
		mediaType === 'application/javascript' ||
		mediaType === 'application/xml'
	)
}

@Component({
	selector: 'kody-files-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodySectionComponent,
		KodyStackComponent,
		KodyTextareaComponent,
		KodyCollaborativeEditorComponent,
		FileActionDialogComponent,
		FileCommentsPanelComponent,
		FileHistoryDrawerComponent,
		FilePermissionsDialogComponent,
		FileStorageSettingsDialogComponent,
		FileViewerHostComponent,
		WorkspaceFileBrowserComponent,
	],
	providers: [WorkspaceFilesCollectionStore],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.files-page {
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.files-detail-grid {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			gap: var(--spacing-md, 1rem);
			align-items: start;
		}
		@media (min-width: 68rem) {
			.files-detail-grid--with-comments {
				grid-template-columns: minmax(0, 1fr) 21rem;
			}
		}
		.detail-panel {
			display: grid;
			gap: var(--spacing-sm, 0.75rem);
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
			min-width: 0;
		}
		.detail-header {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-sm, 0.75rem);
			padding-bottom: var(--spacing-sm, 0.75rem);
			border-bottom: 1px solid var(--color-border-subtle);
		}
		.detail-title {
			margin: 0;
			font-size: 1.125rem;
			font-weight: 700;
		}
	`,
	template: `
		<div class="files-page" data-testid="files-page">
			@if (pageQuery.error(); as error) {
				<kody-route-error-page [error]="error" [orgSlug]="orgSlug()" />
			} @else if (pageQuery.isPending() && !pageData()) {
				<kody-loading-indicator label="Loading workspace files…" />
			} @else if (pageData(); as data) {
				<kody-section
					title="Files"
					description="Collaborative pages, documents, media, and workspace archives."
				>
					<kody-stack gap="md">
						@if (bannerMessage(); as msg) {
							<kody-alert [tone]="bannerAlertTone()">{{ msg }}</kody-alert>
						}

						<kody-workspace-file-browser
							[orgSlug]="orgSlug()"
							[allFiles]="allFiles()"
							[activeFiles]="activeFiles()"
							[preferences]="preferences()"
							[activeParentId]="activeParentId()"
							[selectedFileId]="selectedFileId()"
							[storage]="data.storage"
							[canCreate]="data.can_create && data.writes_enabled"
							[canManageStorage]="data.canManageStorage"
							[uploading]="uploading()"
							(folderSelected)="openFolder($event)"
							(fileSelected)="openFile($event)"
							(preferencesChanged)="updatePreferences($event)"
							(trashToggled)="onTrashToggled($event)"
							(filesUploaded)="uploadFiles($event)"
							(actionRequested)="openActionDialog($event)"
							(shareRequested)="openShareDialog($event)"
							(openStorageSettings)="storageDialogOpen.set(true)"
						/>

						@if (activeFilePreview(); as preview) {
							<div
								class="files-detail-grid"
								[class.files-detail-grid--with-comments]="commentsOpen()"
							>
								<section class="detail-panel" aria-label="Selected file view">
									<div class="detail-header">
										<kody-inline gap="xs" align="center">
											<h3 class="detail-title">{{ preview.file.name }}</h3>
											<kody-badge tone="neutral">
												{{ preview.file.mediaType }}
											</kody-badge>
											@if (preview.file.accessMode === 'restricted') {
												<kody-badge tone="warning">Restricted</kody-badge>
											}
										</kody-inline>

										<kody-inline gap="xs" align="center">
											@if (canToggleSourceEdit()) {
												<kody-button
													size="xs"
													[variant]="editingSource() ? 'primary' : 'secondary'"
													(clicked)="toggleSourceEdit()"
												>
													{{ editingSource() ? 'Preview' : 'Edit source' }}
												</kody-button>
											}

											<kody-button
												size="xs"
												variant="secondary"
												(clicked)="historyOpen.set(true)"
											>
												<kody-icon name="clock" size="14px" />
												History
											</kody-button>

											<kody-button
												size="xs"
												[variant]="commentsOpen() ? 'primary' : 'secondary'"
												(clicked)="commentsOpen.set(!commentsOpen())"
											>
												<kody-icon name="message" size="14px" />
												Comments ({{ roomThreads().length }})
											</kody-button>

											@if (preview.access.manage_access) {
												<kody-button
													size="xs"
													variant="secondary"
													(clicked)="shareTarget.set(preview.file)"
												>
													<kody-icon name="share" size="14px" />
													Share
												</kody-button>
											}

											<kody-button
												size="xs"
												variant="ghost"
												[href]="downloadHref(preview.file)"
												[reloadDocument]="true"
											>
												Download
											</kody-button>
										</kody-inline>
									</div>

									@if (isWorkspacePage(preview.file.mediaType)) {
										<kody-collaborative-editor
											[orgSlug]="orgSlug()"
											[fileId]="preview.file.id"
											[fileName]="preview.file.name"
											[revisionId]="
												preview.file.headVersion ?? preview.file.revisionId
											"
											[personId]="data.personId"
											[initialContent]="preview.file.content"
											[canEdit]="preview.access.write && data.writes_enabled"
											[canComment]="
												!!(preview.access.comment || preview.access.write)
											"
											[collaborationEnabled]="data.collaborationEnabled"
											[saving]="saving()"
											[externalRoomClient]="roomClient()"
											(saveRequested)="saveCollaborativePage(preview, $event)"
											(commentRequested)="onViewerCommentAnchor($event)"
										/>
									} @else if (editingSource()) {
										<kody-stack gap="sm">
											<kody-textarea
												[rows]="18"
												ariaLabel="Edit file source"
												[value]="sourceDraft()"
												(valueChange)="sourceDraft.set($event)"
											/>
											<kody-inline justify="end" gap="xs">
												<kody-button
													size="sm"
													variant="ghost"
													(clicked)="editingSource.set(false)"
												>
													Cancel
												</kody-button>
												<kody-button
													size="sm"
													variant="primary"
													[pending]="saving()"
													pendingLabel="Saving…"
													(clicked)="saveSourceDraft(preview)"
												>
													Save changes
												</kody-button>
											</kody-inline>
										</kody-stack>
									} @else {
										<kody-file-viewer-host
											[orgSlug]="orgSlug()"
											[fileId]="preview.file.id"
											[revisionId]="preview.file.revisionId"
											[name]="preview.file.name"
											[mediaType]="preview.file.mediaType"
											[encoding]="preview.file.encoding"
											[content]="preview.file.content"
											[canComment]="
												!!(preview.access.comment || preview.access.write)
											"
											(commentAnchorRequested)="onViewerCommentAnchor($event)"
										/>
									}
								</section>

								@if (commentsOpen()) {
									<kody-file-comments-panel
										[threads]="roomThreads()"
										[comments]="roomComments()"
										[participants]="roomActors()"
										[canComment]="
											!!(preview.access.comment || preview.access.write)
										"
										[pendingAnchor]="pendingCommentAnchor()"
										[submitting]="commentSubmitting()"
										[errorMessage]="commentError()"
										(commandSubmitted)="submitCommentCommand($event)"
										(clearPendingAnchor)="pendingCommentAnchor.set(null)"
										(closed)="commentsOpen.set(false)"
									/>
								}
							</div>
						}
					</kody-stack>
				</kody-section>

				<kody-file-action-dialog
					[request]="actionRequest()"
					[allFiles]="allFiles()"
					[busy]="actionBusy()"
					[errorMessage]="actionError()"
					(submitted)="handleActionSubmit($event)"
					(cancelled)="closeActionDialog()"
				/>

				<kody-file-permissions-dialog
					[open]="shareTarget() !== null"
					[orgSlug]="orgSlug()"
					[file]="shareTarget()"
					(closed)="shareTarget.set(null)"
					(changed)="refreshFilesPage()"
				/>

				<kody-file-storage-settings-dialog
					[open]="storageDialogOpen()"
					[orgSlug]="orgSlug()"
					(closed)="storageDialogOpen.set(false)"
					(updated)="refreshFilesPage()"
				/>

				<kody-file-history-drawer
					[open]="historyOpen()"
					[orgSlug]="orgSlug()"
					[file]="activeFilePreview()?.file ?? null"
					[canRestore]="
						!!activeFilePreview()?.access?.write && data.writes_enabled
					"
					[restoring]="saving()"
					(closed)="historyOpen.set(false)"
					(restoreRequested)="restoreRevision($event)"
				/>
			}
		</div>
	`,
})
export class FilesPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly platformId = inject(PLATFORM_ID)
	private readonly destroyRef = inject(DestroyRef)
	private readonly queryClient = inject(QueryClient)
	private readonly headService = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly scope = injectMatchedPageScope()
	private readonly store = inject(WorkspaceFilesCollectionStore)

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})
	private readonly queryParamMap = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly orgSlug = computed(
		() => this.paramMap().get('orgSlug') ?? this.scope().orgSlug ?? '',
	)

	protected readonly selectedFileId = computed(
		() =>
			this.paramMap().get('fileId') ?? this.queryParamMap().get('file') ?? null,
	)

	protected readonly includeTrash = computed(
		() =>
			this.queryParamMap().get('trash') === '1' || this.preferences().showTrash,
	)

	protected readonly pageQuery = injectPageQuery(() =>
		filesPageQuery(this.scope().actorKey, {
			orgSlug: this.orgSlug(),
			...(this.selectedFileId() ? { fileId: this.selectedFileId()! } : {}),
			...(this.includeTrash() ? { includeTrash: true as const } : {}),
		}),
	)

	protected readonly pageData = computed(() => this.pageQuery.data() ?? null)

	protected readonly allFiles = computed(() => this.store.allFilesQuery.data())
	protected readonly activeFiles = computed(() =>
		this.store.activeFilesQuery.data(),
	)
	protected readonly preferences = computed<FileBrowserPreferencesRecord>(
		() =>
			this.store.preferencesQuery.data() ?? DEFAULT_FILE_BROWSER_PREFERENCES,
	)

	protected readonly activeParentId = signal<string | null>(null)
	protected readonly selectedPreviewOverride =
		signal<SelectedFilePreview | null>(null)
	protected readonly bannerMessage = signal('')
	protected readonly bannerTone = signal<
		'info' | 'success' | 'warning' | 'danger'
	>('info')
	protected readonly bannerAlertTone = computed<'info' | 'error'>(() =>
		this.bannerTone() === 'danger' || this.bannerTone() === 'warning'
			? 'error'
			: 'info',
	)
	protected readonly uploading = signal(false)
	protected readonly saving = signal(false)
	protected readonly editingSource = signal(false)
	protected readonly sourceDraft = signal('')

	protected readonly actionRequest = signal<FileActionDialogRequest | null>(
		null,
	)
	protected readonly actionBusy = signal(false)
	protected readonly actionError = signal('')
	protected readonly shareTarget = signal<
		SelectedFilePreview['file'] | WorkspaceFileRecord | null
	>(null)
	protected readonly storageDialogOpen = signal(false)
	protected readonly historyOpen = signal(false)

	protected readonly commentsOpen = signal(false)
	protected readonly pendingCommentAnchor = signal<CommentAnchor | null>(null)
	protected readonly commentSubmitting = signal(false)
	protected readonly commentError = signal('')
	protected readonly roomClient = signal<AngularFileRoomClient | null>(null)

	protected readonly activeFilePreview = computed<SelectedFilePreview | null>(
		() => this.selectedPreviewOverride() ?? this.pageData()?.selected ?? null,
	)

	protected readonly canToggleSourceEdit = computed(() => {
		const preview = this.activeFilePreview()
		const data = this.pageData()
		if (!preview || !data?.writes_enabled || !preview.access.write) return false
		if (preview.file.mediaType === workspacePageMediaType) return false
		if (preview.file.encoding === 'base64') return false
		return isEditableTextMediaType(preview.file.mediaType)
	})

	protected readonly roomThreads = computed(
		() => this.roomClient()?.threads() ?? [],
	)
	protected readonly roomComments = computed(
		() => this.roomClient()?.comments() ?? [],
	)
	protected readonly roomActors = computed(() =>
		(this.roomClient()?.participants() ?? []).map((p) => p.actor),
	)

	constructor() {
		effect(() => {
			const data = this.pageData()
			if (!data) return
			this.store.syncFiles(data.files, data.trashed)
			if (data.head) {
				this.headService.applyHead(data.head)
			}
		})

		effect(() => {
			const fileId = this.selectedFileId()
			const current = this.selectedPreviewOverride()
			if (current && current.file.id !== fileId) {
				this.selectedPreviewOverride.set(null)
				this.editingSource.set(false)
			}
		})

		effect((onCleanup) => {
			if (!isPlatformBrowser(this.platformId)) return
			const preview = this.activeFilePreview()
			const data = this.pageData()
			if (!preview || !data || !data.collaborationEnabled) {
				this.roomClient.set(null)
				return
			}
			const client = new AngularFileRoomClient({
				orgSlug: this.orgSlug(),
				fileId: preview.file.id,
				personId: data.personId || 'anonymous',
			})
			this.roomClient.set(client)
			void client.start()
			onCleanup(() => {
				client.dispose()
				if (this.roomClient() === client) {
					this.roomClient.set(null)
				}
			})
		})

		this.destroyRef.onDestroy(() => {
			this.roomClient()?.dispose()
		})
	}

	protected isWorkspacePage(mediaType: string): boolean {
		return mediaType === workspacePageMediaType
	}

	protected downloadHref(file: {
		id: string
		revisionId: string | null
	}): string {
		return fileAssetUrl(this.orgSlug(), file.id, file.revisionId, true)
	}

	protected updatePreferences(
		patch: Partial<Omit<FileBrowserPreferencesRecord, 'id'>>,
	): void {
		this.store.updatePreferences(patch)
	}

	protected onTrashToggled(showTrash: boolean): void {
		void this.router.navigate([], {
			relativeTo: this.route,
			queryParams: { trash: showTrash ? '1' : null },
			queryParamsHandling: 'merge',
			replaceUrl: true,
		})
	}

	protected openFolder(folderId: string | null): void {
		this.activeParentId.set(folderId)
	}

	protected async openFile(file: WorkspaceFileRecord): Promise<void> {
		this.editingSource.set(false)
		this.bannerMessage.set('')
		await this.router.navigate([`/@${this.orgSlug()}`, '-', 'files', file.id])
		try {
			const loaded = await callFilesRpc(this.rpc, readFilePreviewRpc, {
				orgSlug: this.orgSlug(),
				fileId: file.id,
			})
			this.selectedPreviewOverride.set(loaded)
		} catch (error) {
			this.bannerTone.set('danger')
			this.bannerMessage.set(
				error instanceof Error ? error.message : 'Could not open file.',
			)
		}
	}

	protected toggleSourceEdit(): void {
		const preview = this.activeFilePreview()
		if (!preview) return
		if (!this.editingSource()) {
			this.sourceDraft.set(preview.file.content)
			this.editingSource.set(true)
		} else {
			this.editingSource.set(false)
		}
	}

	protected async saveSourceDraft(preview: SelectedFilePreview): Promise<void> {
		const baseRev = preview.file.headVersion ?? preview.file.revisionId
		if (!baseRev) return
		this.saving.set(true)
		this.bannerMessage.set('')
		try {
			const result = await callFilesRpc(this.rpc, saveFileRpc, {
				orgSlug: this.orgSlug(),
				input: {
					file_id: preview.file.id,
					write_id: crypto.randomUUID(),
					base_revision_id: baseRev,
					content: this.sourceDraft(),
				},
			})
			if (!result.ok) {
				this.bannerTone.set('warning')
				this.bannerMessage.set(
					'Revision conflict detected. Refresh to merge latest changes.',
				)
				return
			}
			this.selectedPreviewOverride.set({
				file: result.file,
				access: preview.access,
			})
			this.editingSource.set(false)
			this.bannerTone.set('success')
			this.bannerMessage.set(`Saved “${result.file.name}”.`)
			await this.refreshFilesPage()
		} catch (error) {
			this.bannerTone.set('danger')
			this.bannerMessage.set(
				error instanceof Error ? error.message : 'Failed to save file.',
			)
		} finally {
			this.saving.set(false)
		}
	}

	protected async saveCollaborativePage(
		preview: SelectedFilePreview,
		text: string,
	): Promise<void> {
		const baseRev = preview.file.headVersion ?? preview.file.revisionId
		if (!baseRev) return
		this.saving.set(true)
		this.bannerMessage.set('')
		try {
			const pageJson = writeWorkspacePage([
				{
					id: crypto.randomUUID(),
					kind: 'paragraph',
					text,
				},
			])
			const result = await callFilesRpc(this.rpc, saveFileRpc, {
				orgSlug: this.orgSlug(),
				input: {
					file_id: preview.file.id,
					write_id: crypto.randomUUID(),
					base_revision_id: baseRev,
					content: pageJson,
				},
			})
			if (result.ok) {
				this.selectedPreviewOverride.set({
					file: result.file,
					access: preview.access,
				})
				this.bannerTone.set('success')
				this.bannerMessage.set('Saved checkpoint.')
				await this.refreshFilesPage()
			} else {
				this.bannerTone.set('warning')
				this.bannerMessage.set('Page changed remotely while saving.')
			}
		} catch (error) {
			this.bannerTone.set('danger')
			this.bannerMessage.set(
				error instanceof Error ? error.message : 'Could not save page.',
			)
		} finally {
			this.saving.set(false)
		}
	}

	protected async restoreRevision(revisionId: string): Promise<void> {
		const preview = this.activeFilePreview()
		if (!preview) return
		const baseRev = preview.file.headVersion ?? preview.file.revisionId
		if (!baseRev) return
		this.saving.set(true)
		this.bannerMessage.set('')
		try {
			const result = await callFilesRpc(this.rpc, saveFileRpc, {
				orgSlug: this.orgSlug(),
				input: {
					file_id: preview.file.id,
					write_id: crypto.randomUUID(),
					base_revision_id: baseRev,
					restore_revision_id: revisionId,
					content: '',
				},
			})
			if (result.ok) {
				this.selectedPreviewOverride.set({
					file: result.file,
					access: preview.access,
				})
				this.historyOpen.set(false)
				this.bannerTone.set('success')
				this.bannerMessage.set('Revision restored.')
				await this.refreshFilesPage()
			}
		} catch (error) {
			this.bannerTone.set('danger')
			this.bannerMessage.set(
				error instanceof Error ? error.message : 'Failed to restore revision.',
			)
		} finally {
			this.saving.set(false)
		}
	}

	protected async uploadFiles(files: Array<File>): Promise<void> {
		this.uploading.set(true)
		this.bannerMessage.set('')
		let uploadedCount = 0
		try {
			for (const file of files) {
				if (file.size > fileByteLimit) {
					throw new Error(
						`“${file.name}” exceeds the ${Math.round(fileByteLimit / (1024 * 1024))} MiB file size limit.`,
					)
				}
				const mediaType = detectFileMediaType(file.name, file.type)
				const descriptor = resolveFileViewerDescriptor(file.name, mediaType)
				const isText =
					descriptor.kind === 'markdown' ||
					descriptor.kind === 'code' ||
					descriptor.kind === 'csv' ||
					descriptor.kind === 'json' ||
					descriptor.kind === 'html'
				const content = isText
					? await file.text()
					: encodeBytesBase64(new Uint8Array(await file.arrayBuffer()))
				await callFilesRpc(this.rpc, saveFileRpc, {
					orgSlug: this.orgSlug(),
					input: {
						file_id: crypto.randomUUID(),
						write_id: crypto.randomUUID(),
						name: file.name,
						media_type: mediaType,
						...(this.activeParentId()
							? { parent_id: this.activeParentId()! }
							: {}),
						content,
						encoding: isText ? 'utf8' : 'base64',
					},
				})
				uploadedCount += 1
			}
			this.bannerTone.set('success')
			this.bannerMessage.set(
				uploadedCount === 1
					? 'Uploaded 1 file.'
					: `Uploaded ${uploadedCount} files.`,
			)
			await this.refreshFilesPage()
		} catch (error) {
			this.bannerTone.set('danger')
			this.bannerMessage.set(
				error instanceof Error ? error.message : 'File upload failed.',
			)
		} finally {
			this.uploading.set(false)
		}
	}

	protected openActionDialog(request: FileActionDialogRequest): void {
		this.actionError.set('')
		this.actionRequest.set(request)
	}

	protected closeActionDialog(): void {
		this.actionRequest.set(null)
		this.actionError.set('')
	}

	protected openShareDialog(file: WorkspaceFileRecord): void {
		this.shareTarget.set(file)
	}

	protected async handleActionSubmit(
		submission: FileActionDialogSubmission,
	): Promise<void> {
		this.actionBusy.set(true)
		this.actionError.set('')
		try {
			switch (submission.kind) {
				case 'create-folder': {
					await callFilesRpc(this.rpc, saveFileRpc, {
						orgSlug: this.orgSlug(),
						input: {
							file_id: crypto.randomUUID(),
							write_id: crypto.randomUUID(),
							name: submission.name,
							media_type: workspaceDirectoryMediaType,
							...(submission.parentId
								? { parent_id: submission.parentId }
								: {}),
							content: '',
						},
					})
					break
				}
				case 'create-page': {
					const pageId = crypto.randomUUID()
					await callFilesRpc(this.rpc, saveFileRpc, {
						orgSlug: this.orgSlug(),
						input: {
							file_id: pageId,
							write_id: crypto.randomUUID(),
							name: submission.name,
							media_type: workspacePageMediaType,
							...(submission.parentId
								? { parent_id: submission.parentId }
								: {}),
							content: writeWorkspacePage([
								{ id: crypto.randomUUID(), kind: 'paragraph', text: '' },
							]),
						},
					})
					break
				}
				case 'create-file': {
					await callFilesRpc(this.rpc, saveFileRpc, {
						orgSlug: this.orgSlug(),
						input: {
							file_id: crypto.randomUUID(),
							write_id: crypto.randomUUID(),
							name: submission.name,
							media_type: submission.mediaType,
							...(submission.parentId
								? { parent_id: submission.parentId }
								: {}),
							content: '',
						},
					})
					break
				}
				case 'rename': {
					await callFilesRpc(this.rpc, manageWorkspaceFileRpc, {
						orgSlug: this.orgSlug(),
						input: {
							file_id: submission.file.id,
							operation_id: crypto.randomUUID(),
							expected_version: submission.file.metadataVersion ?? 0,
							action: 'rename',
							name: submission.name,
						},
					})
					break
				}
				case 'move': {
					await callFilesRpc(this.rpc, manageWorkspaceFileRpc, {
						orgSlug: this.orgSlug(),
						input: {
							file_id: submission.file.id,
							operation_id: crypto.randomUUID(),
							expected_version: submission.file.metadataVersion ?? 0,
							action: 'move',
							parent_id: submission.parentId,
						},
					})
					break
				}
				case 'duplicate': {
					const source = await callFilesRpc(this.rpc, readFilePreviewRpc, {
						orgSlug: this.orgSlug(),
						fileId: submission.file.id,
					})
					await callFilesRpc(this.rpc, saveFileRpc, {
						orgSlug: this.orgSlug(),
						input: {
							file_id: crypto.randomUUID(),
							write_id: crypto.randomUUID(),
							name: submission.name,
							media_type: source.file.mediaType,
							...(submission.file.parentId
								? { parent_id: submission.file.parentId }
								: {}),
							content: source.file.content,
							encoding: source.file.encoding,
						},
					})
					break
				}
				case 'trash':
				case 'delete-permanent': {
					await callFilesRpc(this.rpc, manageWorkspaceFileRpc, {
						orgSlug: this.orgSlug(),
						input: {
							file_id: submission.file.id,
							operation_id: crypto.randomUUID(),
							expected_version: submission.file.metadataVersion ?? 0,
							action: 'trash',
						},
					})
					if (this.selectedFileId() === submission.file.id) {
						this.selectedPreviewOverride.set(null)
					}
					break
				}
				case 'restore': {
					await callFilesRpc(this.rpc, manageWorkspaceFileRpc, {
						orgSlug: this.orgSlug(),
						input: {
							file_id: submission.file.id,
							operation_id: crypto.randomUUID(),
							expected_version: submission.file.metadataVersion ?? 0,
							action: 'restore',
						},
					})
					break
				}
			}
			this.closeActionDialog()
			await this.refreshFilesPage()
		} catch (error) {
			this.actionError.set(
				error instanceof Error ? error.message : 'Action failed.',
			)
		} finally {
			this.actionBusy.set(false)
		}
	}

	protected onViewerCommentAnchor(anchor: CommentAnchor): void {
		this.pendingCommentAnchor.set(anchor)
		this.commentsOpen.set(true)
	}

	protected async submitCommentCommand(command: CommentCommand): Promise<void> {
		const client = this.roomClient()
		if (!client) {
			this.commentError.set('Collaboration room is not connected.')
			return
		}
		this.commentSubmitting.set(true)
		this.commentError.set('')
		try {
			await client.sendCommentCommand(command)
		} catch (error) {
			this.commentError.set(
				error instanceof Error ? error.message : 'Could not post comment.',
			)
		} finally {
			this.commentSubmitting.set(false)
		}
	}

	protected async refreshFilesPage(): Promise<void> {
		await this.queryClient.invalidateQueries({
			predicate: ({ queryKey }) =>
				queryKey[0] === 'page' && queryKey[2] === 'loadFilesPage',
		})
	}
}
