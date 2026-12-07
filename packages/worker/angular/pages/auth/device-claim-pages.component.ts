import {
	ChangeDetectionStrategy,
	Component,
	inject,
	PendingTasks,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodyMarkComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import { DocumentHeadService, injectRpcCaller } from '#angular/core/index.ts'
import {
	extractErrorMessage,
	type AgentClaimPageData,
	type DevicePageData,
	type GuestClaimPageData,
} from './auth-rpc.ts'

export type DeviceClaimMode =
	| 'device'
	| 'agent-claim'
	| 'guest-claim'
	| 'desktop-login'

/**
 * Device authorization (`/device`, `/login/device`), agent claim (`/agent/claim`),
 * guest claim (`/claim/:code`), and desktop app sign-in (`/desktop/login`).
 * Uses one-time foreground reads (never cached in Query).
 */
@Component({
	selector: 'kody-device-claim-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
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
		.section-title {
			margin: 0;
			font-size: var(--font-size-lg, 1.125rem);
			font-weight: 650;
		}
		.muted {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
	`,
	template: `
		<main id="main" tabindex="-1" class="auth-shell">
			<kody-stack gap="lg">
				<kody-site-link href="/">
					<kody-mark [size]="32" title="Kody" />
				</kody-site-link>

				<section class="auth-card" aria-labelledby="device-claim-heading">
					<kody-stack gap="md">
						@if (loading()) {
							<h1 id="device-claim-heading" class="auth-title">
								{{ heading() }}
							</h1>
							<kody-loading-indicator label="Loading..." />
						} @else if (mode() === 'device') {
							<h1 id="device-claim-heading" class="auth-title">
								Sign in on a device
							</h1>
							<p class="muted">
								Confirm the code shown on your CLI, desktop app, or agent to
								authorize it with your Kody account.
							</p>
							<p class="muted">
								Only continue if you started this sign-in yourself on a device
								you control.
							</p>
							@if (error()) {
								<kody-alert tone="error" role="alert">{{ error() }}</kody-alert>
							}
							@if (resultMessage()) {
								<kody-alert tone="info" role="status">
									{{ resultMessage() }}
								</kody-alert>
							}
							@if (!loggedIn()) {
								<kody-button
									[href]="loginRedirectHref()"
									variant="primary"
									size="md"
								>
									Sign in to approve device
								</kody-button>
							} @else {
								<form method="post" action="/device">
									<kody-stack gap="md">
										<kody-field label="Device code">
											<kody-input
												type="text"
												name="user_code"
												placeholder="ABCD-1234"
												[value]="userCode()"
												(valueChange)="userCode.set($event)"
												[required]="true"
											/>
										</kody-field>
										<kody-inline gap="sm">
											<kody-button type="submit" variant="primary" size="md">
												Approve device
											</kody-button>
										</kody-inline>
									</kody-stack>
								</form>
							}
						} @else if (mode() === 'agent-claim') {
							<h1 id="device-claim-heading" class="auth-title">
								Connect an agent
							</h1>
							<p class="muted">
								Link this pending agent claim to your Kody workspace.
							</p>
							@if (error()) {
								<kody-alert tone="error" role="alert">{{ error() }}</kody-alert>
							}
							@if (resultMessage()) {
								<kody-alert tone="info" role="status">
									{{ resultMessage() }}
								</kody-alert>
							}
							@if (!loggedIn()) {
								<kody-button
									[href]="loginRedirectHref()"
									variant="primary"
									size="md"
								>
									Sign in to claim agent
								</kody-button>
							} @else {
								<form method="post" action="/agent/claim">
									<kody-stack gap="md">
										<input
											type="hidden"
											name="claim_attempt_token"
											[value]="attemptToken()"
										/>
										<kody-button type="submit" variant="primary" size="md">
											Approve agent connection
										</kody-button>
									</kody-stack>
								</form>
							}
						} @else if (mode() === 'guest-claim') {
							<h1 id="device-claim-heading" class="auth-title">
								Claim your guest account
							</h1>
							@if (error()) {
								<kody-alert tone="error" role="alert">{{ error() }}</kody-alert>
							} @else if (guestClaimed()) {
								<kody-alert tone="info" role="status">
									This guest session has already been claimed.
								</kody-alert>
								<kody-button href="/account" variant="primary" size="md">
									Open account
								</kody-button>
							} @else if (!loggedIn()) {
								<p class="muted">
									Sign in or create an account to transfer your guest workspace
									into a permanent Kody account.
								</p>
								<kody-inline gap="sm">
									<kody-button
										[href]="loginRedirectHref()"
										variant="primary"
										size="md"
									>
										Sign in to claim
									</kody-button>
									<kody-button
										[href]="signupRedirectHref()"
										variant="secondary"
										size="md"
									>
										Create account
									</kody-button>
								</kody-inline>
							} @else {
								<form method="post" [attr.action]="'/claim/' + claimCode()">
									<input type="hidden" name="action" value="merge_signed_in" />
									<kody-stack gap="md">
										<h2 class="section-title">
											Move it into {{ signedInUsername() || 'your account' }}
										</h2>
										<p class="muted">
											Packages, memories, jobs, and run history move into your
											account. Name clashes get a new name. The agent connection
											that created this guest keeps working and will act as
											{{ signedInUsername() || 'your account' }} with access to
											that account, including its packages, secrets, email and
											jobs.
										</p>
										<kody-button type="submit" variant="primary" size="md">
											Move everything into this account
										</kody-button>
									</kody-stack>
								</form>
							}
						} @else {
							<h1 id="device-claim-heading" class="auth-title">
								Sign in to Kody Desktop
							</h1>
							<p class="muted">
								Complete sign-in to hand off your session to the Kody Desktop
								application.
							</p>
							<form method="post" action="/desktop/session">
								<kody-stack gap="md">
									<kody-inline gap="sm">
										<kody-button type="submit" variant="primary" size="md">
											Continue to Kody Desktop
										</kody-button>
										<kody-button
											href="/login?redirectTo=%2Fdesktop%2Flogin"
											variant="secondary"
											size="md"
										>
											Switch account
										</kody-button>
									</kody-inline>
								</kody-stack>
							</form>
						}
					</kody-stack>
				</section>
			</kody-stack>
		</main>
	`,
})
export class DeviceClaimPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly pendingTasks = inject(PendingTasks)

	protected readonly mode = signal<DeviceClaimMode>('device')
	protected readonly loading = signal(true)
	protected readonly loggedIn = signal(false)
	protected readonly signedInUsername = signal<string | null>(null)
	protected readonly userCode = signal('')
	protected readonly attemptToken = signal('')
	protected readonly claimCode = signal('')
	protected readonly guestClaimed = signal(false)
	protected readonly error = signal<string | null>(null)
	protected readonly resultMessage = signal<string | null>(null)
	protected readonly heading = signal('Sign in on a device')
	protected readonly loginRedirectHref = signal('/login')
	protected readonly signupRedirectHref = signal('/signup')

	constructor() {
		const mode =
			(this.route.snapshot.data['deviceMode'] as DeviceClaimMode | undefined) ??
			'device'
		this.mode.set(mode)

		const searchParams = new URLSearchParams()
		for (const key of this.route.snapshot.queryParamMap.keys) {
			for (const value of this.route.snapshot.queryParamMap.getAll(key)) {
				searchParams.append(key, value)
			}
		}
		const routeSearch = searchParams.toString()
		const search =
			typeof window !== 'undefined' && window.location.search
				? window.location.search
				: routeSearch
					? `?${routeSearch}`
					: ''
		const currentPath =
			typeof window !== 'undefined'
				? `${window.location.pathname}${window.location.search}`
				: `/${mode}${search}`
		this.loginRedirectHref.set(
			`/login?redirectTo=${encodeURIComponent(currentPath)}`,
		)
		this.signupRedirectHref.set(
			`/signup?redirectTo=${encodeURIComponent(currentPath)}`,
		)

		if (mode === 'desktop-login') {
			this.heading.set('Sign in to Kody Desktop')
			this.head.applyHead({
				title: 'Sign in to Kody Desktop | Kody',
				robots: 'noindex, nofollow',
			})
			this.loading.set(false)
			return
		}

		if (mode === 'agent-claim') {
			this.heading.set('Connect an agent')
			this.head.applyRouteHeadKey('agentClaim', { pathname: '/agent/claim' })
			void this.pendingTasks.run(() => this.loadAgentClaim(search))
			return
		}

		if (mode === 'guest-claim') {
			const code = this.route.snapshot.paramMap.get('code') ?? ''
			this.claimCode.set(code)
			this.heading.set('Claim your guest account')
			this.head.applyHead({
				title: 'Claim your Kody account | Kody',
				robots: 'noindex, nofollow',
			})
			void this.pendingTasks.run(() => this.loadGuestClaim(code, search))
			return
		}

		this.head.applyRouteHeadKey('device', { pathname: '/device' })
		void this.pendingTasks.run(() => this.loadDevice(search))
	}

	private async loadDevice(search: string): Promise<void> {
		try {
			const data = await this.rpc.call<{ search: string }, DevicePageData>(
				'public/loadDevicePage',
				'GET',
				{ search },
			)
			this.loggedIn.set(data.loggedIn)
			this.userCode.set(data.userCode)
			this.error.set(data.error)
			this.resultMessage.set(data.result)
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Unable to load device sign-in.'))
		} finally {
			this.loading.set(false)
		}
	}

	private async loadAgentClaim(search: string): Promise<void> {
		try {
			const data = await this.rpc.call<{ search: string }, AgentClaimPageData>(
				'public/loadAgentClaimPage',
				'GET',
				{ search },
			)
			this.loggedIn.set(data.loggedIn)
			this.attemptToken.set(data.attemptToken)
			this.error.set(data.error)
			this.resultMessage.set(data.result)
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Unable to load agent claim.'))
		} finally {
			this.loading.set(false)
		}
	}

	private async loadGuestClaim(code: string, search: string): Promise<void> {
		if (!code) {
			this.error.set('Missing claim code.')
			this.loading.set(false)
			return
		}
		try {
			const data = await this.rpc.call<
				{ code: string; search: string },
				GuestClaimPageData
			>('public/loadGuestClaimPage', 'GET', { code, search })
			this.loggedIn.set(data.loggedIn)
			this.signedInUsername.set(data.signedInAccount?.username ?? null)
			this.guestClaimed.set(data.claimed)
		} catch (err) {
			this.error.set(
				extractErrorMessage(err, 'Claim link not found or expired.'),
			)
		} finally {
			this.loading.set(false)
		}
	}
}
