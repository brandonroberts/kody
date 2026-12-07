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
	KodySiteLinkComponent,
	KodyStackComponent,
	KodySwitchComponent,
	KodyTableComponent,
	KodyTextareaComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	filterStarterTemplates,
	moveStarter,
} from '#client/routes/admin-starter-templates-shared.ts'
import type {
	AdminStarterTemplate,
	AdminStarterTemplatesLoaderData,
} from '#universal/loader-data.ts'
import {
	addAdminStarterTemplateRpc,
	createBoundAdminPageQuery,
	loadAdminStarterTemplatesRpc,
	removeAdminStarterTemplateRpc,
	reorderAdminStarterTemplatesRpc,
	resolveAdminAccessError,
	updateAdminStarterTemplateRpc,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminDate,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-starter-templates-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
		KodySwitchComponent,
		KodyTableComponent,
		KodyTextareaComponent,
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
		.admin-code {
			font-family: var(--font-mono, monospace);
			font-size: 0.85rem;
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-starter-templates-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Starter templates"
					description="Curate, validate, order, and toggle starter templates offered during app creation."
				>
					@if (isEditorView()) {
						<kody-button
							kodyAdminHeaderActions
							href="/admin/starter-templates"
							variant="secondary"
							size="sm"
						>
							All templates
						</kody-button>
					} @else {
						<kody-button
							kodyAdminHeaderActions
							href="/admin/starter-templates/new"
							variant="primary"
							size="sm"
						>
							Add starter template
						</kody-button>
					}
				</kody-admin-page-header>

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading starter templates" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load starter templates."
						(retry)="query.refetch()"
					/>
				} @else if (isCreateMode()) {
					<div class="admin-panel">
						<kody-section
							title="Add starter template"
							description="Enter a package identifier (e.g. @kody/starter-app) to add it to the catalog."
							[headingLevel]="4"
						>
							<kody-inline gap="md" align="end">
								<kody-field label="Package name">
									<kody-input
										size="sm"
										placeholder="@kody/hello-world"
										[value]="newPackageName()"
										(valueChange)="newPackageName.set($event)"
									/>
								</kody-field>
								<kody-inline gap="xs">
									<kody-switch
										[checked]="newEnabled()"
										ariaLabel="Enable starter template"
										(checkedChange)="newEnabled.set($event)"
									/>
									<span>Enabled</span>
								</kody-inline>
								<kody-button
									variant="primary"
									size="sm"
									[disabled]="!newPackageName().trim()"
									[pending]="addMutation.isPending()"
									(clicked)="addStarter()"
								>
									Add starter
								</kody-button>
							</kody-inline>
						</kody-section>
					</div>
				} @else if (selectedStarter(); as starter) {
					<div class="admin-panel">
						<kody-section
							[title]="starter.name"
							[description]="starter.packageName"
							[headingLevel]="4"
						>
							<kody-inline gap="sm">
								<kody-badge
									[tone]="starter.status === 'ready' ? 'accent' : 'danger'"
								>
									{{ starter.status }}
								</kody-badge>
								<span class="admin-muted">
									Rank #{{ starter.rank }} · Updated
									{{ formatDate(starter.updatedAt) }}
								</span>
							</kody-inline>
							<p style="margin: 0">{{ starter.description }}</p>
							<kody-field label="Admin note">
								<kody-textarea
									[rows]="3"
									[value]="editNote()"
									(valueChange)="editNote.set($event)"
								/>
							</kody-field>
							<kody-inline justify="between" gap="sm">
								<kody-inline gap="xs">
									<kody-switch
										[checked]="editEnabled()"
										ariaLabel="Toggle starter template enabled"
										(checkedChange)="editEnabled.set($event)"
									/>
									<span>{{ editEnabled() ? 'Enabled' : 'Disabled' }}</span>
								</kody-inline>
								<kody-inline gap="sm">
									<kody-button
										variant="danger"
										size="sm"
										[pending]="removeMutation.isPending()"
										(clicked)="removeStarter(starter.packageId)"
									>
										Remove
									</kody-button>
									<kody-button
										variant="primary"
										size="sm"
										[pending]="updateMutation.isPending()"
										(clicked)="saveStarter(starter.packageId)"
									>
										Save changes
									</kody-button>
								</kody-inline>
							</kody-inline>
						</kody-section>
					</div>
				} @else {
					<kody-toolbar [count]="filteredStarters().length + ' templates'">
						<div kodyToolbarSearch>
							<kody-input
								type="search"
								size="sm"
								placeholder="Search name, package, or tags…"
								ariaLabel="Search starter templates"
								[value]="searchQuery()"
								(valueChange)="searchQuery.set($event)"
							/>
						</div>
					</kody-toolbar>

					<div class="admin-panel">
						@if (filteredStarters().length === 0) {
							<p class="admin-muted">No starter templates found.</p>
						} @else {
							<kody-table>
								<thead>
									<tr>
										<th scope="col">Rank</th>
										<th scope="col">Template</th>
										<th scope="col">Status</th>
										<th scope="col">Enabled</th>
										<th scope="col">Order</th>
									</tr>
								</thead>
								<tbody>
									@for (
										starter of filteredStarters();
										track starter.packageId;
										let idx = $index
									) {
										<tr>
											<td>#{{ starter.rank }}</td>
											<td>
												<kody-stack gap="xs">
													<kody-site-link
														[href]="
															'/admin/starter-templates/' + starter.packageId
														"
													>
														<strong>{{ starter.name }}</strong>
													</kody-site-link>
													<code class="admin-code">{{
														starter.packageName
													}}</code>
												</kody-stack>
											</td>
											<td>
												<kody-badge
													[tone]="
														starter.status === 'ready' ? 'accent' : 'danger'
													"
												>
													{{ starter.status }}
												</kody-badge>
											</td>
											<td>
												<kody-switch
													[checked]="starter.enabled"
													[disabled]="updateMutation.isPending()"
													[ariaLabel]="'Toggle ' + starter.name"
													(checkedChange)="toggleStarter(starter, $event)"
												/>
											</td>
											<td>
												<kody-inline gap="xs">
													<kody-button
														variant="ghost"
														size="xs"
														[disabled]="
															idx === 0 || reorderMutation.isPending()
														"
														(clicked)="moveItem(starter.packageId, -1)"
													>
														Up
													</kody-button>
													<kody-button
														variant="ghost"
														size="xs"
														[disabled]="
															idx === filteredStarters().length - 1 ||
															reorderMutation.isPending()
														"
														(clicked)="moveItem(starter.packageId, 1)"
													>
														Down
													</kody-button>
												</kody-inline>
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
export class AdminStarterTemplatesPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})
	private readonly routeData = toSignal(this.route.data, {
		initialValue: this.route.snapshot.data,
	})

	protected readonly formatDate = formatAdminDate
	protected readonly searchQuery = signal('')
	protected readonly newPackageName = signal('')
	protected readonly newEnabled = signal(true)
	protected readonly editNote = signal('')
	protected readonly editEnabled = signal(true)
	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	protected readonly isCreateMode = computed(
		() => this.routeData()['mode'] === 'new',
	)
	protected readonly activePackageId = computed(
		() => this.paramMap().get('packageId') ?? null,
	)
	protected readonly isEditorView = computed(
		() => this.isCreateMode() || Boolean(this.activePackageId()),
	)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		{ packageId?: string | null; candidate?: string | null },
		AdminPageEnvelope<AdminStarterTemplatesLoaderData>
	>('loadAdminStarterTemplates', loadAdminStarterTemplatesRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, {
			packageId: this.activePackageId(),
		}),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly starters = computed<Array<AdminStarterTemplate>>(() => {
		const data = this.query.data()
		if (!data || data.forbidden) return []
		return data.payload.starters
	})

	protected readonly filteredStarters = computed(() =>
		filterStarterTemplates(this.starters(), this.searchQuery()),
	)

	protected readonly selectedStarter = computed<AdminStarterTemplate | null>(
		() => {
			const id = this.activePackageId()
			if (!id) return null
			return this.starters().find((s) => s.packageId === id) ?? null
		},
	)

	protected readonly addMutation = injectMutation(() => ({
		mutationFn: (input: { package: string; enabled: boolean }) =>
			this.rpc.call<typeof input, { ok: true }>(
				addAdminStarterTemplateRpc.id,
				addAdminStarterTemplateRpc.method,
				input,
			),
		onSuccess: () => {
			this.newPackageName.set('')
			this.notice.set({ tone: 'info', text: 'Starter template added.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminStarterTemplates'],
			})
			void this.router.navigateByUrl('/admin/starter-templates')
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to add starter template.',
			})
		},
	}))

	protected readonly updateMutation = injectMutation(() => ({
		mutationFn: (input: {
			packageId: string
			enabled?: boolean
			note?: string
		}) =>
			this.rpc.call<typeof input, { ok: true }>(
				updateAdminStarterTemplateRpc.id,
				updateAdminStarterTemplateRpc.method,
				input,
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Starter template updated.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminStarterTemplates'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to update starter template.',
			})
		},
	}))

	protected readonly reorderMutation = injectMutation(() => ({
		mutationFn: (packageIds: Array<string>) =>
			this.rpc.call<{ packageIds: Array<string> }, { ok: true }>(
				reorderAdminStarterTemplatesRpc.id,
				reorderAdminStarterTemplatesRpc.method,
				{ packageIds },
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Starter template order saved.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminStarterTemplates'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to reorder starter templates.',
			})
		},
	}))

	protected readonly removeMutation = injectMutation(() => ({
		mutationFn: (packageId: string) =>
			this.rpc.call<{ packageId: string }, { ok: true }>(
				removeAdminStarterTemplateRpc.id,
				removeAdminStarterTemplateRpc.method,
				{ packageId },
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Starter template removed.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminStarterTemplates'],
			})
			void this.router.navigateByUrl('/admin/starter-templates')
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to remove starter template.',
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
					title: 'Starter Templates | Admin | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})

		effect(() => {
			const starter = this.selectedStarter()
			if (!starter) return
			this.editNote.set(starter.note ?? '')
			this.editEnabled.set(starter.enabled)
		})
	}

	protected addStarter(): void {
		const pkg = this.newPackageName().trim()
		if (!pkg) return
		this.addMutation.mutate({ package: pkg, enabled: this.newEnabled() })
	}

	protected saveStarter(packageId: string): void {
		this.updateMutation.mutate({
			packageId,
			enabled: this.editEnabled(),
			note: this.editNote(),
		})
	}

	protected toggleStarter(
		starter: AdminStarterTemplate,
		enabled: boolean,
	): void {
		this.updateMutation.mutate({ packageId: starter.packageId, enabled })
	}

	protected moveItem(packageId: string, by: -1 | 1): void {
		const order = this.starters().map((s) => s.packageId)
		const nextOrder = moveStarter(order, packageId, by)
		if (nextOrder === order) return
		this.reorderMutation.mutate(nextOrder)
	}

	protected removeStarter(packageId: string): void {
		this.removeMutation.mutate(packageId)
	}
}
