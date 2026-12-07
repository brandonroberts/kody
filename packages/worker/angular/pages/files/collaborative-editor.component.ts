import { isPlatformBrowser } from '@angular/common'
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	input,
	output,
	PLATFORM_ID,
	signal,
	viewChild,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
} from '#angular/components/index.ts'
import { actorColor } from '#universal/collaboration-color.ts'
import type {
	CommentAnchor,
	FilePresence,
} from '#universal/file-collaboration.ts'
import { AngularFileRoomClient } from './file-room-client.ts'
import {
	KodyTiptapEditorDirective,
	type TiptapCollaborationUser,
} from './tiptap-editor.directive.ts'

@Component({
	selector: 'kody-collaborative-editor',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyTiptapEditorDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			min-height: 0;
			flex: 1;
			gap: var(--spacing-sm, 0.5rem);
		}
		.collab-toolbar {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-sm, 0.5rem);
			padding: var(--spacing-xs, 0.375rem) var(--spacing-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: 0.625rem;
			background: var(--color-surface);
		}
		.collab-format-group {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: 0.25rem;
		}
		.collab-divider {
			width: 1px;
			height: 1.25rem;
			background: var(--color-border);
			margin-inline: 0.25rem;
		}
		.collab-presence {
			display: inline-flex;
			align-items: center;
			gap: 0.375rem;
			flex-wrap: wrap;
		}
		.collab-avatar-pill {
			display: inline-flex;
			align-items: center;
			gap: 0.35rem;
			padding: 0.15rem 0.5rem;
			border-radius: 999px;
			border: 1px solid var(--color-border);
			background: var(--color-background);
			font-size: 0.75rem;
			color: var(--color-text);
		}
		.collab-avatar-dot {
			width: 0.5rem;
			height: 0.5rem;
			border-radius: 999px;
			flex-shrink: 0;
		}
		.collab-editor-surface {
			flex: 1;
			min-height: 22rem;
			padding: var(--spacing-lg, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
			color: var(--color-text);
			overflow-y: auto;
		}
		.collab-editor-surface :is(.kody-tiptap-content, .ProseMirror) {
			outline: none;
			min-height: 18rem;
			line-height: 1.65;
		}
		.collab-editor-surface :is(h1, h2, h3) {
			margin: 1.1em 0 0.45em;
			line-height: 1.25;
			font-weight: 700;
		}
		.collab-editor-surface blockquote {
			margin: 0.75rem 0;
			padding-left: 1rem;
			border-left: 3px solid var(--color-primary);
			color: var(--color-text-muted);
		}
		.collab-editor-surface pre {
			margin: 0.75rem 0;
			padding: 0.75rem 1rem;
			border-radius: 0.5rem;
			background: var(--color-background);
			border: 1px solid var(--color-border-subtle);
			font-family: var(--font-mono, monospace);
			font-size: 0.875rem;
			overflow-x: auto;
		}
	`,
	template: `
		<div class="collab-toolbar" role="toolbar" aria-label="Document formatting">
			<div class="collab-format-group">
				<kody-button
					size="xs"
					[variant]="toolbarState().isBold ? 'primary' : 'ghost'"
					[disabled]="!canEdit()"
					[ariaPressed]="toolbarState().isBold"
					ariaLabel="Bold"
					title="Bold"
					(clicked)="editorDir()?.toggleBold()"
				>
					<strong>B</strong>
				</kody-button>
				<kody-button
					size="xs"
					[variant]="toolbarState().isItalic ? 'primary' : 'ghost'"
					[disabled]="!canEdit()"
					[ariaPressed]="toolbarState().isItalic"
					ariaLabel="Italic"
					title="Italic"
					(clicked)="editorDir()?.toggleItalic()"
				>
					<em>I</em>
				</kody-button>

				<span class="collab-divider" aria-hidden="true"></span>

				<kody-button
					size="xs"
					[variant]="toolbarState().headingLevel === 1 ? 'primary' : 'ghost'"
					[disabled]="!canEdit()"
					[ariaPressed]="toolbarState().headingLevel === 1"
					ariaLabel="Heading 1"
					(clicked)="editorDir()?.toggleHeading(1)"
				>
					H1
				</kody-button>
				<kody-button
					size="xs"
					[variant]="toolbarState().headingLevel === 2 ? 'primary' : 'ghost'"
					[disabled]="!canEdit()"
					[ariaPressed]="toolbarState().headingLevel === 2"
					ariaLabel="Heading 2"
					(clicked)="editorDir()?.toggleHeading(2)"
				>
					H2
				</kody-button>
				<kody-button
					size="xs"
					[variant]="toolbarState().headingLevel === 3 ? 'primary' : 'ghost'"
					[disabled]="!canEdit()"
					[ariaPressed]="toolbarState().headingLevel === 3"
					ariaLabel="Heading 3"
					(clicked)="editorDir()?.toggleHeading(3)"
				>
					H3
				</kody-button>

				<span class="collab-divider" aria-hidden="true"></span>

				<kody-button
					size="xs"
					[variant]="toolbarState().isBulletList ? 'primary' : 'ghost'"
					[disabled]="!canEdit()"
					[ariaPressed]="toolbarState().isBulletList"
					ariaLabel="Bullet list"
					(clicked)="editorDir()?.toggleBulletList()"
				>
					• List
				</kody-button>
				<kody-button
					size="xs"
					[variant]="toolbarState().isOrderedList ? 'primary' : 'ghost'"
					[disabled]="!canEdit()"
					[ariaPressed]="toolbarState().isOrderedList"
					ariaLabel="Numbered list"
					(clicked)="editorDir()?.toggleOrderedList()"
				>
					1. List
				</kody-button>
				<kody-button
					size="xs"
					[variant]="toolbarState().isCodeBlock ? 'primary' : 'ghost'"
					[disabled]="!canEdit()"
					[ariaPressed]="toolbarState().isCodeBlock"
					ariaLabel="Code block"
					(clicked)="editorDir()?.toggleCodeBlock()"
				>
					<kody-icon name="code" size="14px" />
				</kody-button>
				<kody-button
					size="xs"
					[variant]="toolbarState().isBlockquote ? 'primary' : 'ghost'"
					[disabled]="!canEdit()"
					[ariaPressed]="toolbarState().isBlockquote"
					ariaLabel="Blockquote"
					(clicked)="editorDir()?.toggleBlockquote()"
				>
					“Quote”
				</kody-button>

				<span class="collab-divider" aria-hidden="true"></span>

				<kody-button
					size="xs"
					variant="ghost"
					[disabled]="!canEdit() || !toolbarState().canUndo"
					ariaLabel="Undo"
					(clicked)="editorDir()?.undo()"
				>
					Undo
				</kody-button>
				<kody-button
					size="xs"
					variant="ghost"
					[disabled]="!canEdit() || !toolbarState().canRedo"
					ariaLabel="Redo"
					(clicked)="editorDir()?.redo()"
				>
					<kody-icon name="redo" size="14px" />
				</kody-button>
			</div>

			<kody-inline gap="xs" align="center">
				@if (liveParticipants().length > 0) {
					<div class="collab-presence" aria-label="Active collaborators">
						@for (
							participant of liveParticipants();
							track participant.sessionId
						) {
							<span
								class="collab-avatar-pill"
								[title]="
									participant.actor.name + ' (' + participant.state + ')'
								"
							>
								<span
									class="collab-avatar-dot"
									[style.background]="colorForActor(participant.actor.id)"
									aria-hidden="true"
								></span>
								{{ participant.actor.name }}
							</span>
						}
					</div>
				}

				@if (roomClient()) {
					<kody-badge [tone]="statusBadgeTone()">
						{{ statusLabel() }}
					</kody-badge>
					@if (roomStatus() === 'offline' || roomStatus() === 'error') {
						<kody-button
							size="xs"
							variant="secondary"
							(clicked)="retryConnection()"
						>
							Reconnect
						</kody-button>
					}
				}

				@if (canComment()) {
					<kody-button
						size="xs"
						variant="secondary"
						(clicked)="requestCommentOnSelection()"
					>
						<kody-icon name="message" size="14px" />
						Comment
					</kody-button>
				}

				@if (canEdit()) {
					<kody-button
						size="xs"
						variant="primary"
						[pending]="saving()"
						pendingLabel="Saving…"
						(clicked)="emitSave()"
					>
						Save
					</kody-button>
				}
			</kody-inline>
		</div>

		@if (roomMessage(); as msg) {
			<kody-alert tone="error">
				{{ msg }}
			</kody-alert>
		}

		@if (browserReady()) {
			<div
				class="collab-editor-surface"
				kodyTiptapEditor
				#tiptap="kodyTiptapEditor"
				[yDoc]="activeYDoc()"
				[awareness]="activeAwareness()"
				[collaborationUser]="collabUser()"
				[initialContent]="initialContent()"
				[editable]="canEdit()"
				[ariaLabel]="'Editing ' + fileName()"
				(contentChange)="onEditorContentChange($event)"
				(selectionChange)="selectedText.set($event)"
			></div>
		} @else {
			<div class="collab-editor-surface">
				<kody-loading-indicator label="Preparing editor…" />
			</div>
		}
	`,
})
export class KodyCollaborativeEditorComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly destroyRef = inject(DestroyRef)

	readonly orgSlug = input.required<string>()
	readonly fileId = input.required<string>()
	readonly fileName = input<string>('Untitled document')
	readonly revisionId = input<string | null>(null)
	readonly personId = input<string>('')
	readonly initialContent = input<string>('')
	readonly canEdit = input<boolean>(false)
	readonly canComment = input<boolean>(false)
	readonly collaborationEnabled = input<boolean>(true)
	readonly saving = input<boolean>(false)
	/** Optional externally managed room client (shared with comments panel). */
	readonly externalRoomClient = input<AngularFileRoomClient | null>(null)

	readonly saveRequested = output<string>()
	readonly commentRequested = output<CommentAnchor>()
	readonly contentChanged = output<string>()

	protected readonly editorDir = viewChild(KodyTiptapEditorDirective)
	protected readonly browserReady = signal(false)
	protected readonly selectedText = signal('')
	private readonly internalRoomClient = signal<AngularFileRoomClient | null>(
		null,
	)

	protected readonly roomClient = computed(
		() => this.externalRoomClient() ?? this.internalRoomClient(),
	)

	protected readonly activeYDoc = computed(() => this.roomClient()?.doc ?? null)
	protected readonly activeAwareness = computed(
		() => this.roomClient()?.awareness ?? null,
	)

	protected readonly collabUser = computed<TiptapCollaborationUser | null>(
		() => {
			const snap = this.roomClient()?.snapshot()
			if (!snap) return null
			return {
				name: snap.actor.name,
				color: actorColor(snap.actor.id),
			}
		},
	)

	protected readonly liveParticipants = computed<ReadonlyArray<FilePresence>>(
		() => this.roomClient()?.participants() ?? [],
	)

	protected readonly roomStatus = computed(
		() => this.roomClient()?.status() ?? 'saved',
	)

	protected readonly roomMessage = computed(
		() => this.roomClient()?.message() ?? '',
	)

	protected readonly toolbarState = computed(
		() =>
			this.editorDir()?.toolbarState() ?? {
				isBold: false,
				isItalic: false,
				headingLevel: null,
				isBulletList: false,
				isOrderedList: false,
				isCodeBlock: false,
				isBlockquote: false,
				canUndo: false,
				canRedo: false,
				selectedText: '',
			},
	)

	protected readonly statusLabel = computed(() => {
		switch (this.roomStatus()) {
			case 'connecting':
				return 'Connecting…'
			case 'pending':
				return 'Syncing…'
			case 'offline':
				return 'Offline'
			case 'forbidden':
				return 'Access changed'
			case 'error':
				return 'Sync error'
			case 'saved':
			default:
				return 'Saved'
		}
	})

	protected readonly statusBadgeTone = computed<
		'neutral' | 'accent' | 'warning' | 'danger'
	>(() => {
		switch (this.roomStatus()) {
			case 'saved':
				return 'accent'
			case 'pending':
			case 'connecting':
				return 'neutral'
			case 'offline':
			case 'forbidden':
				return 'warning'
			case 'error':
				return 'danger'
		}
	})

	constructor() {
		afterNextRender(() => {
			if (isPlatformBrowser(this.platformId)) {
				this.browserReady.set(true)
			}
		})

		effect((onCleanup) => {
			if (!this.browserReady()) return
			if (this.externalRoomClient() || !this.collaborationEnabled()) {
				this.internalRoomClient.set(null)
				return
			}
			const client = new AngularFileRoomClient({
				orgSlug: this.orgSlug(),
				fileId: this.fileId(),
				personId: this.personId() || 'anonymous',
			})
			this.internalRoomClient.set(client)
			void client.start()
			onCleanup(() => {
				client.dispose()
				if (this.internalRoomClient() === client) {
					this.internalRoomClient.set(null)
				}
			})
		})

		this.destroyRef.onDestroy(() => {
			this.internalRoomClient()?.dispose()
		})
	}

	protected colorForActor(actorId: string): string {
		return actorColor(actorId)
	}

	protected onEditorContentChange(text: string): void {
		this.contentChanged.emit(text)
	}

	protected emitSave(): void {
		const text =
			this.editorDir()?.getMarkdownLikeText() ?? this.initialContent()
		this.saveRequested.emit(text)
	}

	protected requestCommentOnSelection(): void {
		const quote = this.selectedText().trim()
		const rev = this.revisionId()
		if (quote && rev) {
			this.commentRequested.emit({
				kind: 'text',
				start: '0',
				end: String(quote.length),
				quote: quote.slice(0, 2000),
				revisionId: rev,
			})
			return
		}
		this.commentRequested.emit({ kind: 'file' })
	}

	protected retryConnection(): void {
		this.roomClient()?.retry()
	}
}
