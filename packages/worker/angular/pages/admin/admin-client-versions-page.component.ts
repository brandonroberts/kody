import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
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
} from '#angular/core/index.ts'
import {
	createBoundAdminPageQuery,
	loadAdminClientVersionsRpc,
	resolveAdminAccessError,
	type AdminClientVersionsLoaderData,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-client-versions-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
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
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
		.admin-code {
			font-family: var(--font-mono, monospace);
			font-size: 0.85rem;
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-client-versions-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Client version age"
					description="Track CLI and desktop client version distribution and build age thresholds."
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

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading client version telemetry" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load client version metrics."
						(retry)="query.refetch()"
					/>
				} @else if (payload(); as data) {
					<div class="admin-panel">
						<kody-section
							title="Percentage on older builds"
							[description]="'Active window: last ' + data.activeDays + ' days'"
							[headingLevel]="4"
						>
							<kody-inline gap="md" align="end">
								<kody-field label="Count mode">
									<kody-select
										size="sm"
										[value]="mode()"
										(valueChange)="setMode($event)"
									>
										<option value="installs">Installs</option>
										<option value="users">Distinct users</option>
									</kody-select>
								</kody-field>
								<kody-field [label]="'Older than ' + thresholdDays() + ' days'">
									<input
										type="range"
										min="0"
										max="180"
										[value]="thresholdDays()"
										(input)="onThresholdInput($event)"
									/>
								</kody-field>
							</kody-inline>

							<kody-inline gap="md">
								@for (entry of activeSeries(); track entry.client) {
									<kody-badge tone="neutral">
										{{ entry.client.toUpperCase() }}:
										{{ percentAtThreshold(entry) }}
										({{ entry.total }} total)
									</kody-badge>
								}
							</kody-inline>
						</kody-section>
					</div>

					<div class="admin-panel">
						<kody-section title="Observed client builds" [headingLevel]="4">
							@if (data.versions.length === 0) {
								<p class="admin-muted">No client versions observed yet.</p>
							} @else {
								<kody-table>
									<thead>
										<tr>
											<th scope="col">Client</th>
											<th scope="col">Version</th>
											<th scope="col">Age (days)</th>
											<th scope="col">Installs</th>
											<th scope="col">Users</th>
										</tr>
									</thead>
									<tbody>
										@for (
											row of data.versions;
											track row.client + ':' + row.version
										) {
											<tr>
												<td>
													<kody-badge tone="neutral">{{
														row.client.toUpperCase()
													}}</kody-badge>
												</td>
												<td>
													<code class="admin-code">{{ row.version }}</code>
												</td>
												<td>{{ row.ageDays ?? '—' }}</td>
												<td>{{ row.installs }}</td>
												<td>{{ row.users }}</td>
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
export class AdminClientVersionsPageComponent {
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly mode = signal<'installs' | 'users'>('installs')
	protected readonly thresholdDays = signal(30)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		void,
		AdminPageEnvelope<AdminClientVersionsLoaderData>
	>('loadAdminClientVersions', loadAdminClientVersionsRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, undefined),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly payload = computed<AdminClientVersionsLoaderData | null>(
		() => {
			const data = this.query.data()
			if (!data || data.forbidden) return null
			return data.payload
		},
	)

	protected readonly activeSeries = computed(() => {
		const data = this.payload()
		if (!data) return []
		return data.series.find((s) => s.mode === this.mode())?.clients ?? []
	})

	constructor() {
		effect(() => {
			const data = this.query.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Client Versions | Admin Insights | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected setMode(value: string): void {
		this.mode.set(value === 'users' ? 'users' : 'installs')
	}

	protected onThresholdInput(event: Event): void {
		const target = event.target as HTMLInputElement | null
		if (!target) return
		const parsed = Number(target.value)
		if (Number.isFinite(parsed)) {
			this.thresholdDays.set(Math.min(180, Math.max(0, Math.round(parsed))))
		}
	}

	protected percentAtThreshold(
		entry: AdminClientVersionsLoaderData['series'][number]['clients'][number],
	): string {
		const days = this.thresholdDays()
		const point = entry.points.find((p) => p.ageDays >= days)
		if (!point || point.percentOlder === null) return 'Not available'
		return `${point.percentOlder.toFixed(1)}%`
	}
}
