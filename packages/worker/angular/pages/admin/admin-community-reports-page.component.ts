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
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySelectComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
	KodyTableComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import type { AdminCommunityReportsLoaderData } from '#universal/loader-data.ts'
import {
	createBoundAdminPageQuery,
	loadAdminCommunityReportsRpc,
	reconcileAdminCommunityReportInCache,
	resolveAdminAccessError,
	resolveAdminCommunityReportRpc,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminDate,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-community-reports-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySelectComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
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
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-community-reports-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Community reports"
					description="Review reported community listings, record moderation notes, and resolve or dismiss reports."
				/>

				<kody-toolbar [count]="reports().length + ' reports'">
					<div kodyToolbarControls>
						<kody-select
							size="sm"
							ariaLabel="Filter reports by status"
							[value]="statusFilter()"
							(valueChange)="statusFilter.set($event)"
						>
							<option value="open">Open</option>
							<option value="resolved">Resolved</option>
							<option value="dismissed">Dismissed</option>
							<option value="all">All</option>
						</kody-select>
					</div>
				</kody-toolbar>

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading community reports" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load community reports."
						(retry)="query.refetch()"
					/>
				} @else {
					<div class="admin-panel">
						<kody-field
							label="Resolution note"
							description="Attached to any report resolved or dismissed below."
						>
							<kody-input
								size="sm"
								placeholder="Reviewed listing; took appropriate action…"
								[value]="resolutionNote()"
								(valueChange)="resolutionNote.set($event)"
							/>
						</kody-field>

						@if (reports().length === 0) {
							<p class="admin-muted">No community reports in this queue.</p>
						} @else {
							<kody-table>
								<thead>
									<tr>
										<th scope="col">Listing</th>
										<th scope="col">Reason</th>
										<th scope="col">Status</th>
										<th scope="col">Created</th>
										<th scope="col">Actions</th>
									</tr>
								</thead>
								<tbody>
									@for (report of reports(); track report.id) {
										<tr>
											<td>
												<kody-stack gap="xs">
													<strong>{{ report.listingName }}</strong>
													<kody-site-link
														[href]="'/admin/users/' + report.listingOwnerUserId"
													>
														Owner account
													</kody-site-link>
												</kody-stack>
											</td>
											<td>{{ report.reason }}</td>
											<td>
												<kody-badge [tone]="statusTone(report.status)">
													{{ report.status }}
												</kody-badge>
											</td>
											<td>{{ formatDate(report.createdAt) }}</td>
											<td>
												@if (report.status === 'open') {
													<kody-inline gap="xs">
														<kody-button
															variant="primary"
															size="xs"
															[pending]="resolveMutation.isPending()"
															(clicked)="decide(report.id, 'resolved')"
														>
															Resolve
														</kody-button>
														<kody-button
															variant="secondary"
															size="xs"
															[pending]="resolveMutation.isPending()"
															(clicked)="decide(report.id, 'dismissed')"
														>
															Dismiss
														</kody-button>
													</kody-inline>
												} @else {
													<span class="admin-muted">
														{{ report.resolutionNote || 'Closed' }}
													</span>
												}
											</td>
										</tr>
									}
								</tbody>
							</kody-table>
						}
					</div>
				}
			}
		</kody-stack>
	`,
})
export class AdminCommunityReportsPageComponent {
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly formatDate = formatAdminDate
	protected readonly statusFilter = signal('open')
	protected readonly resolutionNote = signal('')
	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		{ status?: string },
		AdminPageEnvelope<AdminCommunityReportsLoaderData>
	>('loadAdminCommunityReports', loadAdminCommunityReportsRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, { status: this.statusFilter() }),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly reports = computed(() => {
		const data = this.query.data()
		if (!data || data.forbidden) return []
		return data.payload.reports
	})

	protected readonly resolveMutation = injectMutation(() => ({
		mutationFn: (input: {
			reportId: string
			status: 'resolved' | 'dismissed'
			resolutionNote: string
		}) =>
			this.rpc.call<typeof input, { ok: true }>(
				resolveAdminCommunityReportRpc.id,
				resolveAdminCommunityReportRpc.method,
				input,
			),
		onSuccess: (_res, vars) => {
			reconcileAdminCommunityReportInCache(this.queryClient, vars)
			this.notice.set({
				tone: 'info',
				text: `Marked report as ${vars.status}.`,
			})
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminCommunityReports'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to update community report.',
			})
		},
	}))

	constructor() {
		effect(() => {
			const data = this.query.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Community Reports | Admin | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected statusTone(
		status: 'open' | 'resolved' | 'dismissed',
	): 'warning' | 'accent' | 'neutral' {
		if (status === 'open') return 'warning'
		if (status === 'resolved') return 'accent'
		return 'neutral'
	}

	protected decide(reportId: string, status: 'resolved' | 'dismissed'): void {
		this.resolveMutation.mutate({
			reportId,
			status,
			resolutionNote: this.resolutionNote().trim(),
		})
	}
}
