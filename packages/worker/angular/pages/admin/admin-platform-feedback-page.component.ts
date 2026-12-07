import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { injectMutation, QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodySelectComponent,
	KodyStackComponent,
	KodyTableComponent,
	KodyTextareaComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import type {
	AdminPlatformFeedbackDetail,
	AdminPlatformFeedbackListItem,
	AdminPlatformFeedbackLoaderData,
} from '#universal/loader-data.ts'
import {
	createBoundAdminPageQuery,
	loadAdminPlatformFeedbackRpc,
	resolveAdminAccessError,
	updateAdminPlatformFeedbackRpc,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminDate,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-platform-feedback-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodySelectComponent,
		KodyStackComponent,
		KodyTableComponent,
		KodyTextareaComponent,
		KodyToolbarComponent,
		AdminPageHeaderComponent,
		AdminQueryErrorComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.admin-panel {
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.admin-split {
			display: grid;
			grid-template-columns: minmax(0, 1.2fr) minmax(20rem, 1fr);
			gap: var(--spacing-lg, 1.5rem);
			align-items: start;
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
		@media (max-width: 1024px) {
			.admin-split {
				grid-template-columns: minmax(0, 1fr);
			}
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-platform-feedback-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Platform feedback"
					description="Triage user-submitted friction, bugs, suggestions, and cancellation feedback."
				/>

				<kody-toolbar [count]="countLabel()">
					<div kodyToolbarControls>
						<kody-inline gap="sm">
							<kody-select
								size="sm"
								ariaLabel="Filter feedback by status"
								[value]="statusFilter()"
								(valueChange)="statusFilter.set($event)"
							>
								<option value="open">Open</option>
								<option value="triaged">Triaged</option>
								<option value="resolved">Resolved</option>
								<option value="dismissed">Dismissed</option>
								<option value="all">All statuses</option>
							</kody-select>

							<kody-select
								size="sm"
								ariaLabel="Filter feedback by category"
								[value]="categoryFilter()"
								(valueChange)="categoryFilter.set($event)"
							>
								<option value="all">All categories</option>
								<option value="friction">Friction</option>
								<option value="bug">Bug</option>
								<option value="experience">Experience</option>
								<option value="suggestion">Suggestion</option>
								<option value="cancellation">Cancellation</option>
								<option value="other">Other</option>
							</kody-select>
						</kody-inline>
					</div>
				</kody-toolbar>

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading platform feedback" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load platform feedback."
						(retry)="query.refetch()"
					/>
				} @else if (payload(); as data) {
					<div [class.admin-split]="!!selectedDetail()">
						<div class="admin-panel">
							@if (data.feedback.length === 0) {
								<p class="admin-muted">
									No feedback submissions match the current filters.
								</p>
							} @else {
								<kody-table>
									<thead>
										<tr>
											<th scope="col">Summary</th>
											<th scope="col">Category</th>
											<th scope="col">Status</th>
											<th scope="col">Submitted</th>
										</tr>
									</thead>
									<tbody>
										@for (item of data.feedback; track item.id) {
											<tr>
												<td>
													<kody-button
														variant="ghost"
														size="xs"
														(clicked)="selectFeedback(item.id)"
													>
														{{ item.summary_untrusted }}
													</kody-button>
												</td>
												<td>
													<kody-badge tone="neutral">{{
														item.category
													}}</kody-badge>
												</td>
												<td>
													<kody-badge [tone]="statusTone(item.status)">
														{{ item.status }}
													</kody-badge>
												</td>
												<td>{{ formatDate(item.created_at) }}</td>
											</tr>
										}
									</tbody>
								</kody-table>
							}
						</div>

						@if (selectedDetail(); as detail) {
							<aside class="admin-panel">
								<kody-inline justify="between" gap="sm">
									<h2 style="margin: 0">{{ detail.summary_untrusted }}</h2>
									<kody-button
										variant="ghost"
										size="xs"
										(clicked)="selectFeedback(null)"
									>
										Close
									</kody-button>
								</kody-inline>
								<p style="margin: 0; white-space: pre-wrap">
									{{ detail.details_untrusted }}
								</p>
								<kody-field label="Status">
									<kody-select
										size="sm"
										[value]="editStatus()"
										(valueChange)="setEditStatus($event)"
									>
										<option value="open">Open</option>
										<option value="triaged">Triaged</option>
										<option value="resolved">Resolved</option>
										<option value="dismissed">Dismissed</option>
									</kody-select>
								</kody-field>
								<kody-field label="Admin note">
									<kody-textarea
										[rows]="3"
										[value]="editAdminNote()"
										(valueChange)="editAdminNote.set($event)"
									/>
								</kody-field>
								<kody-field label="Resolution note">
									<kody-textarea
										[rows]="3"
										[value]="editResolutionNote()"
										(valueChange)="editResolutionNote.set($event)"
									/>
								</kody-field>
								<kody-inline gap="sm">
									<kody-button
										variant="primary"
										size="sm"
										[pending]="updateMutation.isPending()"
										(clicked)="saveFeedback(detail.id)"
									>
										Save triage update
									</kody-button>
								</kody-inline>
							</aside>
						}
					</div>
				}
			}
		</kody-stack>
	`,
})
export class AdminPlatformFeedbackPageComponent {
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly formatDate = formatAdminDate
	protected readonly statusFilter = signal<string>('open')
	protected readonly categoryFilter = signal<string>('all')
	protected readonly selectedId = signal<string | null>(null)
	protected readonly editStatus =
		signal<AdminPlatformFeedbackListItem['status']>('triaged')
	protected readonly editAdminNote = signal('')
	protected readonly editResolutionNote = signal('')
	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		{
			status?: AdminPlatformFeedbackListItem['status'] | null
			category?: AdminPlatformFeedbackListItem['category'] | null
			selectedId?: string | null
		},
		AdminPageEnvelope<AdminPlatformFeedbackLoaderData>
	>('loadAdminPlatformFeedback', loadAdminPlatformFeedbackRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, {
			status:
				this.statusFilter() === 'all'
					? null
					: (this.statusFilter() as AdminPlatformFeedbackListItem['status']),
			category:
				this.categoryFilter() === 'all'
					? null
					: (this.categoryFilter() as AdminPlatformFeedbackListItem['category']),
			selectedId: this.selectedId(),
		}),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly payload = computed<AdminPlatformFeedbackLoaderData | null>(
		() => {
			const data = this.query.data()
			if (!data || data.forbidden) return null
			return data.payload
		},
	)

	protected readonly selectedDetail =
		computed<AdminPlatformFeedbackDetail | null>(
			() => this.payload()?.selectedFeedback ?? null,
		)

	protected readonly countLabel = computed(() => {
		const data = this.payload()
		if (!data) return undefined
		return `${data.feedback.length} of ${data.total} items`
	})

	protected readonly updateMutation = injectMutation(() => ({
		mutationFn: (input: {
			id: string
			status: AdminPlatformFeedbackListItem['status']
			adminNote?: string
			resolutionNote?: string
		}) =>
			this.rpc.call<
				typeof input,
				{ ok: true; feedback?: AdminPlatformFeedbackDetail }
			>(
				updateAdminPlatformFeedbackRpc.id,
				updateAdminPlatformFeedbackRpc.method,
				input,
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Feedback triage updated.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminPlatformFeedback'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to update feedback.',
			})
		},
	}))

	constructor() {
		effect(() => {
			const data = this.query.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Platform Feedback | Admin | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})

		effect(() => {
			const detail = this.selectedDetail()
			if (!detail) return
			this.editStatus.set(detail.status)
			this.editAdminNote.set(detail.admin_note ?? '')
			this.editResolutionNote.set(detail.resolution_note ?? '')
		})
	}

	protected statusTone(
		status: AdminPlatformFeedbackListItem['status'],
	): 'warning' | 'accent' | 'neutral' {
		if (status === 'open') return 'warning'
		if (status === 'resolved') return 'accent'
		return 'neutral'
	}

	protected selectFeedback(id: string | null): void {
		this.selectedId.set(id)
	}

	protected setEditStatus(value: string): void {
		const next: AdminPlatformFeedbackListItem['status'] =
			value === 'open' ||
			value === 'triaged' ||
			value === 'resolved' ||
			value === 'dismissed'
				? value
				: 'triaged'
		this.editStatus.set(next)
	}

	protected saveFeedback(id: string): void {
		this.updateMutation.mutate({
			id,
			status: this.editStatus(),
			adminNote: this.editAdminNote(),
			resolutionNote: this.editResolutionNote(),
		})
	}
}
