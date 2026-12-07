import {
	destroyAuthCookie,
	isSecureRequest,
	setAuthSessionSecret,
} from '#app/auth-session.ts'
import { accountCreditsRedirectUrl } from '#app/handlers/account-credits.ts'
import { personalUsageSlug } from '#app/handlers/account-usage.ts'
import { resolveLegacyGuidesLocation } from '#app/handlers/legacy-guides-redirect.ts'
import { resolveLegacyOrgConnectionsLocation } from '#app/handlers/legacy-org-connections-redirect.ts'
import { loadResolvedRequestAuth } from '#app/request-auth-cache.ts'
import { orgResourcePathForAccountPath } from '#universal/org-pages.ts'
import {
	loadOrgBindingForPerson,
	PersonalOrgBindingMissingError,
} from '#worker/orgs/repo.ts'
import {
	HttpRouteAuthenticationError,
	type HttpRouteContext,
	methodNotAllowed,
	resolveWebsiteReadContext,
} from './types.ts'

const orgConnectionsRedirectPattern = /^\/@[^/]+\/-\/connections(?:\/.*)?$/

const legacyAccountAliasPatterns: ReadonlyArray<RegExp> = [
	/^\/account\/waiting\/?$/,
	/^\/account\/billing(?:\/success)?\/?$/,
	/^\/account\/packages\/?$/,
	/^\/account\/connections(?:\/new(?:\/[^/]+)?|\/usage)?\/?$/,
	/^\/account\/agents(?:\/new(?:\/[^/]+)?|\/usage)?\/?$/,
	/^\/account\/activity(?:\/[^/]+)?\/?$/,
	/^\/account\/email(?:\/[^/]+)?\/?$/,
	/^\/account\/integrations(?:\/approve|\/apps\/[^/]+|\/[^/]+)?\/?$/,
	/^\/account\/jobs(?:\/[^/]+)?\/?$/,
	/^\/account\/mcp-servers(?:\/new|\/[^/]+)?\/?$/,
	/^\/account\/memories(?:\/[^/]+)?\/?$/,
	/^\/account\/secret-providers(?:\/approve)?\/?$/,
	/^\/account\/secrets(?:\/approve|\/new|\/package\/[^/]+\/[^/]+|\/session\/[^/]+\/[^/]+|\/user\/[^/]+)?\/?$/,
	/^\/account\/webhooks\/?$/,
	/^\/account\/workflows(?:\/[^/]+)?\/?$/,
]

function isLegacyAccountOrgAliasPath(pathname: string) {
	return legacyAccountAliasPatterns.some((pattern) => pattern.test(pathname))
}

async function handleAccountCreditsRedirect(
	request: Request,
	env: Env,
	url: URL,
): Promise<Response> {
	const href = `${url.pathname}${url.search}`
	try {
		const { user, setCookie } = await resolveWebsiteReadContext(request, env)
		const slug = await personalUsageSlug(env, user)
		const headers = new Headers({
			Location: accountCreditsRedirectUrl(url.href, slug),
			'Cache-Control': 'private, no-store',
		})
		if (setCookie) headers.append('Set-Cookie', setCookie)
		return new Response(null, { status: 302, headers })
	} catch (error) {
		if (error instanceof HttpRouteAuthenticationError) {
			return new Response(null, {
				status: 302,
				headers: {
					Location: `/login?redirectTo=${encodeURIComponent(href)}`,
					'Cache-Control': 'private, no-store',
				},
			})
		}
		throw error
	}
}

async function handleLegacyAccountOrgAlias(
	request: Request,
	env: Env,
	url: URL,
): Promise<Response> {
	setAuthSessionSecret(env.COOKIE_SECRET)
	const href = `${url.pathname}${url.search}`
	const headers = new Headers({ 'Cache-Control': 'no-store' })
	const { user, setCookie } = await loadResolvedRequestAuth(request, env)
	const cookie = user?.accountDeleting
		? await destroyAuthCookie(isSecureRequest(request))
		: setCookie
	if (cookie) headers.append('Set-Cookie', cookie)
	if (!user || user.accountSuspended || user.accountDeleting) {
		headers.set('Location', `/login?redirectTo=${encodeURIComponent(href)}`)
		return new Response(null, { status: 302, headers })
	}
	let personal: Awaited<ReturnType<typeof loadOrgBindingForPerson>>
	try {
		personal = await loadOrgBindingForPerson(env.APP_DB, user.mcpUser.userId)
	} catch (error) {
		if (error instanceof PersonalOrgBindingMissingError) {
			return new Response('Not found', { status: 404, headers })
		}
		throw error
	}
	if (!personal.org.slug) {
		return new Response('Not found', { status: 404, headers })
	}
	const path = orgResourcePathForAccountPath(
		url.pathname.replace(/^\/account\/connections(?=\/|$)/, '/account/agents'),
		personal.org.slug,
	)
	if (!path) return new Response('Not found', { status: 404, headers })
	headers.set('Location', `${path}${url.search}`)
	return new Response(null, { status: 302, headers })
}

export async function dispatchLegacyRedirectRoute({
	request,
	env,
	url,
}: HttpRouteContext): Promise<Response | null> {
	const pathname = url.pathname
	const method = request.method.toUpperCase()

	// /guides, /guides.json, /guides.md, /guides/*
	if (
		pathname === '/guides' ||
		pathname === '/guides.json' ||
		pathname === '/guides.md' ||
		pathname.startsWith('/guides/')
	) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		return new Response(null, {
			status: 308,
			headers: {
				Location: resolveLegacyGuidesLocation(url),
				'Cache-Control': 'public, max-age=3600',
			},
		})
	}

	// /@:orgSlug/-/connections and /@:orgSlug/-/connections/*
	if (orgConnectionsRedirectPattern.test(pathname)) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		const location = resolveLegacyOrgConnectionsLocation(url)
		return new Response(null, {
			status: location ? 301 : 404,
			headers: location
				? { Location: location, 'Cache-Control': 'public, max-age=3600' }
				: {},
		})
	}

	// /account/credits -> /@<personalSlug>/-/usage#credits
	if (pathname === '/account/credits' || pathname === '/account/credits/') {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		return handleAccountCreditsRedirect(request, env, url)
	}

	// Permanent: /account/* org-scoped bookmarks redirect to /@<slug>/-/* so existing links never break.
	if (isLegacyAccountOrgAliasPath(pathname)) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		return handleLegacyAccountOrgAlias(request, env, url)
	}

	return null
}
