import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
	isRouteRedirectError,
} from '#angular/core/index.ts'
import {
	createBoundAdminPageQuery,
	loadAdminIndexRpc,
	resolveAdminAccessError,
	type AdminIndexOverviewPayload,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	ADMIN_NAV_ITEMS,
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-index-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
		AdminPageHeaderComponent,
		AdminQueryErrorComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.admin-overview-grid {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.admin-section-card {
			display: grid;
			gap: var(--spacing-xs, 0.5rem);
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
			text-decoration: none;
			color: inherit;
		}
		.admin-section-card:hover {
			border-color: var(--color-primary);
		}
		.admin-section-card-title {
			font-weight: 600;
			font-size: 1rem;
		}
		.admin-section-card-desc {
			margin: 0;
			font-size: 0.875rem;
			color: var(--color-text-muted);
		}
		.admin-summary-strip {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.admin-stat-box {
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
			letter-spacing: 0.06em;
			color: var(--color-text-muted);
		}
		.admin-stat-value {
			font-size: 1.5rem;
			font-weight: 700;
			font-variant-numeric: tabular-nums;
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-index-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Admin Console"
					description="Manage Kody accounts, organizations, rollouts, integrations, and operational telemetry."
				>
					<kody-button
						kodyAdminHeaderActions
						href="/admin/users"
						variant="primary"
						size="sm"
					>
						Manage users
					</kody-button>
					<kody-button
						kodyAdminHeaderActions
						href="/admin/insights"
						variant="secondary"
						size="sm"
					>
						View insights
					</kody-button>
				</kody-admin-page-header>

				@if (indexQuery.isPending()) {
					<kody-loading-indicator label="Checking admin access" />
				} @else if (nonRedirectError(); as err) {
					<kody-admin-query-error
						[error]="err"
						fallbackMessage="Unable to load admin overview."
						(retry)="indexQuery.refetch()"
					/>
				}

				@if (summary(); as stats) {
					<div class="admin-summary-strip">
						@if (stats.totalUsers !== undefined) {
							<div class="admin-stat-box">
								<span class="admin-stat-label">Users</span>
								<span class="admin-stat-value">{{ stats.totalUsers }}</span>
							</div>
						}
						@if (stats.totalOrgs !== undefined) {
							<div class="admin-stat-box">
								<span class="admin-stat-label">Organizations</span>
								<span class="admin-stat-value">{{ stats.totalOrgs }}</span>
							</div>
						}
						@if (stats.activeFlags !== undefined) {
							<div class="admin-stat-box">
								<span class="admin-stat-label">Active flags</span>
								<span class="admin-stat-value">{{ stats.activeFlags }}</span>
							</div>
						}
						@if (stats.openReports !== undefined) {
							<div class="admin-stat-box">
								<span class="admin-stat-label">Open reports</span>
								<span class="admin-stat-value">{{ stats.openReports }}</span>
							</div>
						}
					</div>
				}

				<kody-section
					title="Admin sections"
					description="Every section enforces fresh admin authorization on entry."
				>
					<div class="admin-overview-grid">
						@for (item of sections; track item.id) {
							<kody-site-link [href]="item.href" linkClass="admin-section-card">
								<kody-inline justify="between" gap="sm">
									<kody-inline gap="xs">
										<kody-icon [name]="item.icon" size="1rem" />
										<span class="admin-section-card-title">{{
											item.label
										}}</span>
									</kody-inline>
									<kody-badge tone="neutral">Open</kody-badge>
								</kody-inline>
								<p class="admin-section-card-desc">{{ item.description }}</p>
							</kody-site-link>
						}
					</div>
				</kody-section>
			}
		</kody-stack>
	`,
})
export class AdminIndexPageComponent {
	private readonly router = inject(Router)
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	private readonly queryParams = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly sections = ADMIN_NAV_ITEMS.filter(
		(item) => item.id !== 'overview',
	)

	private readonly adminIndexPageQuery = createBoundAdminPageQuery<
		{ returnTo?: string },
		AdminPageEnvelope<AdminIndexOverviewPayload>
	>('loadAdminIndex', loadAdminIndexRpc, this.rpc)

	protected readonly indexQuery = injectPageQuery(() =>
		this.adminIndexPageQuery(this.scope().actorKey, {
			returnTo: this.scope().pageLocation.pathname || '/admin',
		}),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.indexQuery.data(), this.indexQuery.error()),
	)

	protected readonly nonRedirectError = computed(() => {
		const err = this.indexQuery.error()
		if (!err || isRouteRedirectError(err)) return null
		return this.forbiddenError() ? null : err
	})

	protected readonly summary = computed(() => {
		const data = this.indexQuery.data()
		if (!data || data.forbidden) return null
		return data.payload?.summary ?? null
	})

	constructor() {
		this.head.applyHead({
			title: 'Admin Console | Kody',
			robots: 'noindex, nofollow',
		})

		effect(() => {
			const err = this.indexQuery.error()
			if (
				err &&
				isRouteRedirectError(err) &&
				this.queryParams().get('overview') !== '1'
			) {
				void this.router.navigateByUrl(err.options.href, {
					replaceUrl: err.options.replace,
				})
			}
		})
	}
}
