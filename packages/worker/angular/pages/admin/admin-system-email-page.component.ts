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
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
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
import type { EmailMessageView } from '#universal/email-message-view.ts'
import type { AdminSystemEmailLoaderData } from '#universal/loader-data.ts'
import {
	archiveAdminSystemEmailRpc,
	createBoundAdminPageQuery,
	loadAdminSystemEmailRpc,
	resolveAdminAccessError,
	sendAdminTestSystemEmailRpc,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminBytes,
	formatAdminDate,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-system-email-page',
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
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
		.admin-code {
			font-family: var(--font-mono, monospace);
			font-size: 0.8rem;
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-system-email-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="System email"
					description="Inspect inbound system mailbox messages and send diagnostic test emails."
				/>

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				<div class="admin-panel">
					<kody-section
						title="Send test system email"
						description="Preview and send a diagnostic template message to a verified recipient."
						[headingLevel]="4"
					>
						<kody-inline gap="md" align="end">
							<kody-field label="Recipient">
								<kody-input
									type="email"
									size="sm"
									placeholder="ops@kody.dev"
									[value]="testTo()"
									(valueChange)="testTo.set($event)"
								/>
							</kody-field>
							<kody-field label="Template">
								<kody-select
									size="sm"
									[value]="testTemplate()"
									(valueChange)="testTemplate.set($event)"
								>
									<option value="diagnostic">Diagnostic plain text</option>
									<option value="verification">Email verification</option>
									<option value="security-alert">Security alert</option>
								</kody-select>
							</kody-field>
							<kody-field label="Subject">
								<kody-input
									size="sm"
									placeholder="Kody system email test"
									[value]="testSubject()"
									(valueChange)="testSubject.set($event)"
								/>
							</kody-field>
						</kody-inline>
						<kody-field label="Message body">
							<kody-textarea
								[rows]="3"
								placeholder="Test payload…"
								[value]="testBody()"
								(valueChange)="testBody.set($event)"
							/>
						</kody-field>
						<kody-inline gap="sm">
							<kody-button
								variant="primary"
								size="sm"
								[disabled]="!testTo().trim() || !testSubject().trim()"
								[pending]="sendTestMutation.isPending()"
								(clicked)="sendTestEmail()"
							>
								Send test email
							</kody-button>
						</kody-inline>
					</kody-section>
				</div>

				<kody-toolbar [count]="countLabel()">
					<div kodyToolbarControls>
						<kody-select
							size="sm"
							ariaLabel="Mailbox view"
							[value]="view()"
							(valueChange)="setView($event)"
						>
							<option value="inbox">Inbox</option>
							<option value="archived">Archived</option>
							<option value="all">All</option>
						</kody-select>
					</div>
				</kody-toolbar>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading system email" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load system email."
						(retry)="query.refetch()"
					/>
				} @else if (payload(); as data) {
					<div class="admin-panel">
						<kody-inline gap="sm">
							<span class="admin-muted">System locals:</span>
							@for (local of data.systemLocals; track local) {
								<kody-badge tone="neutral">{{ local }}</kody-badge>
							}
						</kody-inline>

						@if (data.messages.length === 0) {
							<p class="admin-muted">No system email messages in this view.</p>
						} @else {
							<kody-table>
								<thead>
									<tr>
										<th scope="col">Inbox</th>
										<th scope="col">From</th>
										<th scope="col">Subject</th>
										<th scope="col">Size</th>
										<th scope="col">Received</th>
										<th scope="col">Actions</th>
									</tr>
								</thead>
								<tbody>
									@for (msg of data.messages; track msg.id) {
										<tr>
											<td>
												<code class="admin-code">{{
													msg.inbox_local_part
												}}</code>
											</td>
											<td>
												{{ msg.from_address || msg.envelope_from || '—' }}
											</td>
											<td>{{ msg.subject || '(No subject)' }}</td>
											<td>{{ formatBytes(msg.raw_size) }}</td>
											<td>
												{{ formatDate(msg.received_at || msg.created_at) }}
											</td>
											<td>
												@if (!msg.archived_at) {
													<kody-button
														variant="ghost"
														size="xs"
														[pending]="archiveMutation.isPending()"
														(clicked)="archiveMessage(msg.id)"
													>
														Archive
													</kody-button>
												} @else {
													<kody-badge tone="neutral">Archived</kody-badge>
												}
											</td>
										</tr>
									}
								</tbody>
							</kody-table>
						}
					</div>
				}
			}
		</kody-stack>
	`,
})
export class AdminSystemEmailPageComponent {
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly formatDate = formatAdminDate
	protected readonly formatBytes = formatAdminBytes
	protected readonly view = signal<EmailMessageView>('inbox')
	protected readonly testTo = signal('')
	protected readonly testTemplate = signal('diagnostic')
	protected readonly testSubject = signal('Kody system email check')
	protected readonly testBody = signal(
		'Diagnostic test message sent from Kody Admin Console.',
	)
	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		{ view?: EmailMessageView },
		AdminPageEnvelope<AdminSystemEmailLoaderData>
	>('loadAdminSystemEmail', loadAdminSystemEmailRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, { view: this.view() }),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly payload = computed<AdminSystemEmailLoaderData | null>(
		() => {
			const data = this.query.data()
			if (!data || data.forbidden) return null
			return data.payload
		},
	)

	protected readonly countLabel = computed(() => {
		const data = this.payload()
		if (!data) return undefined
		return `${data.messages.length} of ${data.total} messages`
	})

	protected readonly sendTestMutation = injectMutation(() => ({
		mutationFn: (input: {
			to: string
			template: string
			subject: string
			body: string
		}) =>
			this.rpc.call<typeof input, { ok: true; messageId?: string }>(
				sendAdminTestSystemEmailRpc.id,
				sendAdminTestSystemEmailRpc.method,
				input,
			),
		onSuccess: (res) => {
			this.notice.set({
				tone: 'info',
				text: res.messageId
					? `Test email queued (${res.messageId}).`
					: 'Test email sent.',
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to send test email.',
			})
		},
	}))

	protected readonly archiveMutation = injectMutation(() => ({
		mutationFn: (messageId: string) =>
			this.rpc.call<{ messageId: string }, { ok: true }>(
				archiveAdminSystemEmailRpc.id,
				archiveAdminSystemEmailRpc.method,
				{ messageId },
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Message archived.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminSystemEmail'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to archive message.',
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
					title: 'System Email | Admin | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected setView(value: string): void {
		if (value === 'archived' || value === 'all' || value === 'inbox') {
			this.view.set(value)
		}
	}

	protected sendTestEmail(): void {
		const to = this.testTo().trim()
		const subject = this.testSubject().trim()
		if (!to || !subject) return
		this.sendTestMutation.mutate({
			to,
			template: this.testTemplate(),
			subject,
			body: this.testBody(),
		})
	}

	protected archiveMessage(messageId: string): void {
		this.archiveMutation.mutate(messageId)
	}
}
