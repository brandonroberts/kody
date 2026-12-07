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
	filterApps,
	formatExtraAuthorizeParams,
	formatTokenExchangeStyle,
	joinList,
	parseExtraAuthorizeParams,
	splitListInput,
} from '#client/routes/admin-platform-integrations-shared.ts'
import type {
	AdminPlatformIntegrationApp,
	AdminPlatformIntegrationsLoaderData,
} from '#universal/loader-data.ts'
import {
	createBoundAdminPageQuery,
	deleteAdminPlatformIntegrationRpc,
	loadAdminPlatformIntegrationsRpc,
	resolveAdminAccessError,
	saveAdminPlatformIntegrationRpc,
	toggleAdminPlatformIntegrationRpc,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-platform-integrations-page',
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
		.admin-grid-2 {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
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
		<kody-stack gap="lg" data-testid="admin-platform-integrations-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Platform integrations"
					description="Manage built-in OAuth integrations, client credentials, scopes, and catalog visibility."
				>
					@if (isEditorView()) {
						<kody-button
							kodyAdminHeaderActions
							href="/admin/platform-integrations"
							variant="secondary"
							size="sm"
						>
							All integrations
						</kody-button>
					} @else {
						<kody-button
							kodyAdminHeaderActions
							href="/admin/platform-integrations/new"
							variant="primary"
							size="sm"
						>
							New integration
						</kody-button>
					}
				</kody-admin-page-header>

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading platform integrations" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load platform integrations."
						(retry)="query.refetch()"
					/>
				} @else if (isEditorView()) {
					<div class="admin-panel">
						<kody-section
							[title]="
								isCreateMode()
									? 'Create platform integration'
									: 'Edit integration: ' + formSlug()
							"
							[headingLevel]="4"
						>
							<div class="admin-grid-2">
								<kody-field label="Slug">
									<kody-input
										size="sm"
										[readonly]="!isCreateMode()"
										placeholder="github"
										[value]="formSlug()"
										(valueChange)="formSlug.set($event)"
									/>
								</kody-field>
								<kody-field label="Provider">
									<kody-input
										size="sm"
										placeholder="github"
										[value]="formProvider()"
										(valueChange)="formProvider.set($event)"
									/>
								</kody-field>
								<kody-field label="Display label">
									<kody-input
										size="sm"
										placeholder="GitHub"
										[value]="formLabel()"
										(valueChange)="formLabel.set($event)"
									/>
								</kody-field>
								<kody-field label="OAuth flow">
									<kody-select
										size="sm"
										[value]="formFlow()"
										(valueChange)="setFlow($event)"
									>
										<option value="pkce">PKCE</option>
										<option value="confidential">Confidential</option>
										<option value="device">Device</option>
									</kody-select>
								</kody-field>
								<kody-field label="Client ID">
									<kody-input
										size="sm"
										[value]="formClientId()"
										(valueChange)="formClientId.set($event)"
									/>
								</kody-field>
								<kody-field
									label="Client secret (write-only)"
									description="Leave empty to keep the existing encrypted secret."
								>
									<kody-input
										type="password"
										size="sm"
										[value]="formClientSecret()"
										(valueChange)="formClientSecret.set($event)"
									/>
								</kody-field>
								<kody-field label="Authorize URL">
									<kody-input
										type="url"
										size="sm"
										[value]="formAuthorizeUrl()"
										(valueChange)="formAuthorizeUrl.set($event)"
									/>
								</kody-field>
								<kody-field label="Token URL">
									<kody-input
										type="url"
										size="sm"
										[value]="formTokenUrl()"
										(valueChange)="formTokenUrl.set($event)"
									/>
								</kody-field>
								<kody-field label="API base URL (optional)">
									<kody-input
										type="url"
										size="sm"
										[value]="formApiBaseUrl()"
										(valueChange)="formApiBaseUrl.set($event)"
									/>
								</kody-field>
								<kody-field label="Token exchange style">
									<kody-select
										size="sm"
										[value]="formTokenExchangeStyle()"
										(valueChange)="formTokenExchangeStyle.set($event)"
									>
										<option value="default">Default</option>
										<option value="form">Form</option>
										<option value="basic-json">Basic JSON</option>
										<option value="basic-form">Basic Form</option>
									</kody-select>
								</kody-field>
							</div>

							<kody-field label="Description">
								<kody-textarea
									[rows]="2"
									[value]="formDescription()"
									(valueChange)="formDescription.set($event)"
								/>
							</kody-field>

							<div class="admin-grid-2">
								<kody-field label="Allowed scopes">
									<kody-input
										size="sm"
										placeholder="read:user, repo"
										[value]="formAllowedScopes()"
										(valueChange)="formAllowedScopes.set($event)"
									/>
								</kody-field>
								<kody-field label="Default scopes">
									<kody-input
										size="sm"
										placeholder="read:user"
										[value]="formDefaultScopes()"
										(valueChange)="formDefaultScopes.set($event)"
									/>
								</kody-field>
								<kody-field label="Required hosts">
									<kody-input
										size="sm"
										placeholder="api.github.com"
										[value]="formRequiredHosts()"
										(valueChange)="formRequiredHosts.set($event)"
									/>
								</kody-field>
								<kody-field label="Visibility">
									<kody-select
										size="sm"
										[value]="formVisibility()"
										(valueChange)="setVisibility($event)"
									>
										<option value="draft">Draft</option>
										<option value="published">Published</option>
									</kody-select>
								</kody-field>
							</div>

							<kody-field label="Extra authorize params (key=value per line)">
								<kody-textarea
									[rows]="3"
									placeholder="access_type=offline"
									[value]="formExtraAuthorizeParams()"
									(valueChange)="formExtraAuthorizeParams.set($event)"
								/>
							</kody-field>

							<kody-inline justify="between" gap="sm">
								<kody-inline gap="sm">
									<kody-switch
										[checked]="formEnabled()"
										ariaLabel="Enable integration"
										(checkedChange)="formEnabled.set($event)"
									/>
									<span>{{ formEnabled() ? 'Enabled' : 'Disabled' }}</span>
								</kody-inline>
								<kody-inline gap="sm">
									@if (!isCreateMode()) {
										<kody-button
											variant="danger"
											size="sm"
											[pending]="deleteMutation.isPending()"
											(clicked)="deleteCurrent()"
										>
											Delete
										</kody-button>
									}
									<kody-button
										variant="primary"
										size="sm"
										[disabled]="
											!formSlug().trim() ||
											!formProvider().trim() ||
											!formClientId().trim()
										"
										[pending]="saveMutation.isPending()"
										(clicked)="saveIntegration()"
									>
										Save integration
									</kody-button>
								</kody-inline>
							</kody-inline>
						</kody-section>
					</div>
				} @else {
					<kody-toolbar [count]="filteredApps().length + ' integrations'">
						<div kodyToolbarSearch>
							<kody-input
								type="search"
								size="sm"
								placeholder="Search slug, provider, or label…"
								ariaLabel="Search platform integrations"
								[value]="searchQuery()"
								(valueChange)="searchQuery.set($event)"
							/>
						</div>
					</kody-toolbar>

					<div class="admin-panel">
						@if (filteredApps().length === 0) {
							<p class="admin-muted">No platform integrations match.</p>
						} @else {
							<kody-table>
								<thead>
									<tr>
										<th scope="col">Integration</th>
										<th scope="col">Flow</th>
										<th scope="col">Connections</th>
										<th scope="col">Visibility</th>
										<th scope="col">Enabled</th>
									</tr>
								</thead>
								<tbody>
									@for (app of filteredApps(); track app.slug) {
										<tr>
											<td>
												<kody-stack gap="xs">
													<kody-site-link
														[href]="'/admin/platform-integrations/' + app.slug"
													>
														<strong>{{ app.label || app.slug }}</strong>
													</kody-site-link>
													<code class="admin-code">{{ app.slug }}</code>
												</kody-stack>
											</td>
											<td>
												<kody-badge tone="neutral">{{ app.flow }}</kody-badge>
											</td>
											<td>{{ app.connectionCount }}</td>
											<td>
												<kody-badge
													[tone]="
														app.visibility === 'published'
															? 'accent'
															: 'warning'
													"
												>
													{{ app.visibility }}
												</kody-badge>
											</td>
											<td>
												<kody-switch
													[checked]="app.enabled"
													[disabled]="toggleMutation.isPending()"
													[ariaLabel]="'Toggle ' + app.slug"
													(checkedChange)="toggleApp(app, $event)"
												/>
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
export class AdminPlatformIntegrationsPageComponent {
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

	protected readonly searchQuery = signal('')
	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	protected readonly formSlug = signal('')
	protected readonly formProvider = signal('')
	protected readonly formLabel = signal('')
	protected readonly formDescription = signal('')
	protected readonly formClientId = signal('')
	protected readonly formClientSecret = signal('')
	protected readonly formAuthorizeUrl = signal('')
	protected readonly formTokenUrl = signal('')
	protected readonly formApiBaseUrl = signal('')
	protected readonly formFlow =
		signal<AdminPlatformIntegrationApp['flow']>('pkce')
	protected readonly formTokenExchangeStyle = signal('default')
	protected readonly formAllowedScopes = signal('')
	protected readonly formDefaultScopes = signal('')
	protected readonly formRequiredHosts = signal('')
	protected readonly formExtraAuthorizeParams = signal('')
	protected readonly formEnabled = signal(true)
	protected readonly formVisibility = signal<'draft' | 'published'>('draft')

	protected readonly isCreateMode = computed(
		() => this.routeData()['mode'] === 'new',
	)
	protected readonly activeSlug = computed(
		() => this.paramMap().get('slug') ?? null,
	)
	protected readonly isEditorView = computed(
		() => this.isCreateMode() || Boolean(this.activeSlug()),
	)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		{ slug?: string | null },
		AdminPageEnvelope<AdminPlatformIntegrationsLoaderData>
	>('loadAdminPlatformIntegrations', loadAdminPlatformIntegrationsRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, { slug: this.activeSlug() }),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly apps = computed<Array<AdminPlatformIntegrationApp>>(() => {
		const data = this.query.data()
		if (!data || data.forbidden) return []
		return data.payload.apps
	})

	protected readonly filteredApps = computed(() =>
		filterApps(this.apps(), this.searchQuery()),
	)

	protected readonly saveMutation = injectMutation(() => ({
		mutationFn: (
			input: Parameters<typeof saveAdminPlatformIntegrationRpc>[0]['data'],
		) =>
			this.rpc.call<
				typeof input,
				{ ok: true; app: AdminPlatformIntegrationApp }
			>(
				saveAdminPlatformIntegrationRpc.id,
				saveAdminPlatformIntegrationRpc.method,
				input,
			),
		onSuccess: (res) => {
			this.notice.set({
				tone: 'info',
				text: `Saved integration "${res.app.slug}".`,
			})
			void this.queryClient.invalidateQueries({
				queryKey: [
					'page',
					this.scope().actorKey,
					'loadAdminPlatformIntegrations',
				],
			})
			if (this.isCreateMode()) {
				void this.router.navigateByUrl(
					`/admin/platform-integrations/${encodeURIComponent(res.app.slug)}`,
				)
			}
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to save platform integration.',
			})
		},
	}))

	protected readonly toggleMutation = injectMutation(() => ({
		mutationFn: (input: { slug: string; enabled: boolean }) =>
			this.rpc.call<
				typeof input,
				{ ok: true; app: AdminPlatformIntegrationApp }
			>(
				toggleAdminPlatformIntegrationRpc.id,
				toggleAdminPlatformIntegrationRpc.method,
				input,
			),
		onSuccess: () => {
			void this.queryClient.invalidateQueries({
				queryKey: [
					'page',
					this.scope().actorKey,
					'loadAdminPlatformIntegrations',
				],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to toggle integration.',
			})
		},
	}))

	protected readonly deleteMutation = injectMutation(() => ({
		mutationFn: (slug: string) =>
			this.rpc.call<{ slug: string }, { ok: true }>(
				deleteAdminPlatformIntegrationRpc.id,
				deleteAdminPlatformIntegrationRpc.method,
				{ slug },
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Integration deleted.' })
			void this.queryClient.invalidateQueries({
				queryKey: [
					'page',
					this.scope().actorKey,
					'loadAdminPlatformIntegrations',
				],
			})
			void this.router.navigateByUrl('/admin/platform-integrations')
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to delete integration.',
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
					title: 'Platform Integrations | Admin | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})

		effect(() => {
			const slug = this.activeSlug()
			if (!slug) return
			const match = this.apps().find((app) => app.slug === slug)
			if (!match) return
			this.formSlug.set(match.slug)
			this.formProvider.set(match.provider)
			this.formLabel.set(match.label ?? '')
			this.formDescription.set(match.description ?? '')
			this.formClientId.set(match.clientId)
			this.formClientSecret.set('')
			this.formAuthorizeUrl.set(match.authorizeUrl)
			this.formTokenUrl.set(match.tokenUrl)
			this.formApiBaseUrl.set(match.apiBaseUrl ?? '')
			this.formFlow.set(match.flow)
			this.formTokenExchangeStyle.set(
				formatTokenExchangeStyle(match.tokenExchangeStyle),
			)
			this.formAllowedScopes.set(joinList(match.allowedScopes))
			this.formDefaultScopes.set(joinList(match.defaultScopes))
			this.formRequiredHosts.set(joinList(match.requiredHosts))
			this.formExtraAuthorizeParams.set(
				formatExtraAuthorizeParams(match.extraAuthorizeParams),
			)
			this.formEnabled.set(match.enabled)
			this.formVisibility.set(match.visibility)
		})
	}

	protected setFlow(value: string): void {
		const next: AdminPlatformIntegrationApp['flow'] =
			value === 'confidential' || value === 'device' ? value : 'pkce'
		this.formFlow.set(next)
	}

	protected setVisibility(value: string): void {
		this.formVisibility.set(value === 'published' ? 'published' : 'draft')
	}

	protected toggleApp(
		app: AdminPlatformIntegrationApp,
		enabled: boolean,
	): void {
		this.toggleMutation.mutate({ slug: app.slug, enabled })
	}

	protected saveIntegration(): void {
		const style = this.formTokenExchangeStyle()
		const tokenExchangeStyle: AdminPlatformIntegrationApp['tokenExchangeStyle'] =
			style === 'form' || style === 'basic-json' || style === 'basic-form'
				? style
				: null
		this.saveMutation.mutate({
			slug: this.formSlug().trim(),
			provider: this.formProvider().trim(),
			label: this.formLabel().trim() || null,
			description: this.formDescription().trim() || null,
			clientId: this.formClientId().trim(),
			...(this.formClientSecret().trim()
				? { clientSecret: this.formClientSecret().trim() }
				: {}),
			authorizeUrl: this.formAuthorizeUrl().trim(),
			tokenUrl: this.formTokenUrl().trim(),
			deviceAuthorizationUrl: null,
			apiBaseUrl: this.formApiBaseUrl().trim() || null,
			flow: this.formFlow(),
			tokenExchangeStyle,
			scopeSeparator: null,
			extraAuthorizeParams: parseExtraAuthorizeParams(
				this.formExtraAuthorizeParams(),
			),
			allowedScopes: splitListInput(this.formAllowedScopes()),
			defaultScopes: splitListInput(this.formDefaultScopes()),
			requiredHosts: splitListInput(this.formRequiredHosts()),
			enabled: this.formEnabled(),
			visibility: this.formVisibility(),
		})
	}

	protected deleteCurrent(): void {
		const slug = this.activeSlug()
		if (!slug) return
		this.deleteMutation.mutate(slug)
	}
}
