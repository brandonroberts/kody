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
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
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
import {
	type WebhookEndpointSummary,
	webhooksPageQuery,
} from './operations-rpc.ts'

@Component({
	selector: 'kody-webhooks-page',
	standalone: true,
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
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
		.ops-meta {
			font-size: 0.875rem;
			color: var(--color-text-muted);
		}
		.ops-secret-box {
			font-family: var(--font-mono, monospace);
			padding: var(--space-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
			background: var(--color-canvas);
			word-break: break-all;
		}
	`,
	template: `
		<div class="ops-page" data-testid="webhooks-page">
			<kody-section
				title="Webhooks"
				description="Incoming package webhook endpoints and secret URL rotation."
			>
				<kody-toolbar [count]="filteredWebhooks().length + ' webhooks'">
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Filter webhooks…"
							ariaLabel="Filter webhooks"
							[value]="searchFilter()"
							(valueChange)="updateSearch($event)"
						/>
					</div>
				</kody-toolbar>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading webhooks" />
				} @else if (query.isError()) {
					<kody-alert tone="error">
						{{ query.error()?.message ?? 'Unable to load webhooks.' }}
					</kody-alert>
				} @else {
					<div class="ops-card">
						@if (filteredWebhooks().length === 0) {
							<p class="ops-meta">No webhooks configured.</p>
						} @else {
							<ul class="ops-list">
								@for (hook of filteredWebhooks(); track hook.id ?? hook.name) {
									<li class="ops-row">
										<kody-stack gap="xs">
											<strong>{{ hook.name }}</strong>
											@if (hook.packageName) {
												<span class="ops-meta">{{ hook.packageName }}</span>
											}
										</kody-stack>
										<kody-inline gap="sm">
											<kody-badge
												[tone]="hook.active === false ? 'neutral' : 'accent'"
											>
												{{ hook.active === false ? 'Inactive' : 'Active' }}
											</kody-badge>
											@if (hook.username && hook.packageKodyId) {
												<kody-button
													variant="secondary"
													size="sm"
													[pending]="revealingKey() === hook.name"
													pendingLabel="Revealing…"
													(clicked)="revealWebhook(hook)"
												>
													Reveal URL
												</kody-button>
											}
										</kody-inline>
									</li>
								}
							</ul>
						}
					</div>

					@if (revealedUrl(); as secretUrl) {
						<div class="ops-card" data-testid="webhook-reveal-box">
							<kody-stack gap="sm">
								<strong>Revealed webhook URL (memory-only)</strong>
								<div class="ops-secret-box">{{ secretUrl }}</div>
								<kody-inline gap="sm">
									<kody-copy-text-button
										[value]="secretUrl"
										idleLabel="Copy URL"
										copiedLabel="Copied"
										variant="secondary"
										size="sm"
									/>
									<kody-button
										variant="ghost"
										size="sm"
										(clicked)="revealedUrl.set(null)"
									>
										Hide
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
export class WebhooksPageComponent {
	private readonly router = inject(Router)
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()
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
	readonly revealedUrl = signal<string | null>(null)
	readonly revealingKey = signal<string | null>(null)

	readonly query = injectPageQuery(() =>
		webhooksPageQuery(this.scope().actorKey, { orgSlug: this.orgSlug() }),
	)

	readonly filteredWebhooks = computed<ReadonlyArray<WebhookEndpointSummary>>(
		() => {
			const payload = this.query.data()?.payload
			const raw = payload?.webhooks ?? payload?.endpoints
			const list = Array.isArray(raw) ? raw : []
			const q = this.searchFilter().trim().toLowerCase()
			if (!q) return list
			return list.filter(
				(h) =>
					h.name.toLowerCase().includes(q) ||
					(h.packageName ?? '').toLowerCase().includes(q),
			)
		},
	)

	constructor() {
		this.destroyRef.onDestroy(() => this.revealedUrl.set(null))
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

	async revealWebhook(hook: WebhookEndpointSummary): Promise<void> {
		if (!hook.username || !hook.packageKodyId) return
		this.revealingKey.set(hook.name)
		try {
			const result = await this.rpc.call<
				{ username: string; kodyId: string; webhookName: string },
				{ url?: string }
			>('webhooks/revealPackageWebhook', 'POST', {
				username: hook.username,
				kodyId: hook.packageKodyId,
				webhookName: hook.name,
			})
			this.revealedUrl.set(result?.url ?? null)
		} finally {
			this.revealingKey.set(null)
		}
	}
}
