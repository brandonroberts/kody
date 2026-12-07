import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	passwordResetState,
	type PasswordResetState,
} from '#client/routes/password-reset-state.ts'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyFieldComponent,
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
} from './auth-rpc.ts'

@Component({
	selector: 'kody-password-reset-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyFieldComponent,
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
		<div class="auth-shell">
			<kody-stack gap="lg">
				<kody-site-link href="/">
					<kody-mark [size]="32" title="Kody" />
				</kody-site-link>

				<section class="auth-card" aria-labelledby="reset-password-heading">
					<kody-stack gap="md">
						<kody-stack gap="xs">
							<h1 id="reset-password-heading" class="auth-title">
								{{ hasToken() ? 'Set a new password' : 'Reset your password' }}
							</h1>
							<p class="auth-subtitle">
								{{
									hasToken()
										? 'Choose a strong new password for your Kody account.'
										: 'Enter your email address and we will send you a reset link.'
								}}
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
								@if (hasToken()) {
									<kody-field label="New password">
										<kody-input
											type="password"
											name="password"
											autocomplete="new-password"
											[value]="newPassword()"
											(valueChange)="newPassword.set($event)"
											[required]="true"
											[disabled]="submitting()"
										/>
									</kody-field>
								} @else {
									<kody-field label="Email address">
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
								}

								<kody-button
									type="submit"
									variant="primary"
									size="md"
									[pending]="submitting()"
									[pendingLabel]="
										hasToken()
											? 'Updating password...'
											: 'Sending reset link...'
									"
									[disabled]="submitting()"
								>
									{{ hasToken() ? 'Update password' : 'Send reset link' }}
								</kody-button>
							</kody-stack>
						</form>

						<kody-text-link href="/login" tone="muted">
							Back to sign in
						</kody-text-link>
					</kody-stack>
				</section>
			</kody-stack>
		</div>
	`,
})
export class PasswordResetPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()

	private readonly machine = injectUiActor<
		PasswordResetState,
		typeof passwordResetState
	>(passwordResetState)

	protected readonly view = this.machine.view
	protected readonly token = signal<string | null>(null)
	protected readonly email = signal('')
	protected readonly newPassword = signal('')

	protected readonly hasToken = computed(() => Boolean(this.token()))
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

	private requestSeq = 0

	constructor() {
		this.token.set(this.route.snapshot.queryParamMap.get('token'))
		this.head.applyRouteHeadKey('resetPassword', {
			pathname: '/reset-password',
		})
	}

	protected async onSubmit(event: Event): Promise<void> {
		event.preventDefault()
		const token = this.token()
		if (token) {
			if (!this.newPassword()) {
				this.machine.sendEvent({
					type: 'VALIDATION_ERROR',
					data: { message: 'Enter a new password.' },
				})
				return
			}
		} else if (!this.email().trim()) {
			this.machine.sendEvent({
				type: 'VALIDATION_ERROR',
				data: { message: 'Enter your email address.' },
			})
			return
		}

		const requestId = ++this.requestSeq
		if (!this.machine.sendEvent({ type: 'SUBMIT', requestId, data: {} })) {
			return
		}
		try {
			const res = token
				? await this.rpc.call<Record<string, unknown>, AuthOperationResponse>(
						'auth/confirmWebsitePasswordReset',
						'POST',
						{ token, password: this.newPassword() },
					)
				: await this.rpc.call<Record<string, unknown>, AuthOperationResponse>(
						'auth/requestWebsitePasswordReset',
						'POST',
						{ email: this.email().trim() },
					)
			if (res.error) {
				this.machine.sendEvent({
					type: 'RESPONSE_ERROR',
					requestId,
					data: { message: res.error },
				})
				return
			}
			this.machine.sendEvent({
				type: 'RESPONSE_OK',
				requestId,
				data: {
					message:
						res.message ??
						(token
							? 'Your password has been updated. Redirecting...'
							: 'If an account matches that email, a reset link is on its way.'),
				},
			})
			if (token && res.redirectTo) {
				navigateWithFreshDocument(res.redirectTo)
			}
		} catch (error) {
			this.machine.sendEvent({
				type: 'RESPONSE_ERROR',
				requestId,
				data: {
					message: extractErrorMessage(error, 'Password reset failed.'),
				},
			})
		}
	}
}
