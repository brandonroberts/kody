import { z } from 'zod'
import {
	loadAccountEmailDeliveryEvents,
	loadAccountEmailDetail,
	loadAccountEmailSenderOptions,
	loadAccountEmailText,
	readAccountEmailData,
	readAccountEmailUsage,
} from '#app/account-email-data.ts'
import {
	addAccountEmailDestination,
	removeAccountEmailDestination,
	resendAccountEmailDestination,
	setDefaultAccountEmailDestination,
} from '#app/handlers/account-email-destinations.ts'
import {
	blockAccountEmailSender,
	classifyAccountEmailMessage,
	deleteAccountEmailMessage,
	resumeAccountOutboundDelivery,
} from '#app/handlers/account-email.ts'
import { requireOperationResult } from '#app/operation-result.ts'
import {
	defaultEmailMessageView,
	emailClassificationValues,
	isEmailMessageView,
	type EmailMessageView,
} from '#universal/email-message-view.ts'
import { AuthorizationError } from '#worker/authorization/authorize.ts'
import {
	buildEmailDestinationsLoaderData,
	listEmailNotificationDestinations,
} from '#worker/email/destinations.ts'
import { defineServerFn, type RpcHandlerContext } from '../rpc.ts'
import {
	loadPersonalCollection,
	loadScopedCollection,
	withWebsiteMutation,
} from './_context.ts'

export type EmailMissingGrant = { missingGrant: 'email:read' }

const orgSlugOptional = z
	.string()
	.regex(/^[a-zA-Z0-9_-]+$/)
	.optional()

function normalizeEmailListInput(raw: unknown): {
	org: string | null
	query: string
	view: EmailMessageView
	page: number
	pageSize: number
} {
	const input = (raw ?? {}) as {
		org?: unknown
		query?: unknown
		view?: unknown
		page?: unknown
		pageSize?: unknown
	}
	const org = input.org ?? null
	if (
		org !== null &&
		(typeof org !== 'string' || !org || /[/\\?#]/.test(org))
	) {
		throw new Error('Invalid inbox organization')
	}
	const view: EmailMessageView = isEmailMessageView(input.view)
		? input.view
		: defaultEmailMessageView
	const pageNum = Number.parseInt(String(input.page ?? '1'), 10)
	const pageSizeNum = Number.parseInt(String(input.pageSize ?? '25'), 10)
	return {
		org,
		query: typeof input.query === 'string' ? input.query.trim() : '',
		view,
		page: Number.isFinite(pageNum) && pageNum > 0 ? pageNum : 1,
		pageSize:
			Number.isFinite(pageSizeNum) && pageSizeNum > 0
				? Math.min(pageSizeNum, 100)
				: 25,
	}
}

function emailListHref(input: { org: string | null }) {
	return input.org
		? `/@${encodeURIComponent(input.org)}/-/email`
		: '/account/email'
}

async function emailContext(
	ctx: RpcHandlerContext,
	org: string | null,
	returnTo: string,
) {
	return org
		? loadScopedCollection(ctx, { orgSlug: org, section: 'email', returnTo })
		: loadPersonalCollection(ctx, returnTo)
}

async function unlessEmailReadMissing<T>(
	read: () => Promise<T>,
): Promise<T | EmailMissingGrant> {
	try {
		return await read()
	} catch (error) {
		if (
			error instanceof AuthorizationError &&
			error.code === 'missing_permission' &&
			error.permission === 'email:read'
		) {
			return { missingGrant: 'email:read' }
		}
		throw error
	}
}

function readJsonRecord(
	value: string | Record<string, unknown>,
): Record<string, unknown> | null {
	if (typeof value !== 'string') return value
	try {
		const parsed = JSON.parse(value) as unknown
		return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: null
	} catch {
		return null
	}
}

const detailInputSchema = z.object({
	org: z
		.string()
		.regex(/^[a-zA-Z0-9_-]+$/)
		.nullable()
		.default(null),
	messageId: z.string().trim().min(1),
})

export const loadEmailList = defineServerFn({
	id: 'email/loadEmailList',
	method: 'GET',
	input: normalizeEmailListInput,
	handler: async (data, ctx) => {
		const { bindings, user } = await emailContext(
			ctx,
			data.org,
			emailListHref(data),
		)
		const result = await unlessEmailReadMissing(() =>
			readAccountEmailData({
				env: bindings,
				user,
				query: data.query,
				view: data.view,
				page: data.page,
				pageSize: data.pageSize,
				includeMailboxSummary: false,
			}),
		)
		if ('missingGrant' in result) return result
		const {
			selectedMessage: _selectedMessage,
			inboxes: _inboxes,
			usage: _usage,
			...list
		} = result
		return list
	},
})

export const loadEmailUsage = defineServerFn({
	id: 'email/loadEmailUsage',
	method: 'GET',
	input: z.object({ org: z.string().nullable().default(null) }),
	handler: async (data, ctx) => {
		const normalized = normalizeEmailListInput({ org: data.org })
		const { bindings, user } = await emailContext(
			ctx,
			normalized.org,
			emailListHref(normalized),
		)
		return unlessEmailReadMissing(() =>
			readAccountEmailUsage({ env: bindings, user }),
		)
	},
})

export const loadEmailDetail = defineServerFn({
	id: 'email/loadEmailDetail',
	method: 'GET',
	input: detailInputSchema,
	handler: async (data, ctx) => {
		const { bindings, user } = await emailContext(
			ctx,
			data.org,
			emailListHref(data),
		)
		const detail = await unlessEmailReadMissing(() =>
			loadAccountEmailDetail({
				env: bindings,
				user,
				messageId: data.messageId,
				includeTextBody: false,
				includeDeliveryEvents: false,
				includeSenderOptions: false,
			}),
		)
		if (!detail || 'missingGrant' in detail) return null
		const { text_body: _textBody, ...display } = detail
		return {
			...display,
			headers: display.headers ? readJsonRecord(display.headers) : null,
		}
	},
})

export const loadEmailText = defineServerFn({
	id: 'email/loadEmailText',
	method: 'GET',
	input: detailInputSchema,
	handler: async (data, ctx) => {
		const { bindings, user } = await emailContext(
			ctx,
			data.org,
			emailListHref(data),
		)
		const text = await unlessEmailReadMissing(() =>
			loadAccountEmailText({
				env: bindings,
				user,
				messageId: data.messageId,
			}),
		)
		return typeof text === 'string' ? text : null
	},
})

export const loadEmailDeliveryEvents = defineServerFn({
	id: 'email/loadEmailDeliveryEvents',
	method: 'GET',
	input: detailInputSchema,
	handler: async (data, ctx) => {
		const { bindings, user } = await emailContext(
			ctx,
			data.org,
			emailListHref(data),
		)
		const events = await unlessEmailReadMissing(() =>
			loadAccountEmailDeliveryEvents({
				env: bindings,
				user,
				messageId: data.messageId,
			}),
		)
		return 'missingGrant' in events ? [] : events
	},
})

export const loadEmailSenderOptions = defineServerFn({
	id: 'email/loadEmailSenderOptions',
	method: 'GET',
	input: detailInputSchema,
	handler: async (data, ctx) => {
		const { bindings, user } = await emailContext(
			ctx,
			data.org,
			emailListHref(data),
		)
		const options = await unlessEmailReadMissing(() =>
			loadAccountEmailSenderOptions({
				env: bindings,
				user,
				messageId: data.messageId,
			}),
		)
		return options && 'missingGrant' in options ? null : options
	},
})

export const loadEmailDestinations = defineServerFn({
	id: 'email/loadEmailDestinations',
	method: 'GET',
	handler: async (_input, ctx) => {
		const { bindings, user } = await emailContext(ctx, null, '/account/email')
		return buildEmailDestinationsLoaderData(
			await listEmailNotificationDestinations({
				db: bindings.APP_DB,
				dbUserId: user.userId,
				accountEmail: user.email,
				accountEmailVerified: user.emailVerified,
			}),
		)
	},
})

export const deleteEmailMessage = defineServerFn({
	id: 'email/deleteEmailMessage',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugOptional,
		messageId: z.string().trim().min(1),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) =>
				requireOperationResult(
					await deleteAccountEmailMessage({
						...context,
						messageId: data.messageId,
					}),
				),
		),
})

export const classifyEmailMessage = defineServerFn({
	id: 'email/classifyEmailMessage',
	method: 'POST',
	input: z
		.object({
			orgSlug: orgSlugOptional,
			messageId: z.string().trim().min(1),
			classification: z.enum(emailClassificationValues).optional(),
			archived: z.boolean().optional(),
		})
		.refine(
			(value) =>
				value.classification !== undefined || value.archived !== undefined,
			'Provide classification, archived, or both.',
		),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) =>
				requireOperationResult(
					await classifyAccountEmailMessage({
						...context,
						messageId: data.messageId,
						classification: data.classification,
						archived: data.archived,
					}),
				),
		),
})

export const blockEmailMessageSender = defineServerFn({
	id: 'email/blockEmailMessageSender',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugOptional,
		messageId: z.string().trim().min(1),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) =>
				requireOperationResult(
					await blockAccountEmailSender({
						...context,
						messageId: data.messageId,
					}),
				),
		),
})

export const addEmailDestination = defineServerFn({
	id: 'email/addEmailDestination',
	method: 'POST',
	input: z.object({ email: z.string().trim().min(1) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await addAccountEmailDestination({
				...context,
				email: data.email,
			})
			new Headers(result.headers).forEach((value, key) =>
				ctx.responseHeaders.set(key, value),
			)
			return requireOperationResult(result)
		}),
})

export const resendEmailDestination = defineServerFn({
	id: 'email/resendEmailDestination',
	method: 'POST',
	input: z.object({ destinationId: z.string().trim().min(1) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await resendAccountEmailDestination({
				...context,
				destinationId: data.destinationId,
			})
			new Headers(result.headers).forEach((value, key) =>
				ctx.responseHeaders.set(key, value),
			)
			return requireOperationResult(result)
		}),
})

export const setDefaultEmailDestination = defineServerFn({
	id: 'email/setDefaultEmailDestination',
	method: 'POST',
	input: z.object({ destinationId: z.string().trim().min(1) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await setDefaultAccountEmailDestination({
				...context,
				destinationId: data.destinationId,
			})
			new Headers(result.headers).forEach((value, key) =>
				ctx.responseHeaders.set(key, value),
			)
			return requireOperationResult(result)
		}),
})

export const removeEmailDestination = defineServerFn({
	id: 'email/removeEmailDestination',
	method: 'POST',
	input: z.object({ destinationId: z.string().trim().min(1) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await removeAccountEmailDestination({
				...context,
				destinationId: data.destinationId,
			})
			new Headers(result.headers).forEach((value, key) =>
				ctx.responseHeaders.set(key, value),
			)
			return requireOperationResult(result)
		}),
})

export const resumeOutboundEmailDelivery = defineServerFn({
	id: 'email/resumeOutboundEmailDelivery',
	method: 'POST',
	input: z.strictObject({ orgSlug: orgSlugOptional }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) =>
				requireOperationResult(await resumeAccountOutboundDelivery(context)),
		),
})
