import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyPageSectionComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import {
	orgOverviewBillingQuery,
	orgOverviewQuery,
	orgOverviewRecentRunsQuery,
	orgOverviewReposQuery,
	orgOverviewRunLocationsQuery,
	orgOverviewSkillsQuery,
	orgOverviewUpcomingJobsQuery,
	type OverviewRecentRunItem,
	type OverviewUpcomingJobItem,
	type WorkspaceRepoItem,
} from './workspace-rpc.ts'

/**
 * Org Workspace Overview (`/@<orgSlug>/-/overview`).
 *
 * Primary query (`org/loadOrgOverview`) renders the Apps rail and run-history
 * summary immediately; secondary panels stream progressively via
 * `kody-page-section` with CLS-safe `minBlockSize` reservations.
 */
@Component({
	selector: 'kody-workspace-overview-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyIntentPreloadDirective,
		KodyLoadingIndicatorComponent,
		KodyPageSectionComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.overview-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(min(22rem, 100%), 1fr));
			gap: var(--spacing-lg);
			align-items: start;
		}
		.apps-rail {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(min(14rem, 100%), 1fr));
			gap: var(--spacing-sm);
		}
		.app-tile {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-sm);
			padding: var(--spacing-sm) var(--spacing-md);
			border: 1px solid var(--color-border-subtle);
			border-radius: var(--radius-md);
			background: var(--color-background);
			color: var(--color-text);
			text-decoration: none;
		}
		.app-tile:hover {
			border-color: var(--color-primary);
		}
		.section-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--spacing-xs);
		}
		.section-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-sm);
			padding: var(--spacing-xs) 0;
			border-bottom: 1px solid var(--color-border-subtle);
		}
		.section-row:last-child {
			border-bottom: 0;
		}
		.row-link {
			color: var(--color-text);
			font-weight: 550;
			text-decoration: none;
		}
		.row-link:hover {
			text-decoration: underline;
		}
		.muted-meta {
			color: var(--color-text-muted);
			font-size: var(--font-size-xs);
		}
		.placeholder-card {
			display: flex;
			align-items: center;
			justify-content: center;
			width: 100%;
		}
	`,
	template: `
		@if (overviewQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-overview-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<kody-inline justify="between" gap="md">
						<h1 class="kody-page-title">Overview</h1>
						<kody-inline gap="sm">
							<kody-button
								[href]="basePath() + '/repositories/new'"
								variant="primary"
								size="sm"
							>
								<kody-icon name="plus" size="1rem" />
								New repository
							</kody-button>
							<kody-button
								[href]="basePath() + '/apps'"
								variant="secondary"
								size="sm"
							>
								All apps
							</kody-button>
						</kody-inline>
					</kody-inline>
				</header>

				<!-- Apps rail -->
				<section class="kody-card" aria-label="Apps">
					<kody-inline justify="between" gap="sm">
						<h2 class="kody-card-title">Apps</h2>
						<kody-site-link
							[href]="basePath() + '/apps'"
							[kodyPreload]="basePath() + '/apps'"
							linkClass="kody-text-link kody-text-link--muted"
						>
							View all
						</kody-site-link>
					</kody-inline>
					@if (overviewQuery.isPending()) {
						<kody-loading-indicator
							label="Loading workspace overview"
							[inline]="true"
						/>
					} @else if (apps().length === 0) {
						<p class="kody-description">
							No apps installed in this workspace yet. Publish a package with an
							app surface or install one from Community.
						</p>
					} @else {
						<div class="apps-rail">
							@for (app of apps(); track app.id ?? app.name) {
								<kody-site-link
									[href]="app.launchUrl ?? app.href ?? basePath() + '/apps'"
									[reloadDocument]="!!app.launchUrl"
									linkClass="app-tile"
								>
									<span>{{ app.name }}</span>
									<kody-icon name="arrow-up-right" size="0.9rem" />
								</kody-site-link>
							}
						</div>
					}
				</section>

				<div class="overview-grid">
					<!-- Recent repositories -->
					<kody-page-section
						label="Recent repositories"
						[query]="reposSectionQuery()"
						[loadWhenVisible]="true"
						minBlockSize="14rem"
						[placeholderTemplate]="sectionLoadingTpl"
						[contentTemplate]="reposTpl"
					/>

					<!-- Recent runs -->
					<kody-page-section
						label="Recent runs"
						[query]="recentRunsSectionQuery()"
						[loadWhenVisible]="true"
						minBlockSize="14rem"
						[placeholderTemplate]="sectionLoadingTpl"
						[contentTemplate]="recentRunsTpl"
					/>

					<!-- Upcoming jobs -->
					<kody-page-section
						label="Upcoming jobs"
						[query]="upcomingJobsSectionQuery()"
						[loadWhenVisible]="true"
						minBlockSize="14rem"
						[placeholderTemplate]="sectionLoadingTpl"
						[contentTemplate]="upcomingJobsTpl"
					/>

					<!-- Billing summary -->
					@if (canReadBilling()) {
						<kody-page-section
							label="Billing summary"
							[query]="billingSectionQuery()"
							[loadWhenVisible]="true"
							minBlockSize="12rem"
							[placeholderTemplate]="sectionLoadingTpl"
							[contentTemplate]="billingTpl"
						/>
					}

					<!-- Run locations -->
					<kody-page-section
						label="Run locations"
						[query]="runLocationsSectionQuery()"
						[loadWhenVisible]="true"
						minBlockSize="12rem"
						[placeholderTemplate]="sectionLoadingTpl"
						[contentTemplate]="runLocationsTpl"
					/>

					<!-- Skill metrics -->
					<kody-page-section
						label="Skill metrics"
						[query]="skillsSectionQuery()"
						[loadWhenVisible]="true"
						minBlockSize="12rem"
						[placeholderTemplate]="sectionLoadingTpl"
						[contentTemplate]="skillsTpl"
					/>
				</div>

				<ng-template #sectionLoadingTpl>
					<div class="kody-card placeholder-card">
						<kody-loading-indicator [inline]="true" label="Loading section" />
					</div>
				</ng-template>

				<ng-template #reposTpl let-repos>
					<section class="kody-card">
						<kody-inline justify="between" gap="sm">
							<h2 class="kody-card-title">Recent repositories</h2>
							<kody-site-link
								[href]="basePath() + '/repositories'"
								linkClass="kody-text-link kody-text-link--muted"
							>
								View all
							</kody-site-link>
						</kody-inline>
						@if (asRepos(repos).length === 0) {
							<p class="kody-description">No repositories yet.</p>
						} @else {
							<ul class="section-list">
								@for (repo of asRepos(repos); track repo.id) {
									<li class="section-row">
										<kody-site-link
											[href]="
												'/@' +
												orgSlug() +
												'/' +
												(repo.kodyId ?? repo.slug ?? repo.name)
											"
											linkClass="row-link"
										>
											{{ repo.name }}
										</kody-site-link>
										<kody-badge
											[tone]="
												repo.visibility === 'public' ? 'accent' : 'neutral'
											"
										>
											{{ repo.visibility ?? 'private' }}
										</kody-badge>
									</li>
								}
							</ul>
						}
					</section>
				</ng-template>

				<ng-template #recentRunsTpl let-runsData>
					<section class="kody-card">
						<kody-inline justify="between" gap="sm">
							<h2 class="kody-card-title">Recent runs</h2>
							<kody-site-link
								[href]="basePath() + '/activity'"
								linkClass="kody-text-link kody-text-link--muted"
							>
								Activity
							</kody-site-link>
						</kody-inline>
						@if (asRuns(runsData).length === 0) {
							<p class="kody-description">No recent runs recorded.</p>
						} @else {
							<ul class="section-list">
								@for (run of asRuns(runsData); track run.id) {
									<li class="section-row">
										<span>{{ run.packageName ?? run.summary ?? run.id }}</span>
										<kody-badge
											[tone]="
												run.status === 'error' || run.status === 'failed'
													? 'danger'
													: 'accent'
											"
										>
											{{ run.status ?? 'ok' }}
										</kody-badge>
									</li>
								}
							</ul>
						}
					</section>
				</ng-template>

				<ng-template #upcomingJobsTpl let-jobsData>
					<section class="kody-card">
						<kody-inline justify="between" gap="sm">
							<h2 class="kody-card-title">Upcoming jobs</h2>
							<kody-site-link
								[href]="basePath() + '/jobs'"
								linkClass="kody-text-link kody-text-link--muted"
							>
								All jobs
							</kody-site-link>
						</kody-inline>
						@if (asJobs(jobsData).length === 0) {
							<p class="kody-description">No scheduled jobs upcoming.</p>
						} @else {
							<ul class="section-list">
								@for (job of asJobs(jobsData); track job.id) {
									<li class="section-row">
										<span>{{ job.name ?? job.title ?? job.id }}</span>
										<span class="muted-meta">{{
											job.nextRunAt ?? job.schedule ?? ''
										}}</span>
									</li>
								}
							</ul>
						}
					</section>
				</ng-template>

				<ng-template #billingTpl let-billingData>
					<section class="kody-card">
						<kody-inline justify="between" gap="sm">
							<h2 class="kody-card-title">Billing & usage</h2>
							<kody-site-link
								[href]="basePath() + '/billing'"
								linkClass="kody-text-link kody-text-link--muted"
							>
								Manage
							</kody-site-link>
						</kody-inline>
						<p class="kody-description">
							Plan:
							<strong>{{
								readField(billingData?.billing, 'plan') ?? 'Free'
							}}</strong>
						</p>
						<kody-site-link
							[href]="basePath() + '/usage'"
							linkClass="kody-text-link kody-text-link--primary"
						>
							View credits & usage
						</kody-site-link>
					</section>
				</ng-template>

				<ng-template #runLocationsTpl let-locationsData>
					<section class="kody-card">
						<h2 class="kody-card-title">Run locations</h2>
						@if (!locationsData) {
							<p class="kody-description">Run location metrics unavailable.</p>
						} @else {
							<p class="kody-description">
								Edge execution regions active for @{{ orgSlug() }}.
							</p>
						}
					</section>
				</ng-template>

				<ng-template #skillsTpl let-skillsData>
					<section class="kody-card">
						<kody-inline justify="between" gap="sm">
							<h2 class="kody-card-title">Skill metrics</h2>
							<kody-site-link
								[href]="basePath() + '/skills'"
								linkClass="kody-text-link kody-text-link--muted"
							>
								Explore skills
							</kody-site-link>
						</kody-inline>
						<p class="kody-description">
							{{
								skillsData?.skillMetrics
									? 'Skills telemetry connected.'
									: 'No skill reads recorded yet.'
							}}
						</p>
					</section>
				</ng-template>
			</kody-stack>
		}
	`,
})
export class WorkspaceOverviewPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)
	protected readonly basePath = computed(
		() => `/@${encodeURIComponent(this.orgSlug())}/-`,
	)

	protected readonly overviewQuery = injectPageQuery(() =>
		orgOverviewQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	protected readonly apps = computed(
		() => this.overviewQuery.data()?.apps ?? [],
	)
	protected readonly canReadBilling = computed(
		() => this.overviewQuery.data()?.canReadBilling ?? false,
	)

	protected readonly reposSectionQuery = computed(() =>
		orgOverviewReposQuery(this.actorKey(), { slug: this.orgSlug() }),
	)
	protected readonly recentRunsSectionQuery = computed(() =>
		orgOverviewRecentRunsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)
	protected readonly upcomingJobsSectionQuery = computed(() =>
		orgOverviewUpcomingJobsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)
	protected readonly billingSectionQuery = computed(() =>
		orgOverviewBillingQuery(this.actorKey(), { slug: this.orgSlug() }),
	)
	protected readonly runLocationsSectionQuery = computed(() =>
		orgOverviewRunLocationsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)
	protected readonly skillsSectionQuery = computed(() =>
		orgOverviewSkillsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Overview · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected asRepos(value: unknown): ReadonlyArray<WorkspaceRepoItem> {
		return Array.isArray(value)
			? (value as ReadonlyArray<WorkspaceRepoItem>)
			: []
	}

	protected asRuns(value: unknown): ReadonlyArray<OverviewRecentRunItem> {
		if (Array.isArray(value))
			return value as ReadonlyArray<OverviewRecentRunItem>
		if (value && typeof value === 'object' && 'runs' in value) {
			const runs = (value as { runs?: unknown }).runs
			return Array.isArray(runs)
				? (runs as ReadonlyArray<OverviewRecentRunItem>)
				: []
		}
		return []
	}

	protected asJobs(value: unknown): ReadonlyArray<OverviewUpcomingJobItem> {
		if (Array.isArray(value))
			return value as ReadonlyArray<OverviewUpcomingJobItem>
		if (value && typeof value === 'object' && 'jobs' in value) {
			const jobs = (value as { jobs?: unknown }).jobs
			return Array.isArray(jobs)
				? (jobs as ReadonlyArray<OverviewUpcomingJobItem>)
				: []
		}
		return []
	}

	protected readField(obj: unknown, key: string): string | number | null {
		if (!obj || typeof obj !== 'object') return null
		const val = (obj as Record<string, unknown>)[key]
		return typeof val === 'string' || typeof val === 'number' ? val : null
	}
}
