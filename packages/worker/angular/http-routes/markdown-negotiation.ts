import { renderAcquisitionMarkdown } from '#app/acquisition-markdown.ts'
import {
	buildHomeMarkdown,
	withAgentDiscoveryLinkHeaders,
} from '#app/agent-discovery.ts'
import { createBlogPostMarkdownHandler } from '#app/handlers/blog.ts'
import {
	createDocDetailMarkdownHandler,
	createDocsConnectMarkdownHandler,
	createDocsMarkdownHandler,
} from '#app/handlers/docs.ts'
import { markdownResponse, prefersMarkdown } from '#app/markdown-negotiation.ts'
import { getAppBaseUrl } from '#worker/app-base-url.ts'
import { decodeSegment, type HttpRouteContext, stripHeadBody } from './types.ts'

const acquisitionMarkdownPaths = new Set([
	'/compare/composio-alternatives',
	'/compare/n8n-alternatives',
	'/integrations/claude',
	'/integrations/gmail',
	'/integrations/slack',
	'/use-cases',
	'/use-cases/ai-workflow-automation',
	'/use-cases/claude-code-custom-tools',
	'/use-cases/mcp-gateway',
	'/use-cases/scheduled-workflows',
	'/use-cases/shared-agent-memory',
])

/**
 * Returns true when `pathname` serves Markdown for `Accept: text/markdown`
 * requests, so HTML responses for the same path must carry `Vary: Accept`.
 */
export function isMarkdownNegotiablePath(pathname: string): boolean {
	if (
		pathname === '/' ||
		pathname === '/docs' ||
		pathname === '/docs/' ||
		pathname === '/docs/connect' ||
		acquisitionMarkdownPaths.has(pathname)
	) {
		return true
	}
	const docSlugMatch = /^\/docs\/([^/]+)$/.exec(pathname)
	if (
		docSlugMatch &&
		docSlugMatch[1] !== 'llms.txt' &&
		!docSlugMatch[1]!.endsWith('.md')
	) {
		return Boolean(decodeSegment(docSlugMatch[1]!))
	}
	const blogSlugMatch = /^\/blog\/([^/]+)$/.exec(pathname)
	if (
		blogSlugMatch &&
		blogSlugMatch[1] !== 'rss.xml' &&
		blogSlugMatch[1] !== 'category' &&
		blogSlugMatch[1] !== 'series' &&
		!blogSlugMatch[1]!.endsWith('.md')
	) {
		return Boolean(decodeSegment(blogSlugMatch[1]!))
	}
	return false
}

/**
 * Handles `Accept: text/markdown` content negotiation on public document routes.
 * Returns `null` when the caller prefers HTML so Angular SSR renders the page.
 */
export async function dispatchMarkdownNegotiation({
	request,
	env,
	url,
}: HttpRouteContext): Promise<Response | null> {
	const method = request.method.toUpperCase()
	if (method !== 'GET' && method !== 'HEAD') return null
	if (!prefersMarkdown(request)) return null

	const pathname = url.pathname

	if (pathname === '/') {
		const origin = getAppBaseUrl({ env, requestUrl: request.url })
		const response = withAgentDiscoveryLinkHeaders(
			markdownResponse(buildHomeMarkdown(origin)),
			origin,
		)
		return stripHeadBody(request, response)
	}

	if (pathname === '/docs' || pathname === '/docs/') {
		return stripHeadBody(
			request,
			await createDocsMarkdownHandler(env)({ request }),
		)
	}

	if (pathname === '/docs/connect') {
		return stripHeadBody(
			request,
			await createDocsConnectMarkdownHandler(env)({ request }),
		)
	}

	const docSlugMatch = /^\/docs\/([^/]+)$/.exec(pathname)
	if (
		docSlugMatch &&
		docSlugMatch[1] !== 'llms.txt' &&
		!docSlugMatch[1]!.endsWith('.md')
	) {
		const slug = decodeSegment(docSlugMatch[1]!)
		if (slug) {
			return stripHeadBody(
				request,
				await createDocDetailMarkdownHandler(env)({
					request,
					params: { slug },
				}),
			)
		}
	}

	const blogSlugMatch = /^\/blog\/([^/]+)$/.exec(pathname)
	if (
		blogSlugMatch &&
		blogSlugMatch[1] !== 'rss.xml' &&
		blogSlugMatch[1] !== 'category' &&
		blogSlugMatch[1] !== 'series' &&
		!blogSlugMatch[1]!.endsWith('.md')
	) {
		const slug = decodeSegment(blogSlugMatch[1]!)
		if (slug) {
			return stripHeadBody(
				request,
				await createBlogPostMarkdownHandler(env)({ params: { slug } }),
			)
		}
	}

	if (acquisitionMarkdownPaths.has(pathname)) {
		return stripHeadBody(request, renderAcquisitionMarkdown(request))
	}

	return null
}
