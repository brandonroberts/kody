import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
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
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	createPageQuery,
	DocumentHeadService,
	injectPageQuery,
	injectRpcCaller,
	injectShellQuery,
	readDocumentActorKey,
	wipeActorCaches,
} from '#angular/core/index.ts'
import {
	extractErrorMessage,
	navigateWithFreshDocument,
} from '../auth/auth-rpc.ts'
import {
	AccountNavComponent,
	type AccountPageResponse,
	type DeleteConfirmationResponse,
} from './account-rpc.ts'

export type AccountExtraView =
	| 'connected-apps'
	| 'experiments'
	| 'delete'
	| 'org-redirect'

@Component({
	selector: 'kody-account-extras-page',
	imports: [
		AccountNavComponent,
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
		}
		.account-shell {
			max-width: 52rem;
			margin: var(--space-xl, 2rem) auto;
			padding: 0 var(--space-md, 1rem);
		}
		.account-card {
			padding: var(--space-lg, 1.25rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-lg, 0.75rem);
			background: var(--color-surface);
		}
		.item-row {
			padding: var(--space-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.5rem);
			background: var(--color-canvas);
		}
		.page-title {
			margin: 0;
			font-size: var(--font-size-2xl, 1.75rem);
			font-weight: 700;
		}
		.muted {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
	`,
	template: `
		<div class="account-shell">
			<kody-stack gap="lg">
				<h1 class="page-title">{{ heading() }}</h1>
				@if (viewKind() !== 'org-redirect') {
					<kody-account-nav [activePath]="activeNavPath()" />
				}

				@if (viewKind() === 'connected-apps') {
					@if (connectionsQuery.isPending()) {
						<kody-loading-indicator label="Loading connected apps..." />
					} @else if (connectionsQuery.isError()) {
						<kody-alert tone="error" role="alert">
							{{ extractErr(connectionsQuery.error()) }}
						</kody-alert>
					} @else {
						<section class="account-card">
							<kody-section
								title="Authorized OAuth & MCP clients"
								description="Applications and agents authorized to act on your behalf."
							>
								@if (
									oauthClients().length === 0 && packageApps().length === 0
								) {
									<p class="muted">
										{{
											isMcpOauthClients()
												? 'No clients yet.'
												: 'No connected applications yet.'
										}}
									</p>
								} @else {
									<kody-stack gap="sm">
										@for (client of oauthClients(); track client.id) {
											<div class="item-row">
												<kody-inline justify="between" gap="sm">
													<strong>{{ client.name }}</strong>
													<kody-badge tone="neutral">OAuth client</kody-badge>
												</kody-inline>
											</div>
										}
										@for (app of packageApps(); track app.id) {
											<div class="item-row">
												<kody-inline justify="between" gap="sm">
													<strong>{{ app.name }}</strong>
													<kody-badge tone="accent">Package app</kody-badge>
												</kody-inline>
											</div>
										}
									</kody-stack>
								}
							</kody-section>
						</section>
					}
				} @else if (viewKind() === 'experiments') {
					<section class="account-card">
						<kody-section
							title="Active experiments & feature flags"
							description="Preview capabilities currently evaluated for your account."
						>
							@if (featureFlags().length === 0) {
								<p class="muted">
									No preview experiments are enabled on your account.
								</p>
							} @else {
								<kody-stack gap="sm">
									@for (flag of featureFlags(); track flag.key) {
										<div class="item-row">
											<kody-inline justify="between" gap="sm">
												<code>{{ flag.key }}</code>
												<kody-badge
													[tone]="flag.enabled ? 'accent' : 'neutral'"
												>
													{{ flag.enabled ? 'Enabled' : 'Off' }}
												</kody-badge>
											</kody-inline>
										</div>
									}
								</kody-stack>
							}
						</kody-section>
					</section>
				} @else if (viewKind() === 'delete') {
					<section class="account-card">
						<kody-section
							title="Delete your Kody account"
							description="This schedules your account and personal workspace for permanent deletion."
						>
							@if (deleteError()) {
								<kody-alert tone="error" role="alert">
									{{ deleteError() }}
								</kody-alert>
							}
							@if (deleteConfirmQuery.isPending()) {
								<kody-loading-indicator label="Checking account status..." />
							} @else {
								<form (submit)="confirmDeleteAccount($event)" novalidate>
									<kody-stack gap="md">
										<kody-field
											label="Type DELETE to confirm"
											description="Case-sensitive confirmation required."
										>
											<kody-input
												type="text"
												name="confirmation"
												placeholder="DELETE"
												[value]="confirmation()"
												(valueChange)="confirmation.set($event)"
												[required]="true"
												[disabled]="deleting()"
											/>
										</kody-field>

										@if (deleteConfirmQuery.data()?.hasUsablePassword) {
											<kody-field label="Current password">
												<kody-input
													type="password"
													name="password"
													autocomplete="current-password"
													[value]="deletePassword()"
													(valueChange)="deletePassword.set($event)"
													[required]="true"
													[disabled]="deleting()"
												/>
											</kody-field>
										}

										<kody-inline gap="sm">
											<kody-button
												type="submit"
												variant="danger"
												size="md"
												[pending]="deleting()"
												pendingLabel="Deleting account..."
												[disabled]="deleting()"
											>
												Delete account permanently
											</kody-button>
											<kody-button
												href="/account"
												variant="secondary"
												size="md"
											>
												Cancel
											</kody-button>
										</kody-inline>
									</kody-stack>
								</form>
							}
						</kody-section>
					</section>
				} @else {
					<section class="account-card">
						<kody-section
							title="Redirecting to your workspace"
							description="This section now lives under your organization workspace."
						>
							<kody-inline gap="sm">
								<kody-button
									[href]="resolvedOrgHref()"
									variant="primary"
									size="md"
								>
									Continue to workspace
								</kody-button>
								<kody-button
									href="/account/organizations"
									variant="secondary"
									size="md"
								>
									All organizations
								</kody-button>
							</kody-inline>
						</kody-section>
					</section>
				}
			</kody-stack>
		</div>
	`,
})
export class AccountExtrasPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly head = inject(DocumentHeadService)
	private readonly queryClient = inject(QueryClient)
	private readonly rpc = injectRpcCaller()

	protected readonly viewKind = signal<AccountExtraView>('connected-apps')
	protected readonly confirmation = signal('')
	protected readonly deletePassword = signal('')
	protected readonly deleting = signal(false)
	protected readonly deleteError = signal<string | null>(null)
	protected readonly redirectSection = signal('overview')

	private readonly actorKey = this.safeActorKey()

	private readonly loadConnectionsFn = this.rpc.bind<
		{ view: 'security' },
		AccountPageResponse
	>({
		id: 'account/loadAccountPage',
		method: 'GET',
	})
	private readonly connectionsPageQuery = createPageQuery(
		'loadAccountConnectedApps',
		this.loadConnectionsFn,
	)

	private readonly loadDeleteConfirmFn = this.rpc.bind<
		undefined,
		DeleteConfirmationResponse
	>({
		id: 'account/loadAccountDeleteConfirmation',
		method: 'GET',
	})
	private readonly deleteConfirmPageQuery = createPageQuery(
		'loadAccountDeleteConfirmation',
		this.loadDeleteConfirmFn,
		{ freshAuthorization: true },
	)

	protected readonly connectionsQuery = injectPageQuery(() => ({
		...this.connectionsPageQuery(this.actorKey, { view: 'security' }),
		enabled: this.viewKind() === 'connected-apps',
	}))

	protected readonly deleteConfirmQuery = injectPageQuery(() => ({
		...this.deleteConfirmPageQuery(this.actorKey, undefined),
		enabled: this.viewKind() === 'delete',
	}))

	protected readonly shellQuery = injectShellQuery(() => ({
		actorKey: this.actorKey,
		search: '',
		orgSlug: null,
	}))

	protected readonly oauthClients = computed(
		() =>
			this.connectionsQuery.data()?.payloads?.accountConnections
				?.oauthClients ?? [],
	)
	protected readonly packageApps = computed(
		() =>
			this.connectionsQuery.data()?.payloads?.accountConnections?.packageApps ??
			[],
	)
	protected readonly featureFlags = computed(() => {
		const flags = this.shellQuery.data()?.session?.featureFlags ?? {}
		return Object.entries(flags).map(([key, enabled]) => ({ key, enabled }))
	})
	protected readonly resolvedOrgHref = computed(() => {
		const personal = this.shellQuery
			.data()
			?.session?.organizations?.find((org) => org.personal)
		if (!personal?.slug) return '/account/organizations'
		return `/@${encodeURIComponent(personal.slug)}/-/${this.redirectSection()}`
	})

	protected readonly isMcpOauthClients = signal(
		this.route.snapshot.data['routeId'] === 'accountMcpOauthClients',
	)

	protected readonly heading = computed(() => {
		switch (this.viewKind()) {
			case 'connected-apps':
				return this.isMcpOauthClients() ? 'MCP OAuth clients' : 'Connected apps'
			case 'experiments':
				return 'Experiments'
			case 'delete':
				return 'Delete account'
			case 'org-redirect':
				return 'Workspace moved'
		}
	})

	protected readonly activeNavPath = computed(() => {
		switch (this.viewKind()) {
			case 'connected-apps':
				return '/account/connected-apps'
			case 'experiments':
				return '/account/experiments'
			case 'delete':
				return '/account/delete'
			case 'org-redirect':
				return '/account/organizations'
		}
	})

	constructor() {
		const kind =
			(this.route.snapshot.data['extraView'] as AccountExtraView | undefined) ??
			'connected-apps'
		this.viewKind.set(kind)
		const section = this.route.snapshot.data['orgSection'] as string | undefined
		if (section) this.redirectSection.set(section)

		if (kind === 'connected-apps') {
			this.head.applyRouteHeadKey('accountConnectedApps', {
				pathname: '/account/connected-apps',
			})
		} else if (kind === 'experiments') {
			this.head.applyRouteHeadKey('accountExperiments', {
				pathname: '/account/experiments',
			})
		} else if (kind === 'delete') {
			this.head.applyRouteHeadKey('accountData', {
				pathname: '/account/delete',
			})
		} else {
			this.head.applyHead({
				title: 'Workspace redirect | Kody',
				robots: 'noindex',
			})
			void this.tryImmediateOrgRedirect()
		}
	}

	private safeActorKey(): string | null {
		try {
			return readDocumentActorKey()
		} catch {
			return null
		}
	}

	protected extractErr(err: unknown): string {
		return extractErrorMessage(err, 'Unable to load account section.')
	}

	private async tryImmediateOrgRedirect(): Promise<void> {
		const personal = this.shellQuery
			.data()
			?.session?.organizations?.find((org) => org.personal)
		if (personal?.slug) {
			await this.router.navigateByUrl(
				`/@${encodeURIComponent(personal.slug)}/-/${this.redirectSection()}`,
				{ replaceUrl: true },
			)
		}
	}

	protected async confirmDeleteAccount(event: Event): Promise<void> {
		event.preventDefault()
		if (this.confirmation().trim() !== 'DELETE') {
			this.deleteError.set('Type DELETE to confirm account deletion.')
			return
		}
		this.deleting.set(true)
		this.deleteError.set(null)
		try {
			const res = await this.rpc.call<
				{ confirmation: string; password?: string },
				{ error?: string; ok?: boolean }
			>('account/deleteOwnAccount', 'POST', {
				confirmation: this.confirmation().trim(),
				...(this.deletePassword() ? { password: this.deletePassword() } : {}),
			})
			if (res.error) {
				this.deleteError.set(res.error)
				return
			}
			await wipeActorCaches(this.queryClient, this.actorKey, null)
			navigateWithFreshDocument('/')
		} catch (err) {
			this.deleteError.set(
				extractErrorMessage(err, 'Could not delete account.'),
			)
		} finally {
			this.deleting.set(false)
		}
	}
}
