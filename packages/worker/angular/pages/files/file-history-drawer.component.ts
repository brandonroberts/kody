import {
	ChangeDetectionStrategy,
	Component,
	effect,
	input,
	output,
	signal,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyDialogActionsComponent,
	KodyDialogComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import { injectRpcCaller } from '#angular/core/index.ts'
import type { FileMetadata, FileRevision } from '#universal/files.ts'
import { formatFileSize } from './file-collection.store.ts'
import {
	callFilesRpc,
	readFileHistoryRpc,
	readFileRevisionRpc,
	type SelectedFilePreview,
} from './files-rpc.ts'

@Component({
	selector: 'kody-file-history-drawer',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyDialogActionsComponent,
		KodyDialogComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.rev-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--spacing-xs, 0.5rem);
		}
		.rev-item {
			display: grid;
			gap: 0.375rem;
			padding: var(--spacing-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: 0.625rem;
			background: var(--color-background);
		}
		.rev-item--selected {
			border-color: var(--color-primary);
		}
		.rev-meta {
			font-size: 0.78rem;
			color: var(--color-text-muted);
		}
		.rev-preview {
			margin: 0;
			padding: var(--spacing-sm, 0.75rem);
			max-height: 16rem;
			overflow: auto;
			border-radius: 0.5rem;
			border: 1px solid var(--color-border-subtle);
			background: var(--color-surface);
			font-family: var(--font-mono, monospace);
			font-size: 0.78rem;
			white-space: pre-wrap;
			overflow-wrap: anywhere;
		}
	`,
	template: `
		<kody-dialog
			[open]="open()"
			placement="side"
			size="md"
			[title]="'Revision history · ' + (file()?.name ?? 'File')"
			[dismissOnOutsideClick]="true"
			(closed)="closed.emit()"
		>
			<kody-stack gap="md">
				@if (errorMessage(); as err) {
					<kody-alert tone="error">{{ err }}</kody-alert>
				}

				@if (loading()) {
					<kody-loading-indicator label="Loading revision history…" />
				} @else if (revisions().length === 0) {
					<kody-alert tone="info">No revisions recorded yet.</kody-alert>
				} @else {
					<ul class="rev-list" aria-label="File revisions">
						@for (rev of revisions(); track rev.id; let idx = $index) {
							<li
								class="rev-item"
								[class.rev-item--selected]="selectedRevisionId() === rev.id"
							>
								<kody-inline justify="between" align="center" gap="xs">
									<strong>{{ formatTimestamp(rev.createdAt) }}</strong>
									@if (idx === 0) {
										<kody-badge tone="accent">Current</kody-badge>
									}
								</kody-inline>
								<div class="rev-meta">
									By {{ rev.author }} · {{ formatSize(rev.bytes) }}
								</div>
								<kody-inline gap="xs">
									<kody-button
										size="xs"
										variant="secondary"
										(clicked)="previewRevision(rev.id)"
									>
										Preview
									</kody-button>
									@if (canRestore() && idx > 0) {
										<kody-button
											size="xs"
											variant="primary"
											[pending]="restoring()"
											(clicked)="restoreRequested.emit(rev.id)"
										>
											Restore
										</kody-button>
									}
								</kody-inline>
							</li>
						}
					</ul>
				}

				@if (loadingPreview()) {
					<kody-loading-indicator label="Loading revision content…" />
				} @else if (preview(); as revPreview) {
					<kody-stack gap="xs">
						<strong>Revision snapshot</strong>
						<pre class="rev-preview">{{
							revPreview.file.encoding === 'base64'
								? '[Binary file revision]'
								: revPreview.file.content
						}}</pre>
					</kody-stack>
				}

				<kody-dialog-actions>
					<kody-button variant="secondary" size="sm" (clicked)="closed.emit()">
						Close
					</kody-button>
				</kody-dialog-actions>
			</kody-stack>
		</kody-dialog>
	`,
})
export class FileHistoryDrawerComponent {
	private readonly rpc = injectRpcCaller()

	readonly open = input.required<boolean>()
	readonly orgSlug = input.required<string>()
	readonly file = input<FileMetadata | null>(null)
	readonly canRestore = input<boolean>(false)
	readonly restoring = input<boolean>(false)

	readonly closed = output<void>()
	readonly restoreRequested = output<string>()

	protected readonly loading = signal(false)
	protected readonly loadingPreview = signal(false)
	protected readonly errorMessage = signal('')
	protected readonly revisions = signal<ReadonlyArray<FileRevision>>([])
	protected readonly selectedRevisionId = signal<string | null>(null)
	protected readonly preview = signal<SelectedFilePreview | null>(null)

	constructor() {
		effect(() => {
			if (!this.open()) return
			const target = this.file()
			if (!target) return
			void this.loadHistory(target)
		})
	}

	private async loadHistory(target: FileMetadata): Promise<void> {
		this.loading.set(true)
		this.errorMessage.set('')
		this.preview.set(null)
		this.selectedRevisionId.set(null)
		try {
			const res = await callFilesRpc(this.rpc, readFileHistoryRpc, {
				orgSlug: this.orgSlug(),
				fileId: target.id,
			})
			this.revisions.set(res.revisions ?? target.revisions ?? [])
		} catch (error) {
			this.revisions.set(target.revisions ?? [])
			this.errorMessage.set(
				error instanceof Error
					? error.message
					: 'Could not load revision history.',
			)
		} finally {
			this.loading.set(false)
		}
	}

	protected async previewRevision(revisionId: string): Promise<void> {
		const target = this.file()
		if (!target) return
		this.selectedRevisionId.set(revisionId)
		this.loadingPreview.set(true)
		this.errorMessage.set('')
		try {
			const res = await callFilesRpc(this.rpc, readFileRevisionRpc, {
				orgSlug: this.orgSlug(),
				fileId: target.id,
				revisionId,
			})
			this.preview.set(res)
		} catch (error) {
			this.errorMessage.set(
				error instanceof Error
					? error.message
					: 'Could not load revision preview.',
			)
		} finally {
			this.loadingPreview.set(false)
		}
	}

	protected formatSize(bytes: number): string {
		return formatFileSize(bytes)
	}

	protected formatTimestamp(iso: string): string {
		const parsed = Date.parse(iso)
		if (Number.isNaN(parsed)) return iso
		return new Date(parsed).toLocaleString('en-US', {
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit',
		})
	}
}
