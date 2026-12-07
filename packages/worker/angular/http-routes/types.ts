import { mediaType } from '@kody-internal/shared/media-type.ts'
import { readAuthenticatedAppUser } from '#app/authenticated-user.ts'
import { loadRequestOrgResolution } from '#app/org-request-binding.ts'
import { loadResolvedRequestAuth } from '#app/request-auth-cache.ts'
import { loadOrgBindingForSlug } from '#worker/orgs/repo.ts'
import { deriveRequestContext } from '#worker/request-context/request-context.ts'

export type HttpRouteContext = {
	request: Request
	env: Env
	url: URL
	ctx?: Pick<ExecutionContext, 'waitUntil'>
}

export type DocumentResponseHints = {
	status?: number
	headers?: Record<string, string>
}

export class HttpRouteAuthenticationError extends Error {
	constructor() {
		super('Please sign in again.')
		this.name = 'HttpRouteAuthenticationError'
	}
}

export type HttpWebsiteContext = {
	request: Request
	env: Env
	user: NonNullable<Awaited<ReturnType<typeof readAuthenticatedAppUser>>>
	setCookie: string | null
}

export function requestWantsJson(request: Pick<Request, 'headers'>) {
	const accept = request.headers.get('accept')?.toLowerCase() ?? ''
	const contentType = mediaType(request.headers.get('content-type'))
	return (
		accept.includes('application/json') || contentType === 'application/json'
	)
}

export function methodNotAllowed(
	allow: ReadonlyArray<string>,
	request?: Pick<Request, 'headers'>,
	options?: {
		body?: string | null
		cacheControl?: string
	},
) {
	const headers = new Headers({ Allow: allow.join(', ') })
	if (options?.cacheControl) {
		headers.set('Cache-Control', options.cacheControl)
	}
	if (request && requestWantsJson(request)) {
		headers.set('Content-Type', 'application/json; charset=utf-8')
		headers.set('Cache-Control', 'no-store')
		return new Response(
			JSON.stringify({ ok: false, error: 'Method not allowed.' }),
			{ status: 405, headers },
		)
	}
	return new Response(options?.body ?? null, { status: 405, headers })
}

export function stripHeadBody(request: Request, response: Response) {
	if (request.method !== 'HEAD' || response.status === 101 || !response.body) {
		return response
	}
	return new Response(null, {
		status: response.status,
		statusText: response.statusText,
		headers: response.headers,
	})
}

export function decodeSegment(segment: string): string | null {
	try {
		return decodeURIComponent(segment)
	} catch {
		return null
	}
}

export function decodeSplat(splat: string): string | null {
	if (!splat) return ''
	const parts = splat.split('/')
	const decoded: Array<string> = []
	for (const part of parts) {
		const next = decodeSegment(part)
		if (next === null) return null
		decoded.push(next)
	}
	return decoded.join('/')
}

/**
 * Pure Web Fetch authenticated context resolver for retained HTTP routes
 * (e.g., `/file-assets/*`, `/file-session/*`, `/account/credits`) without any
 * framework AsyncLocalStorage dependency.
 */
export async function resolveWebsiteReadContext(
	request: Request,
	env: Env,
	options: { scope?: { orgSlug: string; requireMembership?: boolean } } = {},
): Promise<HttpWebsiteContext> {
	const authenticated = await readAuthenticatedAppUser(request, env)
	const resolved = await loadResolvedRequestAuth(request, env)
	const setCookie = resolved.setCookie ?? null
	if (!authenticated) {
		const sessionUser = resolved.user
		if (
			options.scope &&
			sessionUser &&
			resolved.sessionUserId &&
			!sessionUser.accountSuspended &&
			!sessionUser.accountDeleting &&
			(await loadRequestOrgResolution(
				request,
				env,
				sessionUser.mcpUser.userId,
			)) === 'denied'
		) {
			throw new Error('Organization not found.')
		}
		throw new HttpRouteAuthenticationError()
	}
	const user = { ...authenticated }
	if (options.scope) {
		const { orgSlug, requireMembership = true } = options.scope
		if (!/^[a-zA-Z0-9_-]+$/.test(orgSlug)) {
			throw new Error('Organization not found.')
		}
		const binding = await loadOrgBindingForSlug(
			env.APP_DB,
			user.mcpUser.userId,
			orgSlug,
		)
		if (!binding || (requireMembership && binding.role == null)) {
			throw new Error('Organization not found.')
		}
		user.request = deriveRequestContext({
			user: user.mcpUser,
			source: { kind: 'session' },
			orgBinding: binding,
		})
	}
	return { request, env, user, setCookie }
}
