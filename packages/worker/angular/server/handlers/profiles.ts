import { z } from 'zod'
import { listAccountOrganizationsForViewer } from '#app/account-organizations-data.ts'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { getEnv } from '#app/env.ts'
import {
	createProfileForUser,
	createProfileTokenForUser,
	grantProfileAccessForUser,
	loadProfileGrantOptions as loadProfileGrantOptionsData,
	loadProfilesPageData,
	loadProfileTokens as loadProfileTokensData,
	revokeProfileForUser,
	revokeProfileGrantForUser,
	revokeProfileTokenForUser,
	shortenProfileExpiryForUser,
} from '#app/handlers/profiles.ts'
import { loadProfileData } from '#app/profile-data.ts'
import { loadSessionViewer } from '#app/session-info.ts'
import {
	toProfileListLoaderData,
	toProfileShellLoaderData,
} from '#universal/loader-data.ts'
import { routes } from '#universal/routes.ts'
import { defineServerFn } from '../rpc.ts'
import {
	appendSetCookies,
	loadDocumentHead,
	loadScopedCollection,
	notFound,
	withWebsiteMutation,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const idSchema = z.string().min(1).max(200)
const isoTimeSchema = z.string().datetime({ offset: true })
const grantSchema = z.object({
	resourceType: z.string().min(1).max(64),
	resourceId: idSchema,
	permissions: z.array(z.string().min(1).max(64)).min(1).max(64),
})

async function loadMemberOrgHome(request: Request, env: Env, slug: string) {
	const { user, setCookie } = await loadSessionViewer(request, env)
	const organizations = user
		? await listAccountOrganizationsForViewer(env, user.mcpUser.userId)
		: []
	const org =
		organizations.find(
			(candidate) => candidate.slug === slug && !candidate.personal,
		) ?? null
	return { org, setCookie }
}

export const loadProfile = defineServerFn({
	id: 'profiles/loadProfile',
	method: 'GET',
	input: z.object({
		username: z.string().min(1),
		query: z.string().default(''),
		limit: z.number().int().positive().max(100).optional(),
	}),
	handler: async (data, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		const path = `/@${encodeURIComponent(data.username)}`
		const profile = await loadProfileData(
			bindings,
			ctx.request,
			data.username,
			undefined,
			{ query: data.query, limit: data.limit },
		)
		if (!profile) {
			const member = await loadMemberOrgHome(
				ctx.request,
				bindings,
				data.username,
			)
			appendSetCookies(ctx.responseHeaders, member.setCookie)
			const orgHome = member.org
			if (!orgHome) notFound()
			ctx.responseHeaders.set('Cache-Control', 'no-store')
			return {
				data: null,
				orgHome,
				head: {
					...loadDocumentHead(ctx, 'profile', path),
					title: orgHome.displayName || `@${orgHome.slug}`,
				},
			}
		}
		const orgHome =
			profile.ownerKind === 'org' && profile.loggedIn
				? await loadMemberOrgHome(ctx.request, bindings, data.username)
				: null
		if (orgHome) {
			appendSetCookies(ctx.responseHeaders, orgHome.setCookie)
			ctx.responseHeaders.set('Cache-Control', 'no-store')
		}
		return {
			data: profile,
			orgHome: orgHome?.org ?? null,
			head: loadDocumentHead(ctx, 'profile', path, {
				profileShell: toProfileShellLoaderData(profile),
				profileList: toProfileListLoaderData(profile),
			}),
		}
	},
})

export const loadProfilesPage = defineServerFn({
	id: 'profiles/loadProfilesPage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		members: z.enum(['all']).optional(),
	}),
	handler: async (data, ctx) => {
		const pathname = routes.orgProfiles.href({ orgSlug: data.orgSlug })
		const search = data.members ? `?members=${data.members}` : ''
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'profiles',
			returnTo: pathname + search,
		})
		const payload = await loadProfilesPageData({
			env: bindings,
			request,
			user,
			orgSlug: data.orgSlug,
			allMembers: data.members === 'all',
		})
		if ('notFound' in payload) notFound()
		return {
			payload,
			head: loadDocumentHead(ctx, 'orgProfiles', pathname, undefined, search),
		}
	},
})

export const loadProfileTokens = defineServerFn({
	id: 'profiles/loadProfileTokens',
	method: 'GET',
	input: z.object({ orgSlug: orgSlugSchema }),
	handler: async (data, ctx) => {
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'profiles',
			returnTo: routes.orgProfiles.href(data),
		})
		const tokens = await loadProfileTokensData({
			env: bindings,
			request,
			user,
			orgSlug: data.orgSlug,
		})
		if ('notFound' in tokens) notFound()
		return tokens
	},
})

export const loadProfileGrantOptions = defineServerFn({
	id: 'profiles/loadProfileGrantOptions',
	method: 'GET',
	input: z.object({ orgSlug: orgSlugSchema }),
	handler: async (data, ctx) => {
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'profiles',
			returnTo: routes.orgProfiles.href(data),
		})
		const options = await loadProfileGrantOptionsData({
			env: bindings,
			request,
			user,
			orgSlug: data.orgSlug,
		})
		if ('notFound' in options) notFound()
		return options
	},
})

export const createProfile = defineServerFn({
	id: 'profiles/createProfile',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		name: z.string().min(1).max(63),
		parentProfileId: idSchema.nullable(),
		expiresAt: isoTimeSchema.nullable(),
		grants: z.array(grantSchema).max(50),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				createProfileForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					name: data.name,
					parentProfileId: data.parentProfileId,
					expiresAt: data.expiresAt,
					grants: data.grants,
				}),
		),
})

export const shortenProfileExpiry = defineServerFn({
	id: 'profiles/shortenProfileExpiry',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		profileId: idSchema,
		expiresAt: isoTimeSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				shortenProfileExpiryForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					profileId: data.profileId,
					expiresAt: data.expiresAt,
				}),
		),
})

export const revokeProfile = defineServerFn({
	id: 'profiles/revokeProfile',
	method: 'POST',
	input: z.object({ orgSlug: orgSlugSchema, profileId: idSchema }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				revokeProfileForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					profileId: data.profileId,
				}),
		),
})

export const grantProfileAccess = defineServerFn({
	id: 'profiles/grantProfileAccess',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		profileId: idSchema,
		resourceType: z.string().min(1).max(64),
		resourceId: idSchema,
		permissions: z.array(z.string().min(1).max(64)).min(1).max(64),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				grantProfileAccessForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					profileId: data.profileId,
					grant: {
						resourceType: data.resourceType,
						resourceId: data.resourceId,
						permissions: data.permissions,
					},
				}),
		),
})

export const revokeProfileGrant = defineServerFn({
	id: 'profiles/revokeProfileGrant',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		profileId: idSchema.optional(),
		grantId: idSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				revokeProfileGrantForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					grantId: data.grantId,
				}),
		),
})

export const createProfileToken = defineServerFn({
	id: 'profiles/createProfileToken',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		profileId: idSchema,
		name: z.string().min(1).max(100),
		scopes: z.array(z.string().min(1).max(64)).default([]),
		lifetime: z.enum(['short', 'long']).default('short'),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				createProfileTokenForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					profileId: data.profileId,
					name: data.name,
					scopes: data.scopes,
					lifetime: data.lifetime,
				}),
		),
})

export const revokeProfileToken = defineServerFn({
	id: 'profiles/revokeProfileToken',
	method: 'POST',
	input: z.object({ orgSlug: orgSlugSchema, tokenId: idSchema }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				revokeProfileTokenForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					tokenId: data.tokenId,
				}),
		),
})
