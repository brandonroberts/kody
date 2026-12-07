import { dispatchActionPageRoute } from './action-pages.ts'
import { dispatchAssetsAndAccountRoute } from './assets-and-account.ts'
import {
	dispatchAuthAndProtocolRoute,
	resolveAuthDocumentHints,
} from './auth-and-protocols.ts'
import { dispatchDiscoveryAndContentRoute } from './discovery-and-content.ts'
import { dispatchFilesAndPreviewsRoute } from './files-and-previews.ts'
import { dispatchLegacyRedirectRoute } from './legacy-redirects.ts'
import { dispatchMarkdownNegotiation } from './markdown-negotiation.ts'
import type { DocumentResponseHints, HttpRouteContext } from './types.ts'

export { rejectActionPageHead } from './action-pages.ts'
export { handleAccountMemoriesExport } from './assets-and-account.ts'
export { handleOAuthAuthorizePost } from './auth-and-protocols.ts'
export {
	HttpRouteAuthenticationError,
	methodNotAllowed,
	requestWantsJson,
	resolveWebsiteReadContext,
	stripHeadBody,
	type DocumentResponseHints,
	type HttpRouteContext,
	type HttpWebsiteContext,
} from './types.ts'

/**
 * Explicit Fetch HTTP router for all 45+ retained HTTP contracts, protocol
 * endpoints, token-safe HEAD guards, `Accept: text/markdown` negotiation, and
 * permanent bookmark redirects.
 * Permanent: external crawlers, OAuth/webhook providers, and bookmarked links
 * depend on these stable URLs.
 *
 * Returns a `Response` when handled directly, or `null` to fall through to
 * Angular SSR document rendering.
 */
export async function dispatchHttpRoute(
	request: Request,
	env: Env,
	ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response | null> {
	const context: HttpRouteContext = {
		request,
		env,
		url: new URL(request.url),
		ctx,
	}

	// 1. Token-safe HEAD rejections & RFC 8058 unsubscribe POST run first so
	//    link checkers probing /account/billing/success or /verify-email never
	//    fall through to redirects or loaders.
	const actionResponse = await dispatchActionPageRoute(context)
	if (actionResponse) return actionResponse

	// 2. Discovery, health, feeds, markdown files, OG images, Sentry tunnel, /download.
	const discoveryResponse = await dispatchDiscoveryAndContentRoute(context)
	if (discoveryResponse) return discoveryResponse

	// 3. Account exports, retained packages.json, MCP logos/callbacks, community &
	//    package raw/assets/icons/OG, integration/provider logos, avatars.
	const assetResponse = await dispatchAssetsAndAccountRoute(context)
	if (assetResponse) return assetResponse

	// 4. Webhooks, /auth, /session, /desktop/session, OAuth & device protocols,
	//    plain HTML form POSTs (ADR 0094), newsletter, guest/agent claim.
	const authResponse = await dispatchAuthAndProtocolRoute(context)
	if (authResponse) return authResponse

	// 5. File assets, shared file assets, file-session WebSocket (101), sandbox previews.
	const filesResponse = await dispatchFilesAndPreviewsRoute(context)
	if (filesResponse) return filesResponse

	// 6. Accept: text/markdown negotiation on public document routes.
	const markdownResponse = await dispatchMarkdownNegotiation(context)
	if (markdownResponse) return markdownResponse

	// 7. Permanent: bookmark/SEO redirects (/guides/*, /@org/-/connections/*,
	//    /account/credits, /account/waiting -> /@org/-/waiting, etc.).
	const redirectResponse = await dispatchLegacyRedirectRoute(context)
	if (redirectResponse) return redirectResponse

	return null
}

/**
 * Optional post-SSR response status/header hints for routes that fall through
 * `dispatchHttpRoute` to Angular SSR (e.g. `/oauth/callback?error=...` -> 400,
 * device sign-in `Refresh` headers).
 */
export async function resolveDocumentResponseHints(
	request: Request,
	env: Env,
): Promise<DocumentResponseHints | null> {
	return resolveAuthDocumentHints(request, env)
}

export function applyDocumentResponseHints(
	response: Response,
	hints: DocumentResponseHints | null,
): Response {
	if (!hints || response.status === 101) return response
	const status = hints.status ?? response.status
	const hasHeaderChanges =
		hints.headers != null && Object.keys(hints.headers).length > 0
	if (status === response.status && !hasHeaderChanges) return response
	const headers = new Headers(response.headers)
	if (hints.headers) {
		for (const [key, value] of Object.entries(hints.headers)) {
			headers.set(key, value)
		}
	}
	return new Response(response.body, {
		status,
		statusText: response.statusText,
		headers,
	})
}
