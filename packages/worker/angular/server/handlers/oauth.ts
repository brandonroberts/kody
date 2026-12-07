import { z } from 'zod'
import { withAccountRequestWriteLease } from '#app/account-write-lease-middleware.ts'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { getEnv } from '#app/env.ts'
import { handlePackageAppDeviceSignInDocument } from '#app/package-app-device-sign-in.ts'
import { handlePackageAppOauthAuthorizeRequest } from '#app/package-app-oauth-authorize.ts'
import { publicAuthProvidersLoaderData } from '#app/public-auth-providers.ts'
import { checkPublicFormProtection } from '#app/public-form-protection.ts'
import { checkAuthRateLimit } from '#app/rate-limit.ts'
import { loadSessionInfo } from '#app/session-info.ts'
import { packageAppOauthPaths } from '#universal/package-app-oauth-paths.ts'
import { getRequestIp } from '#worker/audit-log.ts'
import {
	decideOAuthAuthorization,
	loadOAuthAuthorizeData,
	type OAuthDecisionData,
} from '#worker/oauth-handlers.ts'
import { defineServerFn, RpcError } from '../rpc.ts'
import {
	appendSetCookies,
	publicAuthContext,
	redirect,
	withWebsiteMutation,
} from './_context.ts'

export const loadOAuthPage = defineServerFn({
	id: 'oauth/loadOAuthPage',
	method: 'GET',
	input: (raw: unknown) => {
		const search = typeof raw === 'string' ? raw : ''
		if (search !== '' && !search.startsWith('?')) {
			throw new Error('Invalid search')
		}
		return search
	},
	handler: async (search, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		const url = new URL(`/oauth/authorize${search}`, ctx.request.url)
		const result = await loadOAuthAuthorizeData(ctx.request, bindings, url)
		const { session, setCookie } = await loadSessionInfo(ctx.request, bindings)
		appendSetCookies(ctx.responseHeaders, result.setCookies)
		appendSetCookies(ctx.responseHeaders, setCookie)
		return {
			data: result.data,
			session,
			authProviders: publicAuthProvidersLoaderData(bindings),
		}
	},
})

export const submitOAuthDecision = defineServerFn({
	id: 'oauth/submitOAuthDecision',
	method: 'POST',
	input: z
		.object({
			search: z
				.string()
				.refine((search) => search === '' || search.startsWith('?')),
			fields: z.record(z.string(), z.string()),
		})
		.refine((input) =>
			['approve', 'deny', 'reset-client', 'guest'].includes(
				input.fields.decision ?? '',
			),
		),
	handler: async (
		data,
		ctx,
	): Promise<OAuthDecisionData & { successful: boolean }> => {
		const { request, env } = await publicAuthContext(ctx)
		const authorizeUrl = new URL('/oauth/authorize', request.url)
		authorizeUrl.search = data.search
		if ('email' in data.fields || 'password' in data.fields) {
			const protection = await checkPublicFormProtection({
				env,
				request,
				body: data.fields,
			})
			if (!protection.ok) {
				return {
					successful: false,
					ok: false,
					error: protection.error,
				}
			}
		}
		const formData = new FormData()
		for (const [key, value] of Object.entries(data.fields)) {
			formData.set(key, value)
		}
		const result = await withAccountRequestWriteLease(request, env, () =>
			decideOAuthAuthorization({ request, env, authorizeUrl, formData }),
		)
		if (result instanceof Response) {
			throw new RpcError(
				'Account deletion is in progress; user-owned writes are disabled.',
				{ status: result.status, code: 'ACCOUNT_DELETING' },
			)
		}
		appendSetCookies(ctx.responseHeaders, result.headers.getSetCookie())
		const retryAfter = result.headers.get('Retry-After')
		if (retryAfter) ctx.responseHeaders.set('Retry-After', retryAfter)
		return { ...result.data, successful: result.status < 400 }
	},
})

export const loadPackageAppOauthConsent = defineServerFn({
	id: 'oauth/loadPackageAppOauthConsent',
	method: 'GET',
	input: z
		.string()
		.refine(
			(search) => search === '' || search.startsWith('?'),
			'Invalid authorization search',
		),
	handler: async (search, ctx) => {
		const env = getEnv(ctx.env)
		setAuthSessionSecret(env.COOKIE_SECRET)
		ctx.responseHeaders.set('Cache-Control', 'private, no-store')
		ctx.responseHeaders.set('Referrer-Policy', 'no-referrer')
		const authorizeReq = new Request(
			new URL(`${packageAppOauthPaths.authorize}${search}`, ctx.request.url),
			{ headers: ctx.request.headers },
		)
		const result = await handlePackageAppOauthAuthorizeRequest(
			authorizeReq,
			env,
			{ allowConsentSkip: false },
		)
		if (result instanceof Response) {
			const location = result.headers.get('Location')
			if (location) redirect({ href: location, reloadDocument: true })
			throw new RpcError(await result.text(), {
				status: result.status,
				code: 'OAUTH_ERROR',
			})
		}
		return result.consent
	},
})

export const decidePackageAppOauthConsent = defineServerFn({
	id: 'oauth/decidePackageAppOauthConsent',
	method: 'POST',
	input: z.strictObject({
		fields: z.record(z.string(), z.string()),
		decision: z.enum(['approve', 'deny']),
	}),
	handler: async (data, ctx) => {
		return withWebsiteMutation(ctx, {}, async ({ request, env }) => {
			const limit = await checkAuthRateLimit(
				env,
				`auth:ip:${getRequestIp(request) ?? 'unknown'}`,
			)
			if (!limit.allowed) {
				ctx.responseHeaders.set(
					'Retry-After',
					String(limit.retryAfterSeconds ?? 60),
				)
				throw new RpcError('Too many requests. Please try again later.', {
					status: 429,
					code: 'RATE_LIMITED',
				})
			}
			const headers = new Headers(request.headers)
			headers.set('Content-Type', 'application/x-www-form-urlencoded')
			headers.delete('Content-Length')
			const result = await handlePackageAppOauthAuthorizeRequest(
				new Request(new URL(packageAppOauthPaths.authorize, request.url), {
					method: 'POST',
					headers,
					body: new URLSearchParams({
						...data.fields,
						decision: data.decision,
					}),
				}),
				env,
				{ allowConsentSkip: false },
			)
			if (!(result instanceof Response)) {
				throw new RpcError(
					'Authorization decisions must return a protocol response',
					{ status: 500, code: 'OAUTH_ERROR' },
				)
			}
			const location = result.headers.get('Location')
			if (location) redirect({ href: location, reloadDocument: true })
			throw new RpcError(await result.text(), {
				status: result.status,
				code: 'OAUTH_ERROR',
			})
		})
	},
})

export const loadPackageAppDeviceSignIn = defineServerFn({
	id: 'oauth/loadPackageAppDeviceSignIn',
	method: 'GET',
	handler: async (_input, ctx) => {
		const env = getEnv(ctx.env)
		setAuthSessionSecret(env.COOKIE_SECRET)
		ctx.responseHeaders.set('Cache-Control', 'private, no-store')
		ctx.responseHeaders.set('Referrer-Policy', 'no-referrer')
		const result = await handlePackageAppDeviceSignInDocument({
			request: ctx.request,
			env,
		})
		if (result instanceof Response) {
			const location = result.headers.get('Location')
			if (location) redirect({ href: location, reloadDocument: true })
			throw new RpcError(await result.text(), {
				status: result.status,
				code: 'DEVICE_OAUTH_ERROR',
			})
		}
		return result
	},
})
