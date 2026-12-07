import {
	destroyAuthCookie,
	isSecureRequest,
	setAuthSessionSecret,
} from '#app/auth-session.ts'
import { accountCreditsRedirectUrl } from '#app/handlers/account-credits.ts'
import { personalUsageSlug } from '#app/handlers/account-usage.ts'
import { signupOrgCredentialCreateHref } from '#app/handlers/connect-credential.ts'
import { resolveLegacyGuidesLocation } from '#app/handlers/legacy-guides-redirect.ts'
import { resolveLegacyOrgConnectionsLocation } from '#app/handlers/legacy-org-connections-redirect.ts'
import { loadResolvedRequestAuth } from '#app/request-auth-cache.ts'
import { credentialRedirectFor } from '#universal/credential-redirects.ts'
import { readOnboardingAgentSegment } from '#universal/onboarding-process.ts'
import {
	orgResourcePath,
	orgResourcePathForAccountPath,
} from '#universal/org-pages.ts'
import {
	loadOrgBindingForPerson,
	PersonalOrgBindingMissingError,
} from '#worker/orgs/repo.ts'
import {
	decodeSegment,
	HttpRouteAuthenticationError,
	type HttpRouteContext,
	methodNotAllowed,
	resolveWebsiteReadContext,
} from './types.ts'

const orgConnectionsRedirectPattern = /^\/@[^/]+\/-\/connections(?:\/.*)?$/
const orgSecretsNewPattern = /^\/@([^/]+)\/-\/secrets\/new\/?$/
const onboardingStep1AgentPattern = /^\/onboarding\/step-1\/([^/]+)\/?$/
const onboardingStep2ServicePattern = /^\/onboarding\/step-2\/([^/]+)\/?$/
const onboardingStep3AgentPattern = /^\/onboarding\/step-3\/([^/]+)\/?$/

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

async function handleAuthenticatedRedirect(
	request: Request,
	env: Env,
	url: URL,
	resolveLocation: (
		user: Awaited<ReturnType<typeof resolveWebsiteReadContext>>['user'],
	) => string,
): Promise<Response> {
	const href = `${url.pathname}${url.search}`
	try {
		const { user, setCookie } = await resolveWebsiteReadContext(request, env)
		const headers = new Headers({
			Location: resolveLocation(user),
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

function buildOrgSecretsNewRedirect(orgSegment: string, url: URL): string {
	const params = new URLSearchParams()
	params.set('kind', 'secret')
	for (const [key, value] of url.searchParams) {
		if (key === 'kind' || key === 'org' || key === 'hosts') continue
		const mappedKey =
			key === 'allowed-host'
				? 'allowedHosts'
				: key === 'package' || key === 'package_id'
					? 'allowedPackages'
					: key
		params.append(mappedKey, value)
	}
	return `/@${orgSegment}/-/credentials/new?${params.toString()}`
}

function resolveOnboardingCanonicalRedirect(url: URL): string | null {
	const pathname = url.pathname
	if (pathname === '/onboarding' || pathname === '/onboarding/') {
		return `/onboarding/step-1${url.search}`
	}
	const step1Match = onboardingStep1AgentPattern.exec(pathname)
	if (step1Match) {
		const agent = decodeSegment(step1Match[1]!)
		if (!agent || readOnboardingAgentSegment(agent) === null) {
			return `/onboarding/step-1${url.search}`
		}
		return null
	}
	if (onboardingStep2ServicePattern.test(pathname)) {
		return `/onboarding/step-2${url.search}`
	}
	const step3Match = onboardingStep3AgentPattern.exec(pathname)
	if (step3Match) {
		const agent = decodeSegment(step3Match[1]!)
		const parsed = agent ? readOnboardingAgentSegment(agent) : null
		if (parsed === null || parsed === 'other') {
			return `/onboarding/step-3${url.search}`
		}
		return null
	}
	return null
}

export async function dispatchLegacyRedirectRoute({
	request,
	env,
	url,
}: HttpRouteContext): Promise<Response | null> {
	const pathname = url.pathname
	const method = request.method.toUpperCase()

	// Retired feature pages -> permanent 301 to /features/credentials preserving query attribution.
	if (
		pathname === '/features/secrets' ||
		pathname === '/features/integrations'
	) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		return new Response(null, {
			status: 301,
			headers: {
				Location: `/features/credentials${url.search}`,
				'Cache-Control': 'public, max-age=3600',
			},
		})
	}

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

	// Permanent: saved bookmarks and pre-credentials links for /connect/secret-set, /@org/-/secrets, and /@org/-/mcp-servers redirect to Credentials.
	if (method === 'GET' || method === 'HEAD') {
		const credentialHref = credentialRedirectFor(url)
		if (credentialHref) {
			return new Response(null, {
				status: 302,
				headers: {
					Location: credentialHref,
					'Cache-Control': 'private, no-store',
				},
			})
		}
	}

	// /@org/-/secrets/new with ?name=... redirects to /@org/-/credentials/new?kind=secret&...
	const secretsNewMatch = orgSecretsNewPattern.exec(pathname)
	if (
		secretsNewMatch &&
		(method === 'GET' || method === 'HEAD') &&
		url.searchParams.get('name')?.trim()
	) {
		return new Response(null, {
			status: 302,
			headers: {
				Location: buildOrgSecretsNewRedirect(secretsNewMatch[1]!, url),
				'Cache-Control': 'private, no-store',
			},
		})
	}

	// /connect/credential -> /@<org>/-/credentials/new (or /login?redirectTo=...)
	if (pathname === '/connect/credential') {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		return handleAuthenticatedRedirect(request, env, url, (user) =>
			signupOrgCredentialCreateHref(user, url.search),
		)
	}

	// /account/credentials -> /@<org>/-/credentials (or /login?redirectTo=...)
	if (
		pathname === '/account/credentials' ||
		pathname === '/account/credentials/'
	) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		return handleAuthenticatedRedirect(
			request,
			env,
			url,
			(user) =>
				orgResourcePath(user.request.org.slug || user.username, 'credentials') +
				url.search,
		)
	}

	// /connect/secrets -> /@<org>/-/connect/secrets (or /login?redirectTo=...)
	if (pathname === '/connect/secrets') {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		return handleAuthenticatedRedirect(
			request,
			env,
			url,
			(user) =>
				`/@${encodeURIComponent(user.request.org.slug || user.username)}/-/connect/secrets${url.search}`,
		)
	}

	// Onboarding canonical 307 redirects (/onboarding -> /onboarding/step-1, invalid choices)
	if (method === 'GET' || method === 'HEAD') {
		const onboardingRedirect = resolveOnboardingCanonicalRedirect(url)
		if (onboardingRedirect) {
			return new Response(null, {
				status: 307,
				headers: {
					Location: onboardingRedirect,
					'Cache-Control': 'no-store',
				},
			})
		}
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
