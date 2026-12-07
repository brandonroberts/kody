import { createAppleAppSiteAssociationHandler } from '#app/desktop-app-links.ts'
import {
	createAgentSkillMarkdownHandler,
	createAgentSkillsIndexHandler,
	createApiCatalogHandler,
	createAuthMarkdownHandler,
	createMcpServerCardHandler,
	createOpenaiAppsChallengeHandler,
	createRobotsTxtHandler,
	createSecurityTxtHandler,
	createSitemapHandler,
} from '#app/handlers/agent-discovery.ts'
import { createBlogImageHandler } from '#app/handlers/blog-image.ts'
import {
	createBlogPostMarkdownHandler,
	createBlogPostOgImageHandler,
	createBlogRssHandler,
} from '#app/handlers/blog.ts'
import { createDesktopDownloadHandler } from '#app/handlers/desktop-download.ts'
import {
	createDocDetailMarkdownHandler,
	createDocDetailOgImageHandler,
	createDocsConnectMarkdownHandler,
	createDocsLlmsTxtHandler,
	createDocsMarkdownHandler,
	createLlmsTxtHandler,
} from '#app/handlers/docs.ts'
import { createHealthComponentsHandler } from '#app/handlers/health-components.ts'
import { createHealthHandler } from '#app/handlers/health.ts'
import { createOgPageImageHandler } from '#app/handlers/og-page-image.ts'
import { createSentryTunnelHandler } from '#app/handlers/sentry-tunnel.ts'
import { createYoutubeThumbHandler } from '#app/handlers/youtube-thumb.ts'
import {
	decodeSegment,
	type HttpRouteContext,
	methodNotAllowed,
	stripHeadBody,
} from './types.ts'

const healthCollectors = new WeakMap<
	Env,
	ReturnType<typeof createHealthComponentsHandler>
>()

function getHealthCollector(env: Env) {
	let collector = healthCollectors.get(env)
	if (!collector) {
		collector = createHealthComponentsHandler(env)
		healthCollectors.set(env, collector)
	}
	return collector
}

async function runGetOrHead(
	request: Request,
	run: () => Promise<Response> | Response,
) {
	const method = request.method.toUpperCase()
	if (method !== 'GET' && method !== 'HEAD') {
		return methodNotAllowed(['GET', 'HEAD'], request)
	}
	return stripHeadBody(request, await run())
}

export async function dispatchDiscoveryAndContentRoute({
	request,
	env,
	url,
}: HttpRouteContext): Promise<Response | null> {
	const pathname = url.pathname
	const method = request.method.toUpperCase()

	// Exact static endpoints
	switch (pathname) {
		case '/health':
			return runGetOrHead(request, () => createHealthHandler(env)({ request }))
		case '/health/components':
			return runGetOrHead(request, () => getHealthCollector(env)())
		case '/robots.txt':
			return runGetOrHead(request, () =>
				createRobotsTxtHandler(env)({ request }),
			)
		case '/sitemap.xml':
			return runGetOrHead(request, () => createSitemapHandler(env)({ request }))
		case '/auth.md':
			return runGetOrHead(request, () =>
				createAuthMarkdownHandler(env)({ request }),
			)
		case '/llms.txt':
			return runGetOrHead(request, () => createLlmsTxtHandler(env)({ request }))
		case '/.well-known/mcp/server-card.json':
			return runGetOrHead(request, () =>
				createMcpServerCardHandler(env)({ request }),
			)
		case '/.well-known/api-catalog':
			return runGetOrHead(request, () =>
				createApiCatalogHandler(env)({ request }),
			)
		case '/.well-known/agent-skills/index.json':
			return runGetOrHead(request, () =>
				createAgentSkillsIndexHandler(env)({ request }),
			)
		case '/.well-known/security.txt':
			return runGetOrHead(request, () =>
				createSecurityTxtHandler(env)({ request }),
			)
		case '/.well-known/openai-apps-challenge':
			return runGetOrHead(request, () =>
				createOpenaiAppsChallengeHandler(env)(),
			)
		case '/.well-known/apple-app-site-association':
			return runGetOrHead(request, () =>
				createAppleAppSiteAssociationHandler()(),
			)
		case '/sentry-tunnel':
			if (method !== 'POST') return methodNotAllowed(['POST'], request)
			return createSentryTunnelHandler(env)({ request })
		case '/blog/rss.xml':
			return runGetOrHead(request, () => createBlogRssHandler(env)({ request }))
		case '/docs.md':
			return runGetOrHead(request, () =>
				createDocsMarkdownHandler(env)({ request }),
			)
		case '/docs/llms.txt':
			return runGetOrHead(request, () =>
				createDocsLlmsTxtHandler(env)({ request }),
			)
		case '/docs/connect.md':
			return runGetOrHead(request, () =>
				createDocsConnectMarkdownHandler(env)({ request }),
			)
		case '/download': {
			if (method !== 'GET' && method !== 'HEAD') return null
			const response = await createDesktopDownloadHandler()({ request })
			return response ? stripHeadBody(request, response) : null
		}
	}

	// /.well-known/agent-skills/:skillId/SKILL.md
	const skillMatch = /^\/\.well-known\/agent-skills\/([^/]+)\/SKILL\.md$/.exec(
		pathname,
	)
	if (skillMatch) {
		const skillId = decodeSegment(skillMatch[1]!)
		if (!skillId) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createAgentSkillMarkdownHandler(env)({ params: { skillId } }),
		)
	}

	// /og/:page.png
	const ogPageMatch = /^\/og\/([^/]+)\.png$/.exec(pathname)
	if (ogPageMatch) {
		const page = decodeSegment(ogPageMatch[1]!)
		if (!page) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createOgPageImageHandler(env)({ request, params: { page } }),
		)
	}

	// /blog/category/:category/rss.xml
	const blogCategoryRssMatch = /^\/blog\/category\/([^/]+)\/rss\.xml$/.exec(
		pathname,
	)
	if (blogCategoryRssMatch) {
		const category = decodeSegment(blogCategoryRssMatch[1]!)
		if (!category) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createBlogRssHandler(env)({ request, category }),
		)
	}

	// /blog/:slug/og.png
	const blogOgMatch = /^\/blog\/([^/]+)\/og\.png$/.exec(pathname)
	if (blogOgMatch) {
		const slug = decodeSegment(blogOgMatch[1]!)
		if (!slug) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createBlogPostOgImageHandler(env)({ request, params: { slug } }),
		)
	}

	// /blog/:slug.md
	const blogMdMatch = /^\/blog\/([^/]+)\.md$/.exec(pathname)
	if (blogMdMatch) {
		const slug = decodeSegment(blogMdMatch[1]!)
		if (!slug) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createBlogPostMarkdownHandler(env)({ params: { slug } }),
		)
	}

	// /images/blog/:slug/:file
	const blogImageMatch = /^\/images\/blog\/([^/]+)\/([^/]+)$/.exec(pathname)
	if (blogImageMatch) {
		const slug = decodeSegment(blogImageMatch[1]!)
		const file = decodeSegment(blogImageMatch[2]!)
		if (!slug || !file) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createBlogImageHandler(env)({ request, params: { slug, file } }),
		)
	}

	// /docs/:slug/og.png
	const docsOgMatch = /^\/docs\/([^/]+)\/og\.png$/.exec(pathname)
	if (docsOgMatch) {
		const slug = decodeSegment(docsOgMatch[1]!)
		if (!slug) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createDocDetailOgImageHandler(env)({ request, params: { slug } }),
		)
	}

	// /docs/:slug.md
	const docsMdMatch = /^\/docs\/([^/]+)\.md$/.exec(pathname)
	if (docsMdMatch) {
		const slug = decodeSegment(docsMdMatch[1]!)
		if (!slug) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createDocDetailMarkdownHandler(env)({ request, params: { slug } }),
		)
	}

	// /youtube-thumb/:videoId
	const ytMatch = /^\/youtube-thumb\/([^/]+)$/.exec(pathname)
	if (ytMatch) {
		const videoId = decodeSegment(ytMatch[1]!)
		if (!videoId) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createYoutubeThumbHandler(env)({ request, params: { videoId } }),
		)
	}

	return null
}
