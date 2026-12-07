import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { QueryClient } from '@tanstack/angular-query'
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
	KodyStackComponent,
	KodyTableComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
	injectUiActor,
} from '#angular/core/index.ts'
import {
	adminCodemodRunState,
	type AdminCodemodRunState,
} from '#client/routes/admin-codemod-run-state.ts'
import {
	formatFindings,
	formatSummaryCounts,
	maxRunSteps,
	parseCommaSeparatedIds,
	runModes,
	type LiveRunItem,
	type RunMode,
} from '#client/routes/admin-codemods-shared.ts'
import type {
	AdminCodemodRunListItem,
	AdminCodemodsLoaderData,
} from '#universal/loader-data.ts'
import {
	createBoundAdminPageQuery,
	loadAdminCodemodsRpc,
	resolveAdminAccessError,
	stepAdminCodemodRunRpc,
	type AdminPageEnvelope,
	type StepAdminCodemodRunInput,
	type StepAdminCodemodRunResult,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminDate,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-codemods-page',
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
		.admin-grid-2 {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
		.admin-code {
			font-family: var(--font-mono, monospace);
			font-size: 0.8rem;
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-codemods-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Admin codemods"
					description="Execute fleet scans, dry-runs, applies, and reverts with bounded paged execution and run history."
				/>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading codemods" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load codemods."
						(retry)="query.refetch()"
					/>
				} @else if (payload(); as data) {
					<div class="admin-panel">
						<kody-section
							title="Run codemod"
							description="Dry-run or scan before applying changes across user packages."
							[headingLevel]="4"
						>
							<div class="admin-grid-2">
								<kody-field label="Codemod">
									<kody-select
										size="sm"
										[value]="selectedCodemodId()"
										(valueChange)="selectedCodemodId.set($event)"
									>
										@for (cm of data.codemods; track cm.id) {
											<option [value]="cm.id">{{ cm.id }}</option>
										}
									</kody-select>
								</kody-field>
								<kody-field label="Mode">
									<kody-select
										size="sm"
										[value]="selectedMode()"
										(valueChange)="setMode($event)"
									>
										@for (mode of modes; track mode) {
											<option [value]="mode">{{ mode }}</option>
										}
									</kody-select>
								</kody-field>
								<kody-field label="Scope user ID (optional)">
									<kody-input
										size="sm"
										placeholder="64-hex stable user ID"
										[value]="scopeUserId()"
										(valueChange)="scopeUserId.set($event)"
									/>
								</kody-field>
								<kody-field label="Package IDs (comma-separated, optional)">
									<kody-input
										size="sm"
										placeholder="pkg_1, pkg_2"
										[value]="packageIdsInput()"
										(valueChange)="packageIdsInput.set($event)"
									/>
								</kody-field>
							</div>

							@if (selectedMode() === 'revert') {
								<kody-field label="Revert of run ID">
									<kody-input
										size="sm"
										placeholder="run_…"
										[value]="revertOfRunId()"
										(valueChange)="revertOfRunId.set($event)"
									/>
								</kody-field>
							}

							<kody-inline gap="sm">
								<kody-button
									variant="primary"
									size="sm"
									[disabled]="!selectedCodemodId() || isRunning()"
									[pending]="isRunning()"
									(clicked)="startRun()"
								>
									Start {{ selectedMode() }}
								</kody-button>
								@if (isRunning()) {
									<kody-button
										variant="danger"
										size="sm"
										[disabled]="runView().status === 'stopping'"
										(clicked)="stopRun()"
									>
										{{
											runView().status === 'stopping'
												? 'Stopping…'
												: 'Stop after current batch'
										}}
									</kody-button>
								}
							</kody-inline>

							@if (runView(); as state) {
								@if (state.status !== 'idle') {
									<kody-alert
										[tone]="state.status === 'error' ? 'error' : 'info'"
										role="status"
									>
										<kody-stack gap="xs">
											<strong>Status: {{ state.status }}</strong>
											@if (
												state.status === 'complete' || state.status === 'error'
											) {
												<span>{{ state.message }}</span>
											}
											<span>{{ formatSummary(state.summary) }}</span>
										</kody-stack>
									</kody-alert>

									@if (state.items.length > 0) {
										<kody-table>
											<thead>
												<tr>
													<th scope="col">Package</th>
													<th scope="col">Status</th>
													<th scope="col">Changed paths</th>
													<th scope="col">Findings</th>
												</tr>
											</thead>
											<tbody>
												@for (item of state.items; track item.itemId) {
													<tr>
														<td>
															<code class="admin-code">{{ item.kodyId }}</code>
														</td>
														<td>
															<kody-badge
																[tone]="item.error ? 'danger' : 'neutral'"
															>
																{{ item.status }}
															</kody-badge>
														</td>
														<td>{{ item.changedPaths.join(', ') || '—' }}</td>
														<td>
															{{ item.error || formatFindings(item.findings) }}
														</td>
													</tr>
												}
											</tbody>
										</kody-table>
									}
								}
							}
						</kody-section>
					</div>

					<div class="admin-panel">
						<kody-section
							title="Recent codemod runs"
							[description]="data.runs.length + ' recorded runs'"
							[headingLevel]="4"
						>
							@if (data.runs.length === 0) {
								<p class="admin-muted">No codemod runs recorded yet.</p>
							} @else {
								<kody-table>
									<thead>
										<tr>
											<th scope="col">Run ID</th>
											<th scope="col">Codemod</th>
											<th scope="col">Mode</th>
											<th scope="col">Status</th>
											<th scope="col">Created</th>
										</tr>
									</thead>
									<tbody>
										@for (run of data.runs; track run.id) {
											<tr>
												<td>
													<code class="admin-code">{{ run.id }}</code>
												</td>
												<td>
													<code class="admin-code">{{ run.codemodId }}</code>
												</td>
												<td>
													<kody-badge tone="neutral">{{ run.mode }}</kody-badge>
												</td>
												<td>
													<kody-badge [tone]="runStatusTone(run.status)">
														{{ run.status }}
													</kody-badge>
												</td>
												<td>{{ formatDate(run.createdAt) }}</td>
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
export class AdminCodemodsPageComponent {
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly modes = runModes
	protected readonly formatDate = formatAdminDate
	protected readonly formatSummary = formatSummaryCounts
	protected readonly formatFindings = formatFindings

	protected readonly selectedCodemodId = signal('')
	protected readonly selectedMode = signal<RunMode>('dry-run')
	protected readonly scopeUserId = signal('')
	protected readonly packageIdsInput = signal('')
	protected readonly revertOfRunId = signal('')

	private readonly runActor = injectUiActor<
		AdminCodemodRunState,
		typeof adminCodemodRunState
	>(adminCodemodRunState)
	protected readonly runView = this.runActor.view

	private stopRequested = false
	private activeRequestId = 0

	private readonly pageQueryFn = createBoundAdminPageQuery<
		void,
		AdminPageEnvelope<AdminCodemodsLoaderData>
	>('loadAdminCodemods', loadAdminCodemodsRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, undefined),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly payload = computed<AdminCodemodsLoaderData | null>(() => {
		const data = this.query.data()
		if (!data || data.forbidden) return null
		return data.payload
	})

	protected readonly isRunning = computed(() => {
		const status = this.runView().status
		return status === 'running' || status === 'stopping'
	})

	constructor() {
		effect(() => {
			const data = this.query.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Admin Codemods | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})

		effect(() => {
			const codemods = this.payload()?.codemods ?? []
			if (codemods.length > 0 && !this.selectedCodemodId()) {
				this.selectedCodemodId.set(codemods[0]!.id)
			}
		})
	}

	protected setMode(value: string): void {
		const next = runModes.find((m) => m === value) ?? 'dry-run'
		this.selectedMode.set(next)
	}

	protected runStatusTone(
		status: AdminCodemodRunListItem['status'],
	): 'accent' | 'warning' | 'danger' | 'neutral' {
		if (status === 'completed') return 'accent'
		if (status === 'failed') return 'danger'
		if (status === 'running') return 'warning'
		return 'neutral'
	}

	protected stopRun(): void {
		this.stopRequested = true
		const current = this.runView()
		if (current.status === 'running') {
			this.runActor.sendEvent({
				type: 'STOP',
				data: {
					runId: current.runId,
					items: current.items,
					summary: current.summary,
				},
			})
		}
	}

	protected async startRun(): Promise<void> {
		const codemodId = this.selectedCodemodId()
		if (!codemodId || this.isRunning()) return

		const requestId = ++this.activeRequestId
		this.stopRequested = false
		let runId: string | null = null
		const collectedItems: Array<LiveRunItem> = []
		let latestSummary: Record<string, number> = {}

		this.runActor.sendEvent({
			type: 'SUBMIT',
			requestId,
			data: { runId: null, items: [], summary: {} },
		})

		const packageIds = parseCommaSeparatedIds(this.packageIdsInput())
		const scopeUserId = this.scopeUserId().trim() || null
		const revertOfRunId =
			this.selectedMode() === 'revert'
				? this.revertOfRunId().trim() || null
				: null

		try {
			for (let step = 0; step < maxRunSteps; step += 1) {
				const stepInput: StepAdminCodemodRunInput = {
					codemodId,
					mode: this.selectedMode(),
					runId,
					scopeUserId,
					...(packageIds.length > 0 ? { packageIds } : {}),
					...(revertOfRunId ? { revertOfRunId } : {}),
				}
				const result: StepAdminCodemodRunResult = await this.rpc.call<
					StepAdminCodemodRunInput,
					StepAdminCodemodRunResult
				>(stepAdminCodemodRunRpc.id, stepAdminCodemodRunRpc.method, stepInput)
				runId = result.runId
				latestSummary = result.summary
				collectedItems.push(...result.items)

				this.runActor.sendEvent({
					type: 'PROGRESS',
					data: {
						runId,
						items: [...collectedItems],
						summary: { ...latestSummary },
					},
				})

				if (result.done || this.stopRequested) {
					await this.queryClient.invalidateQueries({
						queryKey: ['page', this.scope().actorKey, 'loadAdminCodemods'],
					})
					this.runActor.sendEvent({
						type: 'RESPONSE_OK',
						requestId,
						data: {
							runId,
							items: [...collectedItems],
							summary: { ...latestSummary },
							message: this.stopRequested
								? 'Stopped after finishing the active batch.'
								: 'Codemod run complete.',
						},
					})
					return
				}
			}

			this.runActor.sendEvent({
				type: 'RESPONSE_OK',
				requestId,
				data: {
					runId,
					items: [...collectedItems],
					summary: { ...latestSummary },
					message: `Paused after ${maxRunSteps} steps.`,
				},
			})
		} catch (error) {
			this.runActor.sendEvent({
				type: 'RESPONSE_ERROR',
				requestId,
				data: {
					runId,
					items: [...collectedItems],
					summary: { ...latestSummary },
					message:
						error instanceof Error
							? error.message
							: 'Codemod execution failed.',
				},
			})
		}
	}
}
