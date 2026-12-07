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
	KodySelectComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
	KodyTableComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectFilteredPageQuery,
	injectMatchedPageScope,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	buildAdminOrgsSearchParams,
	createBoundAdminPageQuery,
	loadAdminOrgsRpc,
	normalizeAdminOrgsFilter,
	readAdminFileStorageQuotaRpc,
	resolveAdminAccessError,
	updateAdminFileStorageQuotaRpc,
	type AdminFileStorageQuotaData,
	type AdminOrgsKindFilter,
	type AdminOrgsPayload,
	type AdminOrgsStatusFilter,
	type AdminPageEnvelope,
	type LoadAdminOrgsInput,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminCurrencyMicroUsd,
	formatAdminDate,
	formatAdminPlanLabel,
} from './admin-shared.ts'

const BYTES_PER_MIB = 1024 * 1024

@Component({
	selector: 'kody-admin-orgs-page',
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
		KodySiteLinkComponent,
		KodyStackComponent,
		KodyTableComponent,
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
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-orgs-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Admin organizations"
					description="Inspect personal and team organizations, active seats, plan states, wallet balances, and default file storage quota."
				/>

				<kody-toolbar [count]="countLabel()">
					<div kodyToolbarSearch>
						<kody-input
							type="search"
							size="sm"
							placeholder="Search slug, display name, or org ID…"
							ariaLabel="Search organizations"
							[value]="filterInput().query"
							(valueChange)="updateFilter({ query: $event, page: 1 })"
						/>
					</div>
					<div kodyToolbarControls>
						<kody-inline gap="sm">
							<kody-select
								size="sm"
								ariaLabel="Filter by status"
								[value]="filterInput().status"
								(valueChange)="updateStatus($event)"
							>
								<option value="live">Live</option>
								<option value="deleted">Deleted</option>
								<option value="all">All</option>
							</kody-select>

							<kody-select
								size="sm"
								ariaLabel="Filter by kind"
								[value]="filterInput().kind"
								(valueChange)="updateKind($event)"
							>
								<option value="all">All kinds</option>
								<option value="team">Team</option>
								<option value="personal">Personal</option>
							</kody-select>
						</kody-inline>
					</div>
				</kody-toolbar>

				@if (orgsQuery.isPending() && !payload()) {
					<kody-loading-indicator label="Loading organizations" />
				} @else if (orgsQuery.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="orgsQuery.error()"
						fallbackMessage="Unable to load organizations."
						(retry)="orgsQuery.refetch()"
					/>
				} @else if (payload(); as data) {
					<div class="admin-panel">
						@if (data.items.length === 0) {
							<p class="admin-muted">
								No organizations match the active filters.
							</p>
						} @else {
							<kody-table>
								<thead>
									<tr>
										<th scope="col">Organization</th>
										<th scope="col">Kind</th>
										<th scope="col">Plan</th>
										<th scope="col">Seats</th>
										<th scope="col">Wallet</th>
										<th scope="col">Status</th>
										<th scope="col">Created</th>
									</tr>
								</thead>
								<tbody>
									@for (org of data.items; track org.id) {
										<tr>
											<td>
												<kody-stack gap="xs">
													<kody-site-link [href]="orgDetailHref(org.slug)">
														<strong>@{{ org.slug }}</strong>
													</kody-site-link>
													@if (org.displayName) {
														<span class="admin-muted">{{
															org.displayName
														}}</span>
													}
												</kody-stack>
											</td>
											<td>
												<kody-badge tone="neutral">{{ org.kind }}</kody-badge>
											</td>
											<td>
												<kody-badge
													[tone]="
														org.effectivePlan === 'free' ? 'neutral' : 'accent'
													"
												>
													{{ formatPlan(org.effectivePlan) }}
												</kody-badge>
											</td>
											<td>{{ org.seats }}</td>
											<td>{{ formatCurrency(org.creditBalanceMicroUsd) }}</td>
											<td>
												@if (org.deletedAt) {
													<kody-badge tone="danger">Deleted</kody-badge>
												} @else if (org.deletingAt) {
													<kody-badge tone="warning">Deleting</kody-badge>
												} @else if (org.suspendedAt) {
													<kody-badge tone="danger">Suspended</kody-badge>
												} @else {
													<kody-badge tone="accent">Live</kody-badge>
												}
											</td>
											<td>{{ formatDate(org.createdAt) }}</td>
										</tr>
									}
								</tbody>
							</kody-table>

							<kody-inline justify="between" gap="sm">
								<span class="admin-muted">
									Page {{ data.page }} of {{ totalPages() }}
								</span>
								<kody-inline gap="xs">
									<kody-button
										variant="secondary"
										size="xs"
										[disabled]="data.page <= 1"
										(clicked)="updateFilter({ page: data.page - 1 })"
									>
										Previous
									</kody-button>
									<kody-button
										variant="secondary"
										size="xs"
										[disabled]="data.page >= totalPages()"
										(clicked)="updateFilter({ page: data.page + 1 })"
									>
										Next
									</kody-button>
								</kody-inline>
							</kody-inline>
						}
					</div>
				}

				<div class="admin-panel">
					<kody-section
						title="Default file storage quota"
						description="Baseline included storage (MiB) applied to organizations without an explicit override."
						[headingLevel]="4"
					>
						@if (defaultQuotaQuery.isPending()) {
							<p class="admin-muted">Loading default quota…</p>
						} @else if (defaultQuotaQuery.isError()) {
							<kody-alert tone="error">
								{{
									defaultQuotaQuery.error()?.message ??
										'Could not load default file storage quota.'
								}}
							</kody-alert>
						} @else if (defaultQuotaQuery.data(); as quota) {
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
									[pending]="saveDefaultQuota.isPending()"
									(clicked)="submitDefaultQuota(quota)"
								>
									Save default
								</kody-button>
							</kody-inline>
							@if (saveDefaultQuota.isSuccess()) {
								<kody-alert tone="info" role="status">
									Default quota saved.
								</kody-alert>
							}
							@if (saveDefaultQuota.isError()) {
								<kody-alert tone="error" role="alert">
									{{ saveDefaultQuota.error()?.message }}
								</kody-alert>
							}
						}
					</kody-section>
				</div>
			}
		</kody-stack>
	`,
})
export class AdminOrgsPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	private readonly queryParamMap = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly formatDate = formatAdminDate
	protected readonly formatPlan = formatAdminPlanLabel
	protected readonly formatCurrency = formatAdminCurrencyMicroUsd

	protected readonly quotaMiBInput = signal('')
	protected readonly quotaReason = signal('')

	protected readonly filterInput = computed<LoadAdminOrgsInput>(() => {
		const q = this.queryParamMap()
		return normalizeAdminOrgsFilter({
			query: q.get('q'),
			status: q.get('status'),
			kind: q.get('kind'),
			page: q.get('page'),
			pageSize: q.get('pageSize'),
			returnTo: '/admin/orgs',
		})
	})

	private readonly adminOrgsPageQuery = createBoundAdminPageQuery<
		LoadAdminOrgsInput,
		AdminPageEnvelope<AdminOrgsPayload>
	>('loadAdminOrgs', loadAdminOrgsRpc, this.rpc)

	protected readonly orgsQuery = injectFilteredPageQuery(
		() => this.adminOrgsPageQuery(this.scope().actorKey, this.filterInput()),
		() => [this.scope().actorKey, 'admin-orgs'],
	)

	protected readonly defaultQuotaQuery = injectQuery(() => ({
		queryKey: ['admin-file-storage-quota', undefined] as const,
		queryFn: ({ signal: abortSignal }) =>
			this.rpc.call<{ orgId?: string }, AdminFileStorageQuotaData>(
				readAdminFileStorageQuotaRpc.id,
				readAdminFileStorageQuotaRpc.method,
				{},
				{ signal: abortSignal },
			),
	}))

	protected readonly saveDefaultQuota = injectMutation(() => ({
		mutationFn: (input: { bytes: number; reason: string }) =>
			this.rpc.call<
				{ orgId?: string; bytes: number | null; reason: string },
				AdminFileStorageQuotaData
			>(
				updateAdminFileStorageQuotaRpc.id,
				updateAdminFileStorageQuotaRpc.method,
				input,
			),
		onSuccess: (result) => {
			this.queryClient.setQueryData(
				['admin-file-storage-quota', undefined],
				result,
			)
			this.quotaMiBInput.set(String(result.includedBytes / BYTES_PER_MIB))
			this.quotaReason.set('')
		},
	}))

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.orgsQuery.data(), this.orgsQuery.error()),
	)

	protected readonly payload = computed<AdminOrgsPayload | null>(() => {
		const data = this.orgsQuery.data()
		if (!data || data.forbidden) return null
		return data.payload
	})

	protected readonly totalPages = computed(() => {
		const data = this.payload()
		if (!data) return 1
		return Math.max(1, Math.ceil(data.total / Math.max(1, data.pageSize)))
	})

	protected readonly countLabel = computed(() => {
		const data = this.payload()
		if (!data) return undefined
		return `${data.items.length} of ${data.total} organizations`
	})

	constructor() {
		effect(() => {
			const data = this.orgsQuery.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Admin Organizations | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})

		effect(() => {
			const quota = this.defaultQuotaQuery.data()
			if (quota && !this.quotaMiBInput()) {
				this.quotaMiBInput.set(String(quota.includedBytes / BYTES_PER_MIB))
			}
		})
	}

	protected orgDetailHref(slug: string): string {
		return `/admin/orgs/${encodeURIComponent(slug)}`
	}

	protected updateFilter(partial: Partial<LoadAdminOrgsInput>): void {
		const next = { ...this.filterInput(), ...partial }
		void this.router.navigate([], {
			relativeTo: this.route,
			queryParams: buildAdminOrgsSearchParams(next),
			queryParamsHandling: 'merge',
			replaceUrl: true,
		})
	}

	protected updateStatus(value: string): void {
		const status: AdminOrgsStatusFilter =
			value === 'deleted' || value === 'all' ? value : 'live'
		this.updateFilter({ status, page: 1 })
	}

	protected updateKind(value: string): void {
		const kind: AdminOrgsKindFilter =
			value === 'personal' || value === 'team' ? value : 'all'
		this.updateFilter({ kind, page: 1 })
	}

	protected submitDefaultQuota(current: AdminFileStorageQuotaData): void {
		const parsedMiB = Number(this.quotaMiBInput())
		if (!Number.isFinite(parsedMiB) || parsedMiB < 0) return
		const bytes = Math.round(parsedMiB * BYTES_PER_MIB)
		if (parsedMiB > 0 && bytes === 0) return
		if (bytes === current.includedBytes && !this.quotaReason().trim()) return
		this.saveDefaultQuota.mutate({
			bytes,
			reason: this.quotaReason().trim(),
		})
	}
}
