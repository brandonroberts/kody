import { z } from 'zod'
import {
	loadAccountJobDetail,
	loadAccountJobList,
	loadAccountJobParams,
	loadAccountJobRecentRuns,
} from '#app/account-jobs-data.ts'
import {
	runAccountJobNow,
	setAccountJobKillSwitch,
} from '#app/handlers/account-jobs.ts'
import { requireOperationResult } from '#app/operation-result.ts'
import { routes } from '#universal/routes.ts'
import { defineServerFn, type RpcHandlerContext } from '../rpc.ts'
import {
	loadDocumentHead,
	loadScopedCollection,
	withWebsiteMutation,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const jobsOrgInput = z.object({ orgSlug: orgSlugSchema })

async function jobsScope(
	ctx: RpcHandlerContext,
	orgSlug: string,
	returnTo: string,
) {
	const { bindings, user } = await loadScopedCollection(ctx, {
		orgSlug,
		section: 'jobs',
		returnTo,
	})
	return { env: bindings, user }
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

export const loadJobsPage = defineServerFn({
	id: 'jobs/loadJobsPage',
	method: 'GET',
	input: jobsOrgInput.extend({
		page: z.number().int().positive().default(1),
		jobId: z.string().trim().min(1).optional(),
	}),
	handler: async (data, ctx) => {
		const pathname = routes.orgJobs.href({ orgSlug: data.orgSlug })
		const scope = await jobsScope(
			ctx,
			data.orgSlug,
			data.jobId ? `${pathname}/${encodeURIComponent(data.jobId)}` : pathname,
		)
		return {
			payload: await loadAccountJobList({
				...scope,
				page: data.page,
				jobId: data.jobId,
			}),
			head: loadDocumentHead(ctx, 'orgJobs', pathname),
		}
	},
})

export const loadJobDetail = defineServerFn({
	id: 'jobs/loadJobDetail',
	method: 'GET',
	input: jobsOrgInput.extend({ jobId: z.string().trim().min(1) }),
	handler: async (data, ctx) => {
		const pathname = `${routes.orgJobs.href({ orgSlug: data.orgSlug })}/${encodeURIComponent(data.jobId)}`
		const scope = await jobsScope(ctx, data.orgSlug, pathname)
		return loadAccountJobDetail({ ...scope, jobId: data.jobId })
	},
})

export const loadJobRecentRuns = defineServerFn({
	id: 'jobs/loadJobRecentRuns',
	method: 'GET',
	input: jobsOrgInput.extend({ jobId: z.string().trim().min(1) }),
	handler: async (data, ctx) => {
		const pathname = `${routes.orgJobs.href({ orgSlug: data.orgSlug })}/${encodeURIComponent(data.jobId)}`
		const scope = await jobsScope(ctx, data.orgSlug, pathname)
		return loadAccountJobRecentRuns({ ...scope, jobId: data.jobId })
	},
})

export const loadJobParams = defineServerFn({
	id: 'jobs/loadJobParams',
	method: 'GET',
	input: jobsOrgInput.extend({ jobId: z.string().trim().min(1) }),
	handler: async (data, ctx) => {
		const pathname = `${routes.orgJobs.href({ orgSlug: data.orgSlug })}/${encodeURIComponent(data.jobId)}`
		const scope = await jobsScope(ctx, data.orgSlug, pathname)
		const result = await loadAccountJobParams({ ...scope, jobId: data.jobId })
		return result ? { ...result, params: readJsonRecord(result.params) } : null
	},
})

export const setJobKillSwitch = defineServerFn({
	id: 'jobs/setJobKillSwitch',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema.optional(),
		jobId: z.string().trim().min(1),
		killSwitchEnabled: z.boolean(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) =>
				requireOperationResult(
					await setAccountJobKillSwitch({
						...context,
						id: data.jobId,
						killSwitchEnabled: data.killSwitchEnabled,
					}),
				),
		),
})

export const runJobNow = defineServerFn({
	id: 'jobs/runJobNow',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema.optional(),
		jobId: z.string().trim().min(1),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) =>
				requireOperationResult(
					await runAccountJobNow({ ...context, id: data.jobId }),
				),
		),
})
