import {
	ChangeDetectionStrategy,
	Component,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyLoadingIndicatorComponent,
	KodyMarkComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import { DocumentHeadService, injectRpcCaller } from '#angular/core/index.ts'
import {
	extractErrorMessage,
	navigateWithFreshDocument,
	type VerifyTokenOutcome,
} from './auth-rpc.ts'

export type VerifyTokenKind =
	| 'verify-email'
	| 'verify-email-change'
	| 'verify-email-claim-release'
	| 'verify-email-destination'
	| 'unsubscribe-tips'

const rpcIdByKind: Record<VerifyTokenKind, string> = {
	'verify-email': 'auth/loadVerifyEmail',
	'verify-email-change': 'auth/loadVerifyEmailChange',
	'verify-email-claim-release': 'auth/loadVerifyEmailClaimRelease',
	'verify-email-destination': 'auth/loadVerifyEmailDestination',
	'unsubscribe-tips': 'auth/loadUnsubscribeTips',
}

const titleByKind: Record<VerifyTokenKind, string> = {
	'verify-email': 'Email verification',
	'verify-email-change': 'Confirm email change',
	'verify-email-claim-release': 'Release email claim',
	'verify-email-destination': 'Verify notification destination',
	'unsubscribe-tips': 'Tips subscription',
}

/**
 * One-time foreground token verification page.
 * Strictly never caches token verification outcomes in TanStack Query.
 */
@Component({
	selector: 'kody-verify-token-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyLoadingIndicatorComponent,
		KodyMarkComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
		}
		.auth-shell {
			max-width: 28rem;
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
	`,
	template: `
		<div class="auth-shell">
			<kody-stack gap="lg">
				<kody-site-link href="/">
					<kody-mark [size]="32" title="Kody" />
				</kody-site-link>

				<section class="auth-card" aria-labelledby="verify-token-heading">
					<kody-stack gap="md">
						<h1 id="verify-token-heading" class="auth-title">
							{{ heading() }}
						</h1>

						@if (loading()) {
							<kody-loading-indicator label="Checking verification link..." />
						} @else if (error()) {
							<kody-alert tone="error" role="alert">
								{{ error() }}
							</kody-alert>
							<kody-button href="/account" variant="secondary" size="md">
								Go to account
							</kody-button>
						} @else {
							<kody-alert tone="info" role="status">
								{{ message() }}
							</kody-alert>
							<kody-button
								[href]="nextHref()"
								[reloadDocument]="true"
								variant="primary"
								size="md"
							>
								Continue
							</kody-button>
						}
					</kody-stack>
				</section>
			</kody-stack>
		</div>
	`,
})
export class VerifyTokenPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()

	protected readonly loading = signal(true)
	protected readonly error = signal<string | null>(null)
	protected readonly message = signal('Your verification link was processed.')
	protected readonly nextHref = signal('/account')
	protected readonly heading = signal('Email verification')

	constructor() {
		const kind =
			(this.route.snapshot.data['tokenKind'] as VerifyTokenKind | undefined) ??
			'verify-email'
		this.heading.set(titleByKind[kind])
		this.head.applyHead({
			title: `${titleByKind[kind]} | Kody`,
			robots: 'noindex, nofollow',
		})

		const token = this.route.snapshot.queryParamMap.get('token')
		const redirectTo = this.route.snapshot.queryParamMap.get('redirectTo')
		void this.verifyToken(kind, token, redirectTo)
	}

	private async verifyToken(
		kind: VerifyTokenKind,
		token: string | null,
		redirectTo: string | null,
	): Promise<void> {
		if (!token) {
			this.error.set('Missing verification token.')
			this.loading.set(false)
			return
		}
		try {
			const outcome = await this.rpc.call<
				{ token: string | null; redirectTo?: string | null },
				VerifyTokenOutcome
			>(rpcIdByKind[kind], 'GET', { token, redirectTo })
			if (outcome.ok === false || outcome.error) {
				this.error.set(
					outcome.error ??
						outcome.message ??
						'This verification link is invalid or has expired.',
				)
				return
			}
			if (outcome.title) this.heading.set(outcome.title)
			if (outcome.message) this.message.set(outcome.message)
			if (outcome.redirectTo) {
				this.nextHref.set(outcome.redirectTo)
				navigateWithFreshDocument(outcome.redirectTo)
			}
		} catch (err) {
			this.error.set(
				extractErrorMessage(
					err,
					'This verification link is invalid or has expired.',
				),
			)
		} finally {
			this.loading.set(false)
		}
	}
}
