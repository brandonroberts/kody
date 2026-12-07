import { z } from 'zod'
import {
	cancelExecutionContextRunForUser,
	deleteExecutionContextForUser,
	dismissExecutionContextNoticeForUser,
	listExecutionContextAuditForUser,
	listExecutionContextRunsForUser,
	loadExecutionContextsPageData,
	optIntoExecutionContextForUser,
	optOutOfExecutionContextForUser,
	runExecutionContextDaemonActionForUser,
	setExecutionChainForUser,
	setExecutionContextHopRecordingForUser,
	turnOffExecutionContextCommandsForUser,
} from '#app/handlers/execution-contexts.ts'
import { maxChainContexts } from '#universal/execution-contexts.ts'
import { routes } from '#universal/routes.ts'
import { defineServerFn } from '../rpc.ts'
import {
	loadDocumentHead,
	loadScopedCollection,
	notFound,
	withWebsiteMutation,
	withWebsiteRead,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const segmentSchema = z
	.string()
	.min(1)
	.max(200)
	.refine((value) => !/[\\/]/.test(value) && value !== '.' && value !== '..')
const searchEntriesSchema = z
	.array(z.tuple([z.string(), z.string()]))
	.default([])
const chainEntrySchema = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('context'), id: segmentSchema }),
	z.object({ kind: z.literal('cloud') }),
])

export const loadExecutionContextsPage = defineServerFn({
	id: 'execution-contexts/loadExecutionContextsPage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		contextId: segmentSchema.optional(),
		cursor: z.string().min(1).max(1024).optional(),
		search: searchEntriesSchema,
	}),
	handler: async (data, ctx) => {
		const pathname = routes.orgExecutionContexts.href({
			orgSlug: data.orgSlug,
		})
		const params = new URLSearchParams(data.search)
		const search = params.size ? `?${params}` : ''
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'execution-contexts',
			returnTo: pathname + search,
		})
		const payload = await loadExecutionContextsPageData({
			env: bindings,
			request,
			user,
			orgSlug: data.orgSlug,
			selectedContextId: data.contextId ?? null,
			cursor: data.cursor ?? null,
		})
		if ('notFound' in payload) notFound()
		return {
			payload,
			head: loadDocumentHead(
				ctx,
				'orgExecutionContexts',
				pathname,
				undefined,
				search,
			),
		}
	},
})

export const optIntoExecutionContext = defineServerFn({
	id: 'execution-contexts/optIntoExecutionContext',
	method: 'POST',
	input: z.object({ orgSlug: orgSlugSchema, contextId: segmentSchema }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				optIntoExecutionContextForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					contextId: data.contextId,
				}),
		),
})

export const optOutOfExecutionContext = defineServerFn({
	id: 'execution-contexts/optOutOfExecutionContext',
	method: 'POST',
	input: z.object({ orgSlug: orgSlugSchema, contextId: segmentSchema }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				optOutOfExecutionContextForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					contextId: data.contextId,
				}),
		),
})

export const deleteExecutionContext = defineServerFn({
	id: 'execution-contexts/deleteExecutionContext',
	method: 'POST',
	input: z.object({ orgSlug: orgSlugSchema, contextId: segmentSchema }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				deleteExecutionContextForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					contextId: data.contextId,
				}),
		),
})

export const turnOffExecutionContextCommands = defineServerFn({
	id: 'execution-contexts/turnOffExecutionContextCommands',
	method: 'POST',
	input: z.object({ orgSlug: orgSlugSchema, contextId: segmentSchema }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				turnOffExecutionContextCommandsForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					contextId: data.contextId,
				}),
		),
})

export const setExecutionContextHopRecording = defineServerFn({
	id: 'execution-contexts/setExecutionContextHopRecording',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		contextId: segmentSchema,
		enabled: z.boolean(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				setExecutionContextHopRecordingForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					contextId: data.contextId,
					enabled: data.enabled,
				}),
		),
})

export const runExecutionContextDaemonAction = defineServerFn({
	id: 'execution-contexts/runExecutionContextDaemonAction',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		contextId: segmentSchema,
		action: z.enum(['ping', 'restart', 'stop']),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				runExecutionContextDaemonActionForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					contextId: data.contextId,
					action: data.action,
				}),
		),
})

export const dismissExecutionContextNotice = defineServerFn({
	id: 'execution-contexts/dismissExecutionContextNotice',
	method: 'POST',
	input: z.object({ orgSlug: orgSlugSchema, noticeId: segmentSchema }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				dismissExecutionContextNoticeForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					noticeId: data.noticeId,
				}),
		),
})

export const setExecutionChain = defineServerFn({
	id: 'execution-contexts/setExecutionChain',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		chain: z.array(chainEntrySchema).max(maxChainContexts),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				setExecutionChainForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					chain: data.chain,
				}),
		),
})

export const loadExecutionContextRuns = defineServerFn({
	id: 'execution-contexts/loadExecutionContextRuns',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		contextId: segmentSchema,
		cursor: z.string().min(1).max(1024).optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteRead(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				listExecutionContextRunsForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					contextId: data.contextId,
					cursor: data.cursor ?? undefined,
				}),
		),
})

export const cancelExecutionContextRun = defineServerFn({
	id: 'execution-contexts/cancelExecutionContextRun',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		contextId: segmentSchema,
		runId: segmentSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				cancelExecutionContextRunForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					contextId: data.contextId,
					runId: data.runId,
				}),
		),
})

export const loadExecutionContextAudit = defineServerFn({
	id: 'execution-contexts/loadExecutionContextAudit',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		contextId: segmentSchema,
		cursor: z.string().min(1).max(1024).optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteRead(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			({ env, request, user }) =>
				listExecutionContextAuditForUser({
					env,
					request,
					user,
					orgSlug: data.orgSlug,
					contextId: data.contextId,
					cursor: data.cursor ?? undefined,
				}),
		),
})
