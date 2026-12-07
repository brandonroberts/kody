import { z } from 'zod'
import { personalOrgId } from '@kody-internal/shared/owner-person-ids.ts'
import {
	loadAccountConnectionsData,
	readAccountHasUsablePassword,
} from '#app/account-connections-data.ts'
import { loadAccountMemoriesData } from '#app/account-memories-data.ts'
import {
	loadAccountNotificationsData,
	registerBrowserPushSubscription,
	updateBrowserPushDevice,
	updateNotificationCategory,
	updateNotificationPreference,
} from '#app/account-notifications.ts'
import { loadAccountProfileData } from '#app/account-profile-data.ts'
import {
	loadAccountSecretsSelection,
	readAccountSecretValue,
} from '#app/account-secrets-data.ts'
import {
	destroyAuthCookie,
	isSecureRequest,
	setAuthSessionSecret,
} from '#app/auth-session.ts'
import { readAuthenticatedAppUserForDeletion } from '#app/authenticated-user.ts'
import { getEnv } from '#app/env.ts'
import { deleteAccount } from '#app/handlers/account-delete.ts'
import {
	deleteAccountPasskey,
	loadPasskeysPayload,
	renameAccountPasskey,
} from '#app/handlers/account-passkeys.ts'
import { changeAccountPassword } from '#app/handlers/account-password.ts'
import { saveAccountProfile } from '#app/handlers/account-profile.ts'
import {
	deleteAccountSecret,
	disconnectAccountSecret,
	saveAccountSecret,
} from '#app/handlers/account-secrets.ts'
import {
	cancelAccountTwoFactorSetup,
	confirmAccountTwoFactorSetup,
	disableAccountTwoFactor,
	loadTwoFactorStatus,
	startAccountTwoFactorSetup,
} from '#app/handlers/account-two-factor.ts'
import {
	loadChecklist,
	loadOnboardingResumeProgress,
} from '#app/handlers/onboarding.ts'
import { requireOperationResult } from '#app/operation-result.ts'
import { requireAuthenticatedPageUser } from '#app/page-auth.ts'
import { buildCredentialCreateHref } from '#universal/credential-contracts.ts'
import {
	isNotificationKind,
	notificationCategories,
	notificationChannels,
	type NotificationKind,
} from '#universal/notification-catalog.ts'
import { routes } from '#universal/routes.ts'
import {
	deleteSecretSchema,
	disconnectSecretSchema,
	saveSecretSchema,
} from '#universal/secret-mutations.ts'
import { personalOrgIdForPerson } from '#worker/orgs/personal-org-id.ts'
import { defineServerFn } from '../rpc.ts'
import {
	accountReturnLocation,
	appendSetCookies,
	loadDocumentHead,
	loadPersonalCollection,
	loadScopedCollection,
	notFound,
	redirect,
	WebsiteAuthenticationError,
	withWebsiteMutation,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const categoryIds = notificationCategories.map((category) => category.id) as [
	(typeof notificationCategories)[number]['id'],
	...Array<(typeof notificationCategories)[number]['id']>,
]
const notificationKindSchema = z
	.string()
	.refine((value): value is NotificationKind => isNotificationKind(value), {
		message: 'Unknown notification kind.',
	})

export const loadAccountPage = defineServerFn({
	id: 'account/loadAccountPage',
	method: 'GET',
	input: (raw: unknown) => {
		if (
			typeof raw === 'object' &&
			raw !== null &&
			'view' in raw &&
			((raw as { view?: unknown }).view === 'security' ||
				(raw as { view?: unknown }).view === 'data')
		) {
			return {
				search: '',
				view: (raw as { view: 'security' | 'data' }).view,
			}
		}
		const search = typeof raw === 'string' ? raw : ''
		if (search !== '' && !search.startsWith('?')) {
			throw new Error('Invalid search')
		}
		return { search, view: 'profile' as const }
	},
	handler: async ({ search, view }, ctx) => {
		const appEnv = getEnv(ctx.env)
		setAuthSessionSecret(appEnv.COOKIE_SECRET)
		ctx.responseHeaders.set('Cache-Control', 'private, no-store')
		const pageUrl = new URL(ctx.request.url)
		pageUrl.pathname = view === 'profile' ? '/account' : `/account/${view}`
		pageUrl.search = search
		const user = await requireAuthenticatedPageUser(ctx.request, appEnv, {
			redirectTo: accountReturnLocation(
				ctx.request,
				pageUrl.pathname + pageUrl.search,
			),
		})
		if (user instanceof Response) {
			appendSetCookies(ctx.responseHeaders, user.headers.getSetCookie())
			redirect({
				href: user.headers.get('Location') ?? '/login',
				status: user.status,
			})
		}
		const [accountProfile, accountConnections] = await Promise.all([
			loadAccountProfileData(user, appEnv, {
				includeFormerEmails: view === 'security',
			}),
			view === 'security'
				? loadAccountConnectionsData({ env: appEnv, userId: user.userId })
				: null,
		])
		return { payloads: { accountProfile, accountConnections } }
	},
})

export const loadAccountDeleteConfirmation = defineServerFn({
	id: 'account/loadAccountDeleteConfirmation',
	method: 'GET',
	handler: async (_input, ctx) => {
		const { bindings, user } = await loadPersonalCollection(
			ctx,
			'/account/data',
		)
		return {
			hasUsablePassword: await readAccountHasUsablePassword(
				bindings.APP_DB,
				user.userId,
			),
		}
	},
})

export const loadAccountOnboardingBanner = defineServerFn({
	id: 'account/loadAccountOnboardingBanner',
	method: 'GET',
	handler: async (_input, ctx) => {
		const { bindings, user } = await loadPersonalCollection(ctx, '/account')
		if (!user.emailVerified) return null
		const orgId = personalOrgIdForPerson(user.mcpUser)
		const personId = personalOrgId(user.mcpUser.userId)
		const progress = await loadOnboardingResumeProgress(
			bindings,
			orgId,
			personId,
		)
		const checklist = await loadChecklist(
			bindings,
			orgId,
			personId,
			user.username,
			progress.hasMcpClient,
			progress,
		)
		return { needsOnboarding: !progress.hasMcpClient, checklist }
	},
})

export const loadAccountSecurity = defineServerFn({
	id: 'account/loadAccountSecurity',
	method: 'GET',
	input: z.enum(['passkeys', 'two-factor']),
	handler: async (page, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		const path = `/account/${page}`
		const user = await requireAuthenticatedPageUser(ctx.request, bindings, {
			redirectTo: path,
		})
		if (user instanceof Response) {
			appendSetCookies(ctx.responseHeaders, user.headers.getSetCookie())
			redirect({
				href: user.headers.get('Location') ?? '/login',
				status: user.status,
			})
		}
		return page === 'passkeys'
			? {
					page,
					payload: await loadPasskeysPayload(bindings.APP_DB, user.userId),
					head: loadDocumentHead(ctx, 'accountPasskeys', path),
				}
			: {
					page,
					payload: await loadTwoFactorStatus(bindings.APP_DB, user.userId),
					head: loadDocumentHead(ctx, 'accountTwoFactor', path),
				}
	},
})

export const loadNotificationsPage = defineServerFn({
	id: 'account/loadNotificationsPage',
	method: 'GET',
	input: z.object({}).optional(),
	handler: async (_data, ctx) => {
		const { bindings, user } = await loadPersonalCollection(
			ctx,
			'/account/notifications',
		)
		return {
			payload: await loadAccountNotificationsData({
				env: bindings,
				userId: user.mcpUser.userId,
			}),
		}
	},
})

export const setNotificationPreference = defineServerFn({
	id: 'account/setNotificationPreference',
	method: 'POST',
	input: z.object({
		kind: notificationKindSchema,
		channel: z.enum(notificationChannels),
		enabled: z.boolean(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, ({ env, user }) =>
			updateNotificationPreference({
				env,
				userId: user.mcpUser.userId,
				kind: data.kind,
				channel: data.channel,
				enabled: data.enabled,
			}),
		),
})

export const setNotificationCategory = defineServerFn({
	id: 'account/setNotificationCategory',
	method: 'POST',
	input: z.object({
		categoryId: z.enum(categoryIds),
		enabled: z.boolean(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, ({ env, user }) =>
			updateNotificationCategory({
				env,
				userId: user.mcpUser.userId,
				...data,
			}),
		),
})

export const subscribeBrowserPush = defineServerFn({
	id: 'account/subscribeBrowserPush',
	method: 'POST',
	input: z.object({
		endpoint: z.string().url().max(2048),
		p256dh: z.string().min(1).max(256),
		auth: z.string().min(1).max(64),
		replacesEndpoint: z.string().url().max(2048).optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, ({ env, request, user }) =>
			registerBrowserPushSubscription({
				env,
				request,
				userId: user.mcpUser.userId,
				...data,
			}),
		),
})

export const setBrowserPushDevice = defineServerFn({
	id: 'account/setBrowserPushDevice',
	method: 'POST',
	input: z.object({ id: z.string().min(1).max(64), enabled: z.boolean() }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, ({ env, user }) =>
			updateBrowserPushDevice({
				env,
				userId: user.mcpUser.userId,
				...data,
			}),
		),
})

export const loadSecretsPage = defineServerFn({
	id: 'account/loadSecretsPage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		selectedSecretId: z.string().nullable().default(null),
		create: z.boolean().default(false),
		creation: z
			.object({
				name: z.string().nullable().default(null),
				provider: z.string().nullable().default(null),
				description: z.string().nullable().default(null),
				allowedHosts: z.array(z.string()).default([]),
				packageKodyId: z.string().nullable().default(null),
				needKey: z.string().nullable().default(null),
				packageScopedTo: z.string().nullable().default(null),
				packageScopeMissingId: z.boolean().default(false),
				expiresAt: z.string().nullable().default(null),
				allowedPackages: z.array(z.string()).default([]),
			})
			.default({
				name: null,
				provider: null,
				description: null,
				allowedHosts: [],
				packageKodyId: null,
				needKey: null,
				packageScopedTo: null,
				packageScopeMissingId: false,
				expiresAt: null,
				allowedPackages: [],
			}),
		approval: z
			.object({
				hosts: z.array(z.string()).default([]),
				names: z.array(z.string()).default([]),
				packageId: z.string().optional(),
				scope: z.enum(['user', 'package', 'session']).default('user'),
				storagePackageId: z.string().optional(),
				sessionId: z.string().optional(),
			})
			.default({ hosts: [], names: [], scope: 'user' }),
	}),
	handler: async (data, ctx) => {
		const pathname = routes.orgSecrets.href({ orgSlug: data.orgSlug })
		if (data.create && data.creation.name) {
			redirect({
				href:
					buildCredentialCreateHref({
						...data.creation,
						orgSlug: data.orgSlug,
						kind: 'secret',
					}) + (data.creation.packageScopeMissingId ? '&scope=package' : ''),
				status: 302,
			})
		}
		const { bindings, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'secrets',
			returnTo: pathname,
		})
		const payload = await loadAccountSecretsSelection({
			env: bindings,
			user,
			selectedSecretId: data.selectedSecretId,
			approval: data.approval,
		})
		return {
			payload,
			head: loadDocumentHead(ctx, 'orgSecrets', pathname, {
				accountSecrets: payload,
			}),
		}
	},
})

export const revealAccountSecret = defineServerFn({
	id: 'account/revealAccountSecret',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		secretId: z.string().min(1),
	}),
	handler: async (data, ctx) => {
		const { bindings, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'secrets',
			returnTo: routes.orgSecrets.href({ orgSlug: data.orgSlug }),
		})
		const value = await readAccountSecretValue({
			env: bindings,
			user,
			secretId: data.secretId,
		})
		if (value === null) notFound()
		return value
	},
})

export const loadMemoriesPage = defineServerFn({
	id: 'account/loadMemoriesPage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		memoryId: z.string().trim().min(1).optional(),
		selected: z.string().trim().min(1).optional(),
		query: z.string().default(''),
		includeDeleted: z.boolean().default(false),
	}),
	handler: async (data, ctx) => {
		const pathname =
			routes.orgMemories.href({ orgSlug: data.orgSlug }) +
			(data.memoryId ? `/${encodeURIComponent(data.memoryId)}` : '')
		const params = new URLSearchParams()
		if (data.selected) params.set('selected', data.selected)
		if (data.query) params.set('q', data.query)
		if (data.includeDeleted) params.set('includeDeleted', 'true')
		const search = params.size ? `?${params}` : ''
		const { bindings, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'memories',
			returnTo: pathname + search,
		})
		const payload = await loadAccountMemoriesData({
			env: bindings,
			user,
			query: data.query,
			includeDeleted: data.includeDeleted,
			selectedMemoryId: data.memoryId ?? data.selected ?? null,
		})
		return {
			payload,
			head: loadDocumentHead(
				ctx,
				'orgMemories',
				pathname,
				{ accountMemories: payload },
				search,
			),
		}
	},
})

export const saveProfile = defineServerFn({
	id: 'account/saveProfile',
	method: 'POST',
	input: z.object({
		displayName: z.string(),
		bio: z.string(),
		profileVisibility: z.enum(['public', 'private']),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) =>
			saveAccountProfile({ ...context, body: data }),
		),
})

export const saveSecret = defineServerFn({
	id: 'account/saveSecret',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema.optional(),
		fields: saveSecretSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) => {
				const result = await saveAccountSecret({ ...context, ...data })
				if (
					result.status === 400 &&
					!result.data.ok &&
					'selectedSecret' in result.data
				) {
					return result.data
				}
				return requireOperationResult(result)
			},
		),
})

export const deleteSecret = defineServerFn({
	id: 'account/deleteSecret',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema.optional(),
		fields: deleteSecretSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) =>
				requireOperationResult(
					await deleteAccountSecret({ ...context, ...data }),
				),
		),
})

export const disconnectSecret = defineServerFn({
	id: 'account/disconnectSecret',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema.optional(),
		fields: disconnectSecretSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) =>
				requireOperationResult(
					await disconnectAccountSecret({ ...context, ...data }),
				),
		),
})

export const deletePasskey = defineServerFn({
	id: 'account/deletePasskey',
	method: 'POST',
	input: z.object({ passkeyId: z.string() }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await deleteAccountPasskey({ ...context, ...data })
			if ('error' in result) throw new Error(result.error)
			return result
		}),
})

export const renamePasskey = defineServerFn({
	id: 'account/renamePasskey',
	method: 'POST',
	input: z.object({ passkeyId: z.string(), name: z.string().optional() }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await renameAccountPasskey({ ...context, ...data })
			if ('error' in result) throw new Error(result.error)
			return result
		}),
})

export const startTwoFactorSetup = defineServerFn({
	id: 'account/startTwoFactorSetup',
	method: 'POST',
	input: z.object({}).default({}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await startAccountTwoFactorSetup({ ...context, ...data })
			if ('retryAfter' in result) {
				ctx.responseHeaders.set('Retry-After', result.retryAfter)
			}
			return result
		}),
})

export const confirmTwoFactorSetup = defineServerFn({
	id: 'account/confirmTwoFactorSetup',
	method: 'POST',
	input: z.object({ code: z.string() }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await confirmAccountTwoFactorSetup({ ...context, ...data })
			if ('retryAfter' in result) {
				ctx.responseHeaders.set('Retry-After', result.retryAfter)
			}
			return result
		}),
})

export const cancelTwoFactorSetup = defineServerFn({
	id: 'account/cancelTwoFactorSetup',
	method: 'POST',
	input: z.object({}).default({}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await cancelAccountTwoFactorSetup({ ...context, ...data })
			if ('retryAfter' in result) {
				ctx.responseHeaders.set('Retry-After', result.retryAfter)
			}
			return result
		}),
})

export const disableTwoFactor = defineServerFn({
	id: 'account/disableTwoFactor',
	method: 'POST',
	input: z.object({ code: z.string() }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await disableAccountTwoFactor({ ...context, ...data })
			if ('retryAfter' in result) {
				ctx.responseHeaders.set('Retry-After', result.retryAfter)
			}
			return result
		}),
})

export const changePassword = defineServerFn({
	id: 'account/changePassword',
	method: 'POST',
	input: z.object({
		currentPassword: z.string().optional(),
		newPassword: z.string(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await changeAccountPassword({ ...context, body: data })
			if (result.sessionCookie) {
				ctx.responseHeaders.append('Set-Cookie', result.sessionCookie)
			}
			if (result.retryAfter) {
				ctx.responseHeaders.set('Retry-After', result.retryAfter)
			}
			return result.payload
		}),
})

export const deleteOwnAccount = defineServerFn({
	id: 'account/deleteOwnAccount',
	method: 'POST',
	input: z.object({
		confirmation: z.string(),
		password: z.string().optional(),
	}),
	handler: async (data, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		const user = await readAuthenticatedAppUserForDeletion(
			ctx.request,
			bindings,
		)
		if (!user) throw new WebsiteAuthenticationError()
		const result = await deleteAccount({
			env: bindings,
			request: ctx.request,
			user,
			body: data,
		})
		if ('sessionCookie' in result && result.sessionCookie) {
			ctx.responseHeaders.append('Set-Cookie', result.sessionCookie)
		}
		return result.payload
	},
})

export const signOut = defineServerFn({
	id: 'account/signOut',
	method: 'POST',
	handler: async (_input, ctx) => {
		setAuthSessionSecret(getEnv(ctx.env).COOKIE_SECRET)
		ctx.responseHeaders.append(
			'Set-Cookie',
			await destroyAuthCookie(isSecureRequest(ctx.request)),
		)
		return { ok: true as const }
	},
})

export const setExperiment = defineServerFn({
	id: 'account/setExperiment',
	method: 'POST',
	input: z.object({
		experiment: z.string().min(1),
		enabled: z.boolean(),
	}),
	handler: async (data, ctx) => {
		const [{ selfServeExperimentIds }, { setWebsiteExperiment }] =
			await Promise.all([
				import('#universal/feature-flags/experiments.ts'),
				import('#app/experiment-opt-in.ts'),
			])
		if (
			!(selfServeExperimentIds as ReadonlyArray<string>).includes(
				data.experiment,
			)
		) {
			throw new Error(`Unknown experiment: ${data.experiment}`)
		}
		return withWebsiteMutation(ctx, {}, (context) =>
			setWebsiteExperiment({
				...context,
				experiment: data.experiment as (typeof selfServeExperimentIds)[number],
				enabled: data.enabled,
			}),
		)
	},
})

export const loadIntegrationPlatformCatalog = defineServerFn({
	id: 'account/loadIntegrationPlatformCatalog',
	method: 'GET',
	input: z.object({ orgSlug: z.string().regex(/^[a-zA-Z0-9_-]+$/) }),
	handler: async (data, ctx) => {
		const [{ loadPlatformIntegrationCatalog }, { ownerIdFromCaller }] =
			await Promise.all([
				import('#app/platform-integration-catalog.ts'),
				import('#worker/request-context/owner-id.ts'),
			])
		const { bindings, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'integrations',
			returnTo: routes.orgIntegrations.href({ orgSlug: data.orgSlug }),
		})
		return loadPlatformIntegrationCatalog({
			env: bindings,
			userId: ownerIdFromCaller({ request: user.request, user: user.mcpUser }),
		})
	},
})
