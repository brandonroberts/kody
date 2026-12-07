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
import {
	injectMutation,
	injectQuery,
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
	KodySiteLinkComponent,
	KodyStackComponent,
	KodyTableComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	createBoundAdminPageQuery,
	loadAdminOrgRpc,
	readAdminFileStorageQuotaRpc,
	resolveAdminAccessError,
	updateAdminFileStorageQuotaRpc,
	type AdminFileStorageQuotaData,
	type AdminOrgDetailPayload,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminCurrencyMicroUsd,
	formatAdminDate,
	formatAdminOrgRole,
	formatAdminPlanLabel,
} from './admin-shared.ts'

const BYTES_PER_MIB = 1024 * 1024

@Component({
	selector: 'kody-admin-org-detail-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
		KodyTableComponent,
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
		.admin-meta-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
			gap: var(--spacing-md, 1rem);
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
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-org-detail-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					[title]="pageTitle()"
					description="Organization plan, seats, members, credit wallet, and file storage quota override."
				>
					<kody-button
						kodyAdminHeaderActions
						href="/admin/orgs"
						variant="secondary"
						size="sm"
					>
						All organizations
					</kody-button>
				</kody-admin-page-header>

				@if (orgQuery.isPending()) {
					<kody-loading-indicator label="Loading organization" />
				} @else if (orgQuery.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="orgQuery.error()"
						fallbackMessage="Unable to load organization details."
						(retry)="orgQuery.refetch()"
					/>
				} @else if (detail(); as orgData) {
					<div class="admin-panel">
						<dl class="admin-meta-grid">
							<div>
								<dt class="admin-meta-label">Kind</dt>
								<dd class="admin-meta-value">{{ orgData.org.kind }}</dd>
							</div>
							<div>
								<dt class="admin-meta-label">Effective plan</dt>
								<dd class="admin-meta-value">
									{{ formatPlan(orgData.plan.effectivePlan) }}
									({{ orgData.plan.entitlementLadder }})
								</dd>
							</div>
							<div>
								<dt class="admin-meta-label">Seats</dt>
								<dd class="admin-meta-value">
									{{ orgData.seats.live }} live ·
									{{ orgData.seats.billingOnly }} billing-only
								</dd>
							</div>
							<div>
								<dt class="admin-meta-label">Teams</dt>
								<dd class="admin-meta-value">{{ orgData.teamsCount }}</dd>
							</div>
							<div>
								<dt class="admin-meta-label">Wallet balance</dt>
								<dd class="admin-meta-value">
									{{ formatCurrency(orgData.wallet.balanceMicroUsd) }}
								</dd>
							</div>
							<div>
								<dt class="admin-meta-label">Created</dt>
								<dd class="admin-meta-value">
									{{ formatDate(orgData.org.createdAt) }}
								</dd>
							</div>
						</dl>
						@if (orgData.softDelete?.deletedAt) {
							<kody-alert tone="error">
								Soft-deleted at
								{{ formatDate(orgData.softDelete?.deletedAt) }}. Restore
								deadline: {{ formatDate(orgData.softDelete?.restoreDeadline) }}.
							</kody-alert>
						}
					</div>

					<div class="admin-panel">
						<kody-section
							title="File storage quota"
							description="Override included file storage (MiB) for this organization or revert to the platform default."
							[headingLevel]="4"
						>
							@if (quotaQuery.isPending()) {
								<p class="admin-muted">Loading quota…</p>
							} @else if (quotaQuery.isError()) {
								<kody-alert tone="error">
									{{
										quotaQuery.error()?.message ??
											'Could not load organization file storage quota.'
									}}
								</kody-alert>
							} @else if (quotaQuery.data(); as quota) {
								<kody-inline gap="md" align="end">
									<kody-field label="Included storage (MiB)">
										<kody-input
											type="number"
											size="sm"
											[value]="quotaMiBInput()"
											(valueChange)="quotaMiBInput.set($event)"
										/>
									</kody-field>
									<kody-field label="Reason">
										<kody-input
											type="text"
											size="sm"
											placeholder="Audit reason"
											[value]="quotaReason()"
											(valueChange)="quotaReason.set($event)"
										/>
									</kody-field>
									<kody-button
										variant="secondary"
										size="sm"
										[disabled]="!quotaReason().trim()"
										[pending]="saveQuota.isPending()"
										(clicked)="saveOrgQuota()"
									>
										Save override
									</kody-button>
									@if (quota.overrideBytes !== null) {
										<kody-button
											variant="secondary"
											size="sm"
											[disabled]="!quotaReason().trim()"
											[pending]="saveQuota.isPending()"
											(clicked)="resetOrgQuota()"
										>
											Use default ({{ quota.defaultBytes / bytesPerMiB }} MiB)
										</kody-button>
									}
								</kody-inline>
								@if (saveQuota.isSuccess()) {
									<kody-alert tone="info" role="status">
										Organization quota saved.
									</kody-alert>
								}
								@if (saveQuota.isError()) {
									<kody-alert tone="error" role="alert">
										{{ saveQuota.error()?.message }}
									</kody-alert>
								}
							}
						</kody-section>
					</div>

					<div class="admin-panel">
						<kody-section
							title="Members"
							[description]="orgData.members.length + ' recorded memberships'"
							[headingLevel]="4"
						>
							<kody-table>
								<thead>
									<tr>
										<th scope="col">User</th>
										<th scope="col">Role</th>
										<th scope="col">Effective budget</th>
										<th scope="col">Status</th>
										<th scope="col">Joined</th>
									</tr>
								</thead>
								<tbody>
									@for (member of orgData.members; track member.stableUserId) {
										<tr>
											<td>
												<kody-site-link
													[href]="'/admin/users/' + member.stableUserId"
												>
													@{{ member.username }}
												</kody-site-link>
											</td>
											<td>
												<kody-badge tone="neutral">
													{{ formatOrgRole(member.role) }}
												</kody-badge>
											</td>
											<td>
												{{ formatCurrency(member.effectiveBudgetMicroUsd) }}
											</td>
											<td>
												@if (
													member.membershipDeletedAt || member.userDeletedAt
												) {
													<kody-badge tone="danger">Removed</kody-badge>
												} @else {
													<kody-badge tone="accent">Active</kody-badge>
												}
											</td>
											<td>{{ formatDate(member.joinedAt) }}</td>
										</tr>
									}
								</tbody>
							</kody-table>
						</kody-section>
					</div>

					<div class="admin-panel">
						<kody-section title="Recent wallet ledger" [headingLevel]="4">
							@if (orgData.wallet.recent.length === 0) {
								<p class="admin-muted">No ledger entries recorded.</p>
							} @else {
								<kody-table>
									<thead>
										<tr>
											<th scope="col">Kind</th>
											<th scope="col">Amount</th>
											<th scope="col">Description</th>
											<th scope="col">When</th>
										</tr>
									</thead>
									<tbody>
										@for (entry of orgData.wallet.recent; track $index) {
											<tr>
												<td>
													<kody-badge tone="neutral">{{
														entry.kind
													}}</kody-badge>
												</td>
												<td>{{ formatCurrency(entry.amountMicroUsd) }}</td>
												<td>{{ entry.description }}</td>
												<td>{{ formatDate(entry.createdAt) }}</td>
											</tr>
										}
									</tbody>
								</kody-table>
							}
						</kody-section>
					</div>
				}
			}
		</kody-stack>
	`,
})
export class AdminOrgDetailPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly bytesPerMiB = BYTES_PER_MIB
	protected readonly formatDate = formatAdminDate
	protected readonly formatPlan = formatAdminPlanLabel
	protected readonly formatOrgRole = formatAdminOrgRole
	protected readonly formatCurrency = formatAdminCurrencyMicroUsd

	protected readonly quotaMiBInput = signal('')
	protected readonly quotaReason = signal('')

	protected readonly orgSlug = computed(
		() => this.paramMap().get('orgSlug') ?? '',
	)

	private readonly adminOrgPageQuery = createBoundAdminPageQuery<
		{ slug: string; returnTo: string },
		AdminPageEnvelope<AdminOrgDetailPayload>
	>('loadAdminOrg', loadAdminOrgRpc, this.rpc)

	protected readonly orgQuery = injectPageQuery(() =>
		this.adminOrgPageQuery(this.scope().actorKey, {
			slug: this.orgSlug(),
			returnTo: `/admin/orgs/${encodeURIComponent(this.orgSlug())}`,
		}),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.orgQuery.data(), this.orgQuery.error()),
	)

	protected readonly detail = computed<AdminOrgDetailPayload | null>(() => {
		const data = this.orgQuery.data()
		if (!data || data.forbidden) return null
		return data.payload
	})

	protected readonly pageTitle = computed(() => {
		const d = this.detail()
		if (d) {
			return d.org.displayName
				? `${d.org.displayName} (@${d.org.slug})`
				: `@${d.org.slug}`
		}
		return this.orgSlug() ? `@${this.orgSlug()}` : 'Organization detail'
	})

	protected readonly quotaQuery = injectQuery(() => {
		const orgId = this.detail()?.org.id
		return {
			queryKey: ['admin-file-storage-quota', orgId] as const,
			enabled: Boolean(orgId),
			queryFn: ({ signal: abortSignal }) =>
				this.rpc.call<{ orgId?: string }, AdminFileStorageQuotaData>(
					readAdminFileStorageQuotaRpc.id,
					readAdminFileStorageQuotaRpc.method,
					{ orgId },
					{ signal: abortSignal },
				),
		}
	})

	protected readonly saveQuota = injectMutation(() => ({
		mutationFn: (input: {
			orgId: string
			bytes: number | null
			reason: string
		}) =>
			this.rpc.call<
				{ orgId?: string; bytes: number | null; reason: string },
				AdminFileStorageQuotaData
			>(
				updateAdminFileStorageQuotaRpc.id,
				updateAdminFileStorageQuotaRpc.method,
				input,
			),
		onSuccess: (result, vars) => {
			this.queryClient.setQueryData(
				['admin-file-storage-quota', vars.orgId],
				result,
			)
			this.quotaMiBInput.set(String(result.includedBytes / BYTES_PER_MIB))
			this.quotaReason.set('')
			void this.queryClient.invalidateQueries({
				queryKey: ['admin-file-storage-quota'],
			})
		},
	}))

	constructor() {
		effect(() => {
			const data = this.orgQuery.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: `${this.pageTitle()} | Admin Organizations | Kody`,
					robots: 'noindex, nofollow',
				})
			}
		})

		effect(() => {
			const quota = this.quotaQuery.data()
			if (quota && !this.quotaMiBInput()) {
				this.quotaMiBInput.set(String(quota.includedBytes / BYTES_PER_MIB))
			}
		})
	}

	protected saveOrgQuota(): void {
		const orgId = this.detail()?.org.id
		if (!orgId) return
		const parsedMiB = Number(this.quotaMiBInput())
		if (!Number.isFinite(parsedMiB) || parsedMiB < 0) return
		const bytes = Math.round(parsedMiB * BYTES_PER_MIB)
		if (parsedMiB > 0 && bytes === 0) return
		this.saveQuota.mutate({
			orgId,
			bytes,
			reason: this.quotaReason().trim(),
		})
	}

	protected resetOrgQuota(): void {
		const orgId = this.detail()?.org.id
		if (!orgId || !this.quotaReason().trim()) return
		this.saveQuota.mutate({
			orgId,
			bytes: null,
			reason: this.quotaReason().trim(),
		})
	}
}
