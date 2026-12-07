import { isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	PLATFORM_ID,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import {
	KodyButtonComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
} from '#angular/core/index.ts'
import { orgAppsQuery } from './workspace-rpc.ts'

/** Org Apps launcher (`/@<orgSlug>/-/apps`). */
@Component({
	selector: 'kody-workspace-apps-page',
	imports: [
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.apps-grid {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(min(18rem, 100%), 1fr));
			gap: var(--spacing-md);
		}
	`,
	template: `
		@if (appsQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-apps-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<kody-inline justify="between" gap="md">
						<h1 class="kody-page-title">Apps</h1>
						<kody-button href="/community" variant="secondary" size="sm">
							Browse community
						</kody-button>
					</kody-inline>
					<p class="kody-page-description">
						Interactive web applications hosted from your workspace packages.
					</p>
				</header>

				@if (appsQuery.isPending()) {
					<kody-loading-indicator label="Loading apps" />
				} @else if (apps().length === 0) {
					<section class="kody-card">
						<h2 class="kody-card-title">No apps yet</h2>
						<p class="kody-description">
							Packages that export an app handler appear here with one-click
							launch links.
						</p>
						<kody-inline gap="sm">
							<kody-button
								[href]="'/@' + orgSlug() + '/-/repositories/new'"
								variant="primary"
								size="sm"
							>
								Create a repository
							</kody-button>
							<kody-button href="/docs" variant="secondary" size="sm">
								Read app docs
							</kody-button>
						</kody-inline>
					</section>
				} @else {
					<div class="apps-grid">
						@for (app of apps(); track app.id ?? app.name) {
							<article class="kody-card">
								<kody-inline justify="between" gap="sm">
									<h2 class="kody-card-title">{{ app.name }}</h2>
									<kody-icon name="apps" size="1.1rem" />
								</kody-inline>
								@if (app.description; as desc) {
									<p class="kody-description">{{ desc }}</p>
								}
								<kody-inline gap="sm">
									@if (app.launchUrl ?? app.href; as launchHref) {
										<kody-button
											[href]="launchHref"
											[reloadDocument]="!!app.launchUrl"
											variant="primary"
											size="sm"
										>
											Open app
											<kody-icon name="arrow-up-right" size="0.9rem" />
										</kody-button>
									}
									@if (app.kodyId ?? app.slug; as pkgSlug) {
										<kody-button
											[href]="'/@' + orgSlug() + '/' + pkgSlug"
											variant="secondary"
											size="sm"
										>
											Package
										</kody-button>
									}
								</kody-inline>
							</article>
						}
					</div>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceAppsPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)
	private readonly router = inject(Router)
	private readonly route = inject(ActivatedRoute)
	private readonly platformId = inject(PLATFORM_ID)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly appsQuery = injectPageQuery(() =>
		orgAppsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)
	protected readonly apps = computed(() => this.appsQuery.data()?.apps ?? [])

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Apps · @${this.orgSlug()} | Kody`,
			})
		})

		if (
			isPlatformBrowser(this.platformId) &&
			!this.route.snapshot.queryParamMap.has('view')
		) {
			void this.router.navigate([], {
				relativeTo: this.route,
				queryParams: { view: 'cards' },
				queryParamsHandling: 'merge',
				replaceUrl: true,
			})
		}
	}
}
