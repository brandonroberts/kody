import { z } from 'zod'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import {
	loadCommunityDetailData,
	loadCommunityIndexData,
} from '#app/community-data.ts'
import { resolveCommunityInstallOwner } from '#app/community-install-org.ts'
import {
	loadCommunityDetailPayload,
	loadCommunityPackagePayload,
} from '#app/community-package-payload.ts'
import { resolveCanonicalListingPath } from '#app/community-package-route.ts'
import { getEnv } from '#app/env.ts'
import { reportWebsiteCommunityPackage } from '#app/handlers/community-detail.ts'
import { featureWebsiteCommunityPackage } from '#app/handlers/community-feature.ts'
import { loadWebsiteCommunityForkState } from '#app/handlers/community-fork-state.ts'
import {
	installWebsiteCommunityPackage,
	installWebsitePrivatePackageFork,
} from '#app/handlers/community-install.ts'
import { loadRepositoryCreateOptions } from '#app/handlers/repository-create.ts'
import { resolvePackagePageAppRedirect } from '#app/package-page-app-redirect.ts'
import { resolvePackageListIconUrl } from '#universal/identity-icon-urls.ts'
import { routes } from '#universal/routes.ts'
import { defineServerFn } from '../rpc.ts'
import {
	loadDocumentHead,
	notFound,
	redirect,
	WebsiteAuthenticationError,
	withWebsiteMutation,
	withWebsiteRead,
} from './_context.ts'

export const loadCommunity = defineServerFn({
	id: 'community/loadCommunity',
	method: 'GET',
	input: z.object({
		query: z.string().default(''),
		sort: z.string().nullable().default(null),
		category: z.string().nullable().default(null),
		limit: z.number().int().positive().max(100).default(24),
		installOrg: z.string().nullable().optional(),
	}),
	handler: async (data, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		const community = await loadCommunityIndexData(bindings, ctx.request, data)
		return {
			data: community,
			head: loadDocumentHead(ctx, 'community', '/community'),
		}
	},
})

export const loadPackage = defineServerFn({
	id: 'community/loadPackage',
	method: 'GET',
	input: (raw: unknown) => {
		const data = raw as {
			username?: unknown
			kodyId?: unknown
			page?: unknown
			listingId?: unknown
			search?: unknown
		}
		if (
			!data ||
			typeof data !== 'object' ||
			(data.page !== undefined && data.page !== 'settings') ||
			(data.listingId !== undefined &&
				(typeof data.listingId !== 'string' || !data.listingId)) ||
			(data.search !== undefined &&
				(typeof data.search !== 'string' ||
					(data.search !== '' && !data.search.startsWith('?')))) ||
			typeof data.username !== 'string' ||
			typeof data.kodyId !== 'string' ||
			(!data.listingId && (!data.username || !data.kodyId))
		) {
			notFound()
		}
		return data as {
			username: string
			kodyId: string
			page?: 'settings'
			listingId?: string
			search?: string
		}
	},
	handler: async (data, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		const path = data.listingId
			? routes.communityDetail.href({ listingId: data.listingId })
			: data.page === 'settings'
				? routes.communityPackageSettings.href(data)
				: routes.communityPackage.href(data)
		const installOrg =
			new URLSearchParams(data.search ?? '').get('org')?.trim() || null
		let loaded:
			| Awaited<ReturnType<typeof loadCommunityPackagePayload>>
			| Awaited<ReturnType<typeof loadCommunityDetailPayload>>
		if (data.listingId) {
			const detail = await loadCommunityDetailData(
				bindings,
				ctx.request,
				data.listingId,
				installOrg,
			)
			if (!detail?.listing) notFound()
			const canonical = await resolveCanonicalListingPath({
				env: bindings,
				listingId: data.listingId,
				ownerUsername: detail.listing.ownerUsername,
				kodyId: detail.listing.kodyId,
			})
			if (canonical) {
				ctx.responseHeaders.set('Cache-Control', 'public, max-age=3600')
				redirect({ href: canonical + (data.search ?? ''), status: 301 })
			}
			loaded = await loadCommunityDetailPayload(
				bindings,
				ctx.request,
				data.listingId,
				detail,
			)
		} else {
			loaded = await loadCommunityPackagePayload({
				env: bindings,
				request: ctx.request,
				username: data.username,
				kodyId: data.kodyId,
				installOrg,
				settings: data.page === 'settings',
			})
		}
		if (loaded.kind === 'redirect') {
			const isPublic = loaded.shared
			ctx.responseHeaders.set(
				'Cache-Control',
				isPublic ? 'public, max-age=3600' : 'private, no-store',
			)
			if (!isPublic) ctx.responseHeaders.set('Vary', 'Cookie')
			redirect({
				href:
					loaded.to +
					(data.page === 'settings' ? '/settings' : '') +
					(data.search ?? ''),
				status: isPublic ? 301 : 302,
			})
		}
		if (!data.listingId && data.page !== 'settings') {
			const appHref = resolvePackagePageAppRedirect({
				request: ctx.request,
				search: data.search,
				loaded,
			})
			if (appHref) {
				ctx.responseHeaders.set('Cache-Control', 'private, no-store')
				ctx.responseHeaders.set('Vary', 'Cookie')
				redirect({ href: appHref, status: 302, reloadDocument: true })
			}
		}
		if (loaded.kind === 'no_access') {
			return {
				kind: 'no_access' as const,
				data: loaded,
				head: loadDocumentHead(ctx, 'communityPackage', path),
			}
		}
		if (loaded.kind === 'unauthorized') {
			return { kind: 'unauthorized' as const }
		}
		if (loaded.kind === 'not_found') notFound()
		const result = loaded.data
		if (
			data.page === 'settings' &&
			(!result.viewerCanManage || !result.ownerPackage)
		) {
			notFound()
		}
		const listing = result.listing
		const description =
			listing?.description ?? result.ownerPackage?.description ?? ''
		const header = {
			listing,
			username: result.username,
			kodyId: result.kodyId,
			description,
			isPrivate: result.isPrivate,
			ownerProfilePublic: result.ownerProfilePublic,
			viewerIsOwner: result.viewerIsOwner,
			viewerCanManage: result.viewerCanManage,
			viewerCanManageAccess:
				'viewerCanManageAccess' in result
					? Boolean(result.viewerCanManageAccess)
					: false,
			viewerCanSeeConnectedPeople:
				'viewerCanSeeConnectedPeople' in result
					? Boolean(result.viewerCanSeeConnectedPeople)
					: false,
			hasPackage: result.hasPackage,
			packageShaped: result.packageShaped === true,
			repoActions: result.repoActions ?? null,
			openMergeRequestCount:
				'openMergeRequestCount' in result
					? result.openMergeRequestCount
					: undefined,
			iconUrl:
				listing?.iconUrl ??
				resolvePackageListIconUrl({
					username: result.username,
					kodyId: result.kodyId,
					listingId: null,
					listingIconCommit: null,
					publishedCommit: result.ownerPackage?.publishedCommit ?? null,
				}),
		}
		const shell = {
			...result,
			listingId: listing?.id ?? null,
			name: listing?.name ?? `@${result.username}/${result.kodyId}`,
			description,
			trusted: listing?.trusted ?? false,
			featured: listing?.featured ?? false,
			hasAgentsDocs: result.hasAgentsDocs ?? false,
			imageBaseHref: result.imageBaseHref ?? null,
		}
		return {
			kind: 'page' as const,
			data: result,
			header,
			head: loadDocumentHead(
				ctx,
				data.page === 'settings'
					? 'communityPackageSettings'
					: data.listingId
						? 'communityDetail'
						: 'communityPackage',
				path,
				{ communityDetailShell: shell },
			),
		}
	},
})

export const forkReadablePackage = defineServerFn({
	id: 'community/forkReadablePackage',
	method: 'POST',
	input: z.object({
		username: z.string().min(1),
		kodyId: z.string().min(1),
		org: z.string().min(1).nullable().optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ env, request, user }) => {
			const result = await installWebsitePrivatePackageFork({
				env,
				request,
				user,
				ownerHandle: data.username,
				kodyId: data.kodyId,
				body: data.org ? { org: data.org } : {},
			})
			return result.data
		}),
})

export const installCommunityPackage = defineServerFn({
	id: 'community/installCommunityPackage',
	method: 'POST',
	input: z.object({
		listingId: z.string().min(1),
		acknowledged: z.literal(true),
		org: z.string().min(1).nullable().optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ env, request, user }) => {
			const result = await installWebsiteCommunityPackage({
				env,
				request,
				user,
				listingId: data.listingId,
				body: {
					acknowledged: data.acknowledged,
					...(data.org ? { org: data.org } : {}),
				},
			})
			return result.data
		}),
})

export const featureCommunityPackage = defineServerFn({
	id: 'community/featureCommunityPackage',
	method: 'POST',
	input: z.object({ listingId: z.string().min(1), featured: z.boolean() }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ env, request }) => {
			const result = await featureWebsiteCommunityPackage({
				env,
				request,
				listingId: data.listingId,
				body: { featured: data.featured },
			})
			return result.data
		}),
})

export const reportCommunityPackage = defineServerFn({
	id: 'community/reportCommunityPackage',
	method: 'POST',
	input: z.object({
		listingId: z.string().min(1),
		reason: z.string().trim().min(1).max(2000),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ env, user }) => {
			const result = await reportWebsiteCommunityPackage({
				env,
				user,
				listingId: data.listingId,
				body: { reason: data.reason },
			})
			return result.data
		}),
})

export const loadCommunityForkState = defineServerFn({
	id: 'community/loadCommunityForkState',
	method: 'GET',
	input: z.object({
		listingId: z.string().min(1),
		org: z.string().min(1).nullable().optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteRead(ctx, {}, async ({ env, request, user }) => {
			const owner = await resolveCommunityInstallOwner({
				env,
				request,
				user,
				orgSlug: data.org,
			})
			if (!owner.ok) return { state: 'none' as const }
			return loadWebsiteCommunityForkState({
				env,
				user,
				listingId: data.listingId,
				ownerId: owner.ownerId,
			})
		}).catch((error: unknown) => {
			if (error instanceof WebsiteAuthenticationError) {
				return { state: 'none' as const }
			}
			throw error
		}),
})

export const loadCommunityInstallOrgs = defineServerFn({
	id: 'community/loadCommunityInstallOrgs',
	method: 'GET',
	input: z.object({}).optional(),
	handler: async (_data, ctx) =>
		withWebsiteRead(ctx, {}, async ({ env, request, user }) => {
			const { owners } = await loadRepositoryCreateOptions({
				env,
				request,
				user,
			})
			return { owners }
		}).catch((error: unknown) => {
			if (error instanceof WebsiteAuthenticationError) {
				return { owners: [] }
			}
			throw error
		}),
})
