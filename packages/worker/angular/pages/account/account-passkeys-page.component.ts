import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import {
	startRegistration,
	type PublicKeyCredentialCreationOptionsJSON,
} from '@simplewebauthn/browser'
import { QueryClient } from '@tanstack/angular-query'
import {
	passkeyCeremonyState,
	type PasskeyCeremonyState,
} from '#client/routes/passkey-ceremony-state.ts'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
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
	injectUiActor,
	readDocumentActorKey,
} from '#angular/core/index.ts'
import {
	extractErrorMessage,
	type AuthOperationResponse,
} from '../auth/auth-rpc.ts'
import {
	AccountNavComponent,
	type PasskeyItem,
	type PasskeysSecurityResponse,
} from './account-rpc.ts'

@Component({
	selector: 'kody-account-passkeys-page',
	imports: [
		AccountNavComponent,
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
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
		.passkey-row {
			padding: var(--space-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.5rem);
			background: var(--color-canvas);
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
	`,
	template: `
		<div class="account-shell">
			<kody-stack gap="lg">
				<h1 class="page-title">Passkeys</h1>
				<kody-account-nav activePath="/account/passkeys" />

				@if (passkeysQuery.isPending()) {
					<kody-loading-indicator label="Loading passkeys..." />
				} @else if (passkeysQuery.isError()) {
					<kody-alert tone="error" role="alert">
						{{ extractErr(passkeysQuery.error()) }}
					</kody-alert>
				} @else {
					@if (notice()) {
						<kody-alert tone="info" role="status">{{ notice() }}</kody-alert>
					}
					@if (error()) {
						<kody-alert tone="error" role="alert">{{ error() }}</kody-alert>
					}

					<section class="account-card">
						<kody-section
							title="Register a new passkey"
							description="Use Touch ID, Face ID, Windows Hello, or a hardware security key."
						>
							<form (submit)="registerPasskey($event)" novalidate>
								<kody-stack gap="md">
									<kody-field label="Passkey label (optional)">
										<kody-input
											type="text"
											name="passkeyName"
											placeholder="MacBook Pro Touch ID"
											[value]="newPasskeyName()"
											(valueChange)="newPasskeyName.set($event)"
											[disabled]="registering()"
										/>
									</kody-field>
									<kody-inline gap="sm">
										<kody-button
											type="submit"
											variant="primary"
											size="sm"
											[pending]="registering()"
											pendingLabel="Waiting for authenticator..."
											[disabled]="registering()"
										>
											Add passkey
										</kody-button>
									</kody-inline>
								</kody-stack>
							</form>
						</kody-section>
					</section>

					<section class="account-card">
						<kody-section title="Registered passkeys">
							@if (passkeys().length === 0) {
								<p class="muted">No passkeys registered yet.</p>
							} @else {
								<kody-stack gap="sm">
									@for (pk of passkeys(); track pk.id) {
										<div class="passkey-row">
											<kody-stack gap="sm">
												<kody-inline justify="between" gap="sm">
													<kody-inline gap="xs">
														<strong>{{ pk.name || 'Unnamed passkey' }}</strong>
														@if (pk.backedUp) {
															<kody-badge tone="accent">Synced</kody-badge>
														}
													</kody-inline>
													<kody-inline gap="xs">
														<kody-button
															type="button"
															variant="secondary"
															size="xs"
															[disabled]="mutatingId() === pk.id"
															(clicked)="startRename(pk)"
														>
															Rename
														</kody-button>
														<kody-button
															type="button"
															variant="danger"
															size="xs"
															[disabled]="mutatingId() === pk.id"
															(clicked)="removePasskey(pk.id)"
														>
															Remove
														</kody-button>
													</kody-inline>
												</kody-inline>

												@if (editingId() === pk.id) {
													<form
														(submit)="submitRename($event, pk.id)"
														novalidate
													>
														<kody-inline gap="sm">
															<kody-input
																type="text"
																name="renamePasskey"
																size="sm"
																[value]="renameDraft()"
																(valueChange)="renameDraft.set($event)"
															/>
															<kody-button
																type="submit"
																variant="primary"
																size="xs"
																[disabled]="mutatingId() === pk.id"
															>
																Save
															</kody-button>
															<kody-button
																type="button"
																variant="ghost"
																size="xs"
																(clicked)="editingId.set(null)"
															>
																Cancel
															</kody-button>
														</kody-inline>
													</form>
												}
											</kody-stack>
										</div>
									}
								</kody-stack>
							}
						</kody-section>
					</section>
				}
			</kody-stack>
		</div>
	`,
})
export class AccountPasskeysPageComponent {
	private readonly head = inject(DocumentHeadService)
	private readonly queryClient = inject(QueryClient)
	private readonly rpc = injectRpcCaller()

	private readonly ceremony = injectUiActor<
		PasskeyCeremonyState,
		typeof passkeyCeremonyState
	>(passkeyCeremonyState)

	protected readonly newPasskeyName = signal('')
	protected readonly editingId = signal<string | null>(null)
	protected readonly renameDraft = signal('')
	protected readonly mutatingId = signal<string | null>(null)
	protected readonly notice = signal<string | null>(null)
	protected readonly error = signal<string | null>(null)

	protected readonly registering = computed(
		() => this.ceremony.view().status !== 'idle',
	)

	private readonly actorKey = this.safeActorKey()
	private readonly loadPasskeysFn = this.rpc.bind<
		'passkeys',
		PasskeysSecurityResponse
	>({
		id: 'account/loadAccountSecurity',
		method: 'GET',
	})
	private readonly pageQuery = createPageQuery(
		'loadAccountPasskeys',
		this.loadPasskeysFn,
		{ freshAuthorization: true },
	)

	protected readonly passkeysQuery = injectPageQuery(() =>
		this.pageQuery(this.actorKey, 'passkeys'),
	)
	protected readonly passkeys = computed(
		() => this.passkeysQuery.data()?.payload?.passkeys ?? [],
	)

	private requestSeq = 0

	constructor() {
		this.head.applyRouteHeadKey('accountPasskeys', {
			pathname: '/account/passkeys',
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
		return extractErrorMessage(err, 'Unable to load passkeys.')
	}

	private async refresh(): Promise<void> {
		await this.queryClient.invalidateQueries({
			queryKey: ['page', this.actorKey, 'loadAccountPasskeys'],
		})
	}

	protected async registerPasskey(event: Event): Promise<void> {
		event.preventDefault()
		const requestId = ++this.requestSeq
		const controller = new AbortController()
		if (
			!this.ceremony.sendEvent({
				type: 'SUBMIT',
				requestId,
				data: { controller },
			})
		) {
			return
		}
		this.notice.set(null)
		this.error.set(null)
		try {
			const optionsRes = await this.rpc.call<
				Record<string, unknown>,
				AuthOperationResponse
			>(
				'auth/webauthnRegistrationOptions',
				'POST',
				{},
				{ signal: controller.signal },
			)
			if (!optionsRes.options) {
				this.error.set(
					optionsRes.error ?? 'Could not start passkey registration.',
				)
				return
			}
			this.ceremony.sendEvent({
				type: 'OPTIONS_OK',
				requestId,
				data: { controller },
			})
			const attestation = await startRegistration({
				optionsJSON:
					optionsRes.options as PublicKeyCredentialCreationOptionsJSON,
			})
			const verifyRes = await this.rpc.call<
				Record<string, unknown>,
				AuthOperationResponse
			>('auth/webauthnRegistrationVerify', 'POST', {
				response: attestation,
				...(this.newPasskeyName().trim()
					? { name: this.newPasskeyName().trim() }
					: {}),
			})
			if (verifyRes.error) {
				this.error.set(verifyRes.error)
				return
			}
			this.newPasskeyName.set('')
			this.notice.set('Passkey registered.')
			await this.refresh()
		} catch (err) {
			this.error.set(
				extractErrorMessage(
					err,
					'Passkey registration was cancelled or failed.',
				),
			)
		} finally {
			this.ceremony.sendEvent({ type: 'SETTLED', requestId, data: {} })
		}
	}

	protected startRename(item: PasskeyItem): void {
		this.editingId.set(item.id)
		this.renameDraft.set(item.name ?? '')
	}

	protected async submitRename(event: Event, passkeyId: string): Promise<void> {
		event.preventDefault()
		this.mutatingId.set(passkeyId)
		this.error.set(null)
		this.notice.set(null)
		try {
			await this.rpc.call('account/renamePasskey', 'POST', {
				passkeyId,
				name: this.renameDraft().trim(),
			})
			this.editingId.set(null)
			this.notice.set('Passkey renamed.')
			await this.refresh()
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not rename passkey.'))
		} finally {
			this.mutatingId.set(null)
		}
	}

	protected async removePasskey(passkeyId: string): Promise<void> {
		this.mutatingId.set(passkeyId)
		this.error.set(null)
		this.notice.set(null)
		try {
			await this.rpc.call('account/deletePasskey', 'POST', { passkeyId })
			this.notice.set('Passkey removed.')
			await this.refresh()
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not remove passkey.'))
		} finally {
			this.mutatingId.set(null)
		}
	}
}
