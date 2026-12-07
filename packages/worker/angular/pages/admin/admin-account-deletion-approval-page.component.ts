import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import { injectMutation } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyCheckboxComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	canApproveAdminAccountDeletion,
	describeAdminAccountDeletionAcknowledgement,
	type AdminAccountDeletionSummary,
} from '#universal/admin-account-deletion.ts'
import {
	approveAdminAccountDeletionRpc,
	createBoundAdminPageQuery,
	loadAdminAccountDeletionRpc,
	resolveAdminAccessError,
	type AdminAccountDeletionLoaderData,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminCurrencyMicroUsd,
	formatAdminDate,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-account-deletion-approval-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyCheckboxComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodyStackComponent,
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
			max-width: 48rem;
		}
		.admin-meta-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
			gap: var(--spacing-sm, 0.75rem);
			margin: 0;
		}
		.admin-meta-label {
			font-size: 0.75rem;
			color: var(--color-text-muted);
		}
		.admin-meta-value {
			margin: 0;
			font-weight: 600;
		}
		.admin-ack-row {
			display: flex;
			align-items: flex-start;
			gap: var(--spacing-sm, 0.75rem);
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-account-deletion-approval-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Delete account"
					description="Review this account, then approve the hard delete. Nothing is removed until you approve."
				/>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading deletion approval" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load account deletion approval."
						(retry)="query.refetch()"
					/>
				} @else if (payload(); as data) {
					<div class="admin-panel">
						<kody-section title="Account" [headingLevel]="4">
							@switch (data.approval.status) {
								@case ('missing') {
									<kody-alert tone="error">
										This approval link is not valid.
									</kody-alert>
								}
								@case ('expired') {
									<kody-alert tone="error">
										This approval link has expired. Request a new one.
									</kody-alert>
								}
								@case ('consumed') {
									<kody-alert tone="info">
										This deletion was already approved.
									</kody-alert>
								}
								@case ('pending') {
									@if (approveMutation.isSuccess()) {
										<kody-alert tone="info" role="status">
											Deleted @{{ approveMutation.data()?.handle }}. The handle
											can be registered again.
										</kody-alert>
									} @else if (summary(); as sum) {
										<dl class="admin-meta-grid">
											<div>
												<dt class="admin-meta-label">Handle</dt>
												<dd class="admin-meta-value">@{{ sum.handle }}</dd>
											</div>
											<div>
												<dt class="admin-meta-label">Email</dt>
												<dd class="admin-meta-value">{{ sum.email }}</dd>
											</div>
											<div>
												<dt class="admin-meta-label">Plan</dt>
												<dd class="admin-meta-value">{{ sum.plan }}</dd>
											</div>
											<div>
												<dt class="admin-meta-label">Credit balance</dt>
												<dd class="admin-meta-value">
													{{ formatCurrency(sum.creditBalanceMicroUsd) }}
												</dd>
											</div>
											<div>
												<dt class="admin-meta-label">Created</dt>
												<dd class="admin-meta-value">
													{{ formatDate(sum.createdAt) }}
												</dd>
											</div>
											<div>
												<dt class="admin-meta-label">Packages / Jobs</dt>
												<dd class="admin-meta-value">
													{{ sum.counts.packages }} / {{ sum.counts.jobs }}
												</dd>
											</div>
										</dl>

										@if (sum.deletionBlocked; as blocked) {
											<kody-alert tone="error">{{ blocked }}</kody-alert>
										}

										@if (sum.acknowledgementReasons.length > 0) {
											<kody-alert tone="error">
												<ul style="margin: 0; padding-left: 1.25rem">
													@for (
														reason of sum.acknowledgementReasons;
														track reason
													) {
														<li>{{ describeReason(sum, reason) }}</li>
													}
												</ul>
											</kody-alert>
										}

										<p class="admin-muted">
											Deleting removes this person, their personal organization,
											and the handle. Organizations they do not solely own stay,
											including other members and their data.
										</p>

										@if (sum.acknowledgementRequired) {
											<label class="admin-ack-row">
												<kody-checkbox
													[checked]="acknowledged()"
													(checkedChange)="acknowledged.set($event)"
												/>
												<span
													>I acknowledge the consequences listed above.</span
												>
											</label>
										}

										@if (approveMutation.isError()) {
											<kody-alert tone="error" role="alert">
												{{
													approveMutation.error()?.message ??
														'Unable to delete the account.'
												}}
											</kody-alert>
										}

										<kody-inline gap="sm">
											<kody-button href="/admin/users" variant="secondary">
												Cancel
											</kody-button>
											<kody-button
												variant="danger"
												[disabled]="!canApprove()"
												[pending]="approveMutation.isPending()"
												testId="admin-account-deletion-approve"
												(clicked)="approveDeletion()"
											>
												Approve
											</kody-button>
										</kody-inline>
									}
								}
							}
						</kody-section>
					</div>
				}
			}
		</kody-stack>
	`,
})
export class AdminAccountDeletionApprovalPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly formatDate = formatAdminDate
	protected readonly formatCurrency = formatAdminCurrencyMicroUsd
	protected readonly describeReason =
		describeAdminAccountDeletionAcknowledgement
	protected readonly acknowledged = signal(false)

	protected readonly approvalId = computed(
		() => this.paramMap().get('approvalId') ?? '',
	)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		{ approvalId: string },
		AdminPageEnvelope<AdminAccountDeletionLoaderData>
	>('loadAdminAccountDeletion', loadAdminAccountDeletionRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, {
			approvalId: this.approvalId(),
		}),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly payload = computed<AdminAccountDeletionLoaderData | null>(
		() => {
			const data = this.query.data()
			if (!data || data.forbidden) return null
			return data.payload
		},
	)

	protected readonly summary = computed<AdminAccountDeletionSummary | null>(
		() => {
			const approval = this.payload()?.approval
			if (!approval || approval.status !== 'pending') return null
			return approval.summary
		},
	)

	protected readonly approveMutation = injectMutation(() => ({
		mutationFn: () =>
			this.rpc.call<
				{ approvalId: string; acknowledge: boolean },
				{ ok: true; handle: string }
			>(
				approveAdminAccountDeletionRpc.id,
				approveAdminAccountDeletionRpc.method,
				{
					approvalId: this.approvalId(),
					acknowledge: this.acknowledged(),
				},
			),
	}))

	protected readonly canApprove = computed(() => {
		const sum = this.summary()
		if (!sum) return false
		return canApproveAdminAccountDeletion({
			acknowledgementRequired: sum.acknowledgementRequired,
			acknowledged: this.acknowledged(),
			pending: this.approveMutation.isPending(),
			deletionBlocked: sum.deletionBlocked,
		})
	})

	constructor() {
		effect(() => {
			const data = this.query.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Delete Account Approval | Admin | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected approveDeletion(): void {
		if (!this.canApprove()) return
		this.approveMutation.mutate()
	}
}
