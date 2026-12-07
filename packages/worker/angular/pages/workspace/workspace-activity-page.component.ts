import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import {
	KodyBadgeComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyRecordTableComponent,
	KodyRouteErrorPageComponent,
	KodySelectComponent,
	KodyStackComponent,
	type RecordTableColumn,
	type RecordTableRow,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	navigatePresentationParams,
} from '#angular/core/index.ts'
import {
	orgOverviewRecentRunsQuery,
	type OverviewRecentRunItem,
} from './workspace-rpc.ts'

/**
 * Org Activity & Run History (`/@<orgSlug>/-/activity` & `/@<orgSlug>/-/activity/:runId`).
 * Presentation-only status filters update URL params via `navigatePresentationParams`
 * without triggering session re-verification or payload reloads.
 */
@Component({
	selector: 'kody-workspace-activity-page',
	imports: [
		KodyBadgeComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyRecordTableComponent,
		KodyRouteErrorPageComponent,
		KodySelectComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (runsQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-activity-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<h1 class="kody-page-title">Activity</h1>
					<p class="kody-page-description">
						Recent agent executions, jobs, and package runs across @{{
							orgSlug()
						}}.
					</p>
				</header>

				@if (runsQuery.isPending()) {
					<kody-loading-indicator label="Loading activity" />
				} @else {
					<kody-record-table
						ariaLabel="Workspace activity runs"
						mode="expand"
						[columns]="columns"
						[rows]="rows()"
						[selectedId]="selectedRunId()"
						[hasRecord]="selectedRun() !== null"
						[countLabel]="countLabel()"
						emptyLabel="No runs match the selected filter."
						(navigated)="selectedRunId.set($event)"
					>
						<div kodyRecordTableToolbar>
							<kody-select
								size="sm"
								background="canvas"
								ariaLabel="Filter by run status"
								[value]="statusFilter()"
								(valueChange)="updateStatusFilter($event)"
							>
								<option value="">All statuses</option>
								<option value="ok">Succeeded</option>
								<option value="error">Errors</option>
							</kody-select>
						</div>
						@if (selectedRun(); as run) {
							<div kodyRecordTableRecord>
								<kody-stack gap="sm">
									<kody-inline justify="between" gap="sm">
										<strong>{{
											run.packageName ?? run.summary ?? run.id
										}}</strong>
										<kody-badge
											[tone]="
												run.status === 'error' || run.status === 'failed'
													? 'danger'
													: 'accent'
											"
										>
											{{ run.status ?? 'ok' }}
										</kody-badge>
									</kody-inline>
									@if (run.errorMessage; as errMsg) {
										<p class="kody-field-error">{{ errMsg }}</p>
									}
									<div class="kody-detail-grid">
										<div class="kody-detail-item">
											<span class="kody-detail-label">Run ID</span>
											<code class="kody-detail-value">{{ run.id }}</code>
										</div>
										<div class="kody-detail-item">
											<span class="kody-detail-label">Surface</span>
											<span class="kody-detail-value">{{
												run.surface ?? '—'
											}}</span>
										</div>
										<div class="kody-detail-item">
											<span class="kody-detail-label">Duration</span>
											<span class="kody-detail-value">
												{{
													run.durationMs != null ? run.durationMs + ' ms' : '—'
												}}
											</span>
										</div>
									</div>
								</kody-stack>
							</div>
						}
					</kody-record-table>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceActivityPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly statusFilter = signal<string>(
		this.route.snapshot.queryParamMap.get('status') ?? '',
	)
	protected readonly selectedRunId = signal<string | null>(
		this.route.snapshot.paramMap.get('runId') ??
			this.route.snapshot.queryParamMap.get('selected'),
	)

	protected readonly columns: ReadonlyArray<RecordTableColumn> = [
		{ key: 'title', label: 'Run', primary: true },
		{ key: 'status', label: 'Status' },
		{ key: 'surface', label: 'Surface' },
		{ key: 'createdAt', label: 'Time', align: 'end' },
	]

	protected readonly runsQuery = injectPageQuery(() =>
		orgOverviewRecentRunsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	protected readonly allRuns = computed<ReadonlyArray<OverviewRecentRunItem>>(
		() => {
			const data = this.runsQuery.data()
			if (Array.isArray(data)) return data
			if (data && typeof data === 'object' && 'runs' in data) {
				const runs = (data as { runs?: unknown }).runs
				return Array.isArray(runs)
					? (runs as ReadonlyArray<OverviewRecentRunItem>)
					: []
			}
			return []
		},
	)

	protected readonly filteredRuns = computed(() => {
		const filter = this.statusFilter()
		const runs = this.allRuns()
		if (!filter) return runs
		if (filter === 'error') {
			return runs.filter((r) => r.status === 'error' || r.status === 'failed')
		}
		return runs.filter((r) => r.status !== 'error' && r.status !== 'failed')
	})

	protected readonly rows = computed<ReadonlyArray<RecordTableRow>>(() => {
		const slug = encodeURIComponent(this.orgSlug())
		return this.filteredRuns().map((run) => ({
			id: run.id,
			href: `/@${slug}/-/activity/${encodeURIComponent(run.id)}`,
			cells: {
				title: run.packageName ?? run.summary ?? run.id,
				status: run.status ?? 'ok',
				surface: run.surface ?? '—',
				createdAt: run.createdAt ?? '—',
			},
		}))
	})

	protected readonly selectedRun = computed(() => {
		const id = this.selectedRunId()
		if (!id) return null
		return this.allRuns().find((r) => r.id === id) ?? null
	})

	protected readonly countLabel = computed(() => {
		const n = this.rows().length
		return `${n} ${n === 1 ? 'run' : 'runs'}`
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Activity · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected updateStatusFilter(next: string): void {
		this.statusFilter.set(next)
		void navigatePresentationParams(this.router, this.route, {
			status: next || null,
		})
	}
}
