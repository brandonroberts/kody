import { ChangeDetectionStrategy, Component, computed } from '@angular/core'
import {
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
	KodyTextLinkComponent,
	publicAsset,
} from '#angular/components/index.ts'
import {
	injectPageQuery,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import { BLOG_AUTHOR_NAME } from '#universal/blog-display.ts'
import { routes } from '#universal/routes.ts'
import {
	BlogCategoryNavComponent,
	BlogPostListComponent,
	blogPostMetaText,
} from './blog-shared.component.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/**
 * Blog index (`/blog`).
 * Calls `blog/loadBlog` via `injectPageQuery` and renders featured post,
 * series cards, latest articles, product updates, and RSS subscription link.
 */
@Component({
	selector: 'kody-blog-index-page',
	imports: [
		BlogCategoryNavComponent,
		BlogPostListComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyTextLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-blog-page {
			max-width: 46rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3rem, 8vw, 5.5rem);
			display: grid;
			gap: clamp(1.75rem, 4vw, 2.75rem);
		}
		.kody-blog-head {
			display: grid;
			justify-items: start;
			gap: var(--spacing-md, 1rem);
		}
		.kody-blog-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2.2rem, 5vw, 3.1rem);
			line-height: 1.06;
			letter-spacing: -0.028em;
		}
		.kody-blog-head em {
			font-style: normal;
			color: var(--color-primary-text);
		}
		.kody-blog-head p {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 1.05rem;
			line-height: 1.55;
		}
		.kody-blog-featured-link {
			display: grid;
			grid-template-columns: minmax(0, 1fr) 9rem;
			gap: var(--spacing-lg, 1.5rem);
			align-items: center;
			padding: var(--spacing-lg, 1.5rem);
			text-decoration: none;
			color: inherit;
		}
		.kody-blog-featured-art {
			width: 100%;
			height: auto;
			border-radius: var(--radius-md, 0.75rem);
		}
		.kody-blog-section {
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.kody-blog-section-title {
			margin: 0;
			font-size: 0.85rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-text-muted);
		}
		.kody-blog-series-grid {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(15rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.kody-blog-series-card {
			display: grid;
			gap: 0.35rem;
			padding: var(--spacing-md, 1rem);
			text-decoration: none;
			color: inherit;
		}
		@media (max-width: 640px) {
			.kody-blog-featured-link {
				grid-template-columns: minmax(0, 1fr);
			}
			.kody-blog-featured-art {
				max-width: 9rem;
			}
		}
	`,
	template: `
		@if (blogQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else {
			<section class="kody-blog-page" data-testid="blog-page">
				<header class="kody-blog-head">
					<h1>Notes from the <em>eucalyptus</em></h1>
					<p>
						Why your assistant deserves a home, written while building it. From
						{{ authorName }}.
					</p>
					<kody-site-link [href]="rssHref" [reloadDocument]="true">
						Subscribe via RSS
					</kody-site-link>
				</header>

				@if (blogQuery.data(); as data) {
					<kody-blog-category-nav [categories]="data.categories" active="all" />

					@if (data.featured; as featured) {
						<kody-site-link
							[href]="postHref(featured.slug)"
							[kodyPreload]="postHref(featured.slug)"
							linkClass="kody-surface-card kody-surface-card--interactive kody-blog-featured-link"
						>
							<div style="display: grid; gap: 0.4rem;">
								<p class="kody-description" style="font-size: 0.85rem;">
									{{ metaText(featured) }}
								</p>
								<h2
									style="margin: 0; font-family: var(--font-display); font-size: 1.5rem; line-height: 1.18;"
								>
									{{ featured.title }}
								</h2>
								<p class="kody-description">{{ featured.description }}</p>
							</div>
							<img
								[src]="featuredArt"
								width="480"
								height="480"
								alt=""
								class="kody-blog-featured-art"
							/>
						</kody-site-link>
					}

					@if (data.series.length > 0) {
						<section
							aria-labelledby="blog-series-heading"
							class="kody-blog-section"
						>
							<h2 id="blog-series-heading" class="kody-blog-section-title">
								Series
							</h2>
							<ul class="kody-blog-series-grid">
								@for (series of data.series; track series.slug) {
									<li>
										<kody-site-link
											[href]="seriesHref(series.slug)"
											[kodyPreload]="seriesHref(series.slug)"
											linkClass="kody-surface-card kody-surface-card--interactive kody-blog-series-card"
										>
											<p class="kody-description" style="font-size: 0.82rem;">
												{{ series.count }} parts
											</p>
											<h3 class="kody-card-title">{{ series.title }}</h3>
											<p class="kody-description" style="font-size: 0.92rem;">
												{{ series.description }}
											</p>
										</kody-site-link>
									</li>
								}
							</ul>
						</section>
					}

					@if (data.latest.length > 0) {
						<section
							aria-labelledby="blog-latest-heading"
							class="kody-blog-section"
						>
							<h2 id="blog-latest-heading" class="kody-blog-section-title">
								Latest
							</h2>
							<kody-blog-post-list [posts]="data.latest" />
						</section>
					}

					@if (data.updates.length > 0) {
						<section
							aria-labelledby="blog-updates-heading"
							class="kody-blog-section"
						>
							<h2 id="blog-updates-heading" class="kody-blog-section-title">
								Product updates
							</h2>
							<kody-blog-post-list
								[posts]="data.updates"
								[showCategory]="false"
							/>
							<kody-text-link tone="prose" [href]="updatesHref">
								All updates →
							</kody-text-link>
						</section>
					}

					@if (
						!data.featured &&
						data.latest.length === 0 &&
						data.updates.length === 0
					) {
						<p class="kody-description">No posts yet.</p>
					}
				} @else {
					<kody-loading-indicator label="Loading blog…" />
				}
			</section>
		}
	`,
})
export class BlogIndexPageComponent {
	private readonly queries = injectPublicQueries()

	protected readonly blogQuery = injectPageQuery(() =>
		this.queries.loadBlog(safeActorKey(), undefined),
	)

	protected readonly authorName = BLOG_AUTHOR_NAME
	protected readonly rssHref = routes.blogRss.href()
	protected readonly updatesHref = routes.blogCategory.href({
		category: 'updates',
	})
	protected readonly featuredArt = publicAsset(
		'/images/kody-agent-briefing.webp',
	)

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.blogQuery.data()?.head),
			errorSignal: this.blogQuery.error,
			fallbackKey: 'blog',
			fallbackPathname: () => '/blog',
		})
	}

	protected postHref(slug: string): string {
		return routes.blogPost.href({ slug })
	}

	protected seriesHref(series: string): string {
		return routes.blogSeries.href({ series })
	}

	protected metaText = blogPostMetaText
}
