import { z } from 'zod'
import { normalizeRedirectTo } from '#app/auth-redirect.ts'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { getEnv } from '#app/env.ts'
import { executeUnsubscribeTips } from '#app/handlers/unsubscribe-tips.ts'
import { executeVerifyEmailChange } from '#app/handlers/verify-email-change.ts'
import { executeVerifyEmailClaimRelease } from '#app/handlers/verify-email-claim-release.ts'
import { executeVerifyEmailDestination } from '#app/handlers/verify-email-destination.ts'
import { executeVerifyEmail } from '#app/handlers/verify-email.ts'
import {
	getEnabledOauthProviders,
	oauthProviderDefinitions,
} from '#app/oauth-providers.ts'
import { publicAuthProvidersLoaderData } from '#app/public-auth-providers.ts'
import { getTurnstileSiteKey } from '#app/public-form-protection.ts'
import { loadSessionViewer } from '#app/session-info.ts'
import { defineServerFn } from '../rpc.ts'
import {
	appendSetCookies,
	publicAuthContext,
	publicUsernameCheckContext,
	publishAuthResult,
	redirect,
	withWebsiteMutation,
} from './_context.ts'

const tokenInputSchema = z.object({
	token: z.string().nullable(),
	redirectTo: z.string().nullable().optional(),
})

export const loadAuthPage = defineServerFn({
	id: 'auth/loadAuthPage',
	method: 'GET',
	input: z.object({ redirectTo: z.string().nullable().optional() }).default({}),
	handler: async (data, ctx) => {
		const appEnv = getEnv(ctx.env)
		setAuthSessionSecret(appEnv.COOKIE_SECRET)
		const { user, setCookie } = await loadSessionViewer(ctx.request, appEnv)
		appendSetCookies(ctx.responseHeaders, setCookie)
		if (user) {
			redirect({
				href: normalizeRedirectTo(data.redirectTo ?? null) ?? '/account',
				status: 302,
			})
		}
		return {
			authConfig: {
				ok: true as const,
				turnstileSiteKey: getTurnstileSiteKey(appEnv),
				providers: getEnabledOauthProviders(appEnv).map((provider) => ({
					id: provider,
					label: oauthProviderDefinitions[provider].label,
				})),
			},
		}
	},
})

export const readWebsiteAuthProviders = defineServerFn({
	id: 'auth/readWebsiteAuthProviders',
	method: 'GET',
	handler: async (_input, ctx) =>
		publicAuthProvidersLoaderData(getEnv(ctx.env)),
})

export const authenticateWebsite = defineServerFn({
	id: 'auth/authenticateWebsite',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { authenticateWebsite: operation } =
			await import('#worker/identity/auth-operations.ts')
		const { env, request } = await publicAuthContext(ctx)
		return publishAuthResult(
			ctx,
			await operation({
				env,
				request,
				url: new URL('/login', request.url),
				body: data,
			}),
		)
	},
})

export const requestWebsitePasswordReset = defineServerFn({
	id: 'auth/requestWebsitePasswordReset',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { requestWebsitePasswordReset: operation } =
			await import('#worker/identity/password-reset-operations.ts')
		const { env, request } = await publicAuthContext(ctx)
		return publishAuthResult(
			ctx,
			await operation({
				env,
				request,
				url: new URL('/reset-password', request.url),
				body: data,
			}),
		)
	},
})

export const confirmWebsitePasswordReset = defineServerFn({
	id: 'auth/confirmWebsitePasswordReset',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { confirmWebsitePasswordReset: operation } =
			await import('#worker/identity/password-reset-operations.ts')
		const { env, request } = await publicAuthContext(ctx)
		return publishAuthResult(
			ctx,
			await operation({
				env,
				request,
				url: new URL('/reset-password', request.url),
				body: data,
			}),
		)
	},
})

export const verifyWebsiteTwoFactor = defineServerFn({
	id: 'auth/verifyWebsiteTwoFactor',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { verifyWebsiteTwoFactor: operation } =
			await import('#worker/identity/verify-operations.ts')
		const { env, request } = await publicAuthContext(ctx)
		return publishAuthResult(
			ctx,
			await operation({
				env,
				request,
				url: new URL('/verify', request.url),
				body: data,
			}),
		)
	},
})

export const requestWebsiteEmailChange = defineServerFn({
	id: 'auth/requestWebsiteEmailChange',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { requestWebsiteEmailChange: operation } =
			await import('#worker/identity/account-email-change-operations.ts')
		return withWebsiteMutation(ctx, {}, async ({ env, request }) =>
			publishAuthResult(
				ctx,
				await operation({
					env,
					request,
					url: new URL('/account', request.url),
					body: data,
				}),
			),
		)
	},
})

export const requestWebsiteEmailRelease = defineServerFn({
	id: 'auth/requestWebsiteEmailRelease',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { requestWebsiteEmailRelease: operation } =
			await import('#worker/identity/account-email-claim-release-operations.ts')
		return withWebsiteMutation(ctx, {}, async ({ env, request }) =>
			publishAuthResult(
				ctx,
				await operation({
					env,
					request,
					url: new URL('/account', request.url),
					body: data,
				}),
			),
		)
	},
})

export const resendWebsiteVerification = defineServerFn({
	id: 'auth/resendWebsiteVerification',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { resendWebsiteVerification: operation } =
			await import('#worker/identity/account-resend-verification-operations.ts')
		return withWebsiteMutation(ctx, {}, async ({ env, request }) =>
			publishAuthResult(
				ctx,
				await operation({
					env,
					request,
					url: new URL('/account', request.url),
					body: data,
				}),
			),
		)
	},
})

export const webauthnRegistrationOptions = defineServerFn({
	id: 'auth/webauthnRegistrationOptions',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { webauthnRegistrationOptions: operation } =
			await import('#worker/identity/webauthn-operations.ts')
		return withWebsiteMutation(ctx, {}, async ({ env, request }) =>
			publishAuthResult(
				ctx,
				await operation({
					env,
					request,
					url: new URL('/account/security', request.url),
					body: data,
				}),
			),
		)
	},
})

export const webauthnRegistrationVerify = defineServerFn({
	id: 'auth/webauthnRegistrationVerify',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { webauthnRegistrationVerify: operation } =
			await import('#worker/identity/webauthn-operations.ts')
		return withWebsiteMutation(ctx, {}, async ({ env, request }) =>
			publishAuthResult(
				ctx,
				await operation({
					env,
					request,
					url: new URL('/account/security', request.url),
					body: {
						...data,
						response: data.response as Parameters<
							typeof operation
						>[0]['body']['response'],
					},
				}),
			),
		)
	},
})

export const webauthnAuthenticationOptions = defineServerFn({
	id: 'auth/webauthnAuthenticationOptions',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { webauthnAuthenticationOptions: operation } =
			await import('#worker/identity/webauthn-operations.ts')
		const { env, request } = await publicAuthContext(ctx)
		return publishAuthResult(
			ctx,
			await operation({
				env,
				request,
				url: new URL('/login', request.url),
				body: data,
			}),
		)
	},
})

export const webauthnAuthenticationVerify = defineServerFn({
	id: 'auth/webauthnAuthenticationVerify',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { webauthnAuthenticationVerify: operation } =
			await import('#worker/identity/webauthn-operations.ts')
		const { env, request } = await publicAuthContext(ctx)
		return publishAuthResult(
			ctx,
			await operation({
				env,
				request,
				url: new URL('/login', request.url),
				body: {
					...data,
					response: data.response as Parameters<
						typeof operation
					>[0]['body']['response'],
				},
			}),
		)
	},
})

export const startWebsiteOAuth = defineServerFn({
	id: 'auth/startWebsiteOAuth',
	method: 'POST',
	input: z.object({
		provider: z.string(),
		search: z.string(),
		body: z.object({
			kody_hp: z.string().optional(),
			turnstileToken: z.string().optional(),
		}),
	}),
	handler: async (data, ctx) => {
		const { startWebsiteOAuth: operation } =
			await import('#worker/identity/oauth-start-operation.ts')
		const { request, env } = await publicAuthContext(ctx)
		const url = new URL('/login', request.url)
		url.search = data.search
		return publishAuthResult(
			ctx,
			await operation({
				env,
				request,
				url,
				body: data.body,
				provider: data.provider,
			}),
		)
	},
})

export const checkWebsiteUsernameAvailability = defineServerFn({
	id: 'auth/checkWebsiteUsernameAvailability',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { checkWebsiteUsernameAvailability: operation } =
			await import('#worker/identity/username-availability-operations.ts')
		const { env, request } = publicUsernameCheckContext(ctx)
		return publishAuthResult(ctx, await operation({ env, request, body: data }))
	},
})

export const completeOauthPendingSignup = defineServerFn({
	id: 'auth/completeOauthPendingSignup',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { completeOauthPendingSignup: operation } =
			await import('#worker/identity/oauth-pending-signup-operations.ts')
		const { env, request } = await publicAuthContext(ctx)
		return publishAuthResult(ctx, await operation({ env, request, body: data }))
	},
})

export const restoreDeletedAccount = defineServerFn({
	id: 'auth/restoreDeletedAccount',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { restoreDeletedAccount: operation } =
			await import('#worker/identity/account-recovery-operations.ts')
		const { env, request } = await publicAuthContext(ctx)
		return publishAuthResult(ctx, await operation({ env, request, body: data }))
	},
})

export const leaveAccountRecovery = defineServerFn({
	id: 'auth/leaveAccountRecovery',
	method: 'POST',
	input: z.record(z.string(), z.unknown()),
	handler: async (data, ctx) => {
		const { leaveAccountRecovery: operation } =
			await import('#worker/identity/account-recovery-operations.ts')
		const { env, request } = await publicAuthContext(ctx)
		return publishAuthResult(ctx, await operation({ env, request, body: data }))
	},
})

export const loadVerifyEmail = defineServerFn({
	id: 'auth/loadVerifyEmail',
	method: 'GET',
	input: tokenInputSchema,
	handler: async (data, ctx) => {
		const {
			status: _status,
			setCookie,
			...outcome
		} = await executeVerifyEmail({
			request: ctx.request,
			env: getEnv(ctx.env),
			token: data.token,
			redirectTo: data.redirectTo,
		})
		appendSetCookies(ctx.responseHeaders, setCookie)
		return outcome
	},
})

export const loadVerifyEmailChange = defineServerFn({
	id: 'auth/loadVerifyEmailChange',
	method: 'GET',
	input: tokenInputSchema,
	handler: async (data, ctx) => {
		const {
			status: _status,
			setCookie,
			...outcome
		} = await executeVerifyEmailChange({
			request: ctx.request,
			env: getEnv(ctx.env),
			token: data.token,
		})
		appendSetCookies(ctx.responseHeaders, setCookie)
		return outcome
	},
})

export const loadVerifyEmailClaimRelease = defineServerFn({
	id: 'auth/loadVerifyEmailClaimRelease',
	method: 'GET',
	input: tokenInputSchema,
	handler: async (data, ctx) => {
		const {
			status: _status,
			setCookie,
			...outcome
		} = await executeVerifyEmailClaimRelease({
			request: ctx.request,
			env: getEnv(ctx.env),
			token: data.token,
		})
		appendSetCookies(ctx.responseHeaders, setCookie)
		return outcome
	},
})

export const loadVerifyEmailDestination = defineServerFn({
	id: 'auth/loadVerifyEmailDestination',
	method: 'GET',
	input: tokenInputSchema,
	handler: async (data, ctx) => {
		const {
			status: _status,
			setCookie,
			...outcome
		} = await executeVerifyEmailDestination({
			request: ctx.request,
			env: getEnv(ctx.env),
			token: data.token,
		})
		appendSetCookies(ctx.responseHeaders, setCookie)
		return outcome
	},
})

export const loadUnsubscribeTips = defineServerFn({
	id: 'auth/loadUnsubscribeTips',
	method: 'GET',
	input: tokenInputSchema,
	handler: async (data, ctx) => {
		const { status: _status, ...outcome } = await executeUnsubscribeTips({
			request: ctx.request,
			env: getEnv(ctx.env),
			token: data.token,
		})
		return outcome
	},
})
