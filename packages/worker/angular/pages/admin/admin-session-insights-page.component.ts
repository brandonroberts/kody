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
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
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
	sessionInsightsMinOrgs,
	sessionInsightsMinSessions,
} from '#universal/session-analytics.ts'
import {
	createBoundAdminPageQuery,
	loadAdminSessionInsightsRpc,
	markAdminSessionPatternFixedRpc,
	resolveAdminAccessError,
	retireAdminSessionCategoryRpc,
	type AdminPageEnvelope,
	type AdminSessionInsightsLoaderData,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-session-insights-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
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
		.admin-stat-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.admin-stat-box {
			padding: var(--spacing-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
			display: grid;
			gap: 0.2rem;
		}
		.admin-stat-label {
			font-size: 0.75rem;
			color: var(--color-text-muted);
		}
		.admin-stat-value {
			font-size: 1.25rem;
			font-weight: 700;
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-session-insights-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Session insights"
					[description]="headerDescription"
				>
					<kody-button
						kodyAdminHeaderActions
						href="/admin/insights"
						variant="secondary"
						size="sm"
					>
						Back to insights
					</kody-button>
				</kody-admin-page-header>

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading session insights" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load session insights."
						(retry)="query.refetch()"
					/>
				} @else if (payload(); as data) {
					<div class="admin-panel">
						<kody-section
							[title]="'Last ' + data.windowDays + ' days'"
							[headingLevel]="4"
						>
							<div class="admin-stat-grid">
								<div class="admin-stat-box">
									<span class="admin-stat-label">Organizations opted in</span>
									<span class="admin-stat-value">{{
										data.optedInOrgs.toLocaleString()
									}}</span>
								</div>
								@if (data.summary; as summary) {
									<div class="admin-stat-box">
										<span class="admin-stat-label">Sessions</span>
										<span class="admin-stat-value">{{
											summary.sessions.toLocaleString()
										}}</span>
									</div>
									<div class="admin-stat-box">
										<span class="admin-stat-label">Ended without errors</span>
										<span class="admin-stat-value">{{
											formatShare(summary.endedWithoutErrors, summary.sessions)
										}}</span>
									</div>
									<div class="admin-stat-box">
										<span class="admin-stat-label">Recovered after errors</span>
										<span class="admin-stat-value">{{
											formatShare(summary.recovered, summary.sessions)
										}}</span>
									</div>
									<div class="admin-stat-box">
										<span class="admin-stat-label">Ended stuck</span>
										<span class="admin-stat-value">{{
											formatShare(summary.stuck, summary.sessions)
										}}</span>
									</div>
									<div class="admin-stat-box">
										<span class="admin-stat-label">Nudged sessions</span>
										<span class="admin-stat-value">{{
											summary.nudgedSessions.toLocaleString()
										}}</span>
									</div>
								}
							</div>
						</kody-section>
					</div>

					<div class="admin-panel">
						<kody-section title="Session pattern categories" [headingLevel]="4">
							@if (data.categories.length === 0) {
								<p class="admin-muted">No session categories recorded.</p>
							} @else {
								<kody-table>
									<thead>
										<tr>
											<th scope="col">Category</th>
											<th scope="col">Status</th>
											<th scope="col">Sessions</th>
											<th scope="col">Recovery</th>
											<th scope="col">Actions</th>
										</tr>
									</thead>
									<tbody>
										@for (cat of data.categories; track cat.id) {
											<tr>
												<td>{{ cat.name }}</td>
												<td>
													<kody-badge
														[tone]="
															cat.status === 'fixed'
																? 'accent'
																: cat.status === 'retired'
																	? 'neutral'
																	: 'warning'
														"
													>
														{{ cat.status }}
													</kody-badge>
												</td>
												<td>{{ cat.sessions ?? 'Below threshold' }}</td>
												<td>
													{{
														cat.recoveryRate === null
															? 'Not enough data'
															: Math.round(cat.recoveryRate * 100) + '%'
													}}
												</td>
												<td>
													@if (cat.status === 'active') {
														<kody-inline gap="xs">
															<kody-button
																variant="secondary"
																size="xs"
																[pending]="actionBusy()"
																(clicked)="markFixed(cat.id)"
															>
																Mark fixed
															</kody-button>
															<kody-button
																variant="ghost"
																size="xs"
																[pending]="actionBusy()"
																(clicked)="retireCategory(cat.id)"
															>
																Retire
															</kody-button>
														</kody-inline>
													} @else {
														<span class="admin-muted">—</span>
													}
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
export class AdminSessionInsightsPageComponent {
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly Math = Math
	protected readonly headerDescription = `Aggregated agent session health across opted-in organizations. Detailed counts require at least ${sessionInsightsMinSessions} sessions across ${sessionInsightsMinOrgs} organizations.`

	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		void,
		AdminPageEnvelope<AdminSessionInsightsLoaderData>
	>('loadAdminSessionInsights', loadAdminSessionInsightsRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, undefined),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly payload = computed<AdminSessionInsightsLoaderData | null>(
		() => {
			const data = this.query.data()
			if (!data || data.forbidden) return null
			return data.payload
		},
	)

	protected readonly markFixedMutation = injectMutation(() => ({
		mutationFn: (categoryId: string) =>
			this.rpc.call<{ categoryId: string }, { ok: true }>(
				markAdminSessionPatternFixedRpc.id,
				markAdminSessionPatternFixedRpc.method,
				{ categoryId },
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Pattern marked fixed.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminSessionInsights'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to mark pattern fixed.',
			})
		},
	}))

	protected readonly retireMutation = injectMutation(() => ({
		mutationFn: (categoryId: string) =>
			this.rpc.call<{ categoryId: string }, { ok: true }>(
				retireAdminSessionCategoryRpc.id,
				retireAdminSessionCategoryRpc.method,
				{ categoryId },
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Category retired.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminSessionInsights'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to retire category.',
			})
		},
	}))

	protected readonly actionBusy = computed(
		() => this.markFixedMutation.isPending() || this.retireMutation.isPending(),
	)

	constructor() {
		effect(() => {
			const data = this.query.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Session Insights | Admin Insights | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected formatShare(part: number, whole: number): string {
		return whole > 0 ? `${Math.round((part / whole) * 100)}%` : 'None yet'
	}

	protected markFixed(categoryId: string): void {
		this.markFixedMutation.mutate(categoryId)
	}

	protected retireCategory(categoryId: string): void {
		this.retireMutation.mutate(categoryId)
	}
}
