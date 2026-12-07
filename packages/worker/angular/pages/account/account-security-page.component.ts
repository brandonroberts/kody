import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	createPageQuery,
	DocumentHeadService,
	injectPageQuery,
	injectRpcCaller,
	readDocumentActorKey,
} from '#angular/core/index.ts'
import { extractErrorMessage } from '../auth/auth-rpc.ts'
import { AccountNavComponent, type AccountPageResponse } from './account-rpc.ts'

@Component({
	selector: 'kody-account-security-page',
	imports: [
		AccountNavComponent,
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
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
				<h1 class="page-title">Security</h1>
				<kody-account-nav activePath="/account/security" />

				@if (securityQuery.isPending()) {
					<kody-loading-indicator label="Loading security settings..." />
				} @else if (securityQuery.isError()) {
					<kody-alert tone="error" role="alert">
						{{ extractErr(securityQuery.error()) }}
					</kody-alert>
				} @else {
					@if (notice()) {
						<kody-alert tone="info" role="status">{{ notice() }}</kody-alert>
					}
					@if (error()) {
						<kody-alert tone="error" role="alert">{{ error() }}</kody-alert>
					}

					<section class="account-card">
						<kody-section
							title="Multi-factor & passkeys"
							description="Protect your Kody account with hardware passkeys or TOTP two-factor authentication."
						>
							<kody-inline gap="sm">
								<kody-button
									href="/account/passkeys"
									variant="primary"
									size="sm"
								>
									Manage passkeys
								</kody-button>
								<kody-button
									href="/account/two-factor"
									variant="secondary"
									size="sm"
								>
									Manage two-factor auth
								</kody-button>
							</kody-inline>
						</kody-section>
					</section>

					<section class="account-card" aria-label="Connected accounts">
						<kody-section
							title="Connected sign-in providers"
							description="External identity providers linked to this account."
						>
							@if (providers().length === 0) {
								<p class="muted">No external sign-in providers linked.</p>
							} @else {
								<kody-stack gap="sm">
									@for (provider of providers(); track provider.provider) {
										<kody-inline justify="between" gap="sm">
											<span>
												<strong>{{ provider.provider }}</strong>
												@if (provider.accountLabel) {
													<span class="muted">
														— {{ provider.accountLabel }}</span
													>
												}
											</span>
											<kody-badge
												[tone]="provider.connected ? 'accent' : 'neutral'"
											>
												{{ provider.connected ? 'Connected' : 'Not connected' }}
											</kody-badge>
										</kody-inline>
									}
								</kody-stack>
							}
						</kody-section>
					</section>

					@if (formerEmails().length > 0) {
						<section class="account-card">
							<kody-section
								title="Former email addresses"
								description="Release previously used email addresses so they can be used on another account."
							>
								<kody-stack gap="sm">
									@for (item of formerEmails(); track item.id) {
										<kody-inline justify="between" gap="sm">
											<span>{{ item.email }}</span>
											<kody-button
												type="button"
												variant="secondary"
												size="xs"
												[disabled]="releasingId() === item.id"
												(clicked)="releaseEmail(item.id)"
											>
												Release claim
											</kody-button>
										</kody-inline>
									}
								</kody-stack>
							</kody-section>
						</section>
					}
				}
			</kody-stack>
		</div>
	`,
})
export class AccountSecurityPageComponent {
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()

	protected readonly notice = signal<string | null>(null)
	protected readonly error = signal<string | null>(null)
	protected readonly releasingId = signal<string | null>(null)

	private readonly actorKey = this.safeActorKey()
	private readonly loadSecurityFn = this.rpc.bind<
		{ view: 'security' },
		AccountPageResponse
	>({
		id: 'account/loadAccountPage',
		method: 'GET',
	})
	private readonly pageQuery = createPageQuery(
		'loadAccountSecurityOverview',
		this.loadSecurityFn,
		{ freshAuthorization: true },
	)

	protected readonly securityQuery = injectPageQuery(() =>
		this.pageQuery(this.actorKey, { view: 'security' }),
	)

	protected readonly providers = computed(
		() =>
			this.securityQuery.data()?.payloads?.accountConnections?.providers ?? [],
	)
	protected readonly formerEmails = computed(
		() =>
			this.securityQuery.data()?.payloads?.accountProfile?.formerEmails ?? [],
	)

	constructor() {
		this.head.applyRouteHeadKey('accountSecurity', {
			pathname: '/account/security',
		})
	}

	private safeActorKey(): string | null {
		try {
			return readDocumentActorKey()
		} catch {
			return null
		}
	}

	protected extractErr(err: unknown): string {
		return extractErrorMessage(err, 'Unable to load security overview.')
	}

	protected async releaseEmail(claimId: string): Promise<void> {
		this.releasingId.set(claimId)
		this.notice.set(null)
		this.error.set(null)
		try {
			await this.rpc.call('auth/requestWebsiteEmailRelease', 'POST', {
				claimId,
			})
			this.notice.set('Email claim release confirmation sent.')
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not release email claim.'))
		} finally {
			this.releasingId.set(null)
		}
	}
}
