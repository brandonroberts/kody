import {
	ChangeDetectionStrategy,
	Component,
	inject,
	signal,
} from '@angular/core'
import { submissionGateState } from '#client/routes/submission-gate-state.ts'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyMarkComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectActor,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	extractErrorMessage,
	navigateWithFreshDocument,
	type AuthOperationResponse,
} from './auth-rpc.ts'

@Component({
	selector: 'kody-restore-account-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyInlineComponent,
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

				<section class="auth-card" aria-labelledby="restore-account-heading">
					<kody-stack gap="md">
						<kody-stack gap="xs">
							<h1 id="restore-account-heading" class="auth-title">
								Restore your Kody account
							</h1>
							<p class="auth-subtitle">
								Your account is scheduled for deletion. Restore it now to cancel
								deletion and regain full workspace access.
							</p>
						</kody-stack>

						@if (error()) {
							<kody-alert tone="error" role="alert">
								{{ error() }}
							</kody-alert>
						}

						<kody-inline gap="sm">
							<kody-button
								type="button"
								variant="primary"
								size="md"
								[pending]="running()"
								pendingLabel="Restoring..."
								[disabled]="running()"
								(clicked)="restore()"
							>
								Restore account
							</kody-button>
							<kody-button
								type="button"
								variant="secondary"
								size="md"
								[disabled]="running()"
								(clicked)="leave()"
							>
								Sign out instead
							</kody-button>
						</kody-inline>
					</kody-stack>
				</section>
			</kody-stack>
		</div>
	`,
})
export class RestoreAccountPageComponent {
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly gate = injectActor(submissionGateState)

	protected readonly running = this.gate.select((snap) =>
		snap.matches('running'),
	)
	protected readonly error = signal<string | null>(null)

	constructor() {
		this.head.applyHead({
			title: 'Restore account | Kody',
			robots: 'noindex, nofollow',
		})
	}

	protected async restore(): Promise<void> {
		if (this.running()) return
		this.error.set(null)
		this.gate.send({ type: 'SUBMIT' })
		try {
			const res = await this.rpc.call<
				Record<string, unknown>,
				AuthOperationResponse
			>('auth/restoreDeletedAccount', 'POST', {})
			if (res.error) {
				this.error.set(res.error)
				return
			}
			navigateWithFreshDocument(res.redirectTo ?? '/account')
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not restore account.'))
		} finally {
			this.gate.send({ type: 'SETTLED' })
		}
	}

	protected async leave(): Promise<void> {
		if (this.running()) return
		this.error.set(null)
		this.gate.send({ type: 'SUBMIT' })
		try {
			const res = await this.rpc.call<
				Record<string, unknown>,
				AuthOperationResponse
			>('auth/leaveAccountRecovery', 'POST', {})
			navigateWithFreshDocument(res.redirectTo ?? '/login')
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not cancel recovery.'))
		} finally {
			this.gate.send({ type: 'SETTLED' })
		}
	}
}
