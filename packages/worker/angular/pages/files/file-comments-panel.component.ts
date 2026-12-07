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
	KodyStackComponent,
	KodyTabComponent,
	KodyTabListComponent,
	KodyTabPanelComponent,
	KodyTabsComponent,
	KodyTextareaComponent,
} from '#angular/components/index.ts'
import { commentAnchorLabel } from '#universal/comment-anchor-label.ts'
import type {
	CollaborationActor,
	CommentAnchor,
	CommentCommand,
	FileComment,
	FileThread,
} from '#universal/file-collaboration.ts'

function formatRelativeTime(iso: string): string {
	const parsed = Date.parse(iso)
	if (Number.isNaN(parsed)) return ''
	const minutes = Math.max(0, Math.floor((Date.now() - parsed) / 60_000))
	if (minutes < 1) return 'Just now'
	if (minutes < 60) return `${minutes}m ago`
	if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`
	if (minutes < 10_080) return `${Math.floor(minutes / 1440)}d ago`
	return new Date(parsed).toLocaleDateString('en-US', {
		month: 'short',
		day: 'numeric',
	})
}

@Component({
	selector: 'kody-file-comments-panel',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyStackComponent,
		KodyTabComponent,
		KodyTabListComponent,
		KodyTabPanelComponent,
		KodyTabsComponent,
		KodyTextareaComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			min-height: 0;
			gap: var(--spacing-sm, 0.75rem);
		}
		.comments-panel {
			display: grid;
			gap: var(--spacing-md, 1rem);
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
		}
		.comments-header {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-sm, 0.5rem);
		}
		.comments-title {
			margin: 0;
			font-size: 0.9375rem;
			font-weight: 600;
		}
		.thread-card {
			display: grid;
			gap: var(--spacing-sm, 0.5rem);
			padding: var(--spacing-sm, 0.75rem);
			border: 1px solid var(--color-border-subtle);
			border-radius: 0.625rem;
			background: var(--color-background);
		}
		.thread-card--resolved {
			opacity: 0.78;
		}
		.thread-comment {
			display: grid;
			gap: 0.25rem;
			padding-top: 0.5rem;
			border-top: 1px solid var(--color-border-subtle);
		}
		.thread-comment:first-of-type {
			padding-top: 0;
			border-top: 0;
		}
		.comment-meta {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: 0.5rem;
			font-size: 0.75rem;
			color: var(--color-text-muted);
		}
		.comment-author {
			font-weight: 600;
			color: var(--color-text);
		}
		.comment-body {
			margin: 0;
			font-size: 0.84rem;
			line-height: 1.5;
			white-space: pre-wrap;
			overflow-wrap: anywhere;
		}
		.mention-bar {
			display: flex;
			flex-wrap: wrap;
			gap: 0.25rem;
		}
		.composer-box {
			display: grid;
			gap: var(--spacing-xs, 0.5rem);
			padding: var(--spacing-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: 0.625rem;
			background: var(--color-background);
		}
	`,
	template: `
		<aside class="comments-panel" aria-label="File comments and threads">
			<div class="comments-header">
				<kody-inline gap="xs" align="center">
					<kody-icon name="message" size="16px" />
					<h3 class="comments-title">Comments</h3>
					<kody-badge tone="neutral">{{ openThreads().length }}</kody-badge>
				</kody-inline>
				<kody-button
					size="xs"
					variant="ghost"
					ariaLabel="Close comments panel"
					(clicked)="closed.emit()"
				>
					<kody-icon name="close" size="14px" />
				</kody-button>
			</div>

			@if (errorMessage(); as err) {
				<kody-alert tone="error">{{ err }}</kody-alert>
			}

			@if (canComment()) {
				<div class="composer-box">
					<kody-inline justify="between" align="center" gap="xs">
						<kody-badge tone="accent">
							Anchor: {{ anchorLabel(activeAnchor()) }}
						</kody-badge>
						@if (pendingAnchor()) {
							<kody-button
								size="xs"
								variant="ghost"
								(clicked)="clearPendingAnchor.emit()"
							>
								Reset anchor
							</kody-button>
						}
					</kody-inline>

					<kody-textarea
						[rows]="3"
						placeholder="Start a thread… Use @name to mention collaborators"
						ariaLabel="New comment"
						[value]="newThreadBody()"
						(valueChange)="newThreadBody.set($event)"
					/>

					@if (mentionSuggestions().length > 0) {
						<div class="mention-bar" aria-label="Mention suggestions">
							@for (name of mentionSuggestions(); track name) {
								<kody-button
									size="xs"
									variant="ghost"
									(clicked)="insertMention(name)"
								>
									@{{ name }}
								</kody-button>
							}
						</div>
					}

					<kody-inline justify="end" gap="xs">
						<kody-button
							size="xs"
							variant="primary"
							[disabled]="!newThreadBody().trim() || submitting()"
							[pending]="submitting()"
							pendingLabel="Posting…"
							(clicked)="createThread()"
						>
							Post comment
						</kody-button>
					</kody-inline>
				</div>
			}

			<kody-tabs
				[activeTab]="activeTab()"
				(activeTabChange)="
					activeTab.set($event === 'resolved' ? 'resolved' : 'open')
				"
				size="md"
			>
				<kody-tab-list ariaLabel="Filter comment threads">
					<kody-tab name="open">Open ({{ openThreads().length }})</kody-tab>
					<kody-tab name="resolved">
						Resolved ({{ resolvedThreads().length }})
					</kody-tab>
				</kody-tab-list>

				<kody-tab-panel name="open">
					@if (openThreads().length === 0) {
						<kody-alert tone="info">No open comment threads yet.</kody-alert>
					} @else {
						<kody-stack gap="sm">
							@for (thread of openThreads(); track thread.id) {
								<article class="thread-card">
									<kody-inline justify="between" align="center" gap="xs">
										<kody-badge tone="neutral">
											{{ anchorLabel(thread.anchor) }}
										</kody-badge>
										@if (canComment()) {
											<kody-button
												size="xs"
												variant="ghost"
												(clicked)="toggleResolve(thread, true)"
											>
												<kody-icon name="check" size="13px" />
												Resolve
											</kody-button>
										}
									</kody-inline>

									@for (
										comment of commentsForThread(thread.id);
										track comment.id
									) {
										<div class="thread-comment">
											<div class="comment-meta">
												<span class="comment-author">
													{{ comment.author.name }}
													@if (comment.author.kind === 'agent') {
														<kody-badge tone="accent">Agent</kody-badge>
													}
												</span>
												<span>{{ relativeTime(comment.createdAt) }}</span>
											</div>
											<p class="comment-body">
												{{ comment.deletedAt ? '(deleted)' : comment.body }}
											</p>
										</div>
									}

									@if (canComment()) {
										@if (replyingThreadId() === thread.id) {
											<kody-stack gap="xs">
												<kody-textarea
													[rows]="2"
													placeholder="Write a reply…"
													ariaLabel="Reply to thread"
													[value]="replyDraft()"
													(valueChange)="replyDraft.set($event)"
												/>
												<kody-inline justify="end" gap="xs">
													<kody-button
														size="xs"
														variant="ghost"
														(clicked)="cancelReply()"
													>
														Cancel
													</kody-button>
													<kody-button
														size="xs"
														variant="primary"
														[disabled]="!replyDraft().trim() || submitting()"
														(clicked)="submitReply(thread.id)"
													>
														Reply
													</kody-button>
												</kody-inline>
											</kody-stack>
										} @else {
											<kody-inline justify="start">
												<kody-button
													size="xs"
													variant="ghost"
													(clicked)="startReply(thread.id)"
												>
													Reply
												</kody-button>
											</kody-inline>
										}
									}
								</article>
							}
						</kody-stack>
					}
				</kody-tab-panel>

				<kody-tab-panel name="resolved">
					@if (resolvedThreads().length === 0) {
						<kody-alert tone="info">No resolved threads.</kody-alert>
					} @else {
						<kody-stack gap="sm">
							@for (thread of resolvedThreads(); track thread.id) {
								<article class="thread-card thread-card--resolved">
									<kody-inline justify="between" align="center" gap="xs">
										<kody-badge tone="accent">
											Resolved · {{ anchorLabel(thread.anchor) }}
										</kody-badge>
										@if (canComment()) {
											<kody-button
												size="xs"
												variant="ghost"
												(clicked)="toggleResolve(thread, false)"
											>
												Reopen
											</kody-button>
										}
									</kody-inline>

									@for (
										comment of commentsForThread(thread.id);
										track comment.id
									) {
										<div class="thread-comment">
											<div class="comment-meta">
												<span class="comment-author">
													{{ comment.author.name }}
												</span>
												<span>{{ relativeTime(comment.createdAt) }}</span>
											</div>
											<p class="comment-body">
												{{ comment.deletedAt ? '(deleted)' : comment.body }}
											</p>
										</div>
									}
								</article>
							}
						</kody-stack>
					}
				</kody-tab-panel>
			</kody-tabs>
		</aside>
	`,
})
export class FileCommentsPanelComponent {
	readonly threads = input<ReadonlyArray<FileThread>>([])
	readonly comments = input<ReadonlyArray<FileComment>>([])
	readonly participants = input<ReadonlyArray<CollaborationActor>>([])
	readonly canComment = input<boolean>(false)
	readonly pendingAnchor = input<CommentAnchor | null>(null)
	readonly submitting = input<boolean>(false)
	readonly errorMessage = input<string>('')

	readonly commandSubmitted = output<CommentCommand>()
	readonly clearPendingAnchor = output<void>()
	readonly closed = output<void>()

	protected readonly activeTab = signal<'open' | 'resolved'>('open')
	protected readonly newThreadBody = signal('')
	protected readonly replyingThreadId = signal<string | null>(null)
	protected readonly replyDraft = signal('')

	protected readonly activeAnchor = computed<CommentAnchor>(
		() => this.pendingAnchor() ?? { kind: 'file' },
	)

	protected readonly openThreads = computed(() =>
		this.threads().filter((thread) => !thread.resolvedAt),
	)

	protected readonly resolvedThreads = computed(() =>
		this.threads().filter((thread) => Boolean(thread.resolvedAt)),
	)

	protected readonly mentionSuggestions = computed(() => {
		const seen = new Set<string>()
		const names: Array<string> = []
		for (const actor of this.participants()) {
			const clean = actor.name.replace(/’s agent$/, '').replace(/\s+/g, '')
			if (/^[a-zA-Z0-9_-]+$/.test(clean) && !seen.has(clean)) {
				seen.add(clean)
				names.push(clean)
			}
			if (names.length >= 6) break
		}
		return names
	})

	protected anchorLabel(anchor: CommentAnchor): string {
		return commentAnchorLabel(anchor)
	}

	protected relativeTime(iso: string): string {
		return formatRelativeTime(iso)
	}

	protected commentsForThread(threadId: string): Array<FileComment> {
		return this.comments()
			.filter((comment) => comment.threadId === threadId)
			.slice()
			.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
	}

	protected insertMention(handle: string): void {
		const current = this.newThreadBody()
		const suffix = current && !current.endsWith(' ') ? ' ' : ''
		this.newThreadBody.set(`${current}${suffix}@${handle} `)
	}

	protected createThread(): void {
		const body = this.newThreadBody().trim()
		if (!body) return
		this.commandSubmitted.emit({
			kind: 'create',
			operationId: crypto.randomUUID(),
			threadId: crypto.randomUUID(),
			commentId: crypto.randomUUID(),
			anchor: this.activeAnchor(),
			body,
		})
		this.newThreadBody.set('')
		this.clearPendingAnchor.emit()
	}

	protected startReply(threadId: string): void {
		this.replyingThreadId.set(threadId)
		this.replyDraft.set('')
	}

	protected cancelReply(): void {
		this.replyingThreadId.set(null)
		this.replyDraft.set('')
	}

	protected submitReply(threadId: string): void {
		const body = this.replyDraft().trim()
		if (!body) return
		this.commandSubmitted.emit({
			kind: 'reply',
			operationId: crypto.randomUUID(),
			threadId,
			commentId: crypto.randomUUID(),
			body,
		})
		this.cancelReply()
	}

	protected toggleResolve(thread: FileThread, resolved: boolean): void {
		this.commandSubmitted.emit({
			kind: 'resolve',
			operationId: crypto.randomUUID(),
			threadId: thread.id,
			expectedVersion: thread.version,
			resolved,
		})
	}
}
