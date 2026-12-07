import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import {
	injectMutation,
	injectMutationState,
	QueryClient,
} from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodySelectComponent,
	KodyStackComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectFilteredPageQuery,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
	navigatePresentationParams,
} from '#angular/core/index.ts'
import {
	defaultEmailMessageView,
	isEmailMessageView,
	type EmailMessageView,
} from '#universal/email-message-view.ts'
import {
	emailDestinationsQuery,
	emailDetailQuery,
	emailListQuery,
	emailUsageQuery,
	type EmailListResponse,
	type EmailMessageSummary,
} from './operations-rpc.ts'

export type ClassifyEmailVariables = {
	orgSlug: string
	messageId: string
	classification?: 'inbox' | 'quarantined' | 'spam'
	archived?: boolean
}

export function applyOptimisticEmailClassification(
	messages: ReadonlyArray<EmailMessageSummary>,
	pending: ReadonlyArray<ClassifyEmailVariables>,
): ReadonlyArray<EmailMessageSummary> {
	if (pending.length === 0) return messages
	const byId = new Map<string, ClassifyEmailVariables>()
	for (const mutation of pending) {
		byId.set(mutation.messageId, mutation)
	}
	return messages.map((msg) => {
		const update = byId.get(msg.id)
		if (!update) return msg
		return {
			...msg,
			classification:
				update.classification !== undefined
					? update.classification
					: msg.classification,
			archived: update.archived !== undefined ? update.archived : msg.archived,
		}
	})
}

@Component({
	selector: 'kody-email-page',
	standalone: true,
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySelectComponent,
		KodyStackComponent,
		KodyToolbarComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.ops-page {
			display: grid;
			gap: var(--space-lg, 1.5rem);
		}
		.ops-grid {
			display: grid;
			gap: var(--space-md, 1rem);
			grid-template-columns: minmax(0, 1fr);
		}
		@media (min-width: 60rem) {
			.ops-grid {
				grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
				align-items: start;
			}
		}
		.ops-card {
			padding: var(--space-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
		}
		.ops-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--space-xs, 0.5rem);
		}
		.ops-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-sm, 0.75rem);
			padding: var(--space-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
			background: var(--color-surface);
			width: 100%;
			text-align: left;
			cursor: pointer;
			color: inherit;
		}
		.ops-row[data-selected='true'] {
			border-color: var(--color-primary);
		}
		.ops-meta {
			font-size: 0.875rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<div class="ops-page" data-testid="email-page">
			<kody-section
				title="Email"
				description="Agent mailbox, message classification, and notification destinations."
			>
				@if (isMissingGrant()) {
					<kody-alert tone="info">
						You do not currently have the <code>email:read</code> grant for
						<strong>@{{ orgSlug() }}</strong
						>.
					</kody-alert>
				} @else {
					<kody-toolbar [count]="messages().length + ' messages'">
						<div kodyToolbarSearch>
							<kody-input
								placeholder="Search email…"
								ariaLabel="Search email messages"
								[value]="searchQuery()"
								(valueChange)="updateFilter('q', $event)"
							/>
						</div>
						<div kodyToolbarControls>
							<kody-select
								ariaLabel="Mailbox view"
								[value]="viewFilter()"
								(valueChange)="updateFilter('view', $event)"
							>
								<option value="inbox">Inbox</option>
								<option value="quarantined">Quarantined</option>
								<option value="spam">Spam</option>
								<option value="archived">Archived</option>
								<option value="sent">Sent</option>
							</kody-select>
						</div>
					</kody-toolbar>

					@if (listQuery.isPending()) {
						<kody-loading-indicator label="Loading inbox" />
					} @else if (listQuery.isError()) {
						<kody-alert tone="error">
							{{ listQuery.error()?.message ?? 'Unable to load inbox.' }}
						</kody-alert>
					} @else {
						<div class="ops-grid">
							<div class="ops-card">
								@if (messages().length === 0) {
									<p class="ops-meta">No messages in this view.</p>
								} @else {
									<ul class="ops-list">
										@for (msg of messages(); track msg.id) {
											<li>
												<button
													type="button"
													class="ops-row"
													[attr.data-selected]="selectedMessageId() === msg.id"
													(click)="selectMessage(msg.id)"
												>
													<div>
														<strong>{{ msg.subject || '(No subject)' }}</strong>
														<div class="ops-meta">
															{{ msg.from_address || 'Unknown sender' }}
														</div>
													</div>
													<kody-inline gap="xs">
														@if (msg.classification) {
															<kody-badge tone="neutral">{{
																msg.classification
															}}</kody-badge>
														}
														@if (msg.archived) {
															<kody-badge tone="accent">Archived</kody-badge>
														}
													</kody-inline>
												</button>
											</li>
										}
									</ul>
								}
							</div>

							@if (detailQuery.data(); as detail) {
								<div class="ops-card" data-testid="email-detail">
									<kody-stack gap="md">
										<h3>{{ detail.subject || '(No subject)' }}</h3>
										<div class="ops-meta">
											From: {{ detail.from_address || 'Unknown' }} · To:
											{{ detail.to_address || 'Unknown' }}
										</div>
										<kody-inline gap="sm">
											<kody-button
												variant="secondary"
												size="sm"
												(clicked)="
													classify(detail.id, { archived: !detail.archived })
												"
											>
												{{ detail.archived ? 'Unarchive' : 'Archive' }}
											</kody-button>
											<kody-button
												variant="secondary"
												size="sm"
												(clicked)="
													classify(detail.id, { classification: 'spam' })
												"
											>
												Mark spam
											</kody-button>
											<kody-button
												variant="danger"
												size="sm"
												[pending]="deleteMutation.isPending()"
												pendingLabel="Deleting…"
												(clicked)="deleteMessage(detail.id)"
											>
												Delete
											</kody-button>
										</kody-inline>
									</kody-stack>
								</div>
							}
						</div>
					}

					<div class="ops-card" data-testid="email-destinations">
						<kody-stack gap="sm">
							<strong>Notification destinations</strong>
							@if (destinations().length === 0) {
								<p class="ops-meta">No additional destinations configured.</p>
							} @else {
								<ul class="ops-list">
									@for (dest of destinations(); track dest.id) {
										<li class="ops-row">
											<span>{{ dest.email }}</span>
											<kody-inline gap="xs">
												@if (dest.isDefault) {
													<kody-badge tone="accent">Default</kody-badge>
												}
												@if (!dest.verified) {
													<kody-badge tone="warning">Unverified</kody-badge>
												}
											</kody-inline>
										</li>
									}
								</ul>
							}
							<kody-inline gap="sm">
								<kody-field label="Add destination email">
									<kody-input
										type="email"
										placeholder="alerts@example.com"
										[value]="newDestinationEmail()"
										(valueChange)="newDestinationEmail.set($event)"
									/>
								</kody-field>
								<kody-button
									variant="secondary"
									size="sm"
									[pending]="addDestinationMutation.isPending()"
									pendingLabel="Adding…"
									(clicked)="submitAddDestination()"
								>
									Add
								</kody-button>
							</kody-inline>
						</kody-stack>
					</div>
				}
			</kody-section>
		</div>
	`,
})
export class EmailPageComponent {
	private readonly router = inject(Router)
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)

	private readonly queryParams = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})
	private readonly routeParams = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	readonly orgSlug = computed(
		() => this.scope().orgSlug ?? this.routeParams().get('orgSlug') ?? '',
	)
	readonly searchQuery = computed(() => this.queryParams().get('q') ?? '')
	readonly viewFilter = computed<EmailMessageView>(() => {
		const raw = this.queryParams().get('view')
		return isEmailMessageView(raw) ? raw : defaultEmailMessageView
	})
	readonly pageNumber = computed(() => {
		const parsed = Number.parseInt(this.queryParams().get('page') ?? '1', 10)
		return Number.isFinite(parsed) && parsed > 0 ? parsed : 1
	})
	readonly selectedMessageId = signal<string | null>(
		this.route.snapshot.paramMap.get('messageId') ??
			this.route.snapshot.queryParamMap.get('selected'),
	)
	readonly newDestinationEmail = signal('')

	// Parallel actor/org resource queries: list, detail, destinations, usage all start concurrently!
	readonly listQuery = injectFilteredPageQuery(
		() =>
			emailListQuery(this.scope().actorKey, {
				org: this.orgSlug() || null,
				query: this.searchQuery(),
				view: this.viewFilter(),
				page: this.pageNumber(),
				pageSize: 25,
			}),
		() => [this.scope().actorKey, this.orgSlug(), 'email-list'],
	)

	readonly detailQuery = injectPageQuery(() =>
		emailDetailQuery(this.scope().actorKey, {
			org: this.orgSlug() || null,
			messageId: this.selectedMessageId(),
		}),
	)

	readonly destinationsQuery = injectPageQuery(() =>
		emailDestinationsQuery(this.scope().actorKey, undefined),
	)

	readonly usageQuery = injectPageQuery(() =>
		emailUsageQuery(this.scope().actorKey, { org: this.orgSlug() || null }),
	)

	// Tracks in-flight optimistic classifications in QueryClient mutationCache so
	// optimistic state persists and reconciles cleanly even across unmount/remount!
	readonly pendingClassifications = injectMutationState<ClassifyEmailVariables>(
		() => ({
			filters: {
				mutationKey: ['email', 'classify', this.orgSlug()],
				status: 'pending',
			},
			select: (mutation) => mutation.state.variables as ClassifyEmailVariables,
		}),
	)

	readonly isMissingGrant = computed(() => {
		const data = this.listQuery.data()
		return Boolean(data && 'missingGrant' in data)
	})

	readonly messages = computed<ReadonlyArray<EmailMessageSummary>>(() => {
		const data = this.listQuery.data()
		if (!data || 'missingGrant' in data) return []
		const base = Array.isArray(data.messages) ? data.messages : []
		return applyOptimisticEmailClassification(
			base,
			this.pendingClassifications(),
		)
	})

	readonly destinations = computed(
		() => this.destinationsQuery.data()?.destinations ?? [],
	)

	readonly classifyMutation = injectMutation(() => ({
		mutationKey: ['email', 'classify', this.orgSlug()],
		mutationFn: (vars: ClassifyEmailVariables) =>
			this.rpc.call('email/classifyEmailMessage', 'POST', vars),
		onMutate: async (vars: ClassifyEmailVariables) => {
			const actorKey = this.scope().actorKey
			await this.queryClient.cancelQueries({
				queryKey: ['page', actorKey, 'loadEmailList'],
			})
			const previous = this.queryClient.getQueriesData<EmailListResponse>({
				queryKey: ['page', actorKey, 'loadEmailList'],
			})
			this.queryClient.setQueriesData<EmailListResponse>(
				{ queryKey: ['page', actorKey, 'loadEmailList'] },
				(old) => {
					if (!old || 'missingGrant' in old || !Array.isArray(old.messages)) {
						return old
					}
					return {
						...old,
						messages: applyOptimisticEmailClassification(old.messages, [vars]),
					}
				},
			)
			return { previous }
		},
		onError: (
			_error: unknown,
			_vars: ClassifyEmailVariables,
			context:
				| {
						previous: Array<
							[ReadonlyArray<unknown>, EmailListResponse | undefined]
						>
				  }
				| undefined,
		) => {
			if (!context?.previous) return
			for (const [key, data] of context.previous) {
				this.queryClient.setQueryData(key, data)
			}
		},
		onSettled: () => {
			const actorKey = this.scope().actorKey
			void this.queryClient.invalidateQueries({
				queryKey: ['page', actorKey, 'loadEmailList'],
			})
			void this.queryClient.invalidateQueries({
				queryKey: ['page', actorKey, 'loadEmailDetail'],
			})
		},
	}))

	readonly deleteMutation = injectMutation(() => ({
		mutationFn: (messageId: string) =>
			this.rpc.call('email/deleteEmailMessage', 'POST', {
				orgSlug: this.orgSlug() || undefined,
				messageId,
			}),
		onSuccess: () => {
			this.selectedMessageId.set(null)
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadEmailList'],
			})
		},
	}))

	readonly addDestinationMutation = injectMutation(() => ({
		mutationFn: (email: string) =>
			this.rpc.call('email/addEmailDestination', 'POST', { email }),
		onSuccess: () => {
			this.newDestinationEmail.set('')
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadEmailDestinations'],
			})
		},
	}))

	constructor() {
		effect(() => {
			this.head.applyHead({ title: `Email — @${this.orgSlug()} | Kody` })
		})
	}

	updateFilter(key: string, value: string): void {
		void navigatePresentationParams(this.router, this.route, {
			[key]: value || null,
		})
	}

	selectMessage(messageId: string): void {
		this.selectedMessageId.set(messageId)
	}

	classify(
		messageId: string,
		patch: {
			classification?: 'inbox' | 'quarantined' | 'spam'
			archived?: boolean
		},
	): void {
		this.classifyMutation.mutate({
			orgSlug: this.orgSlug(),
			messageId,
			...patch,
		})
	}

	deleteMessage(messageId: string): void {
		this.deleteMutation.mutate(messageId)
	}

	submitAddDestination(): void {
		const email = this.newDestinationEmail().trim()
		if (!email) return
		this.addDestinationMutation.mutate(email)
	}
}
