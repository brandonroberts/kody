import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import { injectMutation, QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodySelectComponent,
	KodyStackComponent,
	KodySwitchComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
	navigatePresentationParams,
} from '#angular/core/index.ts'
import {
	credentialsPageQuery,
	type CredentialSummary,
} from './operations-rpc.ts'

@Component({
	selector: 'kody-credentials-page',
	standalone: true,
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySelectComponent,
		KodyStackComponent,
		KodySwitchComponent,
		KodyToolbarComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.ops-page {
			display: grid;
			gap: var(--space-lg, 1.5rem);
		}
		.ops-grid {
			display: grid;
			gap: var(--space-md, 1rem);
			grid-template-columns: minmax(0, 1fr);
		}
		@media (min-width: 60rem) {
			.ops-grid {
				grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
				align-items: start;
			}
		}
		.ops-card {
			padding: var(--space-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
		}
		.ops-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--space-xs, 0.5rem);
		}
		.ops-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-sm, 0.75rem);
			padding: var(--space-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
			background: var(--color-surface);
			width: 100%;
			text-align: left;
			cursor: pointer;
			color: inherit;
		}
		.ops-row[data-selected='true'] {
			border-color: var(--color-primary);
		}
		.ops-meta {
			font-size: 0.875rem;
			color: var(--color-text-muted);
		}
		.ops-secret-box {
			font-family: var(--font-mono, monospace);
			padding: var(--space-sm, 0.75rem);
			border-radius: var(--radius-sm, 0.5rem);
			border: 1px solid var(--color-border);
			background: var(--color-canvas);
			word-break: break-all;
		}
	`,
	template: `
		<div class="ops-page" data-testid="credentials-page">
			<kody-section
				title="Credentials"
				description="Manage API keys, secrets, and signing credentials with host and package restrictions."
			>
				<kody-toolbar [count]="filteredCredentials().length + ' credentials'">
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Filter credentials…"
							ariaLabel="Filter credentials"
							[value]="searchFilter()"
							(valueChange)="updateFilter('q', $event)"
						/>
					</div>
					<div kodyToolbarControls>
						<kody-inline gap="sm">
							<kody-select
								ariaLabel="Filter by scope"
								[value]="scopeFilter()"
								(valueChange)="updateFilter('scope', $event)"
							>
								<option value="">All scopes</option>
								<option value="org">Organization</option>
								<option value="personal">Personal</option>
							</kody-select>
							<kody-select
								ariaLabel="Filter by kind"
								[value]="kindFilter()"
								(valueChange)="updateFilter('kind', $event)"
							>
								<option value="">All kinds</option>
								<option value="secret">Secret</option>
								<option value="oauth">OAuth</option>
								<option value="signing">Signing</option>
							</kody-select>
						</kody-inline>
					</div>
				</kody-toolbar>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading credentials" />
				} @else if (query.isError()) {
					<kody-alert tone="error">
						Unable to load credentials:
						{{ query.error()?.message ?? 'Unknown error' }}
					</kody-alert>
				} @else {
					<div class="ops-grid">
						<div class="ops-card">
							@if (filteredCredentials().length === 0) {
								<p class="ops-meta">No credentials match the current filter.</p>
							} @else {
								<ul class="ops-list">
									@for (cred of filteredCredentials(); track cred.id) {
										<li>
											<button
												type="button"
												class="ops-row"
												[attr.data-selected]="selectedId() === cred.id"
												(click)="selectCredential(cred)"
											>
												<div>
													<strong>{{ cred.name }}</strong>
													@if (cred.description) {
														<div class="ops-meta">{{ cred.description }}</div>
													}
												</div>
												<kody-inline gap="xs">
													@if (cred.kind) {
														<kody-badge tone="neutral">{{
															cred.kind
														}}</kody-badge>
													}
													@if (cred.locked) {
														<kody-badge tone="warning">Locked</kody-badge>
													}
												</kody-inline>
											</button>
										</li>
									}
								</ul>
							}
						</div>

						@if (selectedCredential(); as current) {
							<div class="ops-card" data-testid="credential-detail">
								<kody-stack gap="md">
									<kody-inline justify="between">
										<h3>{{ current.name }}</h3>
										@if (current.scope) {
											<kody-badge tone="accent">{{ current.scope }}</kody-badge>
										}
									</kody-inline>

									<kody-field label="Credential name">
										<kody-input
											[value]="renameDraft()"
											(valueChange)="renameDraft.set($event)"
										/>
									</kody-field>
									<kody-button
										variant="secondary"
										size="sm"
										[pending]="renameMutation.isPending()"
										pendingLabel="Saving…"
										(clicked)="submitRename(current.id)"
									>
										Save name
									</kody-button>

									<kody-field
										label="Allowed hosts"
										description="Comma-separated hostnames allowed to receive this credential."
									>
										<kody-input
											[value]="hostsDraft()"
											(valueChange)="hostsDraft.set($event)"
										/>
									</kody-field>
									<kody-button
										variant="secondary"
										size="sm"
										[pending]="hostsMutation.isPending()"
										pendingLabel="Saving…"
										(clicked)="submitHosts(current.id)"
									>
										Save hosts
									</kody-button>

									<kody-inline justify="between">
										<span>Raw RSA signing</span>
										<kody-switch
											ariaLabel="Enable raw RSA signing"
											[checked]="!!current.rawSigningEnabled"
											[disabled]="rawSigningMutation.isPending()"
											(checkedChange)="toggleRawSigning(current.id, $event)"
										/>
									</kody-inline>

									<kody-stack gap="xs">
										<kody-inline justify="between">
											<strong>One-time secret value</strong>
											<kody-button
												variant="ghost"
												size="sm"
												[pending]="revealing()"
												pendingLabel="Revealing…"
												(clicked)="revealSecretOnce(current.id)"
											>
												{{
													revealedValue() !== null
														? 'Hide value'
														: 'Reveal once'
												}}
											</kody-button>
										</kody-inline>
										@if (revealError(); as err) {
											<kody-alert tone="error">{{ err }}</kody-alert>
										}
										@if (revealedValue(); as secretVal) {
											<div
												class="ops-secret-box"
												data-testid="revealed-secret-value"
											>
												{{ secretVal }}
											</div>
											<kody-copy-text-button
												[value]="secretVal"
												idleLabel="Copy value"
												copiedLabel="Copied"
												variant="secondary"
												size="sm"
											/>
										}
									</kody-stack>
								</kody-stack>
							</div>
						}
					</div>
				}
			</kody-section>
		</div>
	`,
})
export class CredentialsPageComponent {
	private readonly router = inject(Router)
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly destroyRef = inject(DestroyRef)

	private readonly queryParams = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})
	private readonly routeParams = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	readonly orgSlug = computed(
		() => this.scope().orgSlug ?? this.routeParams().get('orgSlug') ?? '',
	)
	readonly searchFilter = computed(() => this.queryParams().get('q') ?? '')
	readonly scopeFilter = computed(() => this.queryParams().get('scope') ?? '')
	readonly kindFilter = computed(() => this.queryParams().get('kind') ?? '')

	readonly selectedId = signal<string | null>(
		this.route.snapshot.paramMap.get('credentialId'),
	)
	readonly renameDraft = signal('')
	readonly hostsDraft = signal('')

	// Security invariant: one-time revealed secret values stay strictly in local
	// component state — NEVER persisted into TanStack Query cache or TransferState.
	readonly revealedValue = signal<string | null>(null)
	readonly revealing = signal(false)
	readonly revealError = signal<string | null>(null)

	readonly query = injectPageQuery(() =>
		credentialsPageQuery(this.scope().actorKey, {
			orgSlug: this.orgSlug(),
			credentialId: this.routeParams().get('credentialId') ?? undefined,
		}),
	)

	readonly allCredentials = computed<ReadonlyArray<CredentialSummary>>(() => {
		const raw = this.query.data()?.payload?.credentials
		return Array.isArray(raw) ? raw : []
	})

	readonly filteredCredentials = computed(() => {
		const q = this.searchFilter().trim().toLowerCase()
		const scope = this.scopeFilter()
		const kind = this.kindFilter()
		return this.allCredentials().filter((item) => {
			if (scope && item.scope !== scope) return false
			if (kind && item.kind !== kind) return false
			if (
				q &&
				!item.name.toLowerCase().includes(q) &&
				!(item.description ?? '').toLowerCase().includes(q)
			) {
				return false
			}
			return true
		})
	})

	readonly selectedCredential = computed(() => {
		const id = this.selectedId()
		if (!id) return this.filteredCredentials()[0] ?? null
		return this.allCredentials().find((c) => c.id === id) ?? null
	})

	readonly renameMutation = injectMutation(() => ({
		mutationFn: (input: { credentialId: string; name: string }) =>
			this.rpc.call('credentials/renameCredential', 'POST', {
				orgSlug: this.orgSlug(),
				...input,
			}),
		onSuccess: () => {
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadCredentialsPage'],
			})
		},
	}))

	readonly hostsMutation = injectMutation(() => ({
		mutationFn: (input: { credentialId: string; hosts: Array<string> }) =>
			this.rpc.call('credentials/saveCredentialHosts', 'POST', {
				orgSlug: this.orgSlug(),
				...input,
			}),
		onSuccess: () => {
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadCredentialsPage'],
			})
		},
	}))

	readonly rawSigningMutation = injectMutation(() => ({
		mutationFn: (input: { credentialId: string; enabled: boolean }) =>
			this.rpc.call('credentials/saveCredentialRawSigning', 'POST', {
				orgSlug: this.orgSlug(),
				...input,
			}),
		onSuccess: () => {
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadCredentialsPage'],
			})
		},
	}))

	constructor() {
		this.destroyRef.onDestroy(() => {
			this.revealedValue.set(null)
		})
		effect(() => {
			const headData = this.query.data()?.head
			if (headData) this.head.applyHead(headData)
		})
		effect(() => {
			const current = this.selectedCredential()
			if (current) {
				this.renameDraft.set(current.name)
				this.hostsDraft.set((current.allowedHosts ?? []).join(', '))
			}
			this.revealedValue.set(null)
			this.revealError.set(null)
		})
	}

	updateFilter(key: string, value: string): void {
		void navigatePresentationParams(this.router, this.route, {
			[key]: value || null,
		})
	}

	selectCredential(cred: CredentialSummary): void {
		this.selectedId.set(cred.id)
		this.revealedValue.set(null)
		this.revealError.set(null)
	}

	submitRename(credentialId: string): void {
		const name = this.renameDraft().trim()
		if (!name) return
		this.renameMutation.mutate({ credentialId, name })
	}

	submitHosts(credentialId: string): void {
		const hosts = this.hostsDraft()
			.split(',')
			.map((h) => h.trim())
			.filter(Boolean)
		this.hostsMutation.mutate({ credentialId, hosts })
	}

	toggleRawSigning(credentialId: string, enabled: boolean): void {
		this.rawSigningMutation.mutate({ credentialId, enabled })
	}

	async revealSecretOnce(secretId: string): Promise<void> {
		if (this.revealedValue() !== null) {
			this.revealedValue.set(null)
			return
		}
		this.revealing.set(true)
		this.revealError.set(null)
		try {
			const result = await this.rpc.call<
				{ orgSlug: string; secretId: string },
				{ value?: string } | string
			>('account/revealAccountSecret', 'POST', {
				orgSlug: this.orgSlug(),
				secretId,
			})
			const value = typeof result === 'string' ? result : (result?.value ?? '')
			this.revealedValue.set(value)
		} catch (error) {
			this.revealError.set(
				error instanceof Error ? error.message : 'Unable to reveal secret.',
			)
		} finally {
			this.revealing.set(false)
		}
	}
}
