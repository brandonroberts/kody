import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute } from '@angular/router'
import {
	KodyLoadingIndicatorComponent,
	KodyNotFoundPageComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import {
	injectPageQuery,
	isRouteNotFoundError,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import { routes } from '#universal/routes.ts'
import {
	BlogCategoryNavComponent,
	BlogPostListComponent,
} from './blog-shared.component.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/**
 * Handles `/blog/category/:category` AND `/blog/technical`.
 * Technical category renders the monospace graph-paper theme and `~/blog/technical` breadcrumb.
 */
@Component({
	selector: 'kody-blog-category-page',
	imports: [
		BlogCategoryNavComponent,
		BlogPostListComponent,
		KodyLoadingIndicatorComponent,
		KodyNotFoundPageComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-blog-cat-page {
			max-width: 46rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3rem, 8vw, 5.5rem);
			display: grid;
			gap: clamp(1.75rem, 4vw, 2.5rem);
		}
		.kody-blog-cat-page--technical {
			background-image:
				linear-gradient(
					color-mix(in srgb, var(--color-primary) 10%, transparent) 1px,
					transparent 1px
				),
				linear-gradient(
					90deg,
					color-mix(in srgb, var(--color-primary) 10%, transparent) 1px,
					transparent 1px
				);
			background-size: 28px 28px;
		}
		.kody-blog-cat-page--technical h1,
		.kody-blog-cat-page--technical h2 {
			font-family: var(--font-mono);
		}
		.kody-blog-tech-crumb {
			display: inline-flex;
			align-items: baseline;
			gap: 0.35rem;
			font-family: var(--font-mono);
			font-size: 0.9rem;
			color: var(--color-text-muted);
		}
		.kody-blog-cat-head {
			display: grid;
			gap: var(--spacing-sm, 0.5rem);
		}
		.kody-blog-cat-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
		.kody-blog-cat-head p {
			margin: 0;
			color: var(--color-text-muted);
			line-height: 1.55;
		}
	`,
	template: `
		@if (isNotFound()) {
			<kody-not-found-page />
		} @else if (categoryQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else if (categoryQuery.data(); as data) {
			<section
				class="kody-blog-cat-page"
				[class.kody-blog-cat-page--technical]="isTechnical()"
				data-testid="blog-category-page"
			>
				@if (isTechnical()) {
					<nav aria-label="Breadcrumb" class="kody-blog-tech-crumb">
						<kody-site-link [href]="blogHref" [kodyPreload]="blogHref">
							~/blog
						</kody-site-link>
						<span aria-hidden="true">/</span>
						<span aria-current="page">technical</span>
					</nav>
				} @else {
					<kody-site-link [href]="blogHref" [kodyPreload]="blogHref">
						← Blog
					</kody-site-link>
				}

				<header class="kody-blog-cat-head">
					<h1>{{ data.label }}</h1>
					<p>{{ data.description }}</p>
					<kody-site-link [href]="rssHref()" [reloadDocument]="true">
						RSS feed for {{ data.label }}
					</kody-site-link>
				</header>

				<kody-blog-category-nav
					[categories]="data.categories"
					[active]="data.slug"
				/>

				@if (data.posts.length > 0) {
					<kody-blog-post-list [posts]="data.posts" [showCategory]="false" />
				} @else {
					<p class="kody-description">No posts in this category yet.</p>
				}
			</section>
		} @else {
			<div style="padding: 4rem 1.5rem; max-width: 46rem; margin: 0 auto;">
				<kody-loading-indicator label="Loading blog category…" />
			</div>
		}
	`,
})
export class BlogCategoryPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly queries = injectPublicQueries()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly categorySlug = computed(
		() =>
			this.paramMap().get('category')?.trim() ||
			(this.route.snapshot.data['category'] as string | undefined) ||
			'technical',
	)

	protected readonly isTechnical = computed(
		() => this.categorySlug() === 'technical',
	)

	protected readonly categoryQuery = injectPageQuery(() =>
		this.queries.loadBlogCategory(safeActorKey(), {
			category: this.categorySlug(),
		}),
	)

	protected readonly isNotFound = computed(() =>
		isRouteNotFoundError(this.categoryQuery.error()),
	)

	protected readonly blogHref = routes.blog.href()
	protected readonly rssHref = computed(() =>
		routes.blogCategoryRss.href({ category: this.categorySlug() }),
	)

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.categoryQuery.data()?.head),
			errorSignal: this.categoryQuery.error,
			fallbackKey: 'blogCategory',
			fallbackPathname: () =>
				routes.blogCategory.href({ category: this.categorySlug() }),
		})
	}
}
