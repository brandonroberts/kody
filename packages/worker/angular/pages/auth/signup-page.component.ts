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
	usernameSignupState,
	type UsernameSignupState,
} from '#client/routes/username-signup-state.ts'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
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
	selector: 'kody-signup-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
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
	`,
	template: `
		<main id="main" tabindex="-1" class="auth-shell">
			<kody-stack gap="lg">
				<kody-inline gap="sm" justify="center">
					<kody-site-link href="/">
						<kody-mark [size]="32" title="Kody" />
					</kody-site-link>
				</kody-inline>

				<section class="auth-card" aria-labelledby="signup-heading">
					<kody-stack gap="md">
						<kody-stack gap="xs">
							<h1 id="signup-heading" class="auth-title">
								{{
									chooseUsernameMode()
										? 'Choose your username'
										: 'Create your account'
								}}
							</h1>
							<p class="auth-subtitle">
								{{
									chooseUsernameMode()
										? 'Pick a handle for your personal workspace and public profile.'
										: 'Get your agents cloud running in minutes.'
								}}
							</p>
						</kody-stack>

						@if (view().status === 'error') {
							<kody-alert tone="error" role="alert">
								{{ errorMessage() }}
							</kody-alert>
						}

						<form (submit)="onSubmit($event)" novalidate>
							<kody-stack gap="md">
								<kody-field
									label="Username"
									description="Letters, numbers, hyphens, or underscores."
									[error]="usernameError()"
								>
									<kody-input
										type="text"
										name="username"
										autocomplete="username"
										placeholder="ada-lovelace"
										[value]="username()"
										(valueChange)="onUsernameChange($event)"
										[required]="true"
										[disabled]="submitting()"
									/>
								</kody-field>

								@if (usernameStatus(); as status) {
									<kody-inline gap="xs">
										<kody-badge [tone]="status.available ? 'accent' : 'danger'">
											{{ status.label }}
										</kody-badge>
									</kody-inline>
								}

								@if (!chooseUsernameMode()) {
									<kody-field label="Email">
										<kody-input
											type="email"
											name="email"
											autocomplete="email"
											placeholder="you@example.com"
											[value]="email()"
											(valueChange)="email.set($event)"
											[required]="true"
											[disabled]="submitting()"
										/>
									</kody-field>

									<kody-field label="Password">
										<kody-input
											type="password"
											name="password"
											autocomplete="new-password"
											[value]="password()"
											(valueChange)="password.set($event)"
											[required]="true"
											[disabled]="submitting()"
										/>
									</kody-field>
								}

								<kody-button
									type="submit"
									variant="primary"
									size="md"
									[pending]="submitting()"
									pendingLabel="Creating account..."
									[disabled]="submitting()"
								>
									{{
										chooseUsernameMode() ? 'Complete signup' : 'Create account'
									}}
								</kody-button>
							</kody-stack>
						</form>

						@if (!chooseUsernameMode() && providers().length > 0) {
							<kody-stack gap="sm">
								@for (provider of providers(); track provider.id) {
									<kody-button
										type="button"
										variant="secondary"
										size="md"
										[disabled]="submitting()"
										(clicked)="startOauth(provider.id)"
									>
										Sign up with {{ provider.label }}
									</kody-button>
								}
							</kody-stack>
						}

						<kody-inline justify="center" gap="xs">
							<span class="auth-subtitle">Already have an account?</span>
							<kody-text-link href="/login" tone="primary">
								Sign in
							</kody-text-link>
						</kody-inline>
					</kody-stack>
				</section>
			</kody-stack>
		</main>
	`,
})
export class SignupPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()

	private readonly machine = injectUiActor<
		UsernameSignupState,
		typeof usernameSignupState
	>(usernameSignupState)

	protected readonly view = this.machine.view
	protected readonly username = signal('')
	protected readonly email = signal('')
	protected readonly password = signal('')
	protected readonly providers = signal<ReadonlyArray<AuthProviderSummary>>([])
	protected readonly chooseUsernameMode = signal(false)
	protected readonly usernameStatus = signal<{
		available: boolean
		label: string
	} | null>(null)

	protected readonly submitting = computed(
		() => this.view().status === 'submitting',
	)
	protected readonly errorMessage = computed(() => {
		const v = this.view()
		return v.status === 'error' ? v.message : ''
	})
	protected readonly usernameError = computed(() => {
		const status = this.usernameStatus()
		return status && !status.available ? status.label : undefined
	})

	private requestSeq = 0
	private availabilitySeq = 0

	constructor() {
		const isChooseUsername = this.route.snapshot.data['chooseUsername'] === true
		this.chooseUsernameMode.set(isChooseUsername)
		this.head.applyRouteHeadKey('signup', {
			pathname: isChooseUsername ? '/signup/choose-username' : '/signup',
		})

		effect(() => {
			if (!this.chooseUsernameMode()) {
				void this.loadProviders()
			}
		})
	}

	private async loadProviders(): Promise<void> {
		try {
			const res = await this.rpc.call<
				{ redirectTo: string | null },
				AuthPageConfig
			>('auth/loadAuthPage', 'GET', {
				redirectTo: this.route.snapshot.queryParamMap.get('redirectTo'),
			})
			if (res?.authConfig?.providers) {
				this.providers.set(res.authConfig.providers)
			}
		} catch {
			// Fall back to email/password signup if provider lookup fails.
		}
	}

	protected async onUsernameChange(next: string): Promise<void> {
		this.username.set(next)
		const trimmed = next.trim()
		if (trimmed.length < 2) {
			this.usernameStatus.set(null)
			return
		}
		const seq = ++this.availabilitySeq
		try {
			const res = await this.rpc.call<
				{ username: string },
				AuthOperationResponse
			>('auth/checkWebsiteUsernameAvailability', 'POST', {
				username: trimmed,
			})
			if (seq !== this.availabilitySeq) return
			if (res.available) {
				this.usernameStatus.set({
					available: true,
					label: `@${trimmed} is available`,
				})
			} else {
				this.usernameStatus.set({
					available: false,
					label: res.reason ?? res.error ?? 'Username is not available.',
				})
			}
		} catch {
			if (seq === this.availabilitySeq) this.usernameStatus.set(null)
		}
	}

	protected async onSubmit(event: Event): Promise<void> {
		event.preventDefault()
		const username = this.username().trim()
		if (!username) {
			this.machine.sendEvent({
				type: 'VALIDATION_ERROR',
				data: { message: 'Please choose a username.' },
			})
			return
		}
		if (
			!this.chooseUsernameMode() &&
			(!this.email().trim() || !this.password())
		) {
			this.machine.sendEvent({
				type: 'VALIDATION_ERROR',
				data: { message: 'Enter your username, email, and password.' },
			})
			return
		}

		// Confirm username in the machine before submitting.
		this.machine.sendEvent({
			type: 'CONFIRM_USERNAME',
			data: { message: `Creating @${username}` },
		})
		const requestId = ++this.requestSeq
		if (!this.machine.sendEvent({ type: 'SUBMIT', requestId, data: {} })) {
			return
		}

		const redirectTo = this.route.snapshot.queryParamMap.get('redirectTo')
		try {
			const res = this.chooseUsernameMode()
				? await this.rpc.call<Record<string, unknown>, AuthOperationResponse>(
						'auth/completeOauthPendingSignup',
						'POST',
						{ username, ...(redirectTo ? { redirectTo } : {}) },
					)
				: await this.rpc.call<Record<string, unknown>, AuthOperationResponse>(
						'auth/authenticateWebsite',
						'POST',
						{
							mode: 'signup',
							username,
							email: this.email().trim(),
							password: this.password(),
							...(redirectTo ? { redirectTo } : {}),
						},
					)

			if (res.error) {
				this.machine.sendEvent({
					type: 'RESPONSE_ERROR',
					requestId,
					data: { message: res.error },
				})
				return
			}
			navigateWithFreshDocument(res.redirectTo ?? redirectTo ?? '/onboarding')
		} catch (error) {
			this.machine.sendEvent({
				type: 'RESPONSE_ERROR',
				requestId,
				data: { message: extractErrorMessage(error, 'Signup failed.') },
			})
		}
	}

	protected async startOauth(provider: string): Promise<void> {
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
			if (target) navigateWithFreshDocument(target)
		} catch (error) {
			this.machine.sendEvent({
				type: 'VALIDATION_ERROR',
				data: { message: extractErrorMessage(error, 'OAuth signup failed.') },
			})
		}
	}
}
