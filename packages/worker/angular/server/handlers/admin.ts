import { z } from 'zod'
import { loadAdminFeatureFlagsData } from '#app/admin-feature-flags-data.ts'
import { loadAdminRolesData } from '#app/admin-roles-data.ts'
import {
	loadAdminOrgDetail,
	readAdminOrgsData,
} from '#worker/admin/orgs-data.ts'
import { readAdminUsersData } from '#worker/admin/users-data.ts'
import { defineServerFn, RpcError } from '../rpc.ts'
import {
	loadDocumentHead,
	notFound,
	readAdminPageContext,
	redirect,
	withAdminMutation,
} from './_context.ts'
import { AdminOperationError } from '#worker/admin/operation-result.ts'

async function runAdminOperation<T>(run: () => Promise<T>): Promise<T> {
	try {
		return await run()
	} catch (error) {
		if (error instanceof AdminOperationError) {
			throw new RpcError(error.message, {
				status: error.status,
				code: error.data?.code ?? 'ADMIN_OPERATION_ERROR',
				data: error.data,
			})
		}
		throw error
	}
}

export const loadAdminIndex = defineServerFn({
	id: 'admin/loadAdminIndex',
	method: 'GET',
	input: z
		.object({
			returnTo: z
				.string()
				.regex(/^\/admin\/?(?:\?[^#\\]*)?$/)
				.default('/admin'),
		})
		.default({ returnTo: '/admin' }),
	handler: async (data, ctx) => {
		const { user } = await readAdminPageContext(ctx, data.returnTo)
		if (!user) return { forbidden: true as const }
		redirect({ href: '/admin/users', status: 302 })
	},
})

export const loadAdminUsers = defineServerFn({
	id: 'admin/loadAdminUsers',
	method: 'GET',
	input: z.object({
		query: z.string().default(''),
		role: z.string().default('all'),
		verification: z.enum(['all', 'verified', 'unverified']).default('all'),
		status: z.enum(['all', 'active', 'suspended', 'deleting']).default('all'),
		pageSize: z.number().int().positive().max(100).default(25),
		selectedStableUserId: z.string().nullable().default(null),
		detail: z.boolean().default(false),
		returnTo: z
			.string()
			.regex(/^\/admin\/users(?:\/[^/?#\\]+)?(?:\?[^#\\]*)?$/)
			.default('/admin/users'),
	}),
	handler: async (data, ctx) => {
		const { bindings, user } = await readAdminPageContext(ctx, data.returnTo)
		const head = loadDocumentHead(
			ctx,
			data.detail ? 'adminUserDetail' : 'adminUsers',
			data.returnTo,
		)
		if (!user) return { forbidden: true as const, head }
		return {
			forbidden: false as const,
			payload: await readAdminUsersData(bindings, {
				query: data.query,
				role: data.role,
				verification: data.verification,
				status:
					data.status === 'deleting'
						? 'deleted'
						: data.status === 'active'
							? 'live'
							: undefined,
				pageSize: data.pageSize,
				selectedStableUserId: data.selectedStableUserId,
			}),
			head,
		}
	},
})

export const loadAdminOrgs = defineServerFn({
	id: 'admin/loadAdminOrgs',
	method: 'GET',
	input: z.object({
		query: z.string().default(''),
		status: z.enum(['live', 'deleted', 'all']).default('live'),
		kind: z.enum(['personal', 'team', 'all']).default('all'),
		page: z.number().int().positive().default(1),
		pageSize: z.number().int().positive().max(100).default(25),
		returnTo: z
			.string()
			.regex(/^\/admin\/orgs(?:\/[^/?#\\]+)?(?:\?[^#\\]*)?$/)
			.default('/admin/orgs'),
	}),
	handler: async (data, ctx) => {
		const { bindings, user } = await readAdminPageContext(ctx, data.returnTo)
		const head = loadDocumentHead(ctx, 'adminOrgs', data.returnTo)
		if (!user) return { forbidden: true as const, head }
		return {
			forbidden: false as const,
			payload: await readAdminOrgsData(bindings.APP_DB, data),
			head,
		}
	},
})

export const loadAdminOrg = defineServerFn({
	id: 'admin/loadAdminOrg',
	method: 'GET',
	input: z.object({
		slug: z.string().min(1),
		returnTo: z.string().regex(/^\/admin\/orgs\/[^/?#\\]+(?:\?[^#\\]*)?$/),
	}),
	handler: async (data, ctx) => {
		const { bindings, user } = await readAdminPageContext(ctx, data.returnTo)
		const head = loadDocumentHead(ctx, 'adminOrgDetail', data.returnTo)
		if (!user) return { forbidden: true as const, head }
		const payload = await loadAdminOrgDetail(bindings, { slug: data.slug })
		if (!payload) notFound()
		return { forbidden: false as const, payload, head }
	},
})

export const loadAdminFeatureFlags = defineServerFn({
	id: 'admin/loadAdminFeatureFlags',
	method: 'GET',
	handler: async (_input, ctx) => {
		const { bindings, user } = await readAdminPageContext(
			ctx,
			'/admin/feature-flags',
		)
		const head = loadDocumentHead(
			ctx,
			'adminFeatureFlags',
			'/admin/feature-flags',
		)
		if (!user) return { forbidden: true as const, head }
		return {
			forbidden: false as const,
			payload: await loadAdminFeatureFlagsData(bindings),
			head,
		}
	},
})

export const loadAdminRoles = defineServerFn({
	id: 'admin/loadAdminRoles',
	method: 'GET',
	input: z
		.object({
			returnTo: z
				.string()
				.regex(/^\/admin\/roles(?:\?[^#\\]*)?$/)
				.default('/admin/roles'),
		})
		.default({ returnTo: '/admin/roles' }),
	handler: async (data, ctx) => {
		const { bindings, url, user } = await readAdminPageContext(
			ctx,
			data.returnTo,
		)
		if (!user) {
			return {
				forbidden: true as const,
				head: loadDocumentHead(ctx, 'adminRoles', data.returnTo),
			}
		}
		return {
			forbidden: false as const,
			payload: await loadAdminRolesData(bindings),
			head: loadDocumentHead(
				ctx,
				'adminRoles',
				url.pathname,
				undefined,
				url.search,
			),
		}
	},
})

export const setAdminGlobalFeatureFlag = defineServerFn({
	id: 'admin/setAdminGlobalFeatureFlag',
	method: 'POST',
	input: (raw: unknown) => {
		const data = raw as { flag?: unknown; enabled?: unknown; flagKey?: unknown }
		const flag =
			typeof data?.flag === 'string'
				? data.flag
				: typeof data?.flagKey === 'string'
					? data.flagKey
					: ''
		if (!flag || typeof data?.enabled !== 'boolean') {
			throw new Error('Invalid feature flag input')
		}
		return { flag, enabled: data.enabled }
	},
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { setAdminGlobalFeatureFlag: setFlag } =
				await import('#worker/admin/feature-flags-operations.ts')
			const { setGlobalFeatureFlagSchema } =
				await import('#universal/admin-setting-mutations.ts')
			const fields = setGlobalFeatureFlagSchema.parse({
				flag: data.flag,
				enabled: data.enabled,
			})
			return runAdminOperation(() => setFlag({ request, env, fields }))
		}),
})

export const assignAdminUserRole = defineServerFn({
	id: 'admin/assignAdminUserRole',
	method: 'POST',
	input: z.object({
		stableUserId: z.string().min(1),
		role: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { assignAdminUserRole: assignRole } =
				await import('#worker/admin/users-operations.ts')
			return runAdminOperation(() =>
				assignRole({
					env,
					request,
					stableUserId: data.stableUserId,
					role: data.role,
				}),
			)
		}),
})

export const removeAdminUserRole = defineServerFn({
	id: 'admin/removeAdminUserRole',
	method: 'POST',
	input: z.object({
		stableUserId: z.string().min(1),
		role: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { removeAdminUserRole: removeRole } =
				await import('#worker/admin/users-operations.ts')
			return runAdminOperation(() =>
				removeRole({
					env,
					request,
					stableUserId: data.stableUserId,
					role: data.role,
				}),
			)
		}),
})

export const createAdminUser = defineServerFn({
	id: 'admin/createAdminUser',
	method: 'POST',
	input: z.object({
		email: z.string().min(1),
		username: z.string().optional(),
	}),
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { createAdminUser: createUser } =
				await import('#worker/admin/users-operations.ts')
			return runAdminOperation(() =>
				createUser({
					env,
					request,
					email: data.email,
					username: data.username,
				}),
			)
		}),
})

export const suspendAdminUser = defineServerFn({
	id: 'admin/suspendAdminUser',
	method: 'POST',
	input: z.object({
		stableUserId: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { setAdminUserSuspension } =
				await import('#worker/admin/users-operations.ts')
			return runAdminOperation(() =>
				setAdminUserSuspension({
					env,
					request,
					stableUserId: data.stableUserId,
					suspended: true,
				}),
			)
		}),
})

export const unsuspendAdminUser = defineServerFn({
	id: 'admin/unsuspendAdminUser',
	method: 'POST',
	input: z.object({
		stableUserId: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { setAdminUserSuspension } =
				await import('#worker/admin/users-operations.ts')
			return runAdminOperation(() =>
				setAdminUserSuspension({
					env,
					request,
					stableUserId: data.stableUserId,
					suspended: false,
				}),
			)
		}),
})

export const verifyAdminUserEmail = defineServerFn({
	id: 'admin/verifyAdminUserEmail',
	method: 'POST',
	input: z.object({
		stableUserId: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { verifyAdminUserEmail: verifyEmail } =
				await import('#worker/admin/users-operations.ts')
			return runAdminOperation(() =>
				verifyEmail({
					env,
					request,
					stableUserId: data.stableUserId,
				}),
			)
		}),
})

export const mintAdminUserVerificationUrl = defineServerFn({
	id: 'admin/mintAdminUserVerificationUrl',
	method: 'POST',
	input: z.object({
		stableUserId: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { mintAdminUserVerificationUrl: mintUrl } =
				await import('#worker/admin/users-operations.ts')
			return runAdminOperation(() =>
				mintUrl({
					env,
					request,
					stableUserId: data.stableUserId,
				}),
			)
		}),
})

export const resumeAdminUserEmail = defineServerFn({
	id: 'admin/resumeAdminUserEmail',
	method: 'POST',
	input: z.object({
		stableUserId: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { resumeAdminUserEmail: resumeEmail } =
				await import('#worker/admin/users-operations.ts')
			return runAdminOperation(() =>
				resumeEmail({
					env,
					request,
					stableUserId: data.stableUserId,
				}),
			)
		}),
})

export const verifyAdminUserEmailDestination = defineServerFn({
	id: 'admin/verifyAdminUserEmailDestination',
	method: 'POST',
	input: z.object({
		stableUserId: z.string().min(1),
		destinationEmail: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withAdminMutation(ctx, async ({ env, request }) => {
			const { verifyAdminUserEmailDestination: verifyDestination } =
				await import('#worker/admin/users-operations.ts')
			return runAdminOperation(() =>
				verifyDestination({
					env,
					request,
					stableUserId: data.stableUserId,
					destinationEmail: data.destinationEmail,
				}),
			)
		}),
})
