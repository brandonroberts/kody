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
	KodyDesktopMachinePanelComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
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
import {
	type ExecutionChainEntry,
	executionContextsPageQuery,
	type ExecutionContextSummary,
} from './operations-rpc.ts'

@Component({
	selector: 'kody-execution-contexts-page',
	standalone: true,
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyDesktopMachinePanelComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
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
		.ops-grid {
			display: grid;
			gap: var(--space-md, 1rem);
			grid-template-columns: minmax(0, 1fr);
		}
		@media (min-width: 60rem) {
			.ops-grid {
				grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
				align-items: start;
			}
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
			background: var(--color-surface);
			width: 100%;
			text-align: left;
			cursor: pointer;
			color: inherit;
		}
		.ops-row[data-selected='true'] {
			border-color: var(--color-primary);
		}
		.ops-meta {
			font-size: 0.875rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<div class="ops-page" data-testid="execution-contexts-page">
			<kody-section
				title="Execution contexts"
				description="Manage linked desktop/local execution runners, hop recording, and fallback execution chains."
			>
				<kody-toolbar [count]="filteredContexts().length + ' contexts'">
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Filter execution contexts…"
							ariaLabel="Filter execution contexts"
							[value]="searchFilter()"
							(valueChange)="updateFilter('q', $event)"
						/>
					</div>
				</kody-toolbar>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading execution contexts" />
				} @else if (query.isError()) {
					<kody-alert tone="error">
						{{ query.error()?.message ?? 'Unable to load execution contexts.' }}
					</kody-alert>
				} @else {
					<kody-desktop-machine-panel [orgSlug]="teamOrgSlug()" />
					<div class="ops-grid">
						<div class="ops-card">
							@if (filteredContexts().length === 0) {
								<p class="ops-meta">No execution contexts registered.</p>
							} @else {
								<ul class="ops-list">
									@for (ctxItem of filteredContexts(); track ctxItem.id) {
										<li>
											<button
												type="button"
												class="ops-row"
												[attr.data-selected]="selectedId() === ctxItem.id"
												(click)="selectedId.set(ctxItem.id)"
											>
												<div>
													<strong>{{ ctxItem.name || ctxItem.id }}</strong>
													@if (ctxItem.hostname) {
														<div class="ops-meta">{{ ctxItem.hostname }}</div>
													}
												</div>
												<kody-badge
													[tone]="
														ctxItem.status === 'online' ? 'accent' : 'neutral'
													"
												>
													{{ ctxItem.status || 'offline' }}
												</kody-badge>
											</button>
										</li>
									}
								</ul>
							}
						</div>

						@if (selectedContext(); as current) {
							<div class="ops-card" data-testid="execution-context-detail">
								<kody-stack gap="md">
									<h3>{{ current.name || current.id }}</h3>
									<kody-inline justify="between">
										<span>Hop recording</span>
										<kody-switch
											ariaLabel="Toggle hop recording"
											[checked]="!!current.hopRecordingEnabled"
											[disabled]="hopRecordingMutation.isPending()"
											(checkedChange)="toggleHopRecording(current.id, $event)"
										/>
									</kody-inline>
									<kody-inline gap="sm">
										<kody-button
											variant="secondary"
											size="sm"
											[pending]="daemonMutation.isPending()"
											pendingLabel="Checking…"
											(clicked)="runDaemonAction(current.id, 'problems')"
										>
											Check status
										</kody-button>
										<kody-button
											variant="secondary"
											size="sm"
											(clicked)="runDaemonAction(current.id, 'restart')"
										>
											Restart
										</kody-button>
										<kody-button
											variant="danger"
											size="sm"
											[pending]="deleteMutation.isPending()"
											pendingLabel="Removing…"
											(clicked)="deleteContext(current.id)"
										>
											Remove
										</kody-button>
									</kody-inline>
								</kody-stack>
							</div>
						}
					</div>

					<div class="ops-card" data-testid="execution-chain-panel">
						<kody-stack gap="sm">
							<kody-inline justify="between">
								<strong>Execution chain</strong>
								<kody-button
									variant="secondary"
									size="sm"
									[pending]="chainMutation.isPending()"
									pendingLabel="Saving…"
									(clicked)="saveCloudFallbackChain()"
								>
									Set cloud fallback
								</kody-button>
							</kody-inline>
							<p class="ops-meta">
								Current chain entries: {{ chainEntries().length }}
							</p>
						</kody-stack>
					</div>
				}
			</kody-section>
		</div>
	`,
})
export class ExecutionContextsPageComponent {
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
	readonly selectedId = signal<string | null>(
		this.route.snapshot.paramMap.get('contextId'),
	)

	readonly query = injectPageQuery(() =>
		executionContextsPageQuery(this.scope().actorKey, {
			orgSlug: this.orgSlug(),
			contextId: this.routeParams().get('contextId') ?? undefined,
			cursor: this.queryParams().get('cursor') ?? undefined,
		}),
	)

	readonly allContexts = computed<ReadonlyArray<ExecutionContextSummary>>(
		() => {
			const raw = this.query.data()?.payload?.contexts
			return Array.isArray(raw) ? raw : []
		},
	)

	readonly filteredContexts = computed(() => {
		const q = this.searchFilter().trim().toLowerCase()
		if (!q) return this.allContexts()
		return this.allContexts().filter(
			(item) =>
				(item.name ?? item.id).toLowerCase().includes(q) ||
				(item.hostname ?? '').toLowerCase().includes(q),
		)
	})

	readonly selectedContext = computed(() => {
		const id = this.selectedId()
		if (!id) return this.filteredContexts()[0] ?? null
		return this.allContexts().find((item) => item.id === id) ?? null
	})

	readonly teamOrgSlug = computed<string | null>(() => {
		const payload = this.query.data()?.payload as
			| { personalOrg?: boolean; orgSlug?: string }
			| undefined
		if (!payload || payload.personalOrg) return null
		return payload.orgSlug ?? (this.orgSlug() || null)
	})

	readonly chainEntries = computed<ReadonlyArray<ExecutionChainEntry>>(() => {
		const raw = this.query.data()?.payload?.chain as
			| ReadonlyArray<ExecutionChainEntry>
			| { entries?: ReadonlyArray<ExecutionChainEntry> }
			| undefined
		if (Array.isArray(raw)) return raw
		if (raw && Array.isArray(raw.entries)) return raw.entries
		return []
	})

	readonly hopRecordingMutation = injectMutation(() => ({
		mutationFn: (input: { contextId: string; enabled: boolean }) =>
			this.rpc.call(
				'execution-contexts/setExecutionContextHopRecording',
				'POST',
				{ orgSlug: this.orgSlug(), ...input },
			),
		onSuccess: () => {
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadExecutionContextsPage'],
			})
		},
	}))

	readonly daemonMutation = injectMutation(() => ({
		mutationFn: (input: {
			contextId: string
			action: 'pause' | 'resume' | 'restart' | 'update' | 'logs' | 'problems'
		}) =>
			this.rpc.call(
				'execution-contexts/runExecutionContextDaemonAction',
				'POST',
				{ orgSlug: this.orgSlug(), ...input },
			),
	}))

	readonly deleteMutation = injectMutation(() => ({
		mutationFn: (contextId: string) =>
			this.rpc.call('execution-contexts/deleteExecutionContext', 'POST', {
				orgSlug: this.orgSlug(),
				contextId,
			}),
		onSuccess: () => {
			this.selectedId.set(null)
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadExecutionContextsPage'],
			})
		},
	}))

	readonly chainMutation = injectMutation(() => ({
		mutationFn: (entries: ReadonlyArray<ExecutionChainEntry>) => {
			const rawChain = this.query.data()?.payload?.chain as
				| { strict?: boolean; updatedAt?: string | null }
				| undefined
			return this.rpc.call('execution-contexts/setExecutionChain', 'POST', {
				orgSlug: this.orgSlug(),
				entries,
				strict: Boolean(rawChain?.strict),
				ifMatch: rawChain?.updatedAt ?? null,
			})
		},
		onSuccess: () => {
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadExecutionContextsPage'],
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

	toggleHopRecording(contextId: string, enabled: boolean): void {
		this.hopRecordingMutation.mutate({ contextId, enabled })
	}

	runDaemonAction(
		contextId: string,
		action: 'pause' | 'resume' | 'restart' | 'update' | 'logs' | 'problems',
	): void {
		this.daemonMutation.mutate({ contextId, action })
	}

	deleteContext(contextId: string): void {
		this.deleteMutation.mutate(contextId)
	}

	saveCloudFallbackChain(): void {
		const contextEntries: Array<ExecutionChainEntry> = this.allContexts()
			.filter((c) => c.optedIn !== false)
			.map((c) => ({ kind: 'context' as const, id: c.id }))
		this.chainMutation.mutate([...contextEntries, { kind: 'cloud' }])
	}
}
