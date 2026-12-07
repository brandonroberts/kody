import { z } from 'zod'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { readAuthenticatedAppUser } from '#app/authenticated-user.ts'
import { getEnv } from '#app/env.ts'
import { loadLandingHeroVideos } from '#app/landing-hero-videos.ts'
import { getTurnstileSiteKey } from '#app/public-form-protection.ts'
import { pickWalkthroughHosts } from '#universal/walkthrough-hosts.ts'
import { pickWithAgentOrder } from '#universal/with-agents.ts'
import { defineServerFn } from '../rpc.ts'
import { loadDocumentHead, notFound } from './_context.ts'

const staticPages = {
	'/support': 'support',
	'/privacy': 'privacy',
	'/terms': 'terms',
	'/case-studies': 'caseStudies',
	'/faq': 'faq',
	'/pricing': 'pricing',
	'/discord': 'discord',
	'/login': 'login',
	'/signup': 'signup',
} as const

export const loadHome = defineServerFn({
	id: 'public/loadHome',
	method: 'GET',
	handler: async (_input, ctx) => {
		const landingHeroVideos = await loadLandingHeroVideos({
			env: getEnv(ctx.env),
		})
		const search = new URL(ctx.request.url).search
		return {
			initialHosts: pickWalkthroughHosts(),
			landingAgentOrder: pickWithAgentOrder(),
			landingHeroVideos,
			head: loadDocumentHead(ctx, 'home', '/', undefined, search),
		}
	},
})

export const loadStaticPage = defineServerFn({
	id: 'public/loadStaticPage',
	method: 'GET',
	input: (raw: unknown) => {
		const pathname =
			typeof raw === 'string' ? raw : (raw as { pathname?: unknown })?.pathname
		if (typeof pathname !== 'string' || !Object.hasOwn(staticPages, pathname)) {
			throw new Error('Unknown page')
		}
		return pathname as keyof typeof staticPages
	},
	handler: async (pathname, ctx) => ({
		head: loadDocumentHead(ctx, staticPages[pathname], pathname),
	}),
})

export const loadDiscord = defineServerFn({
	id: 'public/loadDiscord',
	method: 'GET',
	handler: async (_input, ctx) => {
		const env = getEnv(ctx.env)
		setAuthSessionSecret(env.COOKIE_SECRET)
		const user = await readAuthenticatedAppUser(ctx.request, env, {
			prefetchFeatureFlags: true,
		})
		const { loadDiscordPageData } = await import('#app/discord-page-data.ts')
		const data = await loadDiscordPageData({ env, userId: user?.userId })
		return {
			data,
			head: loadDocumentHead(ctx, 'discord', '/discord'),
		}
	},
})

export const loadNewsletterPage = defineServerFn({
	id: 'public/loadNewsletterPage',
	method: 'GET',
	input: z
		.object({
			status: z.string().nullable().optional(),
			error: z.string().nullable().optional(),
			token: z.string().nullable().optional(),
		})
		.optional(),
	handler: async (data, ctx) => {
		const env = getEnv(ctx.env)
		return {
			turnstileSiteKey: getTurnstileSiteKey(env),
			status: data?.status ?? null,
			error: data?.error ?? null,
			token: data?.token ?? null,
			head: loadDocumentHead(ctx, 'newsletter', '/newsletter'),
		}
	},
})

export const loadDesktopDownloadPage = defineServerFn({
	id: 'public/loadDesktopDownloadPage',
	method: 'GET',
	handler: async (_input, ctx) => {
		const { desktopDownloadChoice } = await import('#app/desktop-download.ts')
		const params = new URL(ctx.request.url).searchParams
		ctx.responseHeaders.set('Cache-Control', 'private, no-store')
		ctx.responseHeaders.set('Vary', 'User-Agent, Sec-CH-UA')
		return {
			...desktopDownloadChoice({
				userAgent: ctx.request.headers.get('user-agent'),
				platform: params.get('platform') ?? params.get('os'),
				arch: params.get('arch'),
			}),
			clientHints: ctx.request.headers.has('sec-ch-ua'),
			head: loadDocumentHead(ctx, 'desktopDownload', '/download'),
		}
	},
})

export const loadFilesFeature = defineServerFn({
	id: 'public/loadFilesFeature',
	method: 'GET',
	handler: async (_input, ctx) => {
		const env = getEnv(ctx.env)
		setAuthSessionSecret(env.COOKIE_SECRET)
		const user = await readAuthenticatedAppUser(ctx.request, env)
		return {
			loggedIn: Boolean(user),
			head: loadDocumentHead(ctx, 'featureFiles', '/features/files'),
		}
	},
})

export const loadUiGallery = defineServerFn({
	id: 'public/loadUiGallery',
	method: 'GET',
	handler: async (_input, ctx) => {
		const env = getEnv(ctx.env)
		if (env.WRANGLER_IS_LOCAL_DEV !== 'true') {
			setAuthSessionSecret(env.COOKIE_SECRET)
			const user = await readAuthenticatedAppUser(ctx.request, env)
			const { userHasRole } = await import('#universal/permissions.ts')
			if (!user || !userHasRole(user, 'admin')) notFound()
		}
		return {
			ok: true as const,
			head: loadDocumentHead(ctx, 'home', '/dev/ui'),
		}
	},
})

export const loadDevicePage = defineServerFn({
	id: 'public/loadDevicePage',
	method: 'GET',
	input: z.object({ search: z.string().default('') }).optional(),
	handler: async (data, ctx) => {
		const env = getEnv(ctx.env)
		setAuthSessionSecret(env.COOKIE_SECRET)
		const search = new URLSearchParams(data?.search ?? '')
		const userCode = search.get('user_code')?.trim() ?? ''
		const result = search.get('result') ?? null
		const error = search.get('error') ?? null
		const kind = search.get('kind') ?? null
		const user = await readAuthenticatedAppUser(ctx.request, env)
		return {
			loggedIn: Boolean(user),
			userCode,
			result,
			error,
			kind,
			head: loadDocumentHead(ctx, 'home', '/device'),
		}
	},
})

export const loadAgentClaimPage = defineServerFn({
	id: 'public/loadAgentClaimPage',
	method: 'GET',
	input: z.object({ search: z.string().default('') }).optional(),
	handler: async (data, ctx) => {
		const env = getEnv(ctx.env)
		setAuthSessionSecret(env.COOKIE_SECRET)
		const search = new URLSearchParams(data?.search ?? '')
		const user = await readAuthenticatedAppUser(ctx.request, env)
		return {
			loggedIn: Boolean(user),
			attemptToken: search.get('claim_attempt_token')?.trim() ?? '',
			result: search.get('result') ?? null,
			error: search.get('error') ?? null,
			head: loadDocumentHead(ctx, 'home', '/agent/claim'),
		}
	},
})

export const loadGuestClaimPage = defineServerFn({
	id: 'public/loadGuestClaimPage',
	method: 'GET',
	input: z.object({ code: z.string().min(1), search: z.string().default('') }),
	handler: async (data, ctx) => {
		const env = getEnv(ctx.env)
		setAuthSessionSecret(env.COOKIE_SECRET)
		const { readGuestAccountByClaimCode } =
			await import('#worker/guest/guest-accounts.ts')
		const guest = await readGuestAccountByClaimCode(env, data.code)
		if (!guest) notFound()
		const user = await readAuthenticatedAppUser(ctx.request, env)
		return {
			code: data.code,
			claimed: Boolean(guest.claimedAt),
			loggedIn: Boolean(user),
			signedInAccount: user ? { username: user.username } : null,
			search: data.search,
			head: loadDocumentHead(
				ctx,
				'home',
				`/claim/${encodeURIComponent(data.code)}`,
			),
		}
	},
})
