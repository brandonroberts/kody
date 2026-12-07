import { z } from 'zod'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { getEnv } from '#app/env.ts'
import {
	createWebsiteOrganization,
	loadAccountOrganizationsData,
	restoreWebsiteOrganization,
} from '#app/handlers/account-organizations.ts'
import { loadOrgCollaboratorsData } from '#app/handlers/org-collaborators.ts'
import { loadOrgGrantsData } from '#app/handlers/org-grants.ts'
import { loadJoinPageData } from '#app/handlers/org-invite-join.ts'
import {
	loadAssignableInviteTeams,
	loadOrgMemberInviteLinks as loadOrgMemberInviteLinksData,
	loadOrgMembersData,
	loadOrgPendingMemberInvites as loadOrgPendingMemberInvitesData,
	removeOrganizationMember,
} from '#app/handlers/org-members.ts'
import { requireOperationResult } from '#app/operation-result.ts'
import {
	loadCustomDomainsView,
	loadOrgSettingsData,
} from '#app/handlers/org-settings.ts'
import { loadOrgTeamsData } from '#app/handlers/org-teams.ts'
import {
	canReadOrgBilling,
	loadOrgBillingSummary,
} from '#app/handlers/org-usage.ts'
import { loadOrgAppsData, loadOrgOpenableAppsData } from '#app/org-apps-data.ts'
import {
	orgHasPermission,
	resolveOrgManagementAccess,
} from '#app/org-management-access.ts'
import { loadOrgRepositoriesData } from '#app/org-repositories-data.ts'
import { orgSectionDenial } from '#app/org-request-binding.ts'
import { canReadOrgRunHistory } from '#app/run-history-access.ts'
import { loadSkillMetrics } from '#app/skill-metrics.ts'
import {
	loadOverviewRecentRuns,
	loadOverviewRunHistory,
	loadOverviewRunLocations,
	loadOverviewUpcomingJobs,
	overviewAppsLimit,
	overviewRepositoriesLimit,
} from '#app/workspace-overview-data.ts'
import { createMcpCallerContext } from '#mcp/context.ts'
import { PermissionDeniedError } from '#universal/permission-denied.ts'
import { recordServerTiming } from '#worker/request-context.ts'
import { defineServerFn, type RpcHandlerContext } from '../rpc.ts'
import {
	loadOrgManagementContext,
	loadPersonalCollection,
	notFound,
	withWebsiteMutation,
} from './_context.ts'

const slugInput = z.object({ slug: z.string().regex(/^[a-zA-Z0-9_-]+$/) })

async function overviewContext(ctx: RpcHandlerContext, slug: string) {
	const input = await loadOrgManagementContext(ctx, slug, 'overview')
	if (input.binding.role === null) notFound()
	return { ...input, slug: input.binding.org.slug ?? slug }
}

async function orgMemberInviteContext(ctx: RpcHandlerContext, slug: string) {
	const input = await loadOrgManagementContext(ctx, slug, 'members')
	const access = await resolveOrgManagementAccess({
		...input,
		permission: 'member:read',
	})
	if (!access.ok && access.status === 404) notFound()
	if (
		!access.ok ||
		access.org.personal ||
		!(await orgHasPermission(input.env, input.user, 'member:write'))
	) {
		throw new PermissionDeniedError(
			'You do not have permission to invite members to this organization.',
		)
	}
	return { ...input, db: input.env.APP_DB, orgId: access.org.id }
}

export const loadOrganizations = defineServerFn({
	id: 'org/loadOrganizations',
	method: 'GET',
	handler: async (_input, ctx) => {
		const { bindings, user } = await loadPersonalCollection(
			ctx,
			'/account/organizations',
		)
		return loadAccountOrganizationsData(bindings, user)
	},
})

export const createOrg = defineServerFn({
	id: 'org/createOrg',
	method: 'POST',
	input: z.object({
		displayName: z.string(),
		slug: z.string(),
		profileVisibility: z.enum(['public', 'private']).optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, (context) =>
			createWebsiteOrganization({ ...context, ...data }),
		),
})

export const restoreOrganization = defineServerFn({
	id: 'org/restoreOrganization',
	method: 'POST',
	input: z.strictObject({
		orgSlug: z
			.string()
			.trim()
			.regex(/^[a-zA-Z0-9_-]+$/),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, (context) =>
			restoreWebsiteOrganization({ ...context, ...data }),
		),
})

export const loadOrgOverview = defineServerFn({
	id: 'org/loadOrgOverview',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await overviewContext(ctx, data.slug)
		const orgId = input.user.request.org.id
		const [apps, runHistory, canReadBilling] = await recordServerTiming(
			'page',
			() =>
				Promise.all([
					loadOrgOpenableAppsData({ ...input, limit: overviewAppsLimit }),
					canReadOrgRunHistory({
						env: input.env,
						request: input.user.request,
					})
						.then((canReadRuns) =>
							canReadRuns
								? loadOverviewRunHistory({ env: input.env, userId: orgId })
								: null,
						)
						.catch((error) => {
							console.error('overview run history read failed', error)
							return null
						}),
					canReadOrgBilling({
						env: input.env,
						user: input.user,
						orgSlug: input.slug,
					}).catch((error) => {
						console.error('overview billing access check failed', error)
						return true
					}),
				]),
			input.request,
		)
		return {
			slug: input.slug,
			runHistory,
			apps: apps.apps,
			canReadBilling,
		}
	},
})

export const loadOrgOverviewRepositories = defineServerFn({
	id: 'org/loadOrgOverviewRepositories',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await overviewContext(ctx, data.slug)
		const repositories = await loadOrgRepositoriesData({
			...input,
			query: '',
			limit: overviewRepositoriesLimit,
			includeSignifierCounts: false,
		})
		return repositories.packages
	},
})

export const loadOrgOverviewUpcomingJobs = defineServerFn({
	id: 'org/loadOrgOverviewUpcomingJobs',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await overviewContext(ctx, data.slug)
		return loadOverviewUpcomingJobs({
			env: input.env,
			userId: input.user.request.org.id,
		}).catch((error) => {
			console.error('overview upcoming jobs read failed', error)
			return []
		})
	},
})

export const loadOrgOverviewRecentRuns = defineServerFn({
	id: 'org/loadOrgOverviewRecentRuns',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await overviewContext(ctx, data.slug)
		if (
			!(await canReadOrgRunHistory({
				env: input.env,
				request: input.user.request,
			}))
		) {
			notFound()
		}
		return loadOverviewRecentRuns({
			env: input.env,
			userId: input.user.request.org.id,
		}).catch((error) => {
			console.error('overview recent runs read failed', error)
			return []
		})
	},
})

export const loadOrgOverviewRunLocations = defineServerFn({
	id: 'org/loadOrgOverviewRunLocations',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await overviewContext(ctx, data.slug)
		if (
			!(await canReadOrgRunHistory({
				env: input.env,
				request: input.user.request,
			}))
		) {
			return null
		}
		return loadOverviewRunLocations({
			env: input.env,
			userId: input.user.request.org.id,
		}).catch((error) => {
			console.error('overview run locations read failed', error)
			return null
		})
	},
})

export const loadOrgOverviewBilling = defineServerFn({
	id: 'org/loadOrgOverviewBilling',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await overviewContext(ctx, data.slug)
		return {
			billing: await loadOrgBillingSummary({
				env: input.env,
				user: input.user,
				orgSlug: input.slug,
			}).catch((error) => {
				console.error('overview billing load failed', error)
				return null
			}),
		}
	},
})

export const loadOrgOverviewSkills = defineServerFn({
	id: 'org/loadOrgOverviewSkills',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await overviewContext(ctx, data.slug)
		return {
			skillMetrics: await loadSkillMetrics({
				env: input.env,
				callerContext: {
					...createMcpCallerContext({
						baseUrl: new URL(input.request.url).origin,
						user: input.user.mcpUser,
						source: { kind: 'session' },
					}),
					request: input.user.request,
				},
				failOnError: false,
			}).catch((error) => {
				console.error('overview skills load failed', error)
				return null
			}),
		}
	},
})

export const loadOrgApps = defineServerFn({
	id: 'org/loadOrgApps',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await loadOrgManagementContext(ctx, data.slug, 'apps')
		if (orgSectionDenial(input.binding, 'apps')) notFound()
		return loadOrgAppsData(input)
	},
})

export const loadOrgMembers = defineServerFn({
	id: 'org/loadOrgMembers',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await loadOrgManagementContext(ctx, data.slug, 'members')
		const access = await resolveOrgManagementAccess({
			...input,
			permission: 'member:read',
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		return loadOrgMembersData({
			...input,
			org: access.org,
			includeInvites: false,
		})
	},
})

export const removeOrgMember = defineServerFn({
	id: 'org/removeOrgMember',
	method: 'POST',
	input: slugInput.extend({ userId: z.string().trim().min(1) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.slug } },
			async (context) =>
				requireOperationResult(
					await removeOrganizationMember({
						request: context.request,
						env: context.env,
						user: context.user,
						orgSlug: data.slug,
						userId: data.userId,
					}),
				),
		),
})

export const loadOrgInviteTeamOptions = defineServerFn({
	id: 'org/loadOrgInviteTeamOptions',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await orgMemberInviteContext(ctx, data.slug)
		return loadAssignableInviteTeams(input)
	},
})

export const loadOrgMemberInviteLinks = defineServerFn({
	id: 'org/loadOrgMemberInviteLinks',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const { db, orgId } = await orgMemberInviteContext(ctx, data.slug)
		return loadOrgMemberInviteLinksData(db, orgId)
	},
})

export const loadOrgPendingMemberInvites = defineServerFn({
	id: 'org/loadOrgPendingMemberInvites',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const { db, orgId } = await orgMemberInviteContext(ctx, data.slug)
		return loadOrgPendingMemberInvitesData(db, orgId)
	},
})

export const loadOrgSettings = defineServerFn({
	id: 'org/loadOrgSettings',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await loadOrgManagementContext(ctx, data.slug, 'settings')
		const access = await resolveOrgManagementAccess({
			...input,
			permission: 'org:read',
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		return loadOrgSettingsData({ ...input, org: access.org })
	},
})

export const loadOrgSettingsCustomDomains = defineServerFn({
	id: 'org/loadOrgSettingsCustomDomains',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await loadOrgManagementContext(ctx, data.slug, 'settings')
		const access = await resolveOrgManagementAccess({
			...input,
			permission: 'org:write',
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		return loadCustomDomainsView(input.env, access.org.id)
	},
})

export const loadOrgTeams = defineServerFn({
	id: 'org/loadOrgTeams',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await loadOrgManagementContext(ctx, data.slug, 'teams')
		const access = await resolveOrgManagementAccess({
			...input,
			permission: 'member:read',
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		return loadOrgTeamsData({ ...input, org: access.org })
	},
})

export const loadOrgGrants = defineServerFn({
	id: 'org/loadOrgGrants',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await loadOrgManagementContext(ctx, data.slug, 'grants')
		const access = await resolveOrgManagementAccess({
			...input,
			permission: 'member:read',
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		return loadOrgGrantsData({ ...input, org: access.org })
	},
})

export const loadOrgCollaborators = defineServerFn({
	id: 'org/loadOrgCollaborators',
	method: 'GET',
	input: slugInput,
	handler: async (data, ctx) => {
		const input = await loadOrgManagementContext(
			ctx,
			data.slug,
			'collaborators',
		)
		const access = await resolveOrgManagementAccess({
			...input,
			permission: 'member:read',
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		return loadOrgCollaboratorsData({ ...input, org: access.org })
	},
})

export const loadOrgInvite = defineServerFn({
	id: 'org/loadOrgInvite',
	method: 'GET',
	input: z.object({ token: z.string().min(1) }),
	handler: async (data, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		ctx.responseHeaders.set('Cache-Control', 'no-store')
		return loadJoinPageData({
			env: bindings,
			request: ctx.request,
			token: data.token,
		})
	},
})
