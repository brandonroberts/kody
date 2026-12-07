import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	input,
	output,
	signal,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyDialogActionsComponent,
	KodyDialogComponent,
	KodyFieldComponent,
	KodyInputComponent,
	KodySelectComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	isDescendantFolder,
	isFolderItem,
	type WorkspaceFileRecord,
} from './file-collection.store.ts'

export type FileActionDialogRequest =
	| { kind: 'create-page'; parentId: string | null }
	| { kind: 'create-file'; parentId: string | null }
	| { kind: 'create-folder'; parentId: string | null }
	| { kind: 'rename'; file: WorkspaceFileRecord }
	| { kind: 'move'; file: WorkspaceFileRecord }
	| { kind: 'duplicate'; file: WorkspaceFileRecord }
	| { kind: 'trash'; file: WorkspaceFileRecord }
	| { kind: 'restore'; file: WorkspaceFileRecord }
	| { kind: 'delete-permanent'; file: WorkspaceFileRecord }

export type FileActionDialogSubmission =
	| {
			kind: 'create-page' | 'create-folder'
			name: string
			parentId: string | null
	  }
	| {
			kind: 'create-file'
			name: string
			mediaType: string
			parentId: string | null
	  }
	| { kind: 'rename'; file: WorkspaceFileRecord; name: string }
	| { kind: 'move'; file: WorkspaceFileRecord; parentId: string | null }
	| { kind: 'duplicate'; file: WorkspaceFileRecord; name: string }
	| {
			kind: 'trash' | 'restore' | 'delete-permanent'
			file: WorkspaceFileRecord
	  }

@Component({
	selector: 'kody-file-action-dialog',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyDialogActionsComponent,
		KodyDialogComponent,
		KodyFieldComponent,
		KodyInputComponent,
		KodySelectComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<kody-dialog
			[open]="request() !== null"
			size="sm"
			[role]="isDestructive() ? 'alertdialog' : 'dialog'"
			[title]="dialogTitle()"
			[description]="dialogDescription()"
			[dismissOnOutsideClick]="!isDestructive()"
			(closed)="cancelled.emit()"
		>
			<kody-stack gap="md">
				@if (errorMessage(); as err) {
					<kody-alert tone="error">{{ err }}</kody-alert>
				}

				@if (needsNameInput()) {
					<kody-field label="Name">
						<kody-input
							[placeholder]="namePlaceholder()"
							ariaLabel="Item name"
							[value]="nameValue()"
							(valueChange)="nameValue.set($event)"
						/>
					</kody-field>
				}

				@if (request()?.kind === 'create-file') {
					<kody-field label="File type">
						<kody-select
							ariaLabel="File media type"
							[value]="mediaTypeValue()"
							(valueChange)="mediaTypeValue.set($event)"
						>
							<option value="text/markdown">Markdown (.md)</option>
							<option value="text/plain">Plain text (.txt)</option>
							<option value="application/json">JSON (.json)</option>
							<option value="text/csv">CSV (.csv)</option>
							<option value="text/html">HTML (.html)</option>
						</kody-select>
					</kody-field>
				}

				@if (request()?.kind === 'move') {
					<kody-field label="Destination folder">
						<kody-select
							ariaLabel="Destination folder"
							[value]="targetParentId()"
							(valueChange)="targetParentId.set($event)"
						>
							<option value="">Workspace root</option>
							@for (folder of movableFolders(); track folder.id) {
								<option [value]="folder.id">{{ folder.name }}</option>
							}
						</kody-select>
					</kody-field>
				}

				<kody-dialog-actions>
					<kody-button
						variant="ghost"
						size="sm"
						[disabled]="busy()"
						(clicked)="cancelled.emit()"
					>
						Cancel
					</kody-button>
					<kody-button
						[variant]="isDestructive() ? 'danger' : 'primary'"
						size="sm"
						[disabled]="!canConfirm() || busy()"
						[pending]="busy()"
						(clicked)="confirm()"
					>
						{{ confirmLabel() }}
					</kody-button>
				</kody-dialog-actions>
			</kody-stack>
		</kody-dialog>
	`,
})
export class FileActionDialogComponent {
	readonly request = input<FileActionDialogRequest | null>(null)
	readonly allFiles = input<ReadonlyArray<WorkspaceFileRecord>>([])
	readonly busy = input<boolean>(false)
	readonly errorMessage = input<string>('')

	readonly submitted = output<FileActionDialogSubmission>()
	readonly cancelled = output<void>()

	protected readonly nameValue = signal('')
	protected readonly mediaTypeValue = signal('text/markdown')
	protected readonly targetParentId = signal('')

	protected readonly isDestructive = computed(() => {
		const kind = this.request()?.kind
		return kind === 'trash' || kind === 'delete-permanent'
	})

	protected readonly needsNameInput = computed(() => {
		const kind = this.request()?.kind
		return (
			kind === 'create-page' ||
			kind === 'create-file' ||
			kind === 'create-folder' ||
			kind === 'rename' ||
			kind === 'duplicate'
		)
	})

	protected readonly movableFolders = computed(() => {
		const req = this.request()
		if (!req || req.kind !== 'move') return []
		const files = this.allFiles()
		return files.filter(
			(item) =>
				!item.isTrashed &&
				isFolderItem(item) &&
				!isDescendantFolder(files, item.id, req.file.id),
		)
	})

	protected readonly dialogTitle = computed(() => {
		const req = this.request()
		if (!req) return ''
		switch (req.kind) {
			case 'create-page':
				return 'New collaborative page'
			case 'create-file':
				return 'New file'
			case 'create-folder':
				return 'New folder'
			case 'rename':
				return `Rename “${req.file.name}”`
			case 'move':
				return `Move “${req.file.name}”`
			case 'duplicate':
				return `Duplicate “${req.file.name}”`
			case 'trash':
				return `Move “${req.file.name}” to Trash?`
			case 'restore':
				return `Restore “${req.file.name}”?`
			case 'delete-permanent':
				return `Permanently delete “${req.file.name}”?`
		}
	})

	protected readonly dialogDescription = computed(() => {
		const req = this.request()
		if (!req) return undefined
		switch (req.kind) {
			case 'trash':
				return 'Trashed items can be restored from the Trash view.'
			case 'restore':
				return 'This item will return to its previous workspace location.'
			case 'delete-permanent':
				return 'This permanently removes the file and cannot be undone.'
			default:
				return undefined
		}
	})

	protected readonly namePlaceholder = computed(() => {
		const kind = this.request()?.kind
		if (kind === 'create-folder') return 'Design docs'
		if (kind === 'create-page') return 'Project kickoff'
		return 'notes.md'
	})

	protected readonly confirmLabel = computed(() => {
		const req = this.request()
		if (!req) return 'Confirm'
		switch (req.kind) {
			case 'create-page':
				return 'Create page'
			case 'create-file':
				return 'Create file'
			case 'create-folder':
				return 'Create folder'
			case 'rename':
				return 'Rename'
			case 'move':
				return 'Move'
			case 'duplicate':
				return 'Duplicate'
			case 'trash':
				return 'Move to Trash'
			case 'restore':
				return 'Restore'
			case 'delete-permanent':
				return 'Delete permanently'
		}
	})

	protected readonly canConfirm = computed(() => {
		if (this.needsNameInput()) {
			return this.nameValue().trim().length > 0
		}
		return this.request() !== null
	})

	constructor() {
		effect(() => {
			const req = this.request()
			if (!req) return
			if (req.kind === 'rename') {
				this.nameValue.set(req.file.name)
			} else if (req.kind === 'duplicate') {
				this.nameValue.set(`Copy of ${req.file.name}`)
			} else if (req.kind === 'move') {
				this.targetParentId.set(req.file.parentId ?? '')
			} else {
				this.nameValue.set('')
				this.mediaTypeValue.set('text/markdown')
			}
		})
	}

	protected confirm(): void {
		const req = this.request()
		if (!req) return
		switch (req.kind) {
			case 'create-page':
			case 'create-folder':
				this.submitted.emit({
					kind: req.kind,
					name: this.nameValue().trim(),
					parentId: req.parentId,
				})
				break
			case 'create-file':
				this.submitted.emit({
					kind: 'create-file',
					name: this.nameValue().trim(),
					mediaType: this.mediaTypeValue(),
					parentId: req.parentId,
				})
				break
			case 'rename':
				this.submitted.emit({
					kind: 'rename',
					file: req.file,
					name: this.nameValue().trim(),
				})
				break
			case 'move':
				this.submitted.emit({
					kind: 'move',
					file: req.file,
					parentId: this.targetParentId() || null,
				})
				break
			case 'duplicate':
				this.submitted.emit({
					kind: 'duplicate',
					file: req.file,
					name: this.nameValue().trim(),
				})
				break
			case 'trash':
			case 'restore':
			case 'delete-permanent':
				this.submitted.emit({ kind: req.kind, file: req.file })
				break
		}
	}
}
