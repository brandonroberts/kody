import { z } from 'zod'
import { listPendingInvitesForViewer } from '#app/account-organizations-data.ts'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { getEnv } from '#app/env.ts'
import { orgSectionDenial } from '#app/org-request-binding.ts'
import { loadResolvedRequestAuth } from '#app/request-auth-cache.ts'
import { loadSessionInfo } from '#app/session-info.ts'
import { normalizeDeploySkewBuildId } from '#universal/deploy-skew.ts'
import {
	isOrgOwnedAccountSection,
	type OrgOwnedAccountSection,
} from '#universal/org-pages.ts'
import { buildSsrSentryClientConfig } from '#universal/sentry-config.ts'
import { parseYoutubeWatchSearch } from '#universal/youtube-watch.ts'
import { getCanonicalAppBaseUrl } from '#worker/app-base-url.ts'
import { loadOrgBindingForSlug } from '#worker/orgs/repo.ts'
import { recordServerTiming } from '#worker/request-context.ts'
import { defineServerFn } from '../rpc.ts'
import {
	appendSetCookies,
	loadDocumentHead,
	loadPersonalCollection,
	notFound,
} from './_context.ts'

const blackFridayEndsAtMs = Date.parse('2026-12-04T23:59:59-08:00')

/** Fresh foreground verification, without presentation or feature-flag reads. */
export const verifySession = defineServerFn({
	id: 'shell/verifySession',
	method: 'GET',
	input: (raw: unknown) => {
		if (raw === undefined || raw === null) return undefined
		const data = raw as { orgSlug?: unknown; section?: unknown }
		if (
			typeof data !== 'object' ||
			typeof data.orgSlug !== 'string' ||
			!/^[a-zA-Z0-9_-]+$/.test(data.orgSlug) ||
			(data.section !== undefined &&
				(typeof data.section !== 'string' ||
					!isOrgOwnedAccountSection(data.section)))
		) {
			throw new Error('Invalid verification scope')
		}
		return {
			orgSlug: data.orgSlug,
			section: data.section as OrgOwnedAccountSection | undefined,
		}
	},
	handler: async (data, ctx) => {
		const env = getEnv(ctx.env)
		setAuthSessionSecret(env.COOKIE_SECRET)
		const { user } = await loadResolvedRequestAuth(ctx.request, env)
		if (data && user && !user.accountSuspended && !user.accountDeleting) {
			const binding = await loadOrgBindingForSlug(
				env.APP_DB,
				user.mcpUser.userId,
				data.orgSlug,
			)
			if (
				!binding ||
				(data.section && orgSectionDenial(binding, data.section))
			) {
				notFound()
			}
		}
		return {
			actorKey:
				user && !user.accountSuspended && !user.accountDeleting
					? user.mcpUser.userId
					: null,
		}
	},
})

export const loadShell = defineServerFn({
	id: 'shell/loadShell',
	method: 'GET',
	input: (raw: unknown) => {
		const data = raw as { pathname?: unknown; search?: unknown }
		if (
			!data ||
			typeof data !== 'object' ||
			typeof data.pathname !== 'string' ||
			!data.pathname.startsWith('/') ||
			data.pathname.startsWith('//') ||
			data.pathname.includes('\\') ||
			typeof data.search !== 'string' ||
			(data.search !== '' && !data.search.startsWith('?'))
		) {
			throw new Error('Invalid page location')
		}
		return { pathname: data.pathname, search: data.search }
	},
	handler: async (data, ctx) => {
		const appEnv = getEnv(ctx.env)
		setAuthSessionSecret(appEnv.COOKIE_SECRET)
		const sessionRead = Promise.all([
			recordServerTiming(
				'session',
				() => loadSessionInfo(ctx.request, appEnv, data.pathname),
				ctx.request,
			),
			loadResolvedRequestAuth(ctx.request, appEnv),
		])
		const [[{ session, setCookie }, resolvedAuth], youtubeWatch] =
			await Promise.all([
				sessionRead,
				parseYoutubeWatchSearch(data.search)
					? import('#app/youtube-watch-ssr.ts').then(
							({ loadYoutubeWatchLoaderData }) =>
								loadYoutubeWatchLoaderData({ env: appEnv }),
						)
					: undefined,
			])
		appendSetCookies(ctx.responseHeaders, setCookie)
		return {
			actorKey:
				session && resolvedAuth.user ? resolvedAuth.user.mcpUser.userId : null,
			session,
			buildId: normalizeDeploySkewBuildId(
				appEnv.APP_BUILD_SHA ?? appEnv.APP_COMMIT_SHA,
			),
			sentryConfig: buildSsrSentryClientConfig({
				dsn: appEnv.SENTRY_DSN,
				environment: appEnv.SENTRY_ENVIRONMENT,
				release: appEnv.APP_COMMIT_SHA,
				localDev: appEnv.WRANGLER_IS_LOCAL_DEV === 'true',
			}),
			fathomSiteId: appEnv.FATHOM_SITE_ID?.trim() || null,
			youtubeWatch,
			blackFridayBanner:
				!session && Date.now() < blackFridayEndsAtMs
					? { audience: 'signed-out' as const }
					: null,
			canonicalOrigin: getCanonicalAppBaseUrl({
				env: appEnv,
				requestUrl: ctx.request.url,
			}),
		}
	},
})

export const loadWorkspaceInviteCount = defineServerFn({
	id: 'shell/loadWorkspaceInviteCount',
	method: 'GET',
	handler: async (_input, ctx) => {
		const { bindings, user } = await loadPersonalCollection(
			ctx,
			'/account/organizations',
		)
		return (await listPendingInvitesForViewer(bindings, user)).length
	},
})

export const readWebsiteSessionInfo = defineServerFn({
	id: 'shell/readWebsiteSessionInfo',
	method: 'GET',
	handler: async (_input, ctx) => {
		const appEnv = getEnv(ctx.env)
		setAuthSessionSecret(appEnv.COOKIE_SECRET)
		const { session, setCookie } = await loadSessionInfo(ctx.request, appEnv)
		appendSetCookies(ctx.responseHeaders, setCookie)
		return session
	},
})

export const searchCommands = defineServerFn({
	id: 'shell/searchCommands',
	method: 'GET',
	input: z.object({
		query: z.string().max(200),
		orgSlug: z
			.string()
			.regex(/^[a-zA-Z0-9_-]+$/)
			.nullable()
			.optional(),
	}),
	handler: async (data, ctx) => {
		const env = getEnv(ctx.env)
		setAuthSessionSecret(env.COOKIE_SECRET)
		const { readAuthenticatedAppUser } =
			await import('#app/authenticated-user.ts')
		const user = await readAuthenticatedAppUser(ctx.request, env)
		if (!user) {
			return { items: [], credentials: [] }
		}
		const targetOrgSlug = data.orgSlug ?? user.request.org.slug ?? user.username
		const [{ loadAccountPackagesData }, { loadAccountCredentialsData }] =
			await Promise.all([
				import('#app/account-packages-data.ts'),
				import('#app/account-credentials-data.ts'),
			])
		const [packages, credentialsData] = await Promise.all([
			loadAccountPackagesData({
				env,
				request: ctx.request,
				user,
			}),
			loadAccountCredentialsData({
				env,
				user,
				selectedId: null,
				listPackageLabelsOnly: true,
			}).catch(() => null),
		])
		const query = data.query.trim().toLowerCase()
		const filtered = query
			? packages.packages.filter(
					(pkg) =>
						pkg.name.toLowerCase().includes(query) ||
						pkg.kodyId.toLowerCase().includes(query),
				)
			: packages.packages
		const credentials = (credentialsData?.credentials ?? [])
			.filter(
				(cred) =>
					!query ||
					cred.name.toLowerCase().includes(query) ||
					(cred.provider?.toLowerCase().includes(query) ?? false),
			)
			.slice(0, 20)
			.map((cred) => ({
				id: cred.id,
				name: cred.name,
				kind: cred.kind,
				provider: cred.provider ?? null,
				status: cred.status,
				orgSlug: targetOrgSlug,
			}))
		return {
			items: filtered.slice(0, 20).map((pkg) => ({
				id: pkg.id,
				name: pkg.name,
				kodyId: pkg.kodyId,
				ownerUsername: user.username,
			})),
			credentials,
		}
	},
})

export const loadNotFoundPage = defineServerFn({
	id: 'shell/loadNotFoundPage',
	method: 'GET',
	input: z.object({ pathname: z.string().default('/404') }).optional(),
	handler: async (data, ctx) => {
		return {
			status: 404 as const,
			head: loadDocumentHead(ctx, 'notFoundPage', data?.pathname ?? '/404'),
		}
	},
})

export const loadInternalErrorPage = defineServerFn({
	id: 'shell/loadInternalErrorPage',
	method: 'GET',
	input: z.object({ pathname: z.string().default('/500') }).optional(),
	handler: async (data, ctx) => {
		return {
			status: 500 as const,
			head: loadDocumentHead(
				ctx,
				'internalErrorPage',
				data?.pathname ?? '/500',
			),
		}
	},
})
