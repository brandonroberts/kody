import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import { barY, defineChart, lineY } from '@tanstack/charts'
import { scaleBand } from '@tanstack/charts/scales/band'
import { scaleLinear } from '@tanstack/charts/scales/linear'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyChartWrapperComponent,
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
	chartColor,
	formatCompactNumber,
	formatIntegerNumber,
	formatPercentShare,
} from '#client/charts/chart-theme.ts'
import {
	adminUserDetailHref,
	formatAdminCostRiskStatus,
	formatDayLabel,
	formatRunLogCompletenessWarning,
	formatUsdFromCents,
} from '#client/routes/admin-insights-shared.ts'
import type { AdminInsightsLoaderData } from '#universal/loader-data.ts'
import {
	createBoundAdminPageQuery,
	loadAdminInsightsRpc,
	resolveAdminAccessError,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminDate,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-insights-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyChartWrapperComponent,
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
		.admin-stat-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.admin-stat-card {
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
			display: grid;
			gap: var(--spacing-xs, 0.25rem);
		}
		.admin-stat-label {
			font-size: 0.75rem;
			text-transform: uppercase;
			letter-spacing: 0.05em;
			color: var(--color-text-muted);
		}
		.admin-stat-value {
			font-size: 1.5rem;
			font-weight: 700;
			font-variant-numeric: tabular-nums;
		}
		.admin-chart-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(22rem, 1fr));
			gap: var(--spacing-lg, 1.5rem);
		}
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
		<kody-stack gap="lg" data-testid="admin-insights-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Admin insights"
					description="Fleet signups, activation, usage telemetry, dynamic worker cost vs. paid MRR, and auth/email health."
				>
					<kody-button
						kodyAdminHeaderActions
						href="/admin/insights/client-versions"
						variant="secondary"
						size="sm"
					>
						Client versions
					</kody-button>
					<kody-button
						kodyAdminHeaderActions
						href="/admin/insights/sessions"
						variant="secondary"
						size="sm"
					>
						Session insights
					</kody-button>
				</kody-admin-page-header>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading insights" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load admin insights."
						(retry)="query.refetch()"
					/>
				} @else if (payload(); as data) {
					@if (runLogWarning(); as warning) {
						<kody-alert tone="info">{{ warning }}</kody-alert>
					}

					<p class="admin-muted">
						Generated {{ formatDate(data.generatedAt) }}
					</p>

					<div class="admin-stat-grid">
						<div class="admin-stat-card">
							<span class="admin-stat-label">Users</span>
							<span class="admin-stat-value">{{
								formatInt(data.totals.users)
							}}</span>
							<span class="admin-muted">
								{{ formatPercent(verifiedShare()) }} verified
							</span>
						</div>
						<div class="admin-stat-card">
							<span class="admin-stat-label">Estimated MRR</span>
							<span class="admin-stat-value">
								{{ formatUsd(data.launchSignals.mrrUsdCents) }}
							</span>
							<span class="admin-muted">
								{{ formatInt(data.launchSignals.paidSubscribers) }} paid
								subscribers
							</span>
						</div>
						<div class="admin-stat-card">
							<span class="admin-stat-label">Saved packages</span>
							<span class="admin-stat-value">{{
								formatInt(data.totals.savedPackages)
							}}</span>
							<span class="admin-muted">
								{{ formatInt(data.totals.activeCommunityListings) }} community
							</span>
						</div>
						<div class="admin-stat-card">
							<span class="admin-stat-label">Scheduled jobs</span>
							<span class="admin-stat-value">{{
								formatInt(data.totals.scheduledJobs)
							}}</span>
							<span class="admin-muted">
								{{ formatInt(data.totals.enabledJobs) }} enabled
							</span>
						</div>
						<div class="admin-stat-card">
							<span class="admin-stat-label">Active 24h / 7d</span>
							<span class="admin-stat-value">
								{{ formatInt(data.launchSignals.activeUsers.hours24) }} /
								{{ formatInt(data.launchSignals.activeUsers.days7) }}
							</span>
							<span class="admin-muted">
								{{ formatInt(data.launchSignals.openPlatformFeedback) }} open
								feedback
							</span>
						</div>
					</div>

					<div class="admin-chart-grid">
						<div class="admin-panel">
							@if (signupsChartOptions(); as opts) {
								<kody-chart-wrapper
									title="Weekly signups"
									description="New accounts per UTC week."
									ariaLabel="Weekly user signups chart"
									[options]="opts"
								/>
							} @else {
								<p class="admin-muted">No weekly signup data yet.</p>
							}
						</div>

						<div class="admin-panel">
							@if (authChartOptions(); as opts) {
								<kody-chart-wrapper
									title="Daily auth outcomes"
									description="Successful auth events by day."
									ariaLabel="Daily auth events chart"
									[options]="opts"
								/>
							} @else {
								<p class="admin-muted">No daily auth telemetry yet.</p>
							}
						</div>
					</div>

					<div class="admin-panel">
						<kody-section
							title="Dynamic Worker cost risk"
							[description]="
								'Estimated gross: $' +
								data.dynamicWorkerCost.estimatedGrossUsd.toFixed(2) +
								' across ' +
								formatInt(data.dynamicWorkerCost.uniqueWorkerDays) +
								' unique worker-days'
							"
							[headingLevel]="4"
						>
							@if (data.dynamicWorkerCost.riskConsumers.length === 0) {
								<p class="admin-muted">No accounts flagged for cost risk.</p>
							} @else {
								<kody-table>
									<thead>
										<tr>
											<th scope="col">User</th>
											<th scope="col">Worker-days</th>
											<th scope="col">Est. gross</th>
											<th scope="col">Risk status</th>
										</tr>
									</thead>
									<tbody>
										@for (
											consumer of data.dynamicWorkerCost.riskConsumers;
											track consumer.stableUserId
										) {
											<tr>
												<td>
													<kody-site-link
														[href]="userHref(consumer.stableUserId)"
													>
														@{{ consumer.username }}
													</kody-site-link>
												</td>
												<td>{{ formatInt(consumer.uniqueWorkerDays) }}</td>
												<td>\${{ consumer.estimatedGrossUsd.toFixed(2) }}</td>
												<td>
													<kody-badge
														[tone]="consumer.underwater ? 'danger' : 'warning'"
													>
														{{ formatCostRisk(consumer) }}
													</kody-badge>
												</td>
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
export class AdminInsightsPageComponent {
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly formatDate = formatAdminDate
	protected readonly formatInt = formatIntegerNumber
	protected readonly formatPercent = formatPercentShare
	protected readonly formatUsd = formatUsdFromCents
	protected readonly userHref = adminUserDetailHref
	protected readonly formatCostRisk = formatAdminCostRiskStatus

	private readonly pageQueryFn = createBoundAdminPageQuery<
		void,
		AdminPageEnvelope<AdminInsightsLoaderData>
	>('loadAdminInsights', loadAdminInsightsRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, undefined),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly payload = computed<AdminInsightsLoaderData | null>(() => {
		const data = this.query.data()
		if (!data || data.forbidden) return null
		return data.payload
	})

	protected readonly runLogWarning = computed(() => {
		const data = this.payload()
		return data
			? formatRunLogCompletenessWarning(data.runLogCompleteness)
			: null
	})

	protected readonly verifiedShare = computed(() => {
		const totals = this.payload()?.totals
		if (!totals || totals.users <= 0) return 0
		return totals.verifiedUsers / totals.users
	})

	protected readonly signupsChartOptions = computed(() => {
		const weeks = this.payload()?.signupsByWeek ?? []
		if (weeks.length === 0) return null
		const rows = weeks.map((week, index) => ({
			index,
			label: formatDayLabel(week.weekStart),
			signups: week.signups,
		}))
		const maxVal = Math.max(1, ...rows.map((r) => r.signups))
		const every = Math.max(1, Math.ceil(rows.length / 6))
		const definition = defineChart({
			marks: [
				barY(rows, {
					x: 'index',
					y: 'signups',
					fill: chartColor.blue,
					maxThickness: 28,
					radius: { end: 4 },
				}),
			],
			scales: {
				x: {
					scale: () => scaleBand<number>().padding(0.35),
					domain: rows.map((r) => r.index),
					axis: {
						ticks: {
							values: rows.map((r) => r.index).filter((i) => i % every === 0),
							format: (i) => rows[i]?.label ?? '',
						},
					},
				},
				y: {
					scale: scaleLinear,
					domain: [0, maxVal],
					nice: true,
					grid: true,
					axis: { ticks: { format: formatCompactNumber } },
				},
			},
		})
		return {
			definition,
			height: 220,
			initialWidth: 520,
			ariaLabel: 'Weekly user signups',
		}
	})

	protected readonly authChartOptions = computed(() => {
		const days = this.payload()?.authByDay ?? []
		if (days.length === 0) return null
		const rows = days.map((day, index) => ({
			index,
			label: formatDayLabel(day.day),
			success: day.success,
		}))
		const maxVal = Math.max(1, ...rows.map((r) => r.success))
		const every = Math.max(1, Math.ceil(rows.length / 6))
		const definition = defineChart({
			marks: [
				lineY(rows, {
					x: 'index',
					y: 'success',
					stroke: chartColor.emerald,
					strokeWidth: 2,
				}),
			],
			scales: {
				x: {
					scale: scaleLinear,
					domain: [0, Math.max(1, rows.length - 1)],
					axis: {
						ticks: {
							values: rows.map((r) => r.index).filter((i) => i % every === 0),
							format: (i) => rows[Math.round(i)]?.label ?? '',
						},
					},
				},
				y: {
					scale: scaleLinear,
					domain: [0, maxVal],
					nice: true,
					grid: true,
					axis: { ticks: { format: formatCompactNumber } },
				},
			},
		})
		return {
			definition,
			height: 220,
			initialWidth: 520,
			ariaLabel: 'Daily auth successes',
		}
	})

	constructor() {
		effect(() => {
			const data = this.query.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Admin Insights | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}
}
