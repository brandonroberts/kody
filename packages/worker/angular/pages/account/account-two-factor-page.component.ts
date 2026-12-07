import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import { QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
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
	readDocumentActorKey,
} from '#angular/core/index.ts'
import { extractErrorMessage } from '../auth/auth-rpc.ts'
import {
	AccountNavComponent,
	type TwoFactorSecurityResponse,
} from './account-rpc.ts'

@Component({
	selector: 'kody-account-two-factor-page',
	imports: [
		AccountNavComponent,
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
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
		.code-list {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(9rem, 1fr));
			gap: var(--space-xs, 0.375rem);
			margin: 0;
			padding: 0;
			list-style: none;
		}
		.code-chip {
			padding: var(--space-xs, 0.25rem) var(--space-sm, 0.5rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.375rem);
			font-family: monospace;
			font-size: var(--font-size-xs, 0.75rem);
		}
	`,
	template: `
		<div class="account-shell">
			<kody-stack gap="lg">
				<h1 class="page-title">Two-factor authentication</h1>
				<kody-account-nav activePath="/account/two-factor" />

				@if (twoFactorQuery.isPending()) {
					<kody-loading-indicator label="Loading two-factor status..." />
				} @else if (twoFactorQuery.isError()) {
					<kody-alert tone="error" role="alert">
						{{ extractErr(twoFactorQuery.error()) }}
					</kody-alert>
				} @else {
					@if (notice()) {
						<kody-alert tone="info" role="status">{{ notice() }}</kody-alert>
					}
					@if (error()) {
						<kody-alert tone="error" role="alert">{{ error() }}</kody-alert>
					}

					<section class="account-card">
						<kody-section title="Authenticator app (TOTP)">
							<kody-inline gap="sm">
								<span>Status:</span>
								<kody-badge [tone]="enabled() ? 'accent' : 'neutral'">
									{{
										enabled()
											? 'Enabled'
											: pendingSetup()
												? 'Setup in progress'
												: 'Disabled'
									}}
								</kody-badge>
							</kody-inline>
							<p class="muted">
								{{
									enabled()
										? 'Two-factor authentication is enabled.'
										: 'Two-factor authentication is disabled.'
								}}
							</p>

							@if (recoveryCodes().length > 0) {
								<kody-alert tone="info" role="status">
									Save these one-time recovery codes somewhere safe. They will
									not be shown again.
								</kody-alert>
								<ul class="code-list">
									@for (rc of recoveryCodes(); track rc) {
										<li class="code-chip">{{ rc }}</li>
									}
								</ul>
							}

							@if (enabled()) {
								<form (submit)="disable($event)" novalidate>
									<kody-stack gap="md">
										<kody-field
											label="Confirm code to disable two-factor authentication"
										>
											<kody-input
												type="text"
												name="disableCode"
												autocomplete="one-time-code"
												placeholder="123456"
												[value]="code()"
												(valueChange)="code.set($event)"
												[disabled]="busy()"
											/>
										</kody-field>
										<kody-inline gap="sm">
											<kody-button
												type="submit"
												variant="danger"
												size="sm"
												[pending]="busy()"
												pendingLabel="Disabling..."
												[disabled]="busy()"
											>
												Disable two-factor auth
											</kody-button>
										</kody-inline>
									</kody-stack>
								</form>
							} @else if (pendingSetup() || setupSecret()) {
								<kody-stack gap="md">
									@if (setupSecret(); as secret) {
										<kody-stack gap="xs">
											<p class="muted">
												Add this setup key to your authenticator app:
											</p>
											<kody-inline gap="sm">
												<code>{{ secret }}</code>
												<kody-copy-text-button
													[value]="secret"
													label="Copy secret"
												/>
											</kody-inline>
										</kody-stack>
									}

									<form (submit)="confirm($event)" novalidate>
										<kody-stack gap="md">
											<kody-field label="6-digit authenticator code">
												<kody-input
													type="text"
													name="confirmCode"
													autocomplete="one-time-code"
													placeholder="123456"
													[value]="code()"
													(valueChange)="code.set($event)"
													[disabled]="busy()"
												/>
											</kody-field>
											<kody-inline gap="sm">
												<kody-button
													type="submit"
													variant="primary"
													size="sm"
													[pending]="busy()"
													pendingLabel="Confirming..."
													[disabled]="busy()"
												>
													Confirm &amp; enable
												</kody-button>
												<kody-button
													type="button"
													variant="secondary"
													size="sm"
													[disabled]="busy()"
													(clicked)="cancel()"
												>
													Cancel setup
												</kody-button>
											</kody-inline>
										</kody-stack>
									</form>
								</kody-stack>
							} @else {
								<kody-inline gap="sm">
									<kody-button
										type="button"
										variant="primary"
										size="sm"
										[pending]="busy()"
										pendingLabel="Starting setup..."
										[disabled]="busy()"
										(clicked)="startSetup()"
									>
										Set up two-factor authentication
									</kody-button>
								</kody-inline>
							}
						</kody-section>
					</section>
				}
			</kody-stack>
		</div>
	`,
})
export class AccountTwoFactorPageComponent {
	private readonly head = inject(DocumentHeadService)
	private readonly queryClient = inject(QueryClient)
	private readonly rpc = injectRpcCaller()

	protected readonly code = signal('')
	protected readonly setupSecret = signal<string | null>(null)
	protected readonly recoveryCodes = signal<ReadonlyArray<string>>([])
	protected readonly busy = signal(false)
	protected readonly notice = signal<string | null>(null)
	protected readonly error = signal<string | null>(null)

	private readonly actorKey = this.safeActorKey()
	private readonly loadTwoFactorFn = this.rpc.bind<
		'two-factor',
		TwoFactorSecurityResponse
	>({
		id: 'account/loadAccountSecurity',
		method: 'GET',
	})
	private readonly pageQuery = createPageQuery(
		'loadAccountTwoFactor',
		this.loadTwoFactorFn,
		{ freshAuthorization: true },
	)

	protected readonly twoFactorQuery = injectPageQuery(() =>
		this.pageQuery(this.actorKey, 'two-factor'),
	)

	protected readonly enabled = computed(
		() => this.twoFactorQuery.data()?.payload?.enabled === true,
	)
	protected readonly pendingSetup = computed(
		() => this.twoFactorQuery.data()?.payload?.pending === true,
	)

	constructor() {
		this.head.applyRouteHeadKey('accountTwoFactor', {
			pathname: '/account/two-factor',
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
		return extractErrorMessage(err, 'Unable to load two-factor settings.')
	}

	private async refresh(): Promise<void> {
		await this.queryClient.invalidateQueries({
			queryKey: ['page', this.actorKey, 'loadAccountTwoFactor'],
		})
	}

	protected async startSetup(): Promise<void> {
		this.busy.set(true)
		this.error.set(null)
		this.notice.set(null)
		try {
			const res = await this.rpc.call<
				Record<string, never>,
				{ secret?: string; error?: string }
			>('account/startTwoFactorSetup', 'POST', {})
			if (res.error) {
				this.error.set(res.error)
				return
			}
			if (res.secret) this.setupSecret.set(res.secret)
			await this.refresh()
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Failed to start 2FA setup.'))
		} finally {
			this.busy.set(false)
		}
	}

	protected async confirm(event: Event): Promise<void> {
		event.preventDefault()
		const code = this.code().trim()
		if (!code) return
		this.busy.set(true)
		this.error.set(null)
		this.notice.set(null)
		try {
			const res = await this.rpc.call<
				{ code: string },
				{ error?: string; recoveryCodes?: ReadonlyArray<string> }
			>('account/confirmTwoFactorSetup', 'POST', { code })
			if (res.error) {
				this.error.set(res.error)
				return
			}
			this.code.set('')
			this.setupSecret.set(null)
			if (res.recoveryCodes?.length) {
				this.recoveryCodes.set(res.recoveryCodes)
			}
			this.notice.set('Two-factor authentication is now enabled.')
			await this.refresh()
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Failed to confirm 2FA setup.'))
		} finally {
			this.busy.set(false)
		}
	}

	protected async cancel(): Promise<void> {
		this.busy.set(true)
		this.error.set(null)
		try {
			await this.rpc.call('account/cancelTwoFactorSetup', 'POST', {})
			this.setupSecret.set(null)
			this.code.set('')
			await this.refresh()
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Failed to cancel setup.'))
		} finally {
			this.busy.set(false)
		}
	}

	protected async disable(event: Event): Promise<void> {
		event.preventDefault()
		const code = this.code().trim()
		if (!code) return
		this.busy.set(true)
		this.error.set(null)
		this.notice.set(null)
		try {
			const res = await this.rpc.call<{ code: string }, { error?: string }>(
				'account/disableTwoFactor',
				'POST',
				{ code },
			)
			if (res.error) {
				this.error.set(res.error)
				return
			}
			this.code.set('')
			this.recoveryCodes.set([])
			this.notice.set('Two-factor authentication disabled.')
			await this.refresh()
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Failed to disable 2FA.'))
		} finally {
			this.busy.set(false)
		}
	}
}
