import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute } from '@angular/router'
import {
	KodyButtonComponent,
	KodyLoadingIndicatorComponent,
	KodyMarkdownViewComponent,
	KodyNotFoundPageComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
	publicAsset,
} from '#angular/components/index.ts'
import {
	injectPageQuery,
	isRouteNotFoundError,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import {
	BLOG_AUTHOR_NAME,
	formatBlogPostDate,
} from '#universal/blog-display.ts'
import { publicSignupPrimaryCta } from '#universal/public-signup-copy.ts'
import { routes } from '#universal/routes.ts'
import {
	blogCategoryLabel,
	BlogPostListComponent,
} from './blog-shared.component.ts'
import {
	injectPublicQueries,
	publicArtAttrs,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/**
 * Blog post detail (`/blog/:slug`).
 * Renders article OG/canonical head metadata via `DocumentHeadService`,
 * first-party AST markdown via `kody-markdown-view`, series navigation, and related posts.
 */
@Component({
	selector: 'kody-blog-post-page',
	imports: [
		BlogPostListComponent,
		KodyButtonComponent,
		KodyLoadingIndicatorComponent,
		KodyMarkdownViewComponent,
		KodyNotFoundPageComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-post-article {
			max-width: var(--article-measure, 43rem);
			margin-inline: auto;
			padding: clamp(2rem, 5vw, 3.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: var(--spacing-xl, 2rem);
		}
		.kody-post-article--technical h1,
		.kody-post-article--technical h2 {
			font-family: var(--font-mono);
		}
		.kody-post-head {
			display: grid;
			gap: var(--spacing-sm, 0.5rem);
		}
		.kody-post-eyebrow {
			margin: 0;
			font-size: 0.82rem;
			font-weight: 650;
			letter-spacing: 0.06em;
			text-transform: uppercase;
			color: var(--color-primary-text);
		}
		.kody-post-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 3rem);
			line-height: 1.08;
			letter-spacing: -0.025em;
		}
		.kody-post-meta {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 0.9rem;
		}
		.kody-post-image {
			display: block;
			width: 100%;
			height: auto;
			border-radius: var(--radius-card, 1rem);
			border: 1px solid var(--color-border);
		}
		.kody-post-foot {
			display: grid;
			gap: var(--spacing-xl, 2rem);
			padding-top: var(--spacing-xl, 2rem);
			border-top: 1px solid var(--color-border);
		}
		.kody-series-steps {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.kody-series-step {
			display: grid;
			gap: 0.25rem;
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			text-decoration: none;
			color: var(--color-text);
		}
		.kody-post-cta {
			display: grid;
			justify-items: center;
			text-align: center;
			gap: var(--spacing-md, 1rem);
			padding: var(--spacing-xl, 2rem);
		}
		.kody-post-cta img {
			width: 7rem;
			height: auto;
		}
	`,
	template: `
		@if (isNotFound()) {
			<kody-not-found-page />
		} @else if (postQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else if (postQuery.data(); as post) {
			<article
				class="kody-post-article"
				[class.kody-post-article--technical]="post.category === 'technical'"
				data-testid="blog-post-page"
			>
				@if (post.category === 'technical') {
					<nav
						aria-label="Breadcrumb"
						style="display: inline-flex; gap: 0.35rem; font-family: var(--font-mono); font-size: 0.9rem;"
					>
						<kody-site-link [href]="blogHref" [kodyPreload]="blogHref">
							~/blog
						</kody-site-link>
						<span aria-hidden="true">/</span>
						<kody-site-link
							[href]="categoryHref('technical')"
							[kodyPreload]="categoryHref('technical')"
						>
							technical
						</kody-site-link>
					</nav>
				} @else {
					<kody-site-link [href]="blogHref" [kodyPreload]="blogHref">
						← Blog
					</kody-site-link>
				}

				<header class="kody-post-head">
					<p class="kody-post-eyebrow">
						<kody-site-link
							[href]="categoryHref(post.category)"
							[kodyPreload]="categoryHref(post.category)"
						>
							{{ categoryLabel(post.category) }}
						</kody-site-link>
						@if (post.series; as series) {
							<span> · </span>
							<kody-site-link
								[href]="seriesHref(series.slug)"
								[kodyPreload]="seriesHref(series.slug)"
							>
								{{ series.title }}, part {{ series.part }} of
								{{ series.parts.length }}
							</kody-site-link>
						}
					</p>
					<h1>{{ post.title }}</h1>
					<p class="kody-post-meta">
						{{ authorName }} ·
						<time [attr.datetime]="post.date">{{ formatDate(post.date) }}</time>
						@if (post.updated) {
							<span>
								· Updated
								<time [attr.datetime]="post.updated">{{
									formatDate(post.updated)
								}}</time>
							</span>
						}
						<span> · {{ post.readingMinutes }} min read</span>
					</p>
				</header>

				@if (post.image && post.imageAlt) {
					<img
						[src]="asset(post.image)"
						[alt]="post.imageAlt"
						width="1600"
						height="900"
						loading="eager"
						decoding="async"
						class="kody-post-image"
					/>
				}

				<kody-markdown-view
					[markdown]="post.body"
					[headingOffset]="0"
					linkRel="noopener noreferrer"
					linkPolicy="first-party"
					[copyCodeBlocks]="true"
					[headingIds]="true"
					[blogImages]="true"
					[fences]="post.bodyFences ?? []"
				/>

				<footer class="kody-post-foot">
					@if (post.series; as series) {
						<nav
							aria-labelledby="blog-series-nav-heading"
							style="display: grid; gap: var(--spacing-sm, 0.75rem);"
						>
							<h2 id="blog-series-nav-heading" class="kody-card-title">
								<kody-site-link
									[href]="seriesHref(series.slug)"
									[kodyPreload]="seriesHref(series.slug)"
								>
									{{ series.title }}
								</kody-site-link>
							</h2>
							<p class="kody-post-meta">
								Part {{ series.part }} of {{ series.parts.length }}
							</p>
							<div class="kody-series-steps">
								@if (series.parts[series.part - 2]; as prev) {
									<kody-site-link
										[href]="postHref(prev.slug)"
										[kodyPreload]="postHref(prev.slug)"
										linkClass="kody-series-step"
									>
										<span class="kody-post-meta">← Previous</span>
										<strong>{{ prev.title }}</strong>
									</kody-site-link>
								}
								@if (series.parts[series.part]; as next) {
									<kody-site-link
										[href]="postHref(next.slug)"
										[kodyPreload]="postHref(next.slug)"
										linkClass="kody-series-step"
									>
										<span class="kody-post-meta">Next →</span>
										<strong>{{ next.title }}</strong>
									</kody-site-link>
								}
							</div>
						</nav>
					}

					@if (post.related.length > 0) {
						<section
							aria-labelledby="blog-related-heading"
							style="display: grid; gap: var(--spacing-sm, 0.75rem);"
						>
							<h2 id="blog-related-heading" class="kody-card-title">Related</h2>
							<kody-blog-post-list [posts]="post.related" />
						</section>
					}

					<div class="kody-surface-card kody-post-cta">
						<img
							[src]="greetingArt.src"
							[attr.srcset]="greetingArt.srcSet"
							width="480"
							height="480"
							alt=""
						/>
						<p class="kody-description" style="max-width: 32rem;">
							Give your assistant a home of its own. Create a free account and
							start saving packages.
						</p>
						<kody-button [href]="signedOutCta.href" variant="primary" size="lg">
							{{ signedOutCta.label }}
						</kody-button>
					</div>
				</footer>
			</article>
		} @else {
			<div style="padding: 4rem 1.5rem; max-width: 43rem; margin: 0 auto;">
				<kody-loading-indicator label="Loading article…" />
			</div>
		}
	`,
})
export class BlogPostPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly queries = injectPublicQueries()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly slug = computed(
		() => this.paramMap().get('slug')?.trim() ?? '',
	)

	protected readonly postQuery = injectPageQuery(() =>
		this.queries.loadBlogPost(safeActorKey(), { slug: this.slug() }),
	)

	protected readonly isNotFound = computed(() =>
		isRouteNotFoundError(this.postQuery.error()),
	)

	protected readonly authorName = BLOG_AUTHOR_NAME
	protected readonly blogHref = routes.blog.href()
	protected readonly signedOutCta = publicSignupPrimaryCta()
	protected readonly greetingArt = publicArtAttrs('kody-greeting')

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.postQuery.data()?.head),
			errorSignal: this.postQuery.error,
			fallbackKey: 'blogPost',
			fallbackPathname: () => routes.blogPost.href({ slug: this.slug() }),
		})
	}

	protected asset(path: string): string {
		return publicAsset(path)
	}

	protected formatDate(date: string): string {
		return formatBlogPostDate(date)
	}

	protected categoryLabel(slug: string): string {
		return blogCategoryLabel(slug)
	}

	protected categoryHref(category: string): string {
		return routes.blogCategory.href({ category })
	}

	protected seriesHref(series: string): string {
		return routes.blogSeries.href({ series })
	}

	protected postHref(slug: string): string {
		return routes.blogPost.href({ slug })
	}
}
