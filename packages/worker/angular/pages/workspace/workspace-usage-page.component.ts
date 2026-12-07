import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import { QueryClient } from '@tanstack/angular-query'
import { toast } from '#client/toast.ts'
import {
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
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
import { orgUsageQuery } from './workspace-rpc.ts'

function formatDollars(cents: number | undefined | null): string {
	if (typeof cents !== 'number' || Number.isNaN(cents)) return '$0.00'
	return `$${(cents / 100).toFixed(2)}`
}

/**
 * Org Usage & Credits page (`/@<orgSlug>/-/usage`).
 * Displays credit balance, plan allocation, ledger entries, one-time credit
 * top-up, and auto-refill notification settings.
 */
@Component({
	selector: 'kody-workspace-usage-page',
	imports: [
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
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
					<section class="kody-card">
						<div class="kody-detail-grid">
							<div class="kody-detail-item">
								<span class="kody-detail-label">Current balance</span>
								<strong class="kody-detail-value">{{
									balanceDisplay()
								}}</strong>
							</div>
							<div class="kody-detail-item">
								<span class="kody-detail-label">Plan</span>
								<strong class="kody-detail-value">{{
									payload()?.plan ?? 'Free'
								}}</strong>
							</div>
							<div class="kody-detail-item">
								<span class="kody-detail-label">Included credits</span>
								<strong class="kody-detail-value">{{
									includedDisplay()
								}}</strong>
							</div>
							<div class="kody-detail-item">
								<span class="kody-detail-label">Used this period</span>
								<strong class="kody-detail-value">{{ usedDisplay() }}</strong>
							</div>
						</div>

						<kody-inline gap="sm">
							<kody-button
								type="button"
								variant="primary"
								size="sm"
								[pending]="toppingUp()"
								pendingLabel="Opening checkout..."
								(clicked)="startTopUp(2000)"
							>
								Add $20 credits
							</kody-button>
							<kody-button
								type="button"
								variant="secondary"
								size="sm"
								[disabled]="toppingUp()"
								(clicked)="startTopUp(5000)"
							>
								Add $50 credits
							</kody-button>
						</kody-inline>
					</section>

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

					<kody-record-table
						ariaLabel="Credit ledger"
						mode="none"
						[columns]="columns"
						[rows]="ledgerRows()"
						[showToolbar]="false"
						emptyLabel="No credit ledger entries yet."
					/>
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

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly toppingUp = signal<boolean>(false)
	protected readonly savingSettings = signal<boolean>(false)
	protected readonly autoRefillEnabled = signal<boolean>(false)
	protected readonly thresholdDollars = signal<string>('5')
	protected readonly amountDollars = signal<string>('20')
	protected readonly notifyLowBalance = signal<boolean>(true)

	protected readonly columns: ReadonlyArray<RecordTableColumn> = [
		{ key: 'description', label: 'Description', primary: true },
		{ key: 'kind', label: 'Type' },
		{ key: 'amount', label: 'Amount', align: 'end' },
		{ key: 'createdAt', label: 'Date', align: 'end' },
	]

	protected readonly usageQuery = injectPageQuery(() => {
		const qp = this.route.snapshot.queryParamMap
		return orgUsageQuery(this.actorKey(), {
			orgSlug: this.orgSlug(),
			credits: qp.get('credits'),
			error: qp.get('error'),
			topup: qp.get('topup'),
			sessionId: qp.get('session_id'),
		})
	})

	protected readonly payload = computed(() => this.usageQuery.data()?.payload)
	protected readonly balanceDisplay = computed(() =>
		formatDollars(this.payload()?.balanceCents),
	)
	protected readonly includedDisplay = computed(() =>
		formatDollars(this.payload()?.includedCreditsCents),
	)
	protected readonly usedDisplay = computed(() =>
		formatDollars(this.payload()?.usedCreditsCents),
	)

	protected readonly ledgerRows = computed<ReadonlyArray<RecordTableRow>>(() =>
		(this.payload()?.entries ?? []).map((entry) => ({
			id: entry.id,
			cells: {
				description: entry.description ?? entry.kind ?? entry.id,
				kind: entry.kind ?? 'usage',
				amount: formatDollars(entry.amountCents),
				createdAt: entry.createdAt ?? '—',
			},
		})),
	)

	constructor() {
		effect(() => {
			const data = this.payload()
			if (data?.autoRefill) {
				this.autoRefillEnabled.set(Boolean(data.autoRefill.enabled))
				if (data.autoRefill.thresholdCents != null) {
					this.thresholdDollars.set(
						String(data.autoRefill.thresholdCents / 100),
					)
				}
				if (data.autoRefill.amountCents != null) {
					this.amountDollars.set(String(data.autoRefill.amountCents / 100))
				}
			}
			if (data?.notify) {
				this.notifyLowBalance.set(Boolean(data.notify.lowBalance))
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
