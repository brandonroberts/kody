import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	twoFactorVerifyState,
	type TwoFactorVerifyState,
} from '#client/routes/two-factor-verify-state.ts'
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
	selector: 'kody-verify-two-factor-page',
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

				<section class="auth-card" aria-labelledby="verify-2fa-heading">
					<kody-stack gap="md">
						<kody-stack gap="xs">
							<h1 id="verify-2fa-heading" class="auth-title">
								Two-factor authentication
							</h1>
							<p class="auth-subtitle">
								Enter the 6-digit code from your authenticator app or a recovery
								code.
							</p>
						</kody-stack>

						@if (view().status === 'error') {
							<kody-alert tone="error" role="alert">
								{{ errorMessage() }}
							</kody-alert>
						}

						<form (submit)="onSubmit($event)" novalidate>
							<kody-stack gap="md">
								<kody-field label="Verification code">
									<kody-input
										type="text"
										name="code"
										autocomplete="one-time-code"
										placeholder="123456"
										[value]="code()"
										(valueChange)="code.set($event)"
										[required]="true"
										[disabled]="submitting()"
									/>
								</kody-field>

								<kody-button
									type="submit"
									variant="primary"
									size="md"
									[pending]="submitting()"
									pendingLabel="Verifying..."
									[disabled]="submitting()"
								>
									Verify and continue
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
export class VerifyTwoFactorPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()

	private readonly machine = injectUiActor<
		TwoFactorVerifyState,
		typeof twoFactorVerifyState
	>(twoFactorVerifyState)

	protected readonly view = this.machine.view
	protected readonly code = signal('')
	protected readonly submitting = computed(
		() => this.view().status === 'submitting',
	)
	protected readonly errorMessage = computed(() => {
		const v = this.view()
		return v.status === 'error' ? v.message : ''
	})

	private requestSeq = 0

	constructor() {
		this.head.applyRouteHeadKey('verify', { pathname: '/verify' })
	}

	protected async onSubmit(event: Event): Promise<void> {
		event.preventDefault()
		const code = this.code().trim()
		if (!code) {
			this.machine.sendEvent({
				type: 'VALIDATION_ERROR',
				data: { message: 'Enter your verification code.' },
			})
			return
		}
		const requestId = ++this.requestSeq
		if (!this.machine.sendEvent({ type: 'SUBMIT', requestId, data: {} })) {
			return
		}
		const redirectTo = this.route.snapshot.queryParamMap.get('redirectTo')
		try {
			const res = await this.rpc.call<
				Record<string, unknown>,
				AuthOperationResponse
			>('auth/verifyWebsiteTwoFactor', 'POST', {
				code,
				...(redirectTo ? { redirectTo } : {}),
			})
			if (res.error) {
				this.machine.sendEvent({
					type: 'RESPONSE_ERROR',
					requestId,
					data: { message: res.error },
				})
				return
			}
			navigateWithFreshDocument(res.redirectTo ?? redirectTo ?? '/account')
		} catch (error) {
			this.machine.sendEvent({
				type: 'RESPONSE_ERROR',
				requestId,
				data: { message: extractErrorMessage(error, 'Verification failed.') },
			})
		}
	}
}
