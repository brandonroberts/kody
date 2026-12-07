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
import { injectMutation, QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodySelectComponent,
	KodyStackComponent,
	KodySwitchComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
	navigatePresentationParams,
} from '#angular/core/index.ts'
import { jobsPageQuery, type JobSummary } from './operations-rpc.ts'

@Component({
	selector: 'kody-jobs-page',
	standalone: true,
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySelectComponent,
		KodyStackComponent,
		KodySwitchComponent,
		KodyToolbarComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.ops-page {
			display: grid;
			gap: var(--space-lg, 1.5rem);
		}
		.ops-card {
			padding: var(--space-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
		}
		.ops-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--space-xs, 0.5rem);
		}
		.ops-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-sm, 0.75rem);
			padding: var(--space-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
		}
		.ops-meta {
			font-size: 0.875rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<div class="ops-page" data-testid="jobs-page">
			<kody-section
				title="Jobs"
				description="Scheduled background jobs, kill-switch controls, and on-demand execution."
			>
				<kody-toolbar [count]="filteredJobs().length + ' jobs'">
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Filter jobs…"
							ariaLabel="Filter jobs"
							[value]="searchFilter()"
							(valueChange)="updateFilter('q', $event)"
						/>
					</div>
					<div kodyToolbarControls>
						<kody-select
							ariaLabel="Filter job state"
							[value]="viewFilter()"
							(valueChange)="updateFilter('view', $event)"
						>
							<option value="active">Active</option>
							<option value="paused">Paused / Kill-switched</option>
							<option value="all">All</option>
						</kody-select>
					</div>
				</kody-toolbar>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading jobs" />
				} @else if (query.isError()) {
					<kody-alert tone="error">
						{{ query.error()?.message ?? 'Unable to load jobs.' }}
					</kody-alert>
				} @else {
					<div class="ops-card">
						@if (filteredJobs().length === 0) {
							<p class="ops-meta">No jobs match the current filter.</p>
						} @else {
							<ul class="ops-list">
								@for (job of filteredJobs(); track job.id) {
									<li class="ops-row">
										<kody-stack gap="xs">
											<strong>{{ job.name || job.id }}</strong>
											<span class="ops-meta">
												{{ job.schedule || 'Manual schedule' }}
												@if (job.packageName) {
													· {{ job.packageName }}
												}
											</span>
										</kody-stack>
										<kody-inline gap="sm">
											@if (job.killSwitchEnabled) {
												<kody-badge tone="warning">Paused</kody-badge>
											} @else {
												<kody-badge tone="accent">{{
													job.status || 'Active'
												}}</kody-badge>
											}
											<kody-switch
												[ariaLabel]="'Pause job ' + (job.name || job.id)"
												[checked]="!!job.killSwitchEnabled"
												[disabled]="killSwitchMutation.isPending()"
												(checkedChange)="toggleKillSwitch(job.id, $event)"
											/>
											<kody-button
												variant="secondary"
												size="sm"
												[pending]="runningJobId() === job.id"
												pendingLabel="Running…"
												(clicked)="runNow(job.id)"
											>
												Run now
											</kody-button>
										</kody-inline>
									</li>
								}
							</ul>
						}
					</div>
				}
			</kody-section>
		</div>
	`,
})
export class JobsPageComponent {
	private readonly router = inject(Router)
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)

	private readonly queryParams = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})
	private readonly routeParams = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	readonly orgSlug = computed(
		() => this.scope().orgSlug ?? this.routeParams().get('orgSlug') ?? '',
	)
	readonly searchFilter = computed(() => this.queryParams().get('q') ?? '')
	readonly viewFilter = computed(
		() => this.queryParams().get('view') ?? 'active',
	)
	readonly pageNumber = computed(() => {
		const parsed = Number.parseInt(this.queryParams().get('page') ?? '1', 10)
		return Number.isFinite(parsed) && parsed > 0 ? parsed : 1
	})
	readonly runningJobId = signal<string | null>(null)

	readonly query = injectPageQuery(() =>
		jobsPageQuery(this.scope().actorKey, {
			orgSlug: this.orgSlug(),
			page: this.pageNumber(),
			jobId: this.routeParams().get('jobId') ?? undefined,
		}),
	)

	readonly filteredJobs = computed<ReadonlyArray<JobSummary>>(() => {
		const raw = this.query.data()?.payload?.jobs
		const list = Array.isArray(raw) ? raw : []
		const q = this.searchFilter().trim().toLowerCase()
		const view = this.viewFilter()
		return list.filter((job) => {
			if (view === 'active' && job.killSwitchEnabled) return false
			if (view === 'paused' && !job.killSwitchEnabled) return false
			if (
				q &&
				!(job.name ?? job.id).toLowerCase().includes(q) &&
				!(job.packageName ?? '').toLowerCase().includes(q)
			) {
				return false
			}
			return true
		})
	})

	readonly killSwitchMutation = injectMutation(() => ({
		mutationFn: (input: { jobId: string; killSwitchEnabled: boolean }) =>
			this.rpc.call('jobs/setJobKillSwitch', 'POST', {
				orgSlug: this.orgSlug(),
				...input,
			}),
		onSuccess: () => {
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadJobsPage'],
			})
		},
	}))

	readonly runNowMutation = injectMutation(() => ({
		mutationFn: (jobId: string) =>
			this.rpc.call('jobs/runJobNow', 'POST', {
				orgSlug: this.orgSlug(),
				jobId,
			}),
		onMutate: (jobId: string) => {
			this.runningJobId.set(jobId)
		},
		onSettled: () => {
			this.runningJobId.set(null)
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadJobsPage'],
			})
		},
	}))

	constructor() {
		effect(() => {
			const headData = this.query.data()?.head
			if (headData) this.head.applyHead(headData)
		})
	}

	updateFilter(key: string, value: string): void {
		void navigatePresentationParams(this.router, this.route, {
			[key]: value || null,
		})
	}

	toggleKillSwitch(jobId: string, killSwitchEnabled: boolean): void {
		this.killSwitchMutation.mutate({ jobId, killSwitchEnabled })
	}

	runNow(jobId: string): void {
		this.runNowMutation.mutate(jobId)
	}
}
