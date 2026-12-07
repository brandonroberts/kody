import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	startAuthentication,
	type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import { loginState, type AuthFormState } from '#client/routes/login-state.ts'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyInputDirective,
	KodyMarkComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
	KodyTextLinkComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectRpcCaller,
	injectUiActor,
} from '#angular/core/index.ts'
import {
	extractErrorMessage,
	navigateWithFreshDocument,
	type AuthOperationResponse,
	type AuthPageConfig,
	type AuthProviderSummary,
} from './auth-rpc.ts'

@Component({
	selector: 'kody-login-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyInputDirective,
		KodyMarkComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
		KodyTextLinkComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
		}
		.auth-shell {
			max-width: 26rem;
			margin: var(--space-2xl, 3rem) auto;
			padding: 0 var(--space-md, 1rem);
		}
		.auth-card {
			padding: var(--space-xl, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-lg, 0.75rem);
			background: var(--color-surface);
		}
		.auth-divider {
			display: flex;
			align-items: center;
			gap: var(--space-sm, 0.5rem);
			color: var(--color-text-muted);
			font-size: var(--font-size-xs, 0.75rem);
			text-transform: uppercase;
			letter-spacing: 0.05em;
		}
		.auth-divider::before,
		.auth-divider::after {
			content: '';
			flex: 1;
			height: 1px;
			background: var(--color-border);
		}
		.auth-title {
			margin: 0;
			font-size: var(--font-size-xl, 1.5rem);
			font-weight: 700;
		}
		.auth-subtitle {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
		.password-field {
			display: grid;
			gap: var(--space-xs, 0.375rem);
		}
		.password-row {
			display: flex;
			align-items: center;
			gap: var(--space-xs, 0.375rem);
		}
		.password-row input {
			flex: 1 1 auto;
		}
	`,
	template: `
		<main id="main" tabindex="-1" class="auth-shell">
			<kody-stack gap="lg">
				<kody-inline gap="sm" justify="center">
					<kody-site-link href="/">
						<kody-mark [size]="32" title="Kody" />
					</kody-site-link>
				</kody-inline>

				<section class="auth-card" aria-labelledby="login-heading">
					<kody-stack gap="md">
						<kody-stack gap="xs">
							<h1 id="login-heading" class="auth-title">Welcome back</h1>
							<p class="auth-subtitle">
								Access your workspaces, credentials, and agent runs.
							</p>
						</kody-stack>

						@if (view().status === 'error') {
							<kody-alert tone="error" role="alert">
								{{ errorMessage() }}
							</kody-alert>
						}

						@if (view().status === 'success') {
							<kody-alert tone="info" role="status">
								{{ successMessage() }}
							</kody-alert>
						}

						<form (submit)="onSubmit($event)" novalidate>
							<kody-stack gap="md">
								<kody-field label="Email or username">
									<kody-input
										type="text"
										name="email"
										autocomplete="username webauthn"
										placeholder="you@example.com"
										[value]="identifier()"
										(valueChange)="identifier.set($event)"
										[required]="true"
										[disabled]="submitting()"
									/>
								</kody-field>

								<div class="password-field">
									<label for="login-password" class="kody-field-label">
										Password
									</label>
									<div class="password-row">
										<input
											id="login-password"
											kodyInput
											[type]="showPassword() ? 'text' : 'password'"
											name="password"
											autocomplete="current-password"
											[value]="password()"
											(input)="password.set($any($event.target).value)"
											required
											[disabled]="submitting()"
										/>
										<kody-button
											type="button"
											variant="ghost"
											size="sm"
											[ariaLabel]="
												showPassword() ? 'Hide password' : 'Show password'
											"
											[ariaPressed]="showPassword()"
											(clicked)="showPassword.set(!showPassword())"
										>
											{{ showPassword() ? 'Hide' : 'Show' }}
										</kody-button>
									</div>
								</div>

								<kody-button
									type="submit"
									variant="primary"
									size="md"
									[pending]="submitting()"
									pendingLabel="Signing in..."
									[disabled]="submitting()"
								>
									Sign in
								</kody-button>
							</kody-stack>
						</form>

						<kody-inline justify="between" gap="sm">
							<kody-text-link href="/reset-password" tone="muted">
								Forgot password?
							</kody-text-link>
							<kody-text-link [href]="signupHref()" tone="primary">
								Create an account
							</kody-text-link>
						</kody-inline>

						<div class="auth-divider">or continue with</div>

						<kody-stack gap="sm">
							<kody-button
								type="button"
								variant="secondary"
								size="md"
								[disabled]="submitting() || passkeyBusy()"
								[pending]="passkeyBusy()"
								pendingLabel="Waiting for passkey..."
								(clicked)="signInWithPasskey()"
							>
								Sign in with passkey
							</kody-button>

							@for (provider of providers(); track provider.id) {
								<kody-button
									type="button"
									variant="secondary"
									size="md"
									[disabled]="submitting()"
									(clicked)="signInWithProvider(provider.id)"
								>
									Continue with {{ provider.label }}
								</kody-button>
							}
						</kody-stack>
					</kody-stack>
				</section>
			</kody-stack>
		</main>
	`,
})
export class LoginPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()

	private readonly machine = injectUiActor<AuthFormState, typeof loginState>(
		loginState,
	)

	protected readonly view = this.machine.view
	protected readonly identifier = signal('')
	protected readonly password = signal('')
	protected readonly showPassword = signal(false)
	protected readonly providers = signal<ReadonlyArray<AuthProviderSummary>>([])
	protected readonly passkeyBusy = signal(false)
	protected readonly redirectTo = signal<string | null>(null)

	protected readonly submitting = computed(
		() => this.view().status === 'submitting',
	)
	protected readonly errorMessage = computed(() => {
		const v = this.view()
		return v.status === 'error' ? v.message : ''
	})
	protected readonly successMessage = computed(() => {
		const v = this.view()
		return v.status === 'success' ? v.message : ''
	})
	protected readonly signupHref = computed(() => {
		const target = this.redirectTo()
		return target
			? `/signup?redirectTo=${encodeURIComponent(target)}`
			: '/signup'
	})

	private requestSeq = 0

	constructor() {
		this.head.applyRouteHeadKey('login', { pathname: '/login' })
		const queryRedirect = this.route.snapshot.queryParamMap.get('redirectTo')
		this.redirectTo.set(queryRedirect)

		effect(() => {
			void this.loadConfig(this.redirectTo())
		})
	}

	private async loadConfig(redirectTo: string | null): Promise<void> {
		try {
			const res = await this.rpc.call<
				{ redirectTo: string | null },
				AuthPageConfig
			>('auth/loadAuthPage', 'GET', { redirectTo })
			if (res?.authConfig?.providers) {
				this.providers.set(res.authConfig.providers)
			}
		} catch (error) {
			if (
				typeof error === 'object' &&
				error !== null &&
				'href' in error &&
				typeof (error as { href?: unknown }).href === 'string'
			) {
				navigateWithFreshDocument((error as { href: string }).href)
			}
		}
	}

	protected async onSubmit(event: Event): Promise<void> {
		event.preventDefault()
		const email = this.identifier().trim()
		const password = this.password()
		if (!email || !password) {
			this.machine.sendEvent({
				type: 'VALIDATION_ERROR',
				data: { message: 'Enter your email or username and password.' },
			})
			return
		}
		const requestId = ++this.requestSeq
		if (!this.machine.sendEvent({ type: 'SUBMIT', requestId, data: {} })) {
			return
		}
		try {
			const res = await this.rpc.call<
				Record<string, unknown>,
				AuthOperationResponse
			>('auth/authenticateWebsite', 'POST', {
				mode: 'login',
				email,
				password,
				...(this.redirectTo() ? { redirectTo: this.redirectTo() } : {}),
			})
			if (res.error) {
				this.machine.sendEvent({
					type: 'RESPONSE_ERROR',
					requestId,
					data: { message: res.error },
				})
				return
			}
			if (res.requiresTwoFactor) {
				navigateWithFreshDocument(res.redirectTo ?? '/verify')
				return
			}
			this.machine.sendEvent({
				type: 'RESPONSE_OK',
				requestId,
				data: { message: 'Signed in. Redirecting...' },
			})
			navigateWithFreshDocument(
				res.redirectTo ?? this.redirectTo() ?? '/account',
			)
		} catch (error) {
			this.machine.sendEvent({
				type: 'RESPONSE_ERROR',
				requestId,
				data: { message: extractErrorMessage(error, 'Sign-in failed.') },
			})
		}
	}

	protected async signInWithProvider(provider: string): Promise<void> {
		const requestId = ++this.requestSeq
		if (!this.machine.sendEvent({ type: 'SUBMIT', requestId, data: {} })) {
			return
		}
		try {
			const search = typeof window !== 'undefined' ? window.location.search : ''
			const res = await this.rpc.call<
				{ provider: string; search: string; body: Record<string, never> },
				AuthOperationResponse
			>('auth/startWebsiteOAuth', 'POST', {
				provider,
				search,
				body: {},
			})
			const target = res.authorizationUrl ?? res.redirectTo ?? res.url
			if (target) {
				navigateWithFreshDocument(target)
				return
			}
			this.machine.sendEvent({
				type: 'RESPONSE_ERROR',
				requestId,
				data: {
					message: res.error ?? `Unable to start ${provider} sign-in.`,
				},
			})
		} catch (error) {
			this.machine.sendEvent({
				type: 'RESPONSE_ERROR',
				requestId,
				data: { message: extractErrorMessage(error, 'OAuth sign-in failed.') },
			})
		}
	}

	protected async signInWithPasskey(): Promise<void> {
		if (this.passkeyBusy()) return
		const requestId = ++this.requestSeq
		this.passkeyBusy.set(true)
		try {
			const trimmedEmail = this.identifier().trim()
			const optionsRes = await this.rpc.call<
				Record<string, unknown>,
				AuthOperationResponse
			>(
				'auth/webauthnAuthenticationOptions',
				'POST',
				trimmedEmail ? { email: trimmedEmail } : {},
			)
			if (!optionsRes.options) {
				this.machine.sendEvent({
					type: 'VALIDATION_ERROR',
					data: {
						message: optionsRes.error ?? 'Passkey sign-in is not available.',
					},
				})
				return
			}
			const assertion = await startAuthentication({
				optionsJSON:
					optionsRes.options as PublicKeyCredentialRequestOptionsJSON,
			})
			const verifyRes = await this.rpc.call<
				Record<string, unknown>,
				AuthOperationResponse
			>('auth/webauthnAuthenticationVerify', 'POST', {
				response: assertion,
				...(this.redirectTo() ? { redirectTo: this.redirectTo() } : {}),
			})
			if (verifyRes.error) {
				this.machine.sendEvent({
					type: 'VALIDATION_ERROR',
					data: { message: verifyRes.error },
				})
				return
			}
			this.machine.sendEvent({
				type: 'RESPONSE_OK',
				requestId,
				data: { message: 'Passkey verified. Redirecting...' },
			})
			navigateWithFreshDocument(
				verifyRes.redirectTo ?? this.redirectTo() ?? '/account',
			)
		} catch (error) {
			this.machine.sendEvent({
				type: 'VALIDATION_ERROR',
				data: {
					message: extractErrorMessage(
						error,
						'Passkey sign-in was cancelled or failed.',
					),
				},
			})
		} finally {
			this.passkeyBusy.set(false)
		}
	}
}
