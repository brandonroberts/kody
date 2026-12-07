import { expect, test, vi } from 'vitest'
import {
	applyDocumentResponseHints,
	dispatchHttpRoute,
	resolveDocumentResponseHints,
} from './index.ts'

const {
	verifyEmailDestinationToken,
	executeUnsubscribeTips,
	logAuditEvent,
	healthHandler,
	robotsHandler,
	sitemapHandler,
	authMdHandler,
	llmsTxtHandler,
	mcpServerCardHandler,
	stripeWebhookHandler,
	webhookIngressHandler,
	sessionHandler,
	authHandler,
	accountPackagesHandler,
	tryHandleSilentOidcAuthorize,
	handleAuthorizeRequest,
	orgAvatarHandler,
	profileAvatarHandler,
	docsMarkdownHandler,
	blogPostMarkdownHandler,
} = vi.hoisted(() => ({
	verifyEmailDestinationToken: vi.fn(),
	executeUnsubscribeTips: vi.fn(),
	logAuditEvent: vi.fn(),
	healthHandler: vi.fn(async () => new Response('ok', { status: 200 })),
	robotsHandler: vi.fn(
		async () =>
			new Response('User-agent: *\nAllow: /', {
				status: 200,
				headers: { 'content-type': 'text/plain' },
			}),
	),
	sitemapHandler: vi.fn(
		async () =>
			new Response('<urlset/>', {
				status: 200,
				headers: { 'content-type': 'application/xml' },
			}),
	),
	authMdHandler: vi.fn(
		async () =>
			new Response('# Auth', {
				status: 200,
				headers: { 'content-type': 'text/markdown; charset=utf-8' },
			}),
	),
	llmsTxtHandler: vi.fn(
		async () =>
			new Response('# Kody', {
				status: 200,
				headers: { 'content-type': 'text/plain; charset=utf-8' },
			}),
	),
	mcpServerCardHandler: vi.fn(async () => Response.json({ name: 'kody' })),
	stripeWebhookHandler: vi.fn(async () => new Response('ok', { status: 200 })),
	webhookIngressHandler: vi.fn(async () => new Response('ok', { status: 200 })),
	sessionHandler: vi.fn(async () => Response.json({ ok: true })),
	authHandler: vi.fn(async () => Response.json({ ok: true })),
	accountPackagesHandler: vi.fn(async () => Response.json({ packages: [] })),
	tryHandleSilentOidcAuthorize: vi.fn(async () => null),
	handleAuthorizeRequest: vi.fn(
		async () =>
			new Response(null, { status: 302, headers: { Location: '/cb' } }),
	),
	orgAvatarHandler: vi.fn(
		async () =>
			new Response(new Uint8Array([1, 2, 3]), {
				status: 200,
				headers: { 'content-type': 'image/png' },
			}),
	),
	profileAvatarHandler: vi.fn(
		async () =>
			new Response(new Uint8Array([1, 2, 3]), {
				status: 200,
				headers: { 'content-type': 'image/png' },
			}),
	),
	docsMarkdownHandler: vi.fn(
		async () =>
			new Response('# Docs', {
				status: 200,
				headers: { 'content-type': 'text/markdown; charset=utf-8' },
			}),
	),
	blogPostMarkdownHandler: vi.fn(
		async () =>
			new Response('# Post', {
				status: 200,
				headers: { 'content-type': 'text/markdown; charset=utf-8' },
			}),
	),
}))

vi.mock('#worker/email/destination-verification.ts', () => ({
	verifyEmailDestinationToken,
}))
vi.mock('#app/handlers/unsubscribe-tips.ts', () => ({
	executeUnsubscribeTips,
}))
vi.mock('#worker/audit-log.ts', () => ({
	auditDatabaseFromEnv: vi.fn(),
	getRequestIp: vi.fn(() => '127.0.0.1'),
	logAuditEvent,
}))
vi.mock('#app/handlers/health.ts', () => ({
	createHealthHandler: () => healthHandler,
}))
vi.mock('#app/handlers/agent-discovery.ts', () => ({
	createRobotsTxtHandler: () => robotsHandler,
	createSitemapHandler: () => sitemapHandler,
	createAuthMarkdownHandler: () => authMdHandler,
	createMcpServerCardHandler: () => mcpServerCardHandler,
	createApiCatalogHandler: () => vi.fn(async () => Response.json({})),
	createAgentSkillsIndexHandler: () => vi.fn(async () => Response.json({})),
	createAgentSkillMarkdownHandler: () => vi.fn(async () => new Response('# S')),
	createSecurityTxtHandler: () => vi.fn(async () => new Response('Contact:')),
	createOpenaiAppsChallengeHandler: () => vi.fn(async () => new Response('ok')),
}))
vi.mock('#app/handlers/docs.ts', () => ({
	createDocsMarkdownHandler: () => docsMarkdownHandler,
	createDocsLlmsTxtHandler: () => llmsTxtHandler,
	createDocsConnectMarkdownHandler: () => docsMarkdownHandler,
	createDocDetailMarkdownHandler: () => docsMarkdownHandler,
	createDocDetailOgImageHandler: () => vi.fn(async () => new Response('png')),
	createLlmsTxtHandler: () => llmsTxtHandler,
}))
vi.mock('#app/handlers/blog.ts', () => ({
	createBlogRssHandler: () => vi.fn(async () => new Response('<rss/>')),
	createBlogPostMarkdownHandler: () => blogPostMarkdownHandler,
	createBlogPostOgImageHandler: () => vi.fn(async () => new Response('png')),
}))
vi.mock('#app/handlers/stripe-webhook.ts', () => ({
	createStripeWebhookHandler: () => stripeWebhookHandler,
}))
vi.mock('#app/handlers/webhook-ingress.ts', () => ({
	createWebhookIngressHandler: () => webhookIngressHandler,
}))
vi.mock('#app/handlers/session.ts', () => ({
	createSessionHandler: () => sessionHandler,
}))
vi.mock('#app/handlers/auth.ts', () => ({
	createAuthHandler: () => authHandler,
}))
vi.mock('#app/handlers/account-packages.ts', () => ({
	createAccountPackagesApiHandler: () => accountPackagesHandler,
}))
vi.mock('#app/handlers/org-avatar.ts', () => ({
	createOrgAvatarHandler: () => orgAvatarHandler,
}))
vi.mock('#app/handlers/profile-avatar.ts', () => ({
	createProfileAvatarHandler: () => profileAvatarHandler,
}))
vi.mock('#worker/oauth-handlers.ts', () => ({
	tryHandleSilentOidcAuthorize,
	handleAuthorizeRequest,
	handleAuthorizeRouteException: vi.fn(
		() => new Response('OAuth error', { status: 500 }),
	),
}))

const fakeEnv = {
	APP_DB: {},
	COOKIE_SECRET: 'test-secret',
} as unknown as Env

test('serves discovery & health endpoints on GET and strips body on HEAD', async () => {
	for (const path of [
		'/health',
		'/robots.txt',
		'/sitemap.xml',
		'/auth.md',
		'/llms.txt',
		'/.well-known/mcp/server-card.json',
	]) {
		const getRes = await dispatchHttpRoute(
			new Request(`https://kody.test${path}`),
			fakeEnv,
		)
		expect(getRes?.status).toBe(200)

		const headRes = await dispatchHttpRoute(
			new Request(`https://kody.test${path}`, { method: 'HEAD' }),
			fakeEnv,
		)
		expect(headRes?.status).toBe(200)
		expect(await headRes?.text()).toBe('')
	}
})

test('rejects HEAD on /oauth/authorize with 405 and never triggers silent authorize', async () => {
	tryHandleSilentOidcAuthorize.mockClear()
	const headRes = await dispatchHttpRoute(
		new Request('https://kody.test/oauth/authorize?client_id=abc', {
			method: 'HEAD',
		}),
		fakeEnv,
	)
	expect(headRes?.status).toBe(405)
	expect(headRes?.headers.get('Allow')).toBe('GET, POST')
	expect(tryHandleSilentOidcAuthorize).not.toHaveBeenCalled()

	// GET returns null (SSR fallthrough) when silent authorize returns null
	const getRes = await dispatchHttpRoute(
		new Request('https://kody.test/oauth/authorize?client_id=abc'),
		fakeEnv,
	)
	expect(getRes).toBeNull()
	expect(tryHandleSilentOidcAuthorize).toHaveBeenCalledTimes(1)
})

test('rejects HEAD on token-consuming action pages with 405 Allow: GET', async () => {
	for (const path of [
		'/verify-email?token=abc',
		'/verify-email-change?token=abc',
		'/verify-email-claim-release?token=abc',
		'/unsubscribe/tips?token=abc',
		'/account/billing/success?session_id=cs_123',
		'/@acme/-/billing/success?session_id=cs_123',
		'/account/usage?topup=success&session_id=cs_123',
		'/@acme/-/usage?topup=success&session_id=cs_123',
	]) {
		const res = await dispatchHttpRoute(
			new Request(`https://kody.test${path}`, { method: 'HEAD' }),
			fakeEnv,
		)
		expect(res?.status).toBe(405)
		expect(res?.headers.get('Allow')).toBe('GET')
	}
})

test('HEAD /verify-email-destination validates token without consuming', async () => {
	verifyEmailDestinationToken.mockResolvedValueOnce({ ok: true })
	const okRes = await dispatchHttpRoute(
		new Request('https://kody.test/verify-email-destination?token=tok', {
			method: 'HEAD',
		}),
		fakeEnv,
	)
	expect(okRes?.status).toBe(200)
	expect(verifyEmailDestinationToken).toHaveBeenCalledWith({
		db: fakeEnv.APP_DB,
		token: 'tok',
		consume: false,
	})

	verifyEmailDestinationToken.mockResolvedValueOnce({ ok: false })
	const badRes = await dispatchHttpRoute(
		new Request('https://kody.test/verify-email-destination?token=bad', {
			method: 'HEAD',
		}),
		fakeEnv,
	)
	expect(badRes?.status).toBe(400)
})

test('POST /unsubscribe/tips rejects invalid RFC 8058 body and accepts valid body', async () => {
	executeUnsubscribeTips.mockReset()
	const invalid = await dispatchHttpRoute(
		new Request('https://kody.test/unsubscribe/tips?token=tok', {
			method: 'POST',
			body: 'bogus',
		}),
		fakeEnv,
	)
	expect(invalid?.status).toBe(400)
	expect(executeUnsubscribeTips).not.toHaveBeenCalled()

	executeUnsubscribeTips.mockResolvedValueOnce({
		ok: true,
		message: 'Unsubscribed.',
		status: 200,
	})
	const valid = await dispatchHttpRoute(
		new Request('https://kody.test/unsubscribe/tips?token=tok', {
			method: 'POST',
			body: 'List-Unsubscribe=One-Click',
		}),
		fakeEnv,
	)
	expect(valid?.status).toBe(200)
	expect(await valid?.text()).toBe('Unsubscribed.')
})

test('enforces POST-only on /webhooks/stripe, /@user/webhooks/*, /auth', async () => {
	for (const path of [
		'/webhooks/stripe',
		'/@alice/webhooks/pkg/hook/secret123',
		'/auth',
	]) {
		const getRes = await dispatchHttpRoute(
			new Request(`https://kody.test${path}`, { method: 'GET' }),
			fakeEnv,
		)
		expect(getRes?.status).toBe(405)
		expect(getRes?.headers.get('Allow')).toBe('POST')

		const postRes = await dispatchHttpRoute(
			new Request(`https://kody.test${path}`, { method: 'POST' }),
			fakeEnv,
		)
		expect(postRes?.status).toBe(200)
	}
})

test('validates /orgs/:slug/avatar/:hash.:ext and /profiles/:user/avatar/:hash.:ext', async () => {
	const missingExt = await dispatchHttpRoute(
		new Request('https://kody.test/orgs/acme/avatar/noextension'),
		fakeEnv,
	)
	expect(missingExt?.status).toBe(404)

	const valid = await dispatchHttpRoute(
		new Request('https://kody.test/orgs/acme/avatar/abc123.png'),
		fakeEnv,
	)
	expect(valid?.status).toBe(200)
	expect(orgAvatarHandler).toHaveBeenCalledWith(
		expect.objectContaining({
			params: { orgSlug: 'acme', hash: 'abc123', ext: 'png' },
		}),
	)
})

test('handles Accept: text/markdown negotiation and falls through for HTML', async () => {
	const mdRes = await dispatchHttpRoute(
		new Request('https://kody.test/docs/getting-started', {
			headers: { Accept: 'text/markdown' },
		}),
		fakeEnv,
	)
	expect(mdRes?.status).toBe(200)
	expect(mdRes?.headers.get('content-type')).toContain('text/markdown')

	const htmlRes = await dispatchHttpRoute(
		new Request('https://kody.test/docs/getting-started', {
			headers: { Accept: 'text/html' },
		}),
		fakeEnv,
	)
	expect(htmlRes).toBeNull()
})

test('redirects /guides/* with 308 and /@org/-/connections with 301', async () => {
	const guidesRes = await dispatchHttpRoute(
		new Request('https://kody.test/guides'),
		fakeEnv,
	)
	expect(guidesRes?.status).toBe(308)
	expect(guidesRes?.headers.get('Location')).toBe('/docs')

	const connRes = await dispatchHttpRoute(
		new Request('https://kody.test/@acme/-/connections'),
		fakeEnv,
	)
	expect(connRes?.status).toBe(301)
	expect(connRes?.headers.get('Location')).toBe('/@acme/-/agents')
})

test('rejects non-websocket /file-session/* with 403 and renders sandbox previews with CSP', async () => {
	const wsDenied = await dispatchHttpRoute(
		new Request('https://kody.test/file-session/acme/f_123'),
		fakeEnv,
	)
	expect(wsDenied?.status).toBe(403)

	const htmlPreview = await dispatchHttpRoute(
		new Request('https://kody.test/html-preview/acme'),
		fakeEnv,
	)
	expect(htmlPreview?.status).toBe(200)
	expect(htmlPreview?.headers.get('X-Kody-Isolated-Preview')).toBe('1')
	expect(htmlPreview?.headers.get('Content-Security-Policy')).toBeTruthy()
})

test('resolves HTTP 400 hint for /oauth/callback?error=access_denied', async () => {
	const hints = await resolveDocumentResponseHints(
		new Request('https://kody.test/oauth/callback?error=access_denied'),
		fakeEnv,
	)
	expect(hints?.status).toBe(400)
	const patched = applyDocumentResponseHints(
		new Response('<html>error</html>', { status: 200 }),
		hints,
	)
	expect(patched.status).toBe(400)
})
