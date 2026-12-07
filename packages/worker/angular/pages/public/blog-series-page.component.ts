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
import { BlogPostListComponent } from './blog-shared.component.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/**
 * Blog series archive (`/blog/series/:series`) backed by `blog/loadBlogSeries`.
 */
@Component({
	selector: 'kody-blog-series-page',
	imports: [
		BlogPostListComponent,
		KodyLoadingIndicatorComponent,
		KodyNotFoundPageComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-blog-series-page {
			max-width: 46rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3rem, 8vw, 5.5rem);
			display: grid;
			gap: clamp(1.5rem, 4vw, 2.5rem);
		}
		.kody-blog-series-head {
			display: grid;
			gap: var(--spacing-sm, 0.5rem);
		}
		.kody-blog-series-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
		.kody-blog-series-head p {
			margin: 0;
			color: var(--color-text-muted);
			line-height: 1.55;
		}
	`,
	template: `
		@if (isNotFound()) {
			<kody-not-found-page />
		} @else if (seriesQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else if (seriesQuery.data(); as data) {
			<section class="kody-blog-series-page" data-testid="blog-series-page">
				<kody-site-link [href]="blogHref" [kodyPreload]="blogHref">
					← Blog
				</kody-site-link>
				<header class="kody-blog-series-head">
					<p
						style="margin: 0; font-size: 0.8rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--color-primary-text);"
					>
						Series · {{ data.posts.length }} parts
					</p>
					<h1>{{ data.title }}</h1>
					<p>{{ data.description }}</p>
				</header>
				<kody-blog-post-list [posts]="data.posts" />
			</section>
		} @else {
			<div style="padding: 4rem 1.5rem; max-width: 46rem; margin: 0 auto;">
				<kody-loading-indicator label="Loading series…" />
			</div>
		}
	`,
})
export class BlogSeriesPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly queries = injectPublicQueries()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly seriesSlug = computed(
		() => this.paramMap().get('series')?.trim() ?? '',
	)

	protected readonly seriesQuery = injectPageQuery(() =>
		this.queries.loadBlogSeries(safeActorKey(), {
			series: this.seriesSlug(),
		}),
	)

	protected readonly isNotFound = computed(() =>
		isRouteNotFoundError(this.seriesQuery.error()),
	)

	protected readonly blogHref = routes.blog.href()

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.seriesQuery.data()?.head),
			errorSignal: this.seriesQuery.error,
			fallbackKey: 'blogSeries',
			fallbackPathname: () =>
				routes.blogSeries.href({ series: this.seriesSlug() }),
		})
	}
}
