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
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
	navigatePresentationParams,
} from '#angular/core/index.ts'
import { workflowsPageQuery, type WorkflowSummary } from './operations-rpc.ts'

@Component({
	selector: 'kody-workflows-page',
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
		<div class="ops-page" data-testid="workflows-page">
			<kody-section
				title="Workflows"
				description="Long-running durable workflows and active run cancellation controls."
			>
				<kody-toolbar [count]="filteredWorkflows().length + ' workflows'">
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Filter workflows…"
							ariaLabel="Filter workflows"
							[value]="searchFilter()"
							(valueChange)="updateFilter('q', $event)"
						/>
					</div>
					<div kodyToolbarControls>
						<kody-select
							ariaLabel="Workflow state filter"
							[value]="viewFilter()"
							(valueChange)="updateFilter('view', $event)"
						>
							<option value="active">Active</option>
							<option value="completed">Completed</option>
							<option value="all">All</option>
						</kody-select>
					</div>
				</kody-toolbar>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading workflows" />
				} @else if (query.isError()) {
					<kody-alert tone="error">
						{{ query.error()?.message ?? 'Unable to load workflows.' }}
					</kody-alert>
				} @else {
					<div class="ops-card">
						@if (filteredWorkflows().length === 0) {
							<p class="ops-meta">No workflows match the current filter.</p>
						} @else {
							<ul class="ops-list">
								@for (workflow of filteredWorkflows(); track workflow.id) {
									<li class="ops-row">
										<kody-stack gap="xs">
											<strong>{{ workflow.name || workflow.id }}</strong>
											@if (workflow.packageName) {
												<span class="ops-meta">{{ workflow.packageName }}</span>
											}
										</kody-stack>
										<kody-inline gap="sm">
											<kody-badge
												[tone]="
													workflow.status === 'running' ? 'accent' : 'neutral'
												"
											>
												{{ workflow.status || 'idle' }}
											</kody-badge>
											@if (workflow.activeRunId) {
												<kody-button
													variant="danger"
													size="sm"
													[pending]="cancellingRunId() === workflow.activeRunId"
													pendingLabel="Cancelling…"
													(clicked)="
														cancelRun(workflow.id, workflow.activeRunId)
													"
												>
													Cancel run
												</kody-button>
											}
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
export class WorkflowsPageComponent {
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
	readonly cancellingRunId = signal<string | null>(null)

	readonly query = injectPageQuery(() =>
		workflowsPageQuery(this.scope().actorKey, {
			orgSlug: this.orgSlug(),
			returnToWorkflowId: this.routeParams().get('workflowId') ?? undefined,
		}),
	)

	readonly filteredWorkflows = computed<ReadonlyArray<WorkflowSummary>>(() => {
		const raw = this.query.data()?.payload?.workflows
		const list = Array.isArray(raw) ? raw : []
		const q = this.searchFilter().trim().toLowerCase()
		const view = this.viewFilter()
		return list.filter((w) => {
			if (view === 'active' && w.status === 'completed') return false
			if (view === 'completed' && w.status !== 'completed') return false
			if (
				q &&
				!(w.name ?? w.id).toLowerCase().includes(q) &&
				!(w.packageName ?? '').toLowerCase().includes(q)
			) {
				return false
			}
			return true
		})
	})

	readonly cancelMutation = injectMutation(() => ({
		mutationFn: (input: { workflowId: string; runId: string }) =>
			this.rpc.call('workflows/cancelWorkflowRun', 'POST', {
				orgSlug: this.orgSlug(),
				...input,
			}),
		onMutate: (input: { workflowId: string; runId: string }) => {
			this.cancellingRunId.set(input.runId)
		},
		onSettled: () => {
			this.cancellingRunId.set(null)
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadWorkflowsPage'],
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

	cancelRun(workflowId: string, runId: string): void {
		this.cancelMutation.mutate({ workflowId, runId })
	}
}
