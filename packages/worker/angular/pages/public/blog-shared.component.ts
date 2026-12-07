import { ChangeDetectionStrategy, Component, input } from '@angular/core'
import { KodySiteLinkComponent } from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'
import { formatBlogPostDate } from '#universal/blog-display.ts'
import { getBlogCategory } from '#universal/blog-taxonomy.ts'
import type { BlogPostSummaryLoaderData } from '#universal/loader-data.ts'
import { routes } from '#universal/routes.ts'

export function blogCategoryLabel(slug: string): string {
	return getBlogCategory(slug)?.label ?? slug
}

export function blogPostMetaText(
	post: Pick<BlogPostSummaryLoaderData, 'date' | 'category' | 'readingMinutes'>,
	showCategory = true,
): string {
	const parts = [formatBlogPostDate(post.date)]
	if (showCategory) parts.push(blogCategoryLabel(post.category))
	parts.push(`${post.readingMinutes} min read`)
	return parts.join(' · ')
}

/**
 * Horizontal underline link tabs for filtering blog categories.
 */
@Component({
	selector: 'kody-blog-category-nav',
	imports: [KodySiteLinkComponent, KodyIntentPreloadDirective],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-blog-tab--technical[aria-current='page'] {
			color: var(--color-primary-text);
			font-family: var(--font-mono);
			font-size: 0.9rem;
			border-bottom-color: var(--color-primary-text);
		}
	`,
	template: `
		<nav aria-label="Blog categories" class="kody-underline-link-tabs">
			<kody-site-link
				[href]="blogIndexHref"
				[kodyPreload]="blogIndexHref"
				linkClass="kody-underline-link-tab"
				[ariaCurrent]="active() === 'all' ? 'page' : undefined"
			>
				All
			</kody-site-link>
			@for (category of categories(); track category.slug) {
				<kody-site-link
					[href]="categoryHref(category.slug)"
					[kodyPreload]="categoryHref(category.slug)"
					[linkClass]="
						category.slug === 'technical'
							? 'kody-underline-link-tab kody-blog-tab--technical'
							: 'kody-underline-link-tab'
					"
					[ariaCurrent]="active() === category.slug ? 'page' : undefined"
				>
					{{ category.label }}
				</kody-site-link>
			}
		</nav>
	`,
})
export class BlogCategoryNavComponent {
	readonly categories =
		input.required<ReadonlyArray<{ slug: string; label: string }>>()
	readonly active = input<string>('all')

	protected readonly blogIndexHref = routes.blog.href()

	protected categoryHref(slug: string): string {
		return routes.blogCategory.href({ category: slug })
	}
}

/**
 * Standard vertical editorial list of blog post summaries.
 */
@Component({
	selector: 'kody-blog-post-list',
	imports: [KodySiteLinkComponent, KodyIntentPreloadDirective],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-blog-list {
			list-style: none;
			margin: 0;
			padding: 0;
		}
		.kody-blog-list li + li {
			border-top: 1px solid var(--color-border);
		}
		.kody-blog-post-link {
			display: grid;
			gap: 0.3rem;
			padding: var(--spacing-md, 1rem) 0;
			text-decoration: none;
			color: inherit;
		}
		.kody-blog-post-meta {
			margin: 0;
			font-size: 0.84rem;
			color: var(--color-text-muted);
		}
		.kody-blog-post-title {
			margin: 0;
			font-family: var(--font-display);
			font-size: 1.2rem;
			font-weight: 700;
			line-height: 1.25;
			color: var(--color-text);
		}
		.kody-blog-post-link:hover .kody-blog-post-title {
			color: var(--color-primary-text);
		}
		.kody-blog-post-desc {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 0.95rem;
			line-height: 1.5;
		}
	`,
	template: `
		<ul class="kody-blog-list">
			@for (post of posts(); track post.slug) {
				<li>
					<kody-site-link
						[href]="postHref(post.slug)"
						[kodyPreload]="postHref(post.slug)"
						linkClass="kody-blog-post-link"
					>
						<p class="kody-blog-post-meta">
							{{ metaText(post) }}
						</p>
						<h3 class="kody-blog-post-title">{{ post.title }}</h3>
						<p class="kody-blog-post-desc">{{ post.description }}</p>
					</kody-site-link>
				</li>
			}
		</ul>
	`,
})
export class BlogPostListComponent {
	readonly posts = input.required<ReadonlyArray<BlogPostSummaryLoaderData>>()
	readonly showCategory = input<boolean>(true)

	protected postHref(slug: string): string {
		return routes.blogPost.href({ slug })
	}

	protected metaText(post: BlogPostSummaryLoaderData): string {
		return blogPostMetaText(post, this.showCategory())
	}
}
