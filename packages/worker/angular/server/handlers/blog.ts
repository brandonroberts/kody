import { getEnv } from '#app/env.ts'
import { highlightMarkdownFences } from '#app/highlight-code.ts'
import {
	blogSeries,
	getBlogCategory,
	getBlogSeries,
} from '#universal/blog-taxonomy.ts'
import {
	getBlogPost,
	getBlogSeriesNav,
	getFeaturedBlogPost,
	getRelatedBlogPosts,
	listBlogCategoriesWithPosts,
	listBlogCategoryPosts,
	listBlogPosts,
	listBlogSeriesPosts,
	toBlogPostSummary,
} from '#worker/blog/catalog.ts'
import { defineServerFn } from '../rpc.ts'
import { loadDocumentHead, notFound } from './_context.ts'

const INDEX_LATEST_LIMIT = 10
const INDEX_UPDATES_LIMIT = 3

export const loadBlog = defineServerFn({
	id: 'blog/loadBlog',
	method: 'GET',
	handler: async (_input, ctx) => {
		const featured = getFeaturedBlogPost()
		const blog = {
			ok: true as const,
			categories: listBlogCategoriesWithPosts(),
			featured: featured ? toBlogPostSummary(featured) : null,
			series: blogSeries.map((series) => {
				const parts = listBlogSeriesPosts(series.slug)
				return {
					slug: series.slug,
					title: series.title,
					description: series.description,
					count: parts.length,
					firstSlug: parts[0]?.slug ?? null,
				}
			}),
			latest: listBlogPosts()
				.filter(
					(post) => post.category !== 'updates' && post.slug !== featured?.slug,
				)
				.slice(0, INDEX_LATEST_LIMIT)
				.map(toBlogPostSummary),
			updates: listBlogCategoryPosts('updates')
				.slice(0, INDEX_UPDATES_LIMIT)
				.map(toBlogPostSummary),
		}
		return {
			...blog,
			head: loadDocumentHead(ctx, 'blog', '/blog', { blog }),
		}
	},
})

export const loadBlogCategory = defineServerFn({
	id: 'blog/loadBlogCategory',
	method: 'GET',
	input: (raw: unknown) => {
		const data = raw as { category?: unknown }
		if (!data || typeof data.category !== 'string' || !data.category) {
			throw new Error('Invalid blog category')
		}
		return { category: data.category }
	},
	handler: async (data, ctx) => {
		const category = getBlogCategory(data.category)
		if (!category) notFound()
		const blogCategory = {
			ok: true as const,
			slug: category.slug,
			label: category.label,
			description: category.description,
			categories: listBlogCategoriesWithPosts(),
			posts: listBlogCategoryPosts(category.slug).map(toBlogPostSummary),
		}
		return {
			...blogCategory,
			head: loadDocumentHead(
				ctx,
				'blogCategory',
				`/blog/category/${category.slug}`,
				{ blogCategory },
			),
		}
	},
})

export const loadBlogSeries = defineServerFn({
	id: 'blog/loadBlogSeries',
	method: 'GET',
	input: (raw: unknown) => {
		const data = raw as { series?: unknown }
		if (!data || typeof data.series !== 'string' || !data.series) {
			throw new Error('Invalid blog series')
		}
		return { series: data.series }
	},
	handler: async (data, ctx) => {
		const series = getBlogSeries(data.series)
		if (!series) notFound()
		const blogSeriesData = {
			ok: true as const,
			slug: series.slug,
			title: series.title,
			description: series.description,
			posts: listBlogSeriesPosts(series.slug).map(toBlogPostSummary),
		}
		return {
			...blogSeriesData,
			head: loadDocumentHead(ctx, 'blogSeries', `/blog/series/${series.slug}`, {
				blogSeries: blogSeriesData,
			}),
		}
	},
})

export const loadBlogPost = defineServerFn({
	id: 'blog/loadBlogPost',
	method: 'GET',
	input: (raw: unknown) => {
		const data = raw as { slug?: unknown }
		if (
			!data ||
			typeof data.slug !== 'string' ||
			!data.slug ||
			data.slug.includes('/')
		) {
			throw new Error('Invalid blog slug')
		}
		return { slug: data.slug }
	},
	handler: async (data, ctx) => {
		const post = getBlogPost(data.slug)
		if (!post) notFound()
		const blogPost = {
			ok: true as const,
			slug: post.slug,
			title: post.title,
			date: post.date,
			updated: post.updated,
			description: post.description,
			category: post.category,
			readingMinutes: post.readingMinutes,
			image: post.image,
			imageAlt: post.imageAlt,
			ogImage: post.ogImage,
			body: post.body,
			bodyFences: await highlightMarkdownFences(getEnv(ctx.env), post.body, {
				firstParty: true,
			}),
			series: getBlogSeriesNav(post.slug),
			related: getRelatedBlogPosts(post.slug),
		}
		return {
			...blogPost,
			head: loadDocumentHead(
				ctx,
				'blogPost',
				`/blog/${encodeURIComponent(post.slug)}`,
				{ blogPost },
			),
		}
	},
})
