import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	PendingTasks,
	signal,
} from '@angular/core'
import { ActivatedRoute, type ParamMap } from '@angular/router'
import {
	oauthConsentState,
	type OAuthAuthorizeDecision,
	type OAuthConsentState,
} from '#client/routes/oauth-consent-state.ts'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodyMarkComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectRpcCaller,
	injectUiActor,
} from '#angular/core/index.ts'
import {
	extractErrorMessage,
	navigateWithFreshDocument,
	type OAuthAuthorizePayload,
	type OAuthDecisionResult,
	type PackageAppConsentData,
} from './auth-rpc.ts'

export type OAuthRouteMode =
	| 'authorize'
	| 'callback'
	| 'package-app-authorize'
	| 'package-app-device'
	| 'package-app-run-as-me'

function searchFromQueryParamMap(map: ParamMap): string {
	const params = new URLSearchParams()
	for (const key of map.keys) {
		for (const value of map.getAll(key)) {
			params.append(key, value)
		}
	}
	const qs = params.toString()
	return qs ? `?${qs}` : ''
}

/**
 * OAuth authorization, callback, and package-app consent pages.
 * Uses a one-time foreground loader (strictly NEVER stored in reusable Query cache).
 */
@Component({
	selector: 'kody-oauth-authorize-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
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
			max-width: 30rem;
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
		.muted {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
		.scope-list {
			margin: 0;
			padding-left: 1.25rem;
			display: grid;
			gap: var(--space-xs, 0.25rem);
		}
	`,
	template: `
		<div class="auth-shell">
			<kody-stack gap="lg">
				<kody-site-link href="/">
					<kody-mark [size]="32" title="Kody" />
				</kody-site-link>

				<section class="auth-card" aria-labelledby="oauth-heading">
					<kody-stack gap="md">
						@if (mode() === 'callback') {
							<h1 id="oauth-heading" class="auth-title">OAuth callback</h1>
							@if (callbackError()) {
								<kody-alert tone="error" role="alert">
									{{ callbackError() }}
								</kody-alert>
							} @else {
								<kody-alert tone="info" role="status">
									Authorization response received. You can return to your
									workspace.
								</kody-alert>
							}
							<kody-button href="/account" variant="primary" size="md">
								Return to account
							</kody-button>
						} @else if (loading()) {
							<h1 id="oauth-heading" class="auth-title">Authorize access</h1>
							<kody-loading-indicator
								label="Loading authorization request..."
							/>
						} @else if (clientFailure(); as failure) {
							<section
								data-testid="oauth-authorize-client-failure"
								[attr.data-failure-kind]="failure.kind"
							>
								<kody-stack gap="md">
									<h1 id="oauth-heading" class="auth-title">
										{{
											failure.kind === 'missing_registration'
												? 'This connection is not registered'
												: "Kody couldn't load this app's details"
										}}
									</h1>
									<p role="alert" class="muted">
										{{
											failure.kind === 'missing_registration'
												? 'Kody has no registration for the app that sent you here. The app is reusing a saved sign-in that Kody no longer has, so trying again from this page will not help.'
												: loadError() || 'Unable to load OAuth client details.'
										}}
									</p>
								</kody-stack>
							</section>
							<kody-button href="/" variant="secondary" size="md">
								Go home
							</kody-button>
						} @else if (loadError()) {
							<h1 id="oauth-heading" class="auth-title">
								Authorization unavailable
							</h1>
							<kody-alert tone="error" role="alert">
								{{ loadError() }}
							</kody-alert>
							<kody-button href="/" variant="secondary" size="md">
								Go home
							</kody-button>
						} @else if (mode() === 'package-app-authorize') {
							<h1 id="oauth-heading" class="auth-title">Allow package app</h1>
							<p class="muted">
								{{ packageConsent()?.packageName ?? 'This package app' }}
								requests access to run on your behalf.
							</p>
							@if (view().status === 'error') {
								<kody-alert tone="error" role="alert">{{
									consentError()
								}}</kody-alert>
							}
							<kody-inline gap="sm">
								<kody-button
									type="button"
									variant="primary"
									size="md"
									[pending]="busy()"
									pendingLabel="Approving..."
									[disabled]="busy()"
									(clicked)="decidePackageApp('approve')"
								>
									Allow
								</kody-button>
								<kody-button
									type="button"
									variant="secondary"
									size="md"
									[disabled]="busy()"
									(clicked)="decidePackageApp('deny')"
								>
									Deny
								</kody-button>
							</kody-inline>
						} @else if (
							mode() === 'package-app-device' ||
							mode() === 'package-app-run-as-me'
						) {
							<h1 id="oauth-heading" class="auth-title">
								Sign in with another device
							</h1>
							<p class="muted">
								Complete device authorization to continue running this package
								app with your Kody session.
							</p>
							<kody-button href="/device" variant="primary" size="md">
								Continue device sign-in
							</kody-button>
						} @else {
							<kody-stack gap="xs">
								<kody-inline justify="between" gap="sm">
									<h1 id="oauth-heading" class="auth-title">
										Authorize {{ clientLabel() }}
									</h1>
									@if (payload()?.session?.username; as user) {
										<kody-badge tone="neutral">{{ '@' + user }}</kody-badge>
									}
								</kody-inline>
								<p class="muted">
									{{ clientLabel() }} is requesting access to your Kody account.
								</p>
							</kody-stack>

							@if (view().status === 'error') {
								<kody-alert tone="error" role="alert">
									{{ consentError() }}
								</kody-alert>
							}

							@if (guestConnection(); as guest) {
								<kody-alert tone="info" role="status">
									Temporary guest session created. Claim it to save your work:
								</kody-alert>
								<kody-copy-text-button
									[value]="guest.claimUrl"
									label="Copy claim link"
								/>
								<kody-button
									[href]="guest.redirectTo"
									[reloadDocument]="true"
									variant="primary"
									size="md"
								>
									Continue to client
								</kody-button>
							} @else {
								@if (scopes().length > 0) {
									<ul class="scope-list">
										@for (scope of scopes(); track scope) {
											<li>{{ scope }}</li>
										}
									</ul>
								}

								@if (!payload()?.session) {
									<form (submit)="approveWithInlineSignIn($event)" novalidate>
										<kody-stack gap="md">
											<kody-field label="Email or username">
												<kody-input
													type="text"
													name="email"
													autocomplete="username"
													[value]="email()"
													(valueChange)="email.set($event)"
													[required]="true"
													[disabled]="busy()"
												/>
											</kody-field>
											<kody-field label="Password">
												<kody-input
													type="password"
													name="password"
													autocomplete="current-password"
													[value]="password()"
													(valueChange)="password.set($event)"
													[required]="true"
													[disabled]="busy()"
												/>
											</kody-field>
											<kody-inline gap="sm">
												<kody-button
													type="submit"
													variant="primary"
													size="md"
													[pending]="busy()"
													pendingLabel="Authorizing..."
													[disabled]="busy()"
												>
													Sign in &amp; authorize
												</kody-button>
												@if (payload()?.data?.allowGuest) {
													<kody-button
														type="button"
														variant="secondary"
														size="md"
														[disabled]="busy()"
														(clicked)="decide('guest')"
													>
														Continue as guest
													</kody-button>
												}
												<kody-button
													type="button"
													variant="ghost"
													size="md"
													[disabled]="busy()"
													(clicked)="decide('deny')"
												>
													Deny
												</kody-button>
											</kody-inline>
										</kody-stack>
									</form>
								} @else {
									<kody-inline gap="sm">
										<kody-button
											type="button"
											variant="primary"
											size="md"
											[pending]="busy()"
											pendingLabel="Authorizing..."
											[disabled]="busy()"
											(clicked)="decide('approve')"
										>
											Approve
										</kody-button>
										<kody-button
											type="button"
											variant="secondary"
											size="md"
											[disabled]="busy()"
											(clicked)="decide('deny')"
										>
											Deny
										</kody-button>
									</kody-inline>
								}
							}
						}
					</kody-stack>
				</section>
			</kody-stack>
		</div>
	`,
})
export class OAuthAuthorizePageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly pendingTasks = inject(PendingTasks)

	private readonly machine = injectUiActor<
		OAuthConsentState,
		typeof oauthConsentState
	>(oauthConsentState)

	protected readonly view = this.machine.view
	protected readonly mode = signal<OAuthRouteMode>('authorize')
	protected readonly loading = signal(true)
	protected readonly loadError = signal<string | null>(null)
	protected readonly payload = signal<OAuthAuthorizePayload | null>(null)
	protected readonly packageConsent = signal<PackageAppConsentData | null>(null)
	protected readonly email = signal('')
	protected readonly password = signal('')
	protected readonly callbackError = signal<string | null>(null)

	protected readonly clientFailure = computed(
		() => this.payload()?.data?.clientFailure ?? null,
	)

	protected readonly busy = computed(() => {
		const s = this.view().status
		return s === 'deciding' || s === 'signing_in' || s === 'redirecting'
	})
	protected readonly consentError = computed(() => {
		const v = this.view()
		return v.status === 'error' ? v.message : ''
	})
	protected readonly guestConnection = computed(() => {
		const v = this.view()
		return v.status === 'guest' ? v.connection : null
	})
	protected readonly clientLabel = computed(
		() =>
			this.payload()?.data?.clientName ??
			this.payload()?.data?.clientId ??
			'Application',
	)
	protected readonly scopes = computed(() => {
		const d = this.payload()?.data
		if (d?.scopes?.length) return d.scopes
		if (d?.scope) return d.scope.split(/\s+/).filter(Boolean)
		return []
	})

	private search = ''
	private requestSeq = 0

	constructor() {
		const mode =
			(this.route.snapshot.data['oauthMode'] as OAuthRouteMode | undefined) ??
			'authorize'
		this.mode.set(mode)

		this.search =
			typeof window !== 'undefined' && window.location.search
				? window.location.search
				: searchFromQueryParamMap(this.route.snapshot.queryParamMap)

		if (mode === 'callback') {
			this.head.applyRouteHeadKey('oauthCallback', {
				pathname: '/oauth/callback',
			})
			const err =
				this.route.snapshot.queryParamMap.get('error_description') ??
				this.route.snapshot.queryParamMap.get('error')
			this.callbackError.set(err)
			this.loading.set(false)
			return
		}

		if (mode === 'package-app-authorize') {
			this.head.applyRouteHeadKey('packageAppOauthAuthorize', {
				pathname: '/oauth/package-app/authorize',
			})
			void this.pendingTasks.run(() => this.loadPackageAppConsent())
			return
		}

		if (mode === 'package-app-device' || mode === 'package-app-run-as-me') {
			this.head.applyRouteHeadKey('packageAppDeviceSignIn', {
				pathname: '/oauth/package-app/device',
			})
			this.loading.set(false)
			return
		}

		this.head.applyRouteHeadKey('oauthAuthorize', {
			pathname: '/oauth/authorize',
		})
		void this.pendingTasks.run(() => this.loadAuthorizeRequest())
	}

	private async loadAuthorizeRequest(): Promise<void> {
		try {
			const res = await this.rpc.call<string, OAuthAuthorizePayload>(
				'oauth/loadOAuthPage',
				'GET',
				this.search,
			)
			this.payload.set(res)
			if (res.data?.error) {
				this.loadError.set(res.data.error)
			}
		} catch (error) {
			this.loadError.set(
				extractErrorMessage(error, 'Failed to load authorization request.'),
			)
		} finally {
			this.loading.set(false)
		}
	}

	private async loadPackageAppConsent(): Promise<void> {
		try {
			const res = await this.rpc.call<string, PackageAppConsentData>(
				'oauth/loadPackageAppOauthConsent',
				'GET',
				this.search,
			)
			this.packageConsent.set(res)
		} catch (error) {
			this.loadError.set(
				extractErrorMessage(error, 'Failed to load package app authorization.'),
			)
		} finally {
			this.loading.set(false)
		}
	}

	protected async approveWithInlineSignIn(event: Event): Promise<void> {
		event.preventDefault()
		await this.decide('approve', {
			email: this.email().trim(),
			password: this.password(),
		})
	}

	protected async decide(
		decision: OAuthAuthorizeDecision,
		extraFields: Record<string, string> = {},
	): Promise<void> {
		const requestId = ++this.requestSeq
		if (
			!this.machine.sendEvent({
				type: 'DECIDE',
				requestId,
				data: { decision, request: {} },
			})
		) {
			return
		}
		try {
			const fields: Record<string, string> = {
				...this.payload()?.data?.hiddenFields,
				...extraFields,
				decision,
			}
			const res = await this.rpc.call<
				{ search: string; fields: Record<string, string> },
				OAuthDecisionResult
			>('oauth/submitOAuthDecision', 'POST', {
				search: this.search,
				fields,
			})
			if (!res.successful || res.error) {
				this.machine.sendEvent({
					type: 'RESPONSE_ERROR',
					requestId,
					data: {
						message: res.error ?? 'Authorization request failed.',
						clientFailure: null,
					},
				})
				return
			}
			if (res.guest) {
				this.machine.sendEvent({
					type: 'GUEST_CREATED',
					requestId,
					data: { connection: res.guest },
				})
				return
			}
			if (res.redirectTo) {
				this.machine.sendEvent({
					type: 'REDIRECT',
					requestId,
					data: { decision },
				})
				navigateWithFreshDocument(res.redirectTo)
				return
			}
			this.machine.sendEvent({ type: 'RESET', data: {} })
		} catch (error) {
			this.machine.sendEvent({
				type: 'RESPONSE_ERROR',
				requestId,
				data: {
					message: extractErrorMessage(error, 'Authorization request failed.'),
					clientFailure: null,
				},
			})
		}
	}

	protected async decidePackageApp(
		decision: 'approve' | 'deny',
	): Promise<void> {
		const requestId = ++this.requestSeq
		if (
			!this.machine.sendEvent({
				type: 'DECIDE',
				requestId,
				data: { decision, request: {} },
			})
		) {
			return
		}
		try {
			await this.rpc.call<
				{ fields: Record<string, string>; decision: 'approve' | 'deny' },
				unknown
			>('oauth/decidePackageAppOauthConsent', 'POST', {
				fields: this.packageConsent()?.hiddenFields ?? {},
				decision,
			})
		} catch (error) {
			if (
				typeof error === 'object' &&
				error !== null &&
				'href' in error &&
				typeof (error as { href?: unknown }).href === 'string'
			) {
				navigateWithFreshDocument((error as { href: string }).href)
				return
			}
			this.machine.sendEvent({
				type: 'RESPONSE_ERROR',
				requestId,
				data: {
					message: extractErrorMessage(
						error,
						'Package app authorization failed.',
					),
					clientFailure: null,
				},
			})
		}
	}
}
