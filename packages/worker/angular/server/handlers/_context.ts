import { setAuthSessionSecret } from '#app/auth-session.ts'
import { readAuthenticatedAppUser } from '#app/authenticated-user.ts'
import { getEnv } from '#app/env.ts'
import { orgSectionDenial } from '#app/org-request-binding.ts'
import { requireAuthenticatedPageUser } from '#app/page-auth.ts'
import { checkAuthRateLimit } from '#app/rate-limit.ts'
import { loadResolvedRequestAuth } from '#app/request-auth-cache.ts'
import {
	absolutizeDocumentHead,
	type DocumentHeadKey,
	resolveDocumentHead,
} from '#universal/document-head.ts'
import type { AppLoaderData } from '#universal/loader-data.ts'
import type { OrgOwnedAccountSection } from '#universal/org-pages.ts'
import { userHasRole } from '#universal/permissions.ts'
import { withAccountWriteLease } from '#worker/account/deletion-state.ts'
import { getCanonicalAppBaseUrl } from '#worker/app-base-url.ts'
import { getRequestIp } from '#worker/audit-log.ts'
import { guestHoldWriteError } from '#worker/guest/guest-policy.ts'
import { personalOrgIdForPerson } from '#worker/orgs/personal-org-id.ts'
import { loadOrgBindingForSlug } from '#worker/orgs/repo.ts'
import { recordServerTiming } from '#worker/request-context.ts'
import { deriveRequestContext } from '#worker/request-context/request-context.ts'
import { RpcError, type RpcHandlerContext, RpcRedirectError } from '../rpc.ts'

export class WebsiteAuthenticationError extends RpcError {
	constructor() {
		super('Please sign in again.', { status: 401, code: 'UNAUTHENTICATED' })
		this.name = 'WebsiteAuthenticationError'
	}
}

export function notFound(message = 'Not found'): never {
	throw new RpcError(message, { status: 404, code: 'NOT_FOUND' })
}

export function redirect(input: {
	href: string
	status?: number
	reloadDocument?: boolean
	replace?: boolean
}): never {
	throw new RpcRedirectError(input)
}

export function appendSetCookies(
	target: Headers,
	cookies: ReadonlyArray<string | null> | string | null | undefined,
) {
	if (!cookies) return
	if (typeof cookies === 'string') {
		target.append('Set-Cookie', cookies)
		return
	}
	for (const cookie of cookies) {
		if (cookie) target.append('Set-Cookie', cookie)
	}
}

export function loadDocumentHead(
	ctx: Pick<RpcHandlerContext, 'request' | 'env'>,
	key: DocumentHeadKey,
	pathname: string,
	data?: Partial<AppLoaderData>,
	search = '',
	params: Record<string, string | undefined> = {},
) {
	return absolutizeDocumentHead(
		resolveDocumentHead(key, pathname, data, search, params),
		getCanonicalAppBaseUrl({
			env: getEnv(ctx.env),
			requestUrl: ctx.request.url,
		}),
	)
}

export type WebsiteScope = {
	scope?: { orgSlug: string; requireMembership?: boolean }
}

export type WebsiteContext = {
	request: Request
	env: Env
	responseHeaders: Headers
	user: NonNullable<Awaited<ReturnType<typeof readAuthenticatedAppUser>>>
}

/** Explicit scope is checked against the session principal, never the Referer. */
export async function resolveWebsiteContext(
	ctx: RpcHandlerContext,
	options: WebsiteScope = {},
): Promise<WebsiteContext> {
	const env = getEnv(ctx.env)
	setAuthSessionSecret(env.COOKIE_SECRET)
	ctx.responseHeaders.set('Cache-Control', 'private, no-store')
	const authenticated = await readAuthenticatedAppUser(ctx.request, env)
	const resolved = await loadResolvedRequestAuth(ctx.request, env)
	if (resolved.setCookie) {
		ctx.responseHeaders.append('Set-Cookie', resolved.setCookie)
	}
	if (!authenticated) {
		const sessionUser = resolved.user
		if (
			options.scope &&
			sessionUser &&
			resolved.sessionUserId &&
			!sessionUser.accountSuspended &&
			!sessionUser.accountDeleting &&
			(await loadRequestOrgResolutionSafe(
				ctx.request,
				env,
				sessionUser.mcpUser.userId,
			)) === 'denied'
		) {
			throw new RpcError('Organization not found.', {
				status: 404,
				code: 'ORG_NOT_FOUND',
			})
		}
		throw new WebsiteAuthenticationError()
	}
	const user = { ...authenticated }
	if (options.scope) {
		const { orgSlug, requireMembership = true } = options.scope
		if (!/^[a-zA-Z0-9_-]+$/.test(orgSlug)) {
			throw new RpcError('Organization not found.', {
				status: 404,
				code: 'ORG_NOT_FOUND',
			})
		}
		const binding = await loadOrgBindingForSlug(
			env.APP_DB,
			user.mcpUser.userId,
			orgSlug,
		)
		if (!binding || (requireMembership && binding.role == null)) {
			throw new RpcError('Organization not found.', {
				status: 404,
				code: 'ORG_NOT_FOUND',
			})
		}
		user.request = deriveRequestContext({
			user: user.mcpUser,
			source: { kind: 'session' },
			orgBinding: binding,
		})
	}
	return {
		request: ctx.request,
		env,
		responseHeaders: ctx.responseHeaders,
		user,
	}
}

async function loadRequestOrgResolutionSafe(
	request: Request,
	env: Env,
	userId: string,
) {
	const { loadRequestOrgResolution } =
		await import('#app/org-request-binding.ts')
	return loadRequestOrgResolution(request, env, userId)
}

export async function withWebsiteRead<T>(
	ctx: RpcHandlerContext,
	options: WebsiteScope,
	read: (context: WebsiteContext) => Promise<T>,
): Promise<T> {
	return read(await resolveWebsiteContext(ctx, options))
}

export async function withWebsiteMutation<T>(
	ctx: RpcHandlerContext,
	options: WebsiteScope,
	write: (context: WebsiteContext) => Promise<T>,
): Promise<T> {
	const context = await resolveWebsiteContext(ctx, options)
	const { request, env, user } = context
	const auth = await loadResolvedRequestAuth(request, env)
	if (auth.user?.accountDeleting) {
		throw new RpcError('Account deletion is in progress.', {
			status: 409,
			code: 'ACCOUNT_DELETING',
		})
	}
	const held = await guestHoldWriteError({
		env,
		baseUrl: new URL(request.url).origin,
		email: user.email,
		personId: user.mcpUser.userId,
	})
	if (held) throw held
	return withAccountWriteLease({
		db: env.APP_DB,
		stableUserId: personalOrgIdForPerson(user.mcpUser),
		holder: 'website:server-function',
		env,
		write: () => write(context),
	})
}

export async function loadScopedCollection(
	ctx: RpcHandlerContext,
	input: {
		orgSlug: string
		section: OrgOwnedAccountSection | 'billing' | 'usage'
		returnTo: string
	},
) {
	const bindings = getEnv(ctx.env)
	setAuthSessionSecret(bindings.COOKIE_SECRET)
	const authenticated = await requireAuthenticatedPageUser(
		ctx.request,
		bindings,
		{ redirectTo: input.returnTo, prefetchFeatureFlags: false },
	)
	if (authenticated instanceof Response) {
		appendSetCookies(ctx.responseHeaders, authenticated.headers.getSetCookie())
		redirect({
			href: authenticated.headers.get('Location') ?? '/login',
			status: authenticated.status,
		})
	}
	const binding = await loadOrgBindingForSlug(
		bindings.APP_DB,
		authenticated.mcpUser.userId,
		input.orgSlug,
	)
	if (
		!binding ||
		(input.section !== 'billing' &&
			input.section !== 'usage' &&
			orgSectionDenial(binding, input.section))
	) {
		notFound()
	}
	const user = {
		...authenticated,
		request: deriveRequestContext({
			user: authenticated.mcpUser,
			source: { kind: 'session' },
			orgBinding: binding,
		}),
	}
	ctx.responseHeaders.set('Cache-Control', 'private, no-store')
	return { bindings, request: ctx.request, user, binding }
}

export async function loadPersonalCollection(
	ctx: RpcHandlerContext,
	returnTo: string,
) {
	const bindings = getEnv(ctx.env)
	setAuthSessionSecret(bindings.COOKIE_SECRET)
	const user = await requireAuthenticatedPageUser(ctx.request, bindings, {
		redirectTo: returnTo,
		prefetchFeatureFlags: false,
	})
	if (user instanceof Response) {
		appendSetCookies(ctx.responseHeaders, user.headers.getSetCookie())
		redirect({
			href: user.headers.get('Location') ?? '/login',
			status: user.status,
		})
	}
	ctx.responseHeaders.set('Cache-Control', 'private, no-store')
	return { bindings, request: ctx.request, user }
}

export async function loadOrgManagementContext(
	ctx: RpcHandlerContext,
	slug: string,
	section: string,
) {
	const {
		bindings,
		request,
		user: authenticated,
	} = await loadPersonalCollection(
		ctx,
		`/@${encodeURIComponent(slug)}/-/${section}`,
	)
	const binding = await recordServerTiming(
		'org',
		() =>
			loadOrgBindingForSlug(
				bindings.APP_DB,
				authenticated.mcpUser.userId,
				slug,
			),
		request,
	)
	if (!binding) notFound()
	const user = {
		...authenticated,
		request: deriveRequestContext({
			user: authenticated.mcpUser,
			source: { kind: 'session' },
			orgBinding: binding,
		}),
	}
	return { env: bindings, request, user, binding, orgSlug: slug }
}

export async function publicAuthContext(ctx: RpcHandlerContext) {
	const env = getEnv(ctx.env)
	setAuthSessionSecret(env.COOKIE_SECRET)
	ctx.responseHeaders.set('Cache-Control', 'private, no-store')
	const limit = await checkAuthRateLimit(
		env,
		`auth:ip:${getRequestIp(ctx.request) ?? 'unknown'}`,
	)
	if (!limit.allowed) {
		ctx.responseHeaders.set(
			'Retry-After',
			String(limit.retryAfterSeconds ?? 60),
		)
		throw new RpcError('Too many attempts. Please try again later.', {
			status: 429,
			code: 'RATE_LIMITED',
		})
	}
	return { request: ctx.request, env }
}

export function publicUsernameCheckContext(ctx: RpcHandlerContext) {
	const env = getEnv(ctx.env)
	setAuthSessionSecret(env.COOKIE_SECRET)
	ctx.responseHeaders.set('Cache-Control', 'private, no-store')
	return { request: ctx.request, env }
}

type UnionKeys<T> = T extends T ? keyof T : never
type ResultFields<T> = {
	[K in UnionKeys<T>]?: T extends Record<K, infer V> ? V : never
}

export function publishAuthResult<
	T extends { data: unknown; status: number; headers: Headers },
>(ctx: RpcHandlerContext, result: T) {
	appendSetCookies(ctx.responseHeaders, result.headers.getSetCookie())
	const retry = result.headers.get('Retry-After')
	if (retry) ctx.responseHeaders.set('Retry-After', retry)
	return {
		...(result.data as object),
		successful: result.status < 400,
	} as ResultFields<T['data']> & {
		successful: boolean
		ok?: boolean
		error?: string
		code?: string
		message?: string
		requiresTwoFactor?: boolean
		accountRestoreRequired?: boolean
		emailVerificationRequired?: boolean
	}
}

export async function readAdminPageContext(
	ctx: RpcHandlerContext,
	href: string,
) {
	if (!/^\/admin(?:\/|$)/.test(href) || href.includes('\\')) {
		throw new RpcError('Invalid admin destination', {
			status: 400,
			code: 'INVALID_ADMIN_DESTINATION',
		})
	}
	const bindings = getEnv(ctx.env)
	setAuthSessionSecret(bindings.COOKIE_SECRET)
	ctx.responseHeaders.set('Cache-Control', 'private, no-store')
	const url = new URL(href, ctx.request.url)
	const authenticated = await readAuthenticatedAppUser(ctx.request, bindings, {
		prefetchFeatureFlags: true,
	})
	if (!authenticated) {
		const { setCookie } = await loadResolvedRequestAuth(ctx.request, bindings)
		appendSetCookies(ctx.responseHeaders, setCookie)
		redirect({
			href: `/login?${new URLSearchParams({ redirectTo: url.pathname + url.search })}`,
			status: 302,
		})
	}
	const user = userHasRole(authenticated, 'admin') ? authenticated : null
	return { bindings, request: ctx.request, url, user }
}

export async function withAdminMutation<T>(
	ctx: RpcHandlerContext,
	write: (context: WebsiteContext) => Promise<T>,
): Promise<T> {
	return withWebsiteMutation(ctx, {}, async (context) => {
		if (!userHasRole(context.user, 'admin')) {
			throw new RpcError('Forbidden', { status: 403, code: 'FORBIDDEN' })
		}
		return write(context)
	})
}

export function accountReturnLocation(request: Request, fallback: string) {
	const destination = request.headers.get('x-kody-document-destination')
	if (
		destination &&
		destination.startsWith('/') &&
		!destination.startsWith('//') &&
		!destination.includes('\\')
	) {
		return destination
	}
	return fallback
}
