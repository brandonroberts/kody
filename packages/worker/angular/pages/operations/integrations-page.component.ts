import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyPageSectionComponent,
	KodySectionComponent,
	KodyStackComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	createPageQuery,
	createRpcClient,
	DocumentHeadService,
	injectMatchedPageScope,
	navigatePresentationParams,
} from '#angular/core/index.ts'
import type { PlatformIntegrationCatalogItem } from '#universal/oauth-connect.ts'

const rpcLoadIntegrationPlatformCatalog = createRpcClient<
	{ orgSlug: string },
	ReadonlyArray<PlatformIntegrationCatalogItem>
>({
	id: 'account/loadIntegrationPlatformCatalog',
	method: 'GET',
})

const integrationPlatformCatalogQuery = createPageQuery(
	'loadIntegrationPlatformCatalog',
	rpcLoadIntegrationPlatformCatalog,
	{ staleTime: 30_000, freshAuthorization: true },
)

@Component({
	selector: 'kody-integrations-page',
	standalone: true,
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyPageSectionComponent,
		KodySectionComponent,
		KodyStackComponent,
		KodyToolbarComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.ops-card {
			padding: var(--space-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
		}
		.ops-catalog-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--space-sm, 0.75rem);
		}
		.ops-catalog-item {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-md, 1rem);
			padding: var(--space-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
			background: var(--color-surface);
		}
		.ops-meta {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="integrations-page">
			<kody-section
				title="Integrations"
				description="Manage OAuth apps and third-party provider connections authorized for packages in this workspace."
			>
				<kody-toolbar>
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Filter integrations…"
							ariaLabel="Filter integrations"
							[value]="searchFilter()"
							(valueChange)="updateSearch($event)"
						/>
					</div>
				</kody-toolbar>
				<div class="ops-card">
					<kody-stack gap="sm">
						<kody-inline justify="between">
							<strong>Workspace integrations</strong>
							<kody-badge tone="accent">@{{ orgSlug() }}</kody-badge>
						</kody-inline>
						<p class="ops-meta">
							Connect built-in providers or register custom OAuth apps so
							packages can authenticate on behalf of your workspace.
						</p>
						@if (selectedIntegration(); as name) {
							<p>
								Inspecting integration: <strong>{{ name }}</strong>
							</p>
						}
						<kody-inline gap="sm">
							<kody-button
								variant="secondary"
								size="sm"
								[href]="'/@' + orgSlug() + '/-/credentials'"
							>
								Manage credentials
							</kody-button>
							<kody-button variant="ghost" size="sm" href="/docs/connect">
								Connection guides
							</kody-button>
						</kody-inline>
					</kody-stack>
				</div>
			</kody-section>

			<kody-page-section
				label="Built-in integrations"
				[loadWhenVisible]="true"
				minBlockSize="1px"
				[query]="catalogQueryOptions()"
				[contentTemplate]="catalogTpl"
			/>
			<ng-template #catalogTpl let-items>
				<div class="ops-card">
					<kody-stack gap="sm">
						<h2>Built-in integrations</h2>
						@if (items.length === 0) {
							<p class="ops-meta">
								No additional built-in integrations available to connect right
								now.
							</p>
						} @else {
							<ul class="ops-catalog-list">
								@for (item of items; track item.slug) {
									<li class="ops-catalog-item">
										<div>
											<strong>{{ item.label }}</strong>
											@if (item.description) {
												<p class="ops-meta">{{ item.description }}</p>
											}
										</div>
										<kody-button
											variant="secondary"
											size="sm"
											[href]="item.connectHref"
											[reloadDocument]="true"
										>
											Connect
										</kody-button>
									</li>
								}
							</ul>
						}
					</kody-stack>
				</div>
			</ng-template>
		</kody-stack>
	`,
})
export class IntegrationsPageComponent {
	private readonly router = inject(Router)
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly head = inject(DocumentHeadService)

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
	readonly selectedIntegration = computed(
		() =>
			this.routeParams().get('integrationName') ??
			this.routeParams().get('appSlug') ??
			null,
	)

	protected readonly catalogQueryOptions = computed(() =>
		integrationPlatformCatalogQuery(this.scope().actorKey, {
			orgSlug: this.orgSlug(),
		}),
	)

	constructor() {
		effect(() => {
			this.head.applyHead({ title: `Integrations — @${this.orgSlug()} | Kody` })
		})
	}

	updateSearch(value: string): void {
		void navigatePresentationParams(this.router, this.route, {
			q: value || null,
		})
	}
}
