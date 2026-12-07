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
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodySelectComponent,
	KodyStackComponent,
	KodySwitchComponent,
	KodyTableComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import type { FeatureFlagAudience } from '#universal/feature-flags/audiences.ts'
import {
	summarizeFeatureFlagMetric,
	type MetricKind,
} from '#universal/feature-flags/metric-status.ts'
import type { AdminFeatureFlag } from '#universal/feature-flags/types.ts'
import type { AdminFeatureFlagsLoaderData } from '#universal/loader-data.ts'
import {
	clearAdminFeatureFlagOrgOverrideRpc,
	clearAdminFeatureFlagOverrideRpc,
	createBoundAdminPageQuery,
	deleteAdminStaleFeatureFlagRpc,
	loadAdminFeatureFlagsRpc,
	reconcileGlobalFeatureFlagCache,
	resolveAdminAccessError,
	setAdminFeatureFlagOrgOverrideRpc,
	setAdminFeatureFlagOverrideRpc,
	setAdminGlobalFeatureFlagRpc,
	type AdminPageEnvelope,
	type SetAdminGlobalFeatureFlagInput,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminDate,
} from './admin-shared.ts'

type RolloutFilter = 'all' | 'on' | 'off' | 'partial' | 'stale'
type MetricFilter = 'all' | MetricKind

export function classifyFeatureFlagRollout(
	flag: AdminFeatureFlag,
): Exclude<RolloutFilter, 'all'> {
	if (flag.stale) return 'stale'
	const enabled = flag.global
		? flag.global.enabled
		: Boolean(flag.defaultEnabled)
	if (!enabled) return 'off'
	const pct = flag.global?.rolloutPercent ?? null
	if (pct !== null && pct > 0 && pct < 100) return 'partial'
	return 'on'
}

export function filterFeatureFlags(
	flags: ReadonlyArray<AdminFeatureFlag>,
	options: {
		search: string
		rollout: RolloutFilter
		metric: MetricFilter
	},
): Array<AdminFeatureFlag> {
	const needle = options.search.trim().toLowerCase()
	return flags.filter((flag) => {
		if (
			options.rollout !== 'all' &&
			classifyFeatureFlagRollout(flag) !== options.rollout
		) {
			return false
		}
		if (options.metric !== 'all') {
			const metric = summarizeFeatureFlagMetric(flag)
			if (metric.kind !== options.metric) return false
		}
		if (!needle) return true
		const haystack = [
			flag.key,
			flag.description ?? '',
			...flag.orgOverrides.map((o) => `@${o.slug}`),
			...flag.overrides.map((u) => u.username),
		]
			.join(' ')
			.toLowerCase()
		return haystack.includes(needle)
	})
}

@Component({
	selector: 'kody-admin-feature-flags-page',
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
		KodySwitchComponent,
		KodyTableComponent,
		KodyToolbarComponent,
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
		.admin-flags-layout {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			gap: var(--spacing-lg, 1.5rem);
		}
		.admin-flags-layout--split {
			grid-template-columns: minmax(0, 1.3fr) minmax(20rem, 1fr);
			align-items: start;
		}
		.admin-row-selected {
			background: var(--color-primary-softest);
		}
		.admin-code {
			font-family: var(--font-mono, monospace);
			font-size: 0.85rem;
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
		@media (max-width: 1024px) {
			.admin-flags-layout--split {
				grid-template-columns: minmax(0, 1fr);
			}
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-feature-flags-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Admin feature flags"
					[description]="headerSummary()"
				/>

				<kody-toolbar [count]="filteredFlags().length + ' flags'">
					<div kodyToolbarSearch>
						<kody-input
							type="search"
							size="sm"
							placeholder="Search flags, orgs, or users…"
							ariaLabel="Search feature flags"
							[value]="searchQuery()"
							(valueChange)="searchQuery.set($event)"
						/>
					</div>
					<div kodyToolbarControls>
						<kody-inline gap="sm">
							<kody-select
								size="sm"
								ariaLabel="Filter by rollout"
								[value]="rolloutFilter()"
								(valueChange)="setRolloutFilter($event)"
							>
								<option value="all">All ({{ allFlags().length }})</option>
								<option value="on">On ({{ rolloutCounts().on }})</option>
								<option value="off">Off ({{ rolloutCounts().off }})</option>
								<option value="partial">
									Partial ({{ rolloutCounts().partial }})
								</option>
								<option value="stale">
									Stale ({{ rolloutCounts().stale }})
								</option>
							</kody-select>

							<kody-select
								size="sm"
								ariaLabel="Filter by metric"
								[value]="metricFilter()"
								(valueChange)="setMetricFilter($event)"
							>
								<option value="all">All metrics</option>
								<option value="on-track">On track</option>
								<option value="behind">Behind</option>
								<option value="not-enough-data">Not enough data</option>
								<option value="no-metric">No metric</option>
							</kody-select>
						</kody-inline>
					</div>
				</kody-toolbar>

				@if (actionNotice(); as notice) {
					<kody-alert [tone]="notice.tone" role="status">
						{{ notice.message }}
					</kody-alert>
				}

				@if (flagsQuery.isPending() && allFlags().length === 0) {
					<kody-loading-indicator label="Loading feature flags" />
				} @else if (flagsQuery.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="flagsQuery.error()"
						fallbackMessage="Unable to load feature flags."
						(retry)="flagsQuery.refetch()"
					/>
				} @else {
					<div
						class="admin-flags-layout"
						[class.admin-flags-layout--split]="!!selectedFlag()"
					>
						<div class="admin-panel">
							@if (filteredFlags().length === 0) {
								<p class="admin-muted">No flags match the active filters.</p>
							} @else {
								<kody-table>
									<thead>
										<tr>
											<th scope="col">Flag</th>
											<th scope="col">Global</th>
											<th scope="col">Metric</th>
											<th scope="col">Overrides</th>
										</tr>
									</thead>
									<tbody>
										@for (flag of filteredFlags(); track flag.key) {
											<tr
												[class.admin-row-selected]="
													selectedFlag()?.key === flag.key
												"
											>
												<td>
													<kody-stack gap="xs">
														<kody-inline gap="xs">
															<kody-button
																variant="ghost"
																size="xs"
																(clicked)="selectFlag(flag.key)"
															>
																<code class="admin-code">{{ flag.key }}</code>
															</kody-button>
															@if (flag.stale) {
																<kody-badge tone="warning">Stale</kody-badge>
															}
														</kody-inline>
														@if (flag.description) {
															<span class="admin-muted">{{
																flag.description
															}}</span>
														}
													</kody-stack>
												</td>
												<td>
													<kody-inline gap="xs">
														<kody-switch
															[checked]="isFlagEnabled(flag)"
															[disabled]="
																flag.stale || toggleGlobalMutation.isPending()
															"
															[ariaLabel]="'Toggle ' + flag.key"
															(checkedChange)="toggleFlagGlobal(flag, $event)"
														/>
														<kody-badge
															[tone]="
																isFlagEnabled(flag) ? 'accent' : 'neutral'
															"
														>
															{{ rolloutBadgeLabel(flag) }}
														</kody-badge>
													</kody-inline>
												</td>
												<td>
													<kody-badge [tone]="metricSummary(flag).tone">
														{{ metricSummary(flag).label }}
													</kody-badge>
												</td>
												<td>
													<span class="admin-muted">
														{{ overrideSummary(flag) }}
													</span>
												</td>
											</tr>
										}
									</tbody>
								</kody-table>
							}
						</div>

						@if (selectedFlag(); as flag) {
							<aside class="admin-panel" data-testid="admin-flag-detail">
								<kody-inline justify="between" gap="sm">
									<kody-stack gap="xs">
										<h2 style="margin: 0">
											<code class="admin-code">{{ flag.key }}</code>
										</h2>
										<p class="admin-muted">
											{{ flag.description || 'No description in registry.' }}
										</p>
									</kody-stack>
									<kody-button
										variant="ghost"
										size="xs"
										(clicked)="selectFlag(null)"
									>
										Close
									</kody-button>
								</kody-inline>

								@if (flag.stale) {
									<kody-alert tone="error">
										This flag is absent from the code registry. You can delete
										its stale records once all overrides are cleaned up.
									</kody-alert>
									<kody-button
										variant="danger"
										size="sm"
										[pending]="deleteStaleMutation.isPending()"
										(clicked)="deleteStaleFlag(flag.key)"
									>
										Delete stale flag
									</kody-button>
								} @else {
									<kody-section
										title="Global switch"
										[description]="
											flag.global
												? 'Last updated ' + formatDate(flag.global.updatedAt)
												: 'Using registry default'
										"
										[headingLevel]="4"
									>
										<kody-inline gap="sm">
											<kody-switch
												[checked]="isFlagEnabled(flag)"
												[disabled]="toggleGlobalMutation.isPending()"
												[ariaLabel]="'Global switch for ' + flag.key"
												(checkedChange)="toggleFlagGlobal(flag, $event)"
											/>
											<span>
												{{ isFlagEnabled(flag) ? 'Enabled' : 'Disabled' }}
												· Audience:
												{{
													flag.global?.audience ??
														flag.defaultAudience ??
														'everyone'
												}}
											</span>
										</kody-inline>
									</kody-section>

									<kody-section
										title="Success metric"
										[headingLevel]="4"
										[attr.data-testid]="'success-metric-' + flag.key"
									>
										@if (flag.successMetric) {
											<kody-stack gap="xs">
												<kody-inline gap="sm">
													<kody-badge [tone]="metricSummary(flag).tone">
														{{ metricSummary(flag).label }}
													</kody-badge>
													<span>{{ metricSummary(flag).detail }}</span>
												</kody-inline>
												<p class="admin-muted">
													{{ metricSummary(flag).verdict }}
												</p>
											</kody-stack>
										} @else {
											<details>
												<summary>No success metric declared</summary>
												<p class="admin-muted">
													Declare a success metric in the flag registry to
													compare On vs Off cohorts.
												</p>
											</details>
										}
									</kody-section>

									<kody-section
										title="Organization overrides"
										[headingLevel]="4"
									>
										@if (flag.orgOverrides.length === 0) {
											<p class="admin-muted">No organization overrides.</p>
										} @else {
											@for (ov of flag.orgOverrides; track ov.orgId) {
												<kody-inline justify="between" gap="sm">
													<span>
														<strong>@{{ ov.slug }}</strong> —
														{{ ov.enabled ? 'On' : 'Off' }}
													</span>
													<kody-button
														variant="ghost"
														size="xs"
														[pending]="overrideMutation.isPending()"
														(clicked)="clearOrgOverride(flag.key, ov.slug)"
													>
														Remove
													</kody-button>
												</kody-inline>
											}
										}
										<kody-inline gap="sm" align="end">
											<kody-field label="Org slug">
												<kody-input
													size="sm"
													placeholder="acme"
													[value]="orgOverrideSlug()"
													(valueChange)="orgOverrideSlug.set($event)"
												/>
											</kody-field>
											<kody-field label="State">
												<kody-select
													size="sm"
													[value]="orgOverrideEnabled()"
													(valueChange)="orgOverrideEnabled.set($event)"
												>
													<option value="true">Enable</option>
													<option value="false">Disable</option>
												</kody-select>
											</kody-field>
											<kody-button
												variant="secondary"
												size="sm"
												[disabled]="!orgOverrideSlug().trim()"
												[pending]="overrideMutation.isPending()"
												(clicked)="addOrgOverride(flag.key)"
											>
												Add org override
											</kody-button>
										</kody-inline>
									</kody-section>

									<kody-section title="User overrides" [headingLevel]="4">
										@if (flag.overrides.length === 0) {
											<p class="admin-muted">No user overrides.</p>
										} @else {
											@for (ov of flag.overrides; track ov.stableUserId) {
												<kody-inline justify="between" gap="sm">
													<span>
														<strong>{{ ov.username }}</strong> —
														{{ ov.enabled ? 'On' : 'Off' }}
													</span>
													<kody-button
														variant="ghost"
														size="xs"
														[pending]="overrideMutation.isPending()"
														(clicked)="
															clearUserOverride(flag.key, ov.stableUserId)
														"
													>
														Remove
													</kody-button>
												</kody-inline>
											}
										}
										<kody-inline gap="sm" align="end">
											<kody-field label="Username">
												<kody-input
													size="sm"
													placeholder="jane"
													[value]="userOverrideHandle()"
													(valueChange)="userOverrideHandle.set($event)"
												/>
											</kody-field>
											<kody-field label="State">
												<kody-select
													size="sm"
													[value]="userOverrideEnabled()"
													(valueChange)="userOverrideEnabled.set($event)"
												>
													<option value="true">Enable</option>
													<option value="false">Disable</option>
												</kody-select>
											</kody-field>
											<kody-button
												variant="secondary"
												size="sm"
												[disabled]="!userOverrideHandle().trim()"
												[pending]="overrideMutation.isPending()"
												(clicked)="addUserOverride(flag.key)"
											>
												Add override
											</kody-button>
										</kody-inline>
									</kody-section>
								}
							</aside>
						}
					</div>
				}
			}
		</kody-stack>
	`,
})
export class AdminFeatureFlagsPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	private readonly queryParamMap = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly formatDate = formatAdminDate
	protected readonly searchQuery = signal('')
	protected readonly rolloutFilter = signal<RolloutFilter>('all')
	protected readonly metricFilter = signal<MetricFilter>('all')
	protected readonly orgOverrideSlug = signal('')
	protected readonly orgOverrideEnabled = signal('true')
	protected readonly userOverrideHandle = signal('')
	protected readonly userOverrideEnabled = signal('true')
	protected readonly actionNotice = signal<{
		tone: 'info' | 'error'
		message: string
	} | null>(null)

	private readonly adminFlagsPageQuery = createBoundAdminPageQuery<
		void,
		AdminPageEnvelope<AdminFeatureFlagsLoaderData>
	>('loadAdminFeatureFlags', loadAdminFeatureFlagsRpc, this.rpc)

	protected readonly flagsQuery = injectPageQuery(() =>
		this.adminFlagsPageQuery(this.scope().actorKey, undefined),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.flagsQuery.data(), this.flagsQuery.error()),
	)

	protected readonly allFlags = computed<ReadonlyArray<AdminFeatureFlag>>(
		() => {
			const data = this.flagsQuery.data()
			if (!data || data.forbidden) return []
			return data.payload.featureFlags
		},
	)

	protected readonly selectedFlagKey = computed(
		() => this.queryParamMap().get('flag') ?? null,
	)

	protected readonly selectedFlag = computed<AdminFeatureFlag | null>(() => {
		const key = this.selectedFlagKey()
		if (!key) return null
		return this.allFlags().find((f) => f.key === key) ?? null
	})

	protected readonly rolloutCounts = computed(() => {
		const counts = { on: 0, off: 0, partial: 0, stale: 0 }
		for (const flag of this.allFlags()) {
			counts[classifyFeatureFlagRollout(flag)] += 1
		}
		return counts
	})

	protected readonly headerSummary = computed(() => {
		const flags = this.allFlags()
		const withOverrides = flags.filter(
			(f) => f.overrides.length + f.orgOverrides.length > 0,
		).length
		const stale = flags.filter((f) => f.stale).length
		return `${flags.length} flags · ${withOverrides} with overrides · ${stale} stale`
	})

	protected readonly filteredFlags = computed(() =>
		filterFeatureFlags(this.allFlags(), {
			search: this.searchQuery(),
			rollout: this.rolloutFilter(),
			metric: this.metricFilter(),
		}),
	)

	protected readonly toggleGlobalMutation = injectMutation(() => ({
		mutationFn: (input: SetAdminGlobalFeatureFlagInput) =>
			this.rpc.call<
				SetAdminGlobalFeatureFlagInput,
				{ ok: true; featureFlags?: Array<AdminFeatureFlag> }
			>(
				setAdminGlobalFeatureFlagRpc.id,
				setAdminGlobalFeatureFlagRpc.method,
				input,
			),
		onMutate: async (vars) => {
			const queryKey = [
				'page',
				this.scope().actorKey,
				'loadAdminFeatureFlags',
			] as const
			await this.queryClient.cancelQueries({ queryKey })
			const previous = this.queryClient.getQueriesData<
				AdminPageEnvelope<AdminFeatureFlagsLoaderData>
			>({ queryKey })
			reconcileGlobalFeatureFlagCache(this.queryClient, {
				flagKey: vars.flag,
				enabled: vars.enabled,
				rolloutPercent: vars.rolloutPercent,
				audience: (vars.audience ?? undefined) as
					| FeatureFlagAudience
					| undefined,
				note: vars.note ?? undefined,
			})
			return { previous }
		},
		onSuccess: (_res, vars) => {
			this.actionNotice.set({
				tone: 'info',
				message: `Flag "${vars.flag}" turned ${vars.enabled ? 'on' : 'off'}.`,
			})
		},
		onError: (err, _vars, context) => {
			if (context?.previous) {
				for (const [key, snapshot] of context.previous) {
					this.queryClient.setQueryData(key, snapshot)
				}
			}
			this.actionNotice.set({
				tone: 'error',
				message: err.message || 'Unable to update global feature flag.',
			})
		},
		onSettled: () => {
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminFeatureFlags'],
			})
		},
	}))

	protected readonly overrideMutation = injectMutation(() => ({
		mutationFn: (task: {
			id: string
			input: Record<string, unknown>
			message: string
		}) =>
			this.rpc
				.call<Record<string, unknown>, { ok: true }>(
					task.id,
					'POST',
					task.input,
				)
				.then(() => task.message),
		onSuccess: (message) => {
			this.actionNotice.set({ tone: 'info', message })
			this.orgOverrideSlug.set('')
			this.userOverrideHandle.set('')
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminFeatureFlags'],
			})
		},
		onError: (err) => {
			this.actionNotice.set({
				tone: 'error',
				message: err.message || 'Unable to update feature flag override.',
			})
		},
	}))

	protected readonly deleteStaleMutation = injectMutation(() => ({
		mutationFn: (key: string) =>
			this.rpc.call<{ key: string }, { ok: true }>(
				deleteAdminStaleFeatureFlagRpc.id,
				deleteAdminStaleFeatureFlagRpc.method,
				{ key },
			),
		onSuccess: (_res, key) => {
			this.actionNotice.set({
				tone: 'info',
				message: `Deleted stale flag "${key}".`,
			})
			this.selectFlag(null)
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminFeatureFlags'],
			})
		},
		onError: (err) => {
			this.actionNotice.set({
				tone: 'error',
				message: err.message || 'Unable to delete stale flag.',
			})
		},
	}))

	constructor() {
		if (
			typeof document !== 'undefined' &&
			document.documentElement?.dataset['hydrated'] === 'true'
		) {
			void this.queryClient.refetchQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminFeatureFlags'],
			})
		}

		effect(() => {
			const data = this.flagsQuery.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Admin Feature Flags | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected isFlagEnabled(flag: AdminFeatureFlag): boolean {
		return flag.global ? flag.global.enabled : Boolean(flag.defaultEnabled)
	}

	protected rolloutBadgeLabel(flag: AdminFeatureFlag): string {
		if (!this.isFlagEnabled(flag)) return 'Off'
		const pct = flag.global?.rolloutPercent
		if (pct !== null && pct !== undefined && pct < 100) return `${pct}%`
		return 'On'
	}

	protected metricSummary(flag: AdminFeatureFlag) {
		return summarizeFeatureFlagMetric(flag)
	}

	protected overrideSummary(flag: AdminFeatureFlag): string {
		const names = [
			...flag.orgOverrides.map((o) => `@${o.slug}`),
			...flag.overrides.map((u) => u.username),
		]
		if (names.length === 0) return 'None'
		return names.slice(0, 3).join(', ') + (names.length > 3 ? '…' : '')
	}

	protected setRolloutFilter(value: string): void {
		const next: RolloutFilter =
			value === 'on' ||
			value === 'off' ||
			value === 'partial' ||
			value === 'stale'
				? value
				: 'all'
		this.rolloutFilter.set(next)
	}

	protected setMetricFilter(value: string): void {
		const next: MetricFilter =
			value === 'on-track' ||
			value === 'behind' ||
			value === 'not-enough-data' ||
			value === 'no-metric'
				? value
				: 'all'
		this.metricFilter.set(next)
	}

	protected selectFlag(key: string | null): void {
		void this.router.navigate([], {
			relativeTo: this.route,
			queryParams: { flag: key },
			queryParamsHandling: 'merge',
			replaceUrl: true,
		})
	}

	protected toggleFlagGlobal(flag: AdminFeatureFlag, enabled: boolean): void {
		this.toggleGlobalMutation.mutate({
			flag: flag.key,
			enabled,
		})
	}

	protected addOrgOverride(key: string): void {
		const orgSlug = this.orgOverrideSlug().trim().replace(/^@/, '')
		if (!orgSlug) return
		this.overrideMutation.mutate({
			id: setAdminFeatureFlagOrgOverrideRpc.id,
			input: { key, orgSlug, enabled: this.orgOverrideEnabled() === 'true' },
			message: `Saved org override for @${orgSlug}.`,
		})
	}

	protected clearOrgOverride(key: string, orgSlug: string): void {
		this.overrideMutation.mutate({
			id: clearAdminFeatureFlagOrgOverrideRpc.id,
			input: { key, orgSlug },
			message: `Removed org override for @${orgSlug}.`,
		})
	}

	protected addUserOverride(key: string): void {
		const username = this.userOverrideHandle().trim().replace(/^@/, '')
		if (!username) return
		this.overrideMutation.mutate({
			id: setAdminFeatureFlagOverrideRpc.id,
			input: { key, username, enabled: this.userOverrideEnabled() === 'true' },
			message: `Saved user override for ${username}.`,
		})
	}

	protected clearUserOverride(key: string, stableUserId: string): void {
		this.overrideMutation.mutate({
			id: clearAdminFeatureFlagOverrideRpc.id,
			input: { key, stableUserId },
			message: 'Removed user override.',
		})
	}

	protected deleteStaleFlag(key: string): void {
		this.deleteStaleMutation.mutate(key)
	}
}
