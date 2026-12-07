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
	KodyStackComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
	navigatePresentationParams,
} from '#angular/core/index.ts'
import { secretsPageQuery, type SecretSummary } from './operations-rpc.ts'

@Component({
	selector: 'kody-secrets-page',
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
		KodyStackComponent,
		KodyToolbarComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.ops-page {
			display: grid;
			gap: var(--space-lg, 1.5rem);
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
		<div class="ops-page" data-testid="secrets-page">
			<kody-section
				title="Secrets"
				description="Encrypted secrets scoped to your organization. One-time reveals are never stored in browser caches."
			>
				<kody-toolbar [count]="filteredSecrets().length + ' secrets'">
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Search secrets…"
							ariaLabel="Search secrets"
							[value]="searchQuery()"
							(valueChange)="updateSearch($event)"
						/>
					</div>
				</kody-toolbar>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading secrets" />
				} @else if (query.isError()) {
					<kody-alert tone="error">
						{{ query.error()?.message ?? 'Unable to load secrets.' }}
					</kody-alert>
				} @else {
					<div class="ops-card">
						@if (filteredSecrets().length === 0) {
							<p>No secrets found.</p>
						} @else {
							<ul class="ops-list">
								@for (secret of filteredSecrets(); track secret.id) {
									<li class="ops-row">
										<kody-stack gap="xs">
											<strong>{{ secret.name }}</strong>
											@if (secret.description) {
												<span>{{ secret.description }}</span>
											}
										</kody-stack>
										<kody-inline gap="sm">
											@if (secret.scope) {
												<kody-badge tone="neutral">{{
													secret.scope
												}}</kody-badge>
											}
											<kody-button
												variant="secondary"
												size="sm"
												[pending]="revealingId() === secret.id"
												pendingLabel="Revealing…"
												(clicked)="revealOnce(secret.id)"
											>
												{{
													revealedSecretId() === secret.id ? 'Hide' : 'Reveal'
												}}
											</kody-button>
											<kody-button
												variant="danger"
												size="sm"
												[pending]="deleteMutation.isPending()"
												pendingLabel="Deleting…"
												(clicked)="deleteSecret(secret)"
											>
												Delete
											</kody-button>
										</kody-inline>
									</li>
								}
							</ul>
						}
					</div>

					@if (revealedValue(); as value) {
						<div class="ops-card" data-testid="secret-reveal-panel">
							<kody-stack gap="sm">
								<kody-field label="Revealed value (memory-only)">
									<div class="ops-secret-box">{{ value }}</div>
								</kody-field>
								<kody-inline gap="sm">
									<kody-copy-text-button
										[value]="value"
										idleLabel="Copy secret"
										copiedLabel="Copied"
										variant="secondary"
										size="sm"
									/>
									<kody-button
										variant="ghost"
										size="sm"
										(clicked)="clearReveal()"
									>
										Dismiss
									</kody-button>
								</kody-inline>
							</kody-stack>
						</div>
					}
				}
			</kody-section>
		</div>
	`,
})
export class SecretsPageComponent {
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
	readonly searchQuery = computed(() => this.queryParams().get('q') ?? '')

	// One-time reveal strictly outside TanStack Query cache.
	readonly revealedSecretId = signal<string | null>(null)
	readonly revealedValue = signal<string | null>(null)
	readonly revealingId = signal<string | null>(null)

	readonly query = injectPageQuery(() =>
		secretsPageQuery(this.scope().actorKey, {
			orgSlug: this.orgSlug(),
			selectedSecretId: this.queryParams().get('selected') ?? null,
		}),
	)

	readonly filteredSecrets = computed<ReadonlyArray<SecretSummary>>(() => {
		const raw = this.query.data()?.payload?.secrets
		const list = Array.isArray(raw) ? raw : []
		const q = this.searchQuery().trim().toLowerCase()
		if (!q) return list
		return list.filter(
			(s) =>
				s.name.toLowerCase().includes(q) ||
				(s.description ?? '').toLowerCase().includes(q),
		)
	})

	readonly deleteMutation = injectMutation(() => ({
		mutationFn: (secret: SecretSummary) =>
			this.rpc.call('account/deleteSecret', 'POST', {
				orgSlug: this.orgSlug(),
				fields: { secretId: secret.id, name: secret.name },
			}),
		onSuccess: () => {
			this.clearReveal()
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadSecretsPage'],
			})
		},
	}))

	constructor() {
		this.destroyRef.onDestroy(() => this.clearReveal())
		effect(() => {
			const headData = this.query.data()?.head
			if (headData) this.head.applyHead(headData)
		})
	}

	updateSearch(value: string): void {
		void navigatePresentationParams(this.router, this.route, {
			q: value || null,
		})
	}

	clearReveal(): void {
		this.revealedSecretId.set(null)
		this.revealedValue.set(null)
	}

	async revealOnce(secretId: string): Promise<void> {
		if (this.revealedSecretId() === secretId) {
			this.clearReveal()
			return
		}
		this.revealingId.set(secretId)
		try {
			const result = await this.rpc.call<
				{ orgSlug: string; secretId: string },
				{ value?: string } | string
			>('account/revealAccountSecret', 'POST', {
				orgSlug: this.orgSlug(),
				secretId,
			})
			this.revealedSecretId.set(secretId)
			this.revealedValue.set(
				typeof result === 'string' ? result : (result?.value ?? ''),
			)
		} finally {
			this.revealingId.set(null)
		}
	}

	deleteSecret(secret: SecretSummary): void {
		this.deleteMutation.mutate(secret)
	}
}
