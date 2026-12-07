import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import { QueryClient } from '@tanstack/angular-query'
import { KodyCommandService } from '#angular/commands/index.ts'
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
	KodyTextareaComponent,
	KodyTextLinkComponent,
} from '#angular/components/index.ts'
import {
	createPageQuery,
	DocumentHeadService,
	injectPageQuery,
	injectRpcCaller,
	KodyIntentPreloadDirective,
	readDocumentActorKey,
	wipeActorCaches,
} from '#angular/core/index.ts'
import {
	extractErrorMessage,
	navigateWithFreshDocument,
} from '../auth/auth-rpc.ts'
import { AccountNavComponent, type AccountPageResponse } from './account-rpc.ts'

@Component({
	selector: 'kody-account-profile-page',
	imports: [
		AccountNavComponent,
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyIntentPreloadDirective,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySelectComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
		KodyTextareaComponent,
		KodyTextLinkComponent,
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
		.account-menu-wrap {
			position: relative;
		}
		.account-menu-popover {
			position: absolute;
			right: 0;
			top: calc(100% + 0.35rem);
			z-index: 30;
			min-width: 12rem;
			padding: 0.4rem;
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.5rem);
			background: var(--color-surface);
			box-shadow: 0 8px 24px rgb(0 0 0 / 0.16);
			display: grid;
			gap: 0.25rem;
		}
	`,
	template: `
		<main id="main" tabindex="-1" class="account-shell">
			<kody-stack gap="lg">
				<kody-inline justify="between" gap="sm">
					<h1 class="page-title">
						{{ isDataView() ? 'Data & export' : 'Account settings' }}
					</h1>
					<kody-inline gap="sm">
						<div class="account-menu-wrap">
							<kody-button
								type="button"
								variant="secondary"
								size="sm"
								testId="account-menu"
								[ariaExpanded]="accountMenuOpen()"
								(clicked)="accountMenuOpen.set(!accountMenuOpen())"
							>
								{{
									profile()?.username ? '@' + profile()?.username : 'Account'
								}}
							</kody-button>
							@if (accountMenuOpen()) {
								<div
									class="account-menu-popover"
									role="menu"
									aria-label="Account menu"
									data-testid="account-menu-panel"
								>
									<kody-site-link
										href="/account"
										kodyPreload="/account"
										linkClass="kody-btn kody-btn--ghost kody-btn--sm"
									>
										Account settings
									</kody-site-link>
									<button
										type="button"
										role="menuitem"
										class="kody-btn kody-btn--ghost kody-btn--sm"
										data-testid="org-switcher-logout"
										[disabled]="signingOut()"
										(click)="signOut()"
									>
										{{ signingOut() ? 'Signing out...' : 'Log out' }}
									</button>
								</div>
							}
						</div>
						<kody-button
							type="button"
							variant="secondary"
							size="sm"
							[pending]="signingOut()"
							pendingLabel="Signing out..."
							[disabled]="signingOut()"
							(clicked)="signOut()"
						>
							Sign out
						</kody-button>
					</kody-inline>
				</kody-inline>

				<kody-account-nav
					[activePath]="isDataView() ? '/account/data' : '/account'"
				/>

				@if (accountQuery.isPending()) {
					<kody-loading-indicator label="Loading account settings..." />
				} @else if (accountQuery.isError()) {
					<kody-alert tone="error" role="alert">
						{{ extractErr(accountQuery.error()) }}
					</kody-alert>
				} @else {
					@if (notice()) {
						<kody-alert tone="info" role="status">{{ notice() }}</kody-alert>
					}
					@if (error()) {
						<kody-alert tone="error" role="alert">{{ error() }}</kody-alert>
					}

					@if (!isDataView()) {
						<section class="account-card">
							<kody-section
								title="Public profile"
								description="Your display name, bio, and visibility across Kody."
							>
								@if (profile()?.username; as username) {
									<kody-inline justify="between" gap="sm">
										<p id="account-username" data-testid="account-username">
											/@{{ username }}
										</p>
										<kody-text-link [href]="'/@' + username">
											View public profile
										</kody-text-link>
									</kody-inline>
								}
								<form (submit)="saveProfile($event)" novalidate>
									<kody-stack gap="md">
										<kody-field label="Display name">
											<kody-input
												type="text"
												name="displayName"
												[value]="displayName()"
												(valueChange)="displayName.set($event)"
												[disabled]="savingProfile()"
											/>
										</kody-field>

										<kody-field label="Bio">
											<kody-textarea
												name="bio"
												[rows]="3"
												[value]="bio()"
												(valueChange)="bio.set($event)"
												[disabled]="savingProfile()"
											/>
										</kody-field>

										<kody-field label="Profile visibility">
											<kody-select
												name="profileVisibility"
												[value]="profileVisibility()"
												(valueChange)="onVisibilityChange($event)"
												[disabled]="savingProfile()"
											>
												<option value="public">Public</option>
												<option value="private">Private</option>
											</kody-select>
										</kody-field>

										<kody-inline gap="sm">
											<kody-button
												type="submit"
												variant="primary"
												size="md"
												[pending]="savingProfile()"
												pendingLabel="Saving..."
												[disabled]="savingProfile()"
											>
												Save profile
											</kody-button>
										</kody-inline>
									</kody-stack>
								</form>
							</kody-section>
						</section>

						<section class="account-card">
							<kody-section
								title="Email address"
								description="Manage your primary email and verification status."
							>
								<kody-inline gap="sm">
									<strong>{{ profile()?.email ?? 'No email set' }}</strong>
									<kody-badge
										[tone]="profile()?.emailVerified ? 'accent' : 'warning'"
									>
										{{ profile()?.emailVerified ? 'Verified' : 'Unverified' }}
									</kody-badge>
								</kody-inline>

								@if (!profile()?.emailVerified) {
									<kody-button
										type="button"
										variant="secondary"
										size="sm"
										[pending]="resending()"
										pendingLabel="Sending..."
										[disabled]="resending()"
										(clicked)="resendVerification()"
									>
										Resend verification email
									</kody-button>
								}

								<form (submit)="requestEmailChange($event)" novalidate>
									<kody-stack gap="sm">
										<kody-field label="Change email address">
											<kody-input
												type="email"
												name="newEmail"
												placeholder="new-address@example.com"
												[value]="newEmail()"
												(valueChange)="newEmail.set($event)"
												[disabled]="changingEmail()"
											/>
										</kody-field>
										<kody-inline gap="sm">
											<kody-button
												type="submit"
												variant="secondary"
												size="sm"
												[pending]="changingEmail()"
												pendingLabel="Sending confirmation..."
												[disabled]="changingEmail()"
											>
												Request email change
											</kody-button>
										</kody-inline>
									</kody-stack>
								</form>
							</kody-section>
						</section>

						<section class="account-card">
							<kody-section
								title="Password"
								description="Update the password used for direct sign-in."
							>
								<form (submit)="changePassword($event)" novalidate>
									<kody-stack gap="md">
										@if (profile()?.hasPassword !== false) {
											<kody-field label="Current password">
												<kody-input
													type="password"
													name="currentPassword"
													autocomplete="current-password"
													[value]="currentPassword()"
													(valueChange)="currentPassword.set($event)"
													[disabled]="changingPassword()"
												/>
											</kody-field>
										}
										<kody-field label="New password">
											<kody-input
												type="password"
												name="newPassword"
												autocomplete="new-password"
												[value]="newPassword()"
												(valueChange)="newPassword.set($event)"
												[disabled]="changingPassword()"
											/>
										</kody-field>
										<kody-inline gap="sm">
											<kody-button
												type="submit"
												variant="secondary"
												size="sm"
												[pending]="changingPassword()"
												pendingLabel="Updating..."
												[disabled]="changingPassword()"
											>
												Update password
											</kody-button>
										</kody-inline>
									</kody-stack>
								</form>
							</kody-section>
						</section>
					}

					<section class="account-card">
						<kody-section
							title="Export your data"
							description="Download machine-readable snapshots of your account and memories."
						>
							<kody-inline gap="sm">
								<kody-button
									href="/account/export.json"
									[reloadDocument]="true"
									[download]="true"
									variant="secondary"
									size="sm"
								>
									Download account export (JSON)
								</kody-button>
								<kody-button
									href="/account/memories-export.json"
									[reloadDocument]="true"
									[download]="true"
									variant="secondary"
									size="sm"
								>
									Download memories export (JSON)
								</kody-button>
								<kody-button href="/account/delete" variant="danger" size="sm">
									<span>Delete account</span>
								</kody-button>
							</kody-inline>
						</kody-section>
					</section>

					@if (!isDataView()) {
						<section
							class="account-card"
							data-page-section="Get started with Kody"
							aria-label="Get started with Kody"
						>
							<kody-section
								title="Get started with Kody"
								description="Connect your AI agent, authorize your services, and run your first workflow."
							>
								<kody-inline gap="sm">
									<kody-button href="/onboarding" variant="secondary" size="sm">
										Continue onboarding
									</kody-button>
								</kody-inline>
							</kody-section>
						</section>
					}
				}
			</kody-stack>
		</main>
	`,
})
export class AccountProfilePageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly queryClient = inject(QueryClient)
	private readonly rpc = injectRpcCaller()
	private readonly commandService = inject(KodyCommandService)

	protected readonly isDataView = signal(false)
	protected readonly accountMenuOpen = signal(false)
	protected readonly displayName = signal('')
	protected readonly bio = signal('')
	protected readonly profileVisibility = signal<'public' | 'private'>('public')
	protected readonly newEmail = signal('')
	protected readonly currentPassword = signal('')
	protected readonly newPassword = signal('')

	protected readonly savingProfile = signal(false)
	protected readonly resending = signal(false)
	protected readonly changingEmail = signal(false)
	protected readonly changingPassword = signal(false)
	protected readonly signingOut = signal(false)
	protected readonly notice = signal<string | null>(null)
	protected readonly error = signal<string | null>(null)

	private readonly actorKey = this.safeActorKey()
	private readonly loadAccountFn = this.rpc.bind<
		string | { view: 'security' | 'data' },
		AccountPageResponse
	>({
		id: 'account/loadAccountPage',
		method: 'GET',
	})
	private readonly accountPageQuery = createPageQuery(
		'loadAccountPage',
		this.loadAccountFn,
	)

	protected readonly accountQuery = injectPageQuery(() =>
		this.accountPageQuery(
			this.actorKey,
			this.isDataView() ? { view: 'data' } : '',
		),
	)

	protected readonly profile = computed(
		() => this.accountQuery.data()?.payloads?.accountProfile ?? null,
	)

	private hydratedDraft = false

	constructor() {
		const isData = this.route.snapshot.data['accountView'] === 'data'
		this.isDataView.set(isData)
		this.head.applyRouteHeadKey(isData ? 'accountData' : 'account', {
			pathname: isData ? '/account/data' : '/account',
		})

		effect(() => {
			const p = this.profile()
			if (p?.username && !this.commandService.session()) {
				this.commandService.setSession({
					username: p.username,
					organizations: [
						{
							slug: p.username,
							displayName: `@${p.username}`,
							personal: true,
							role: 'owner',
						},
					],
				})
			}
			if (p && !this.hydratedDraft) {
				this.hydratedDraft = true
				this.displayName.set(p.displayName ?? '')
				this.bio.set(p.bio ?? '')
				this.profileVisibility.set(p.profileVisibility ?? 'public')
			}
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
		return extractErrorMessage(err, 'Unable to load account settings.')
	}

	protected onVisibilityChange(val: string): void {
		this.profileVisibility.set(val === 'private' ? 'private' : 'public')
	}

	protected async saveProfile(event: Event): Promise<void> {
		event.preventDefault()
		this.savingProfile.set(true)
		this.notice.set(null)
		this.error.set(null)
		try {
			await this.rpc.call('account/saveProfile', 'POST', {
				displayName: this.displayName(),
				bio: this.bio(),
				profileVisibility: this.profileVisibility(),
			})
			await this.queryClient.invalidateQueries({
				queryKey: ['page', this.actorKey, 'loadAccountPage'],
			})
			this.notice.set('Profile updated.')
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Failed to save profile.'))
		} finally {
			this.savingProfile.set(false)
		}
	}

	protected async resendVerification(): Promise<void> {
		this.resending.set(true)
		this.notice.set(null)
		this.error.set(null)
		try {
			await this.rpc.call('auth/resendWebsiteVerification', 'POST', {})
			this.notice.set('Verification email sent.')
		} catch (err) {
			this.error.set(
				extractErrorMessage(err, 'Could not resend verification email.'),
			)
		} finally {
			this.resending.set(false)
		}
	}

	protected async requestEmailChange(event: Event): Promise<void> {
		event.preventDefault()
		const email = this.newEmail().trim()
		if (!email) return
		this.changingEmail.set(true)
		this.notice.set(null)
		this.error.set(null)
		try {
			await this.rpc.call('auth/requestWebsiteEmailChange', 'POST', {
				newEmail: email,
			})
			this.newEmail.set('')
			this.notice.set('Confirmation email sent to your new address.')
		} catch (err) {
			this.error.set(
				extractErrorMessage(err, 'Could not request email change.'),
			)
		} finally {
			this.changingEmail.set(false)
		}
	}

	protected async changePassword(event: Event): Promise<void> {
		event.preventDefault()
		if (!this.newPassword()) return
		this.changingPassword.set(true)
		this.notice.set(null)
		this.error.set(null)
		try {
			await this.rpc.call('account/changePassword', 'POST', {
				...(this.currentPassword()
					? { currentPassword: this.currentPassword() }
					: {}),
				newPassword: this.newPassword(),
			})
			this.currentPassword.set('')
			this.newPassword.set('')
			this.notice.set('Password updated.')
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not update password.'))
		} finally {
			this.changingPassword.set(false)
		}
	}

	protected async signOut(): Promise<void> {
		this.signingOut.set(true)
		try {
			await this.rpc.call('account/signOut', 'POST', undefined)
		} finally {
			await wipeActorCaches(this.queryClient, this.actorKey, null)
			navigateWithFreshDocument('/login')
		}
	}
}
