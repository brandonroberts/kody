import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	createPageQuery,
	createRpcClient,
	DocumentHeadService,
	injectPageQuery,
	injectRpcCaller,
	readDocumentActorKey,
} from '#angular/core/index.ts'
import { extractErrorMessage } from './auth-rpc.ts'

@Component({
	selector: 'kody-pending-verification-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.auth-shell {
			max-width: 34rem;
			margin: var(--space-2xl, 3rem) auto;
			padding: 0 var(--space-md, 1rem);
		}
		.auth-card {
			padding: var(--space-lg, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-lg, 0.75rem);
			background: var(--color-surface);
		}
		.muted {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
	`,
	template: `
		<main
			id="main"
			tabindex="-1"
			class="auth-shell"
			data-testid="pending-verification-page"
		>
			<div class="auth-card">
				<kody-stack gap="md">
					<h1>Check your email</h1>
					<p class="muted">
						We sent a verification link to your email address. Open that link to
						verify your account and continue setting up Kody.
					</p>
					@if (statusMessage(); as msg) {
						<kody-alert tone="info" role="status">{{ msg }}</kody-alert>
					}
					@if (errorMessage(); as err) {
						<kody-alert tone="error" role="alert">{{ err }}</kody-alert>
					}
					<kody-inline gap="sm">
						<kody-button
							type="button"
							variant="primary"
							[pending]="resending()"
							pendingLabel="Sending…"
							(clicked)="resend()"
						>
							Resend verification email
						</kody-button>
						<kody-button variant="secondary" href="/account">
							Account settings
						</kody-button>
					</kody-inline>
				</kody-stack>
			</div>
		</main>
	`,
})
export class PendingVerificationPageComponent {
	private readonly rpc = injectRpcCaller()
	private readonly head = inject(DocumentHeadService)

	protected readonly resending = signal(false)
	protected readonly statusMessage = signal<string | null>(null)
	protected readonly errorMessage = signal<string | null>(null)

	constructor() {
		this.head.applyHead({ title: 'Verify your email | Kody' })
	}

	protected async resend(): Promise<void> {
		this.resending.set(true)
		this.statusMessage.set(null)
		this.errorMessage.set(null)
		try {
			await this.rpc.call('auth/resendWebsiteVerification', 'POST', {})
			this.statusMessage.set('A new verification link has been sent.')
		} catch (error) {
			this.errorMessage.set(
				extractErrorMessage(error, 'Could not resend verification email.'),
			)
		} finally {
			this.resending.set(false)
		}
	}
}

type JoinInviteData = {
	orgName?: string | null
	orgSlug?: string | null
	role?: string | null
	valid?: boolean
	expired?: boolean
	error?: string | null
	[key: string]: unknown
}

const rpcLoadOrgInvite = createRpcClient<{ token: string }, JoinInviteData>({
	id: 'org/loadOrgInvite',
	method: 'GET',
})

const orgInviteQuery = createPageQuery('loadOrgInvite', rpcLoadOrgInvite, {
	staleTime: 0,
	freshAuthorization: true,
})

@Component({
	selector: 'kody-join-invite-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.auth-shell {
			max-width: 34rem;
			margin: var(--space-2xl, 3rem) auto;
			padding: 0 var(--space-md, 1rem);
		}
		.auth-card {
			padding: var(--space-lg, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-lg, 0.75rem);
			background: var(--color-surface);
		}
		.muted {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
	`,
	template: `
		<main
			id="main"
			tabindex="-1"
			class="auth-shell"
			data-testid="join-invite-page"
		>
			<div class="auth-card">
				<kody-stack gap="md">
					<h1>Join organization</h1>
					@if (inviteQuery.isPending()) {
						<kody-loading-indicator label="Loading invite…" />
					} @else if (inviteQuery.error(); as err) {
						<kody-alert tone="error" role="alert">
							{{ extractErr(err) }}
						</kody-alert>
					} @else if (inviteQuery.data(); as invite) {
						@if (invite.error) {
							<kody-alert tone="error" role="alert">
								{{ invite.error }}
							</kody-alert>
						} @else {
							<p class="muted">
								You were invited to join
								<strong>{{
									invite.orgName || invite.orgSlug || 'an organization'
								}}</strong
								>.
							</p>
							<kody-inline gap="sm">
								<kody-button
									variant="primary"
									[href]="
										invite.orgSlug
											? '/@' + invite.orgSlug + '/-/overview'
											: '/account/organizations'
									"
								>
									Continue
								</kody-button>
								<kody-button variant="secondary" href="/">Go home</kody-button>
							</kody-inline>
						}
					}
				</kody-stack>
			</div>
		</main>
	`,
})
export class JoinInvitePageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)

	private readonly params = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly token = computed(() => this.params().get('token') ?? '')

	protected readonly inviteQuery = injectPageQuery(() =>
		orgInviteQuery(readDocumentActorKey(), { token: this.token() }),
	)

	protected readonly extractErr = (error: unknown) =>
		extractErrorMessage(error, 'This invite link is invalid or has expired.')

	constructor() {
		effect(() => {
			const orgName = this.inviteQuery.data()?.orgName
			this.head.applyHead({
				title: orgName ? `Join ${orgName} | Kody` : 'Join organization | Kody',
			})
		})
	}
}
