import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute } from '@angular/router'
import { QueryClient } from '@tanstack/angular-query'
import { toast } from '#client/toast.ts'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodyPageSectionComponent,
	KodyRecordTableComponent,
	KodyRouteErrorPageComponent,
	KodyStackComponent,
	KodySwitchComponent,
	type RecordTableColumn,
	type RecordTableRow,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import type {
	AccountCreditsLedgerItem,
	AccountUsageCreditsWallet,
	AccountUsageEntitlementConsumption,
} from '#universal/loader-data.ts'
import {
	orgUsageLimitsQuery,
	orgUsageQuery,
	type UsageLimitsResponse,
} from './workspace-rpc.ts'

const entitlementGroupOrder: ReadonlyArray<
	AccountUsageEntitlementConsumption['group']
> = ['monthly', 'daily', 'counts', 'storage', 'limits']

const entitlementGroupLabels: Record<
	AccountUsageEntitlementConsumption['group'],
	string
> = {
	monthly: 'Monthly compute',
	daily: 'Daily rates',
	counts: 'Resource counts',
	storage: 'Storage',
	limits: 'Per-item limits',
}

function groupEntitlementRows(
	rows: ReadonlyArray<AccountUsageEntitlementConsumption>,
): Array<{
	group: AccountUsageEntitlementConsumption['group']
	label: string
	rows: ReadonlyArray<AccountUsageEntitlementConsumption>
}> {
	return entitlementGroupOrder
		.map((group) => ({
			group,
			label: entitlementGroupLabels[group],
			rows: rows.filter((row) => row.group === group),
		}))
		.filter((entry) => entry.rows.length > 0)
}

function formatMicroUsd(microUsd: number | undefined | null): string {
	if (typeof microUsd !== 'number' || Number.isNaN(microUsd)) return '$0.00'
	const dollars = microUsd / 1_000_000
	return `$${dollars.toFixed(2)}`
}

function formatPackLabel(cents: number): string {
	const dollars = cents / 100
	return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`
}

/**
 * Org Usage & Credits page (`/@<orgSlug>/-/usage`).
 * Displays credit balance, plan allocation, ledger entries, one-time credit
 * top-up, auto-refill notification settings, and lazy-loaded plan limits.
 */
@Component({
	selector: 'kody-workspace-usage-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodyPageSectionComponent,
		KodyRecordTableComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
		KodySwitchComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (usageQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-usage-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<kody-inline justify="between" gap="md">
						<h1 class="kody-page-title">Usage & credits</h1>
						<kody-button
							[href]="'/@' + orgSlug() + '/-/billing'"
							variant="secondary"
							size="sm"
						>
							Billing & plan
						</kody-button>
					</kody-inline>
				</header>

				@if (usageQuery.isPending()) {
					<kody-loading-indicator label="Loading usage" />
				} @else {
					@if (payload()?.notice; as noticeMsg) {
						<kody-alert tone="info" role="status">{{ noticeMsg }}</kody-alert>
					}
					@if (payload()?.error; as errorMsg) {
						<kody-alert tone="error" role="alert">{{ errorMsg }}</kody-alert>
					}

					<section id="credits" class="kody-card">
						<h2 class="kody-card-title">Plan & credits</h2>
						<div class="kody-detail-grid">
							<div class="kody-detail-item">
								<span class="kody-detail-label">Current balance</span>
								<strong class="kody-detail-value" data-credits-balance="">{{
									balanceDisplay()
								}}</strong>
							</div>
							<div class="kody-detail-item">
								<span class="kody-detail-label">Plan</span>
								<strong class="kody-detail-value">{{ planLabel() }}</strong>
							</div>
						</div>

						@if (wallet()?.canBuyCredits) {
							<kody-inline gap="sm">
								@for (cents of packCents(); track cents) {
									<kody-button
										type="button"
										[variant]="$index === 0 ? 'primary' : 'secondary'"
										size="sm"
										[disabled]="toppingUp()"
										(clicked)="startTopUp(cents)"
									>
										{{ formatPack(cents) }}
									</kody-button>
								}
							</kody-inline>
						}
					</section>

					@if (wallet()) {
						<form class="kody-card" (submit)="saveAutoRefill($event)">
							<h2 class="kody-card-title">Auto-refill & alerts</h2>
							<kody-inline justify="between" gap="md">
								<span>Enable automatic credit refill</span>
								<kody-switch
									ariaLabel="Enable automatic credit refill"
									[checked]="autoRefillEnabled()"
									(checkedChange)="autoRefillEnabled.set($event)"
								/>
							</kody-inline>
							@if (autoRefillEnabled()) {
								<div class="kody-detail-grid">
									<kody-field label="Threshold (USD)">
										<kody-input
											type="number"
											size="sm"
											[(value)]="thresholdDollars"
										/>
									</kody-field>
									<kody-field label="Refill amount (USD)">
										<kody-input
											type="number"
											size="sm"
											[(value)]="amountDollars"
										/>
									</kody-field>
								</div>
							}
							<kody-inline justify="between" gap="md">
								<span>Notify on low balance</span>
								<kody-switch
									ariaLabel="Notify on low balance"
									[checked]="notifyLowBalance()"
									(checkedChange)="notifyLowBalance.set($event)"
								/>
							</kody-inline>
							<kody-inline justify="end">
								<kody-button
									type="submit"
									variant="secondary"
									size="sm"
									[pending]="savingSettings()"
									pendingLabel="Saving..."
								>
									Save credit settings
								</kody-button>
							</kody-inline>
						</form>

						<section class="kody-card" aria-label="Credit ledger">
							<h2 class="kody-card-title">Credit ledger</h2>
							@if (recentLedger().length === 0) {
								<p class="kody-description">No credit ledger entries yet.</p>
							} @else {
								<ul
									style="list-style: none; margin: 0; padding: 0; display: grid; gap: var(--spacing-xs, 0.5rem);"
								>
									@for (entry of recentLedger(); track entry.id) {
										<li
											[attr.data-credits-ledger-kind]="entry.kind"
											style="display: flex; justify-content: space-between; align-items: center; gap: 0.75rem; padding: 0.5rem 0; border-bottom: 1px solid var(--color-border-subtle, var(--color-border));"
										>
											<span>{{ entry.description }}</span>
											<strong>{{ formatAmount(entry.amountMicroUsd) }}</strong>
										</li>
									}
								</ul>
							}
						</section>
					}

					<kody-page-section
						label="Plan limits"
						[loadWhenVisible]="true"
						minBlockSize="8rem"
						[query]="usageLimitsQueryOptions()"
						[contentTemplate]="planLimitsTpl"
					/>
					<ng-template #planLimitsTpl let-limits>
						<kody-stack gap="md">
							@for (group of groupedLimits(limits); track group.group) {
								<section class="kody-card">
									<h2 class="kody-card-title">{{ group.label }}</h2>
									<kody-record-table
										[ariaLabel]="group.label + ' usage'"
										mode="none"
										[columns]="limitColumns"
										[rows]="limitRows(group.rows)"
										[showToolbar]="false"
										emptyLabel="No limits recorded."
									/>
								</section>
							}
						</kody-stack>
					</ng-template>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceUsagePageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)

	private readonly queryParams = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly toppingUp = signal<boolean>(false)
	protected readonly savingSettings = signal<boolean>(false)
	protected readonly autoRefillEnabled = signal<boolean>(false)
	protected readonly thresholdDollars = signal<string>('5')
	protected readonly amountDollars = signal<string>('20')
	protected readonly notifyLowBalance = signal<boolean>(true)

	protected readonly formatPack = formatPackLabel
	protected readonly formatAmount = formatMicroUsd

	protected readonly limitColumns: ReadonlyArray<RecordTableColumn> = [
		{ key: 'resource', label: 'Resource', primary: true },
		{ key: 'current', label: 'In use', align: 'end' },
		{ key: 'limit', label: 'Limit', align: 'end' },
	]

	protected readonly usageQuery = injectPageQuery(() => {
		const qp = this.queryParams()
		return orgUsageQuery(this.actorKey(), {
			orgSlug: this.orgSlug(),
			credits: qp.get('credits'),
			error: qp.get('error'),
			topup: qp.get('topup'),
			sessionId: qp.get('session_id'),
		})
	})

	protected readonly usageLimitsQueryOptions = computed(() =>
		orgUsageLimitsQuery(this.actorKey(), { orgSlug: this.orgSlug() }),
	)

	protected groupedLimits(limits: UsageLimitsResponse) {
		return groupEntitlementRows(limits.entitlementConsumption ?? [])
	}

	protected limitRows(
		rows: ReadonlyArray<AccountUsageEntitlementConsumption>,
	): ReadonlyArray<RecordTableRow> {
		return rows.map((item) => ({
			id: item.resource,
			cells: {
				resource: item.label,
				current: String(item.current),
				limit: item.limit == null ? 'Unlimited' : String(item.limit),
			},
		}))
	}

	protected readonly payload = computed(() => this.usageQuery.data()?.payload)

	protected readonly wallet = computed<AccountUsageCreditsWallet | null>(() => {
		const credits = this.payload()?.credits
		return credits && credits.eligible ? credits : null
	})

	protected readonly balanceDisplay = computed(() =>
		formatMicroUsd(this.wallet()?.balanceMicroUsd ?? 0),
	)

	protected readonly planLabel = computed(() => {
		const plan = this.payload()?.plan
		if (!plan || plan === 'free') return 'Free'
		if (plan === 'standard') return 'Pro'
		return plan
	})

	protected readonly packCents = computed<ReadonlyArray<number>>(() => {
		const packs = this.wallet()?.packsCents
		return packs && packs.length > 0 ? packs : [1000, 2500, 5000]
	})

	protected readonly recentLedger = computed<
		ReadonlyArray<AccountCreditsLedgerItem>
	>(() => this.wallet()?.recent ?? [])

	constructor() {
		effect(() => {
			const w = this.wallet()
			if (w?.autoRefill) {
				this.autoRefillEnabled.set(Boolean(w.autoRefill.enabled))
				if (w.autoRefill.thresholdCents != null) {
					this.thresholdDollars.set(String(w.autoRefill.thresholdCents / 100))
				}
				if (w.autoRefill.amountCents != null) {
					this.amountDollars.set(String(w.autoRefill.amountCents / 100))
				}
			}
			if (w?.notify) {
				this.notifyLowBalance.set(Boolean(w.notify.lowBalance))
			}
		})

		effect(() => {
			this.headService.applyHead({
				title: `Usage · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected async startTopUp(amountCents: number): Promise<void> {
		if (this.toppingUp()) return
		this.toppingUp.set(true)
		try {
			const res = await this.rpc.call<
				{ orgSlug: string; amountCents: number },
				{ url?: string }
			>('billing/startCreditTopUp', 'POST', {
				orgSlug: this.orgSlug(),
				amountCents,
			})
			if (res?.url && typeof window !== 'undefined') {
				window.location.assign(res.url)
			}
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Could not start top-up.',
			)
		} finally {
			this.toppingUp.set(false)
		}
	}

	protected async saveAutoRefill(event: Event): Promise<void> {
		event.preventDefault()
		if (this.savingSettings()) return
		this.savingSettings.set(true)
		try {
			const enabled = this.autoRefillEnabled()
			await this.rpc.call('billing/saveCreditSettings', 'POST', {
				orgSlug: this.orgSlug(),
				autoRefill: {
					enabled,
					thresholdCents: enabled
						? Math.round(Number(this.thresholdDollars()) * 100)
						: null,
					amountCents: enabled
						? Math.round(Number(this.amountDollars()) * 100)
						: null,
					monthlyCapCents: null,
				},
				notify: {
					autoRefilled: true,
					monthlyCap: true,
					lowBalance: this.notifyLowBalance(),
				},
			})
			await this.queryClient.invalidateQueries({
				queryKey: ['page', this.actorKey(), 'loadUsagePage'],
			})
			toast.success('Credit settings saved.')
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Could not save settings.',
			)
		} finally {
			this.savingSettings.set(false)
		}
	}
}
