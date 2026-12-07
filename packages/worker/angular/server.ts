import { AsyncLocalStorage } from 'node:async_hooks'
import { CSP_NONCE, type Provider } from '@angular/core'
import { renderApplication } from '@angular/platform-server'
import { getAppBaseUrl } from '#worker/app-base-url.ts'
import {
	roundTripServerTiming,
	roundTripTraceHeader,
	roundTripTraceHeaderName,
} from '#worker/binding-round-trip-timing.ts'
import { d1RoundTripServerTiming } from '#worker/d1-round-trip-timing.ts'
import { deferWork } from '#worker/deferred-work.ts'
import {
	collectServerTiming,
	getRequestContext,
	recordServerTiming,
} from '#worker/request-context.ts'
import { applyServerTimingHeader } from '#worker/server-timing.ts'
import { withProtocolAccountWriteLease } from '#app/account-write-lease-middleware.ts'
import type { AnonymousDocumentCachePolicy } from '#app/anonymous-html-cache.ts'
import { serveAnonymousHtmlFromCache } from '#app/anonymous-html-edge-cache.ts'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { isNonProductionRuntime } from '#app/deployment-env.ts'
import {
	d1UnavailableRetryAfterSeconds,
	isD1UnavailableDocumentFailure,
} from '#app/document-error-log.ts'
import { getEnv } from '#app/env.ts'
import { withVaryAccept } from '#app/markdown-negotiation.ts'
import { secureNativeResponse } from '#app/native-response-envelope.ts'
import { applyReferralCookie } from '#app/referral-cookie-middleware.ts'
import { loadResolvedRequestAuth } from '#app/request-auth-cache.ts'
import {
	deploySkewBuildMetaName,
	normalizeDeploySkewBuildId,
} from '#universal/deploy-skew.ts'
import { CANONICAL_ORIGIN_META_NAME } from '#universal/document-head-markers.ts'
import { homeSoftwareApplicationJsonLdScriptText } from '#universal/home-json-ld.ts'
import { isPlainDocumentSearch } from '#universal/limited-browser.ts'
import { isOnlyPermissionDenied } from '#universal/permission-denied.ts'
import { KODY_RESPONSE_STATE, type KodySsrResponseState } from './app.routes.ts'
import {
	applyDocumentResponseHints,
	dispatchHttpRoute,
	resolveDocumentResponseHints,
} from './http-routes/index.ts'
import { isMarkdownNegotiablePath } from './http-routes/markdown-negotiation.ts'
import {
	bootstrapServerApp,
	KODY_DOCUMENT_FAILURE,
	KODY_SERVER_ENV,
	KODY_SERVER_REQUEST,
} from './main.server.ts'
import {
	DIRECT_RPC_INVOKER,
	type DirectRpcInvoker,
	PAGE_QUERY_SERVER_HOOKS,
	setServerDirectRpcInvokerResolver,
	setServerDocumentActorResolver,
} from './core/index.ts'
import {
	dispatchRpcRequest,
	DOCUMENT_ACTOR_META_NAME,
	invokeServerFnDirect,
	isRpcRequest,
	RpcRedirectError,
} from './server/rpc.ts'
import { isolateMemo } from '#worker/isolate-memo.ts'
import clientManifest from 'virtual:kody-angular-client-manifest'

const ensureServerFnsRegistered = isolateMemo(() =>
	import('./server/handlers/index.ts').then((mod) =>
		mod.registerAllServerFns(),
	),
)

const directRpcInvokerStorage = new AsyncLocalStorage<DirectRpcInvoker>()
setServerDirectRpcInvokerResolver(
	() => directRpcInvokerStorage.getStore() ?? null,
)

const documentActorStorage = new AsyncLocalStorage<string | null>()
setServerDocumentActorResolver(() => documentActorStorage.getStore() ?? null)

function escapeHtmlAttr(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('"', '&quot;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
}

/**
 * Protocol-level browser origin check matching Kody's Start `protocolCsrf`.
 * Externally invoked webhooks and unauthenticated protocol POSTs bypass it;
 * CLI clients without browser origin headers remain allowed.
 */
function verifyProtocolCsrf(request: Request): Response | null {
	if (['GET', 'HEAD', 'OPTIONS'].includes(request.method.toUpperCase())) {
		return null
	}
	const pathname = new URL(request.url).pathname
	if (
		pathname === '/webhooks/stripe' ||
		/^\/@[^/]+\/webhooks\/[^/]+\/[^/]+\/[^/]+$/.test(pathname) ||
		pathname === '/sentry-tunnel' ||
		pathname === '/unsubscribe/tips'
	) {
		return null
	}
	const secFetchSite = request.headers
		.get('Sec-Fetch-Site')
		?.trim()
		.toLowerCase()
	if (
		secFetchSite &&
		secFetchSite !== 'same-origin' &&
		secFetchSite !== 'none'
	) {
		return new Response('Cross-origin request rejected', {
			status: 403,
			headers: { 'Cache-Control': 'no-store' },
		})
	}
	const origin = request.headers.get('Origin')?.trim()
	if (origin && origin !== new URL(request.url).origin) {
		return new Response('Cross-origin request rejected', {
			status: 403,
			headers: { 'Cache-Control': 'no-store' },
		})
	}
	return null
}

function resolveAnonymousDocumentPolicy(
	pathname: string,
): AnonymousDocumentCachePolicy | undefined {
	if (
		pathname === '/' ||
		pathname === '/pricing' ||
		pathname === '/faq' ||
		pathname === '/about' ||
		pathname === '/privacy' ||
		pathname === '/terms' ||
		pathname === '/security' ||
		pathname === '/download' ||
		pathname === '/login' ||
		pathname === '/signup' ||
		pathname === '/docs' ||
		pathname.startsWith('/docs/') ||
		pathname === '/blog' ||
		pathname.startsWith('/blog/') ||
		pathname === '/features' ||
		pathname.startsWith('/features/')
	) {
		return 'marketing'
	}
	if (
		pathname === '/community' ||
		pathname.startsWith('/community/') ||
		(pathname.startsWith('/@') && !pathname.includes('/-/'))
	) {
		return 'visibility'
	}
	return undefined
}

function buildDocumentShellHtml(input: {
	pathname: string
	search: string
	nonce: string
	actorKey: string | null
	buildId: string | null
	canonicalOrigin: string
}): string {
	const plainDocument = isPlainDocumentSearch(input.search)
	const homeJsonLd =
		input.pathname === '/'
			? `<script nonce="${escapeHtmlAttr(input.nonce)}" type="application/ld+json">${homeSoftwareApplicationJsonLdScriptText()}</script>`
			: ''
	const buildMeta = input.buildId
		? `<meta name="${deploySkewBuildMetaName}" content="${escapeHtmlAttr(input.buildId)}">`
		: ''
	const styleHrefSet = new Set<string>([
		'/styles.css',
		...clientManifest.styles,
	])
	const styleTags = Array.from(styleHrefSet)
		.map((href) => `<link rel="stylesheet" href="${escapeHtmlAttr(href)}">`)
		.join('')
	const preloadTags = plainDocument
		? ''
		: clientManifest.preloads
				.map(
					(href) => `<link rel="modulepreload" href="${escapeHtmlAttr(href)}">`,
				)
				.join('')
	const scriptTags = plainDocument
		? ''
		: clientManifest.scripts
				.map(
					(src) =>
						`<script type="module" src="${escapeHtmlAttr(src)}" nonce="${escapeHtmlAttr(input.nonce)}"></script>`,
				)
				.join('')

	return [
		'<!DOCTYPE html>',
		'<html lang="en">',
		'<head>',
		'<meta charset="utf-8">',
		'<base href="/">',
		homeJsonLd,
		'<meta name="viewport" content="width=device-width, initial-scale=1">',
		`<meta property="csp-nonce" content="${escapeHtmlAttr(input.nonce)}">`,
		'<link rel="icon" href="/favicon.ico" sizes="32x32">',
		'<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" media="(prefers-color-scheme: light)">',
		'<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" media="(prefers-color-scheme: light)">',
		'<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32-dark.png" media="(prefers-color-scheme: dark)">',
		'<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16-dark.png" media="(prefers-color-scheme: dark)">',
		'<link rel="icon" type="image/svg+xml" href="/favicon.svg">',
		'<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">',
		'<link rel="manifest" href="/site.webmanifest">',
		'<meta name="theme-color" content="#fbf9f6" media="(prefers-color-scheme: light)">',
		'<meta name="theme-color" content="#101211" media="(prefers-color-scheme: dark)">',
		'<script src="/page-init.js"></script>',
		'<link rel="preload" as="font" type="font/woff2" href="/fonts/bricolage-grotesque-latin.woff2" crossorigin="anonymous">',
		'<link rel="preload" as="font" type="font/woff2" href="/fonts/wix-madefor-text-latin.woff2" crossorigin="anonymous">',
		`<meta name="${CANONICAL_ORIGIN_META_NAME}" content="${escapeHtmlAttr(input.canonicalOrigin)}">`,
		`<meta name="kody:actor" content="${escapeHtmlAttr(JSON.stringify(input.actorKey))}">`,
		`<meta name="${DOCUMENT_ACTOR_META_NAME}" content="${escapeHtmlAttr(JSON.stringify(input.actorKey))}">`,
		buildMeta,
		styleTags,
		preloadTags,
		'<title>Kody</title>',
		'</head>',
		'<body>',
		'<app-root></app-root>',
		scriptTags,
		'</body>',
		'</html>',
	].join('')
}

function attachTimingHeaders(
	request: Request,
	env: Env,
	response: Response,
): Response {
	if (response.status === 101) return response
	const headers = new Headers(response.headers)
	applyServerTimingHeader(
		headers,
		collectServerTiming(request, [
			...d1RoundTripServerTiming(getRequestContext(request)?.d1),
			...roundTripServerTiming(getRequestContext(request)?.roundTrips),
		]),
	)
	if (isNonProductionRuntime(env)) {
		headers.set(
			roundTripTraceHeaderName,
			roundTripTraceHeader(getRequestContext(request)?.roundTrips),
		)
	}
	return new Response(response.body, {
		status: response.status,
		statusText: response.statusText,
		headers,
	})
}

export async function renderNativeDocument(
	request: Request,
	env: Env,
	documentFailure?: { status: 403 | 404 | 500 },
	ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response> {
	const bindings = getEnv(env)

	// 1. Typed RPC endpoint (`/_rpc/*`) runs before protocol HTTP routes and SSR.
	if (isRpcRequest(request)) {
		await ensureServerFnsRegistered()
		const rpcResponse = await dispatchRpcRequest(request, bindings)
		return attachTimingHeaders(request, bindings, rpcResponse)
	}

	// 2. Protocol CSRF gate for non-RPC mutating HTTP requests.
	const csrfRejected = verifyProtocolCsrf(request)
	if (csrfRejected) return csrfRejected

	const nonce = crypto.randomUUID().replaceAll('-', '')

	const url = new URL(request.url)
	const cacheWaitUntil = {
		waitUntil: (promise: Promise<unknown>) => {
			if (ctx) {
				ctx.waitUntil(promise)
			} else {
				void deferWork('anonymous-document-cache-write-failed', () => promise)
			}
		},
	}

	// 3. Explicit retained HTTP contracts (45+ endpoints, webhooks, assets, OAuth,
	//    markdown negotiation, token-safe HEAD guards, redirects).
	//    Permanent: external clients and saved links rely on these HTTP routes.
	if (
		!documentFailure &&
		(url.pathname === '/llms.txt' || url.pathname === '/docs/llms.txt') &&
		(request.method === 'GET' || request.method === 'HEAD')
	) {
		const cachedLlms = await serveAnonymousHtmlFromCache(
			request,
			bindings,
			cacheWaitUntil,
			async () => {
				const llmsResponse = await withProtocolAccountWriteLease(
					request,
					bindings,
					() => dispatchHttpRoute(request, bindings, ctx),
				)
				const response =
					llmsResponse ?? new Response('Not found', { status: 404 })
				const secured = secureNativeResponse(
					request,
					response,
					bindings,
					nonce,
					documentFailure,
					'marketing',
				)
				return applyReferralCookie(request, secured)
			},
			{
				policy: 'marketing',
				nonce,
			},
		)
		return attachTimingHeaders(request, bindings, cachedLlms)
	}

	const httpResponse = await withProtocolAccountWriteLease(
		request,
		bindings,
		() => dispatchHttpRoute(request, bindings, ctx),
	)
	if (httpResponse) {
		if (httpResponse.status === 101) return httpResponse
		const secured = secureNativeResponse(
			request,
			httpResponse,
			bindings,
			nonce,
			documentFailure,
		)
		return attachTimingHeaders(
			request,
			bindings,
			applyReferralCookie(request, secured),
		)
	}

	// 4. Angular v22 zoneless SSR document fallback.
	const cachePolicy = documentFailure
		? undefined
		: resolveAnonymousDocumentPolicy(url.pathname)

	const ssrDocument = await serveAnonymousHtmlFromCache(
		request,
		bindings,
		cacheWaitUntil,
		async () => {
			const hints = await resolveDocumentResponseHints(request, bindings)
			setAuthSessionSecret(bindings.COOKIE_SECRET)
			let actorKey: string | null = null
			try {
				const { user } = await loadResolvedRequestAuth(request, bindings)
				actorKey =
					user && !user.accountSuspended && !user.accountDeleting
						? user.mcpUser.userId
						: null
			} catch {
				actorKey = null
			}

			const buildId = normalizeDeploySkewBuildId(
				(bindings as { APP_BUILD_SHA?: string; APP_COMMIT_SHA?: string })
					.APP_BUILD_SHA ??
					(bindings as { APP_COMMIT_SHA?: string }).APP_COMMIT_SHA,
			)
			const canonicalOrigin = getAppBaseUrl({
				env: bindings,
				requestUrl: request.url,
			})

			const documentHtml = buildDocumentShellHtml({
				pathname: url.pathname,
				search: url.search,
				nonce,
				actorKey,
				buildId,
				canonicalOrigin,
			})

			const responseState: KodySsrResponseState = {
				status: documentFailure?.status ?? 200,
				headers: new Headers(),
				errors: [],
			}

			const directInvoker: DirectRpcInvoker = async (id, input) => {
				await ensureServerFnsRegistered()
				try {
					return await invokeServerFnDirect(id, input, {
						request,
						env: bindings,
						responseHeaders: responseState.headers,
					})
				} catch (error) {
					if (error instanceof RpcRedirectError && !responseState.redirectTo) {
						responseState.redirectTo = {
							href: error.redirect.href,
							status: error.redirect.status,
						}
					}
					throw error
				}
			}

			const requestProviders: Array<Provider> = [
				{ provide: KODY_SERVER_REQUEST, useValue: request },
				{ provide: KODY_SERVER_ENV, useValue: bindings },
				{ provide: KODY_RESPONSE_STATE, useValue: responseState },
				{ provide: KODY_DOCUMENT_FAILURE, useValue: documentFailure },
				{
					provide: DIRECT_RPC_INVOKER,
					useValue: directInvoker,
				},
				{
					provide: PAGE_QUERY_SERVER_HOOKS,
					useValue: {
						getRequestReceivedAt: () => getRequestContext(request)?.receivedAt,
						shouldForceStream: () =>
							isNonProductionRuntime(bindings) &&
							request.headers.get('x-kody-perf-stream') === '1',
					},
				},
			]

			const renderedHtml = await recordServerTiming(
				'ssr',
				() =>
					documentActorStorage.run(actorKey, () =>
						directRpcInvokerStorage.run(directInvoker, () =>
							renderApplication(
								(context) => bootstrapServerApp(context, requestProviders),
								{
									document: documentHtml,
									url: request.url,
									allowedHosts: [url.hostname],
									platformProviders: [{ provide: CSP_NONCE, useValue: nonce }],
								},
							),
						),
					),
				request,
			)

			if (responseState.redirectTo) {
				const redirectHeaders = new Headers(responseState.headers)
				redirectHeaders.set('Location', responseState.redirectTo.href)
				const redirectResponse = new Response(null, {
					status: responseState.redirectTo.status,
					headers: redirectHeaders,
				})
				return applyReferralCookie(
					request,
					secureNativeResponse(
						request,
						redirectResponse,
						bindings,
						nonce,
						documentFailure,
					),
				)
			}

			const denied = isOnlyPermissionDenied(responseState.errors)
			const unavailable =
				!denied &&
				isD1UnavailableDocumentFailure(
					responseState.errors.map((error) => ({ status: 'error', error })),
				)
			const status = denied
				? 403
				: unavailable
					? 503
					: (documentFailure?.status ?? responseState.status)

			const headers = new Headers(responseState.headers)
			headers.set('Content-Type', 'text/html; charset=utf-8')
			if (unavailable) {
				headers.set('Retry-After', String(d1UnavailableRetryAfterSeconds))
			}

			let rawResponse: Response = new Response(renderedHtml, {
				status,
				headers,
			})
			rawResponse = applyDocumentResponseHints(rawResponse, hints)
			if (isMarkdownNegotiablePath(url.pathname)) {
				rawResponse = withVaryAccept(rawResponse)
			}

			const secured = secureNativeResponse(
				request,
				rawResponse,
				bindings,
				nonce,
				documentFailure,
				cachePolicy,
			)
			if (secured.headers.has('Set-Cookie')) {
				secured.headers.set('Cache-Control', 'no-store')
			}
			return applyReferralCookie(request, secured)
		},
		{
			policy: cachePolicy,
			nonce,
		},
	)

	return attachTimingHeaders(request, bindings, ssrDocument)
}

export const serverHandler = {
	fetch: (request: Request, env: Env, ctx?: ExecutionContext) =>
		renderNativeDocument(request, env, undefined, ctx),
}
