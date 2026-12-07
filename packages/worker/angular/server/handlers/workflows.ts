import { z } from 'zod'
import {
	loadAccountWorkflowDetail,
	loadAccountWorkflowsData,
} from '#app/account-workflows-data.ts'
import { cancelAccountWorkflowRun } from '#app/handlers/account-workflows.ts'
import { requireOperationResult } from '#app/operation-result.ts'
import { routes } from '#universal/routes.ts'
import { defineServerFn, type RpcHandlerContext } from '../rpc.ts'
import {
	loadDocumentHead,
	loadScopedCollection,
	withWebsiteMutation,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const workflowOrgInput = z.object({ orgSlug: orgSlugSchema })

async function workflowsScope(
	ctx: RpcHandlerContext,
	orgSlug: string,
	returnTo: string,
) {
	const { bindings, user } = await loadScopedCollection(ctx, {
		orgSlug,
		section: 'workflows',
		returnTo,
	})
	return { env: bindings, user }
}

export const loadWorkflowsPage = defineServerFn({
	id: 'workflows/loadWorkflowsPage',
	method: 'GET',
	input: workflowOrgInput.extend({
		refreshStatus: z.boolean().optional(),
		returnToWorkflowId: z.string().trim().min(1).optional(),
	}),
	handler: async (data, ctx) => {
		const pathname = routes.orgWorkflows.href({ orgSlug: data.orgSlug })
		const scope = await workflowsScope(
			ctx,
			data.orgSlug,
			data.returnToWorkflowId
				? `${pathname}/${encodeURIComponent(data.returnToWorkflowId)}`
				: pathname,
		)
		const payload = await loadAccountWorkflowsData({
			...scope,
			selectedWorkflowId:
				data.refreshStatus === false ? (data.returnToWorkflowId ?? null) : null,
			refreshStatus: data.refreshStatus,
		})
		return {
			payload,
			head: loadDocumentHead(ctx, 'orgWorkflows', pathname),
		}
	},
})

export const loadWorkflowDetail = defineServerFn({
	id: 'workflows/loadWorkflowDetail',
	method: 'GET',
	input: workflowOrgInput.extend({ workflowId: z.string().trim().min(1) }),
	handler: async (data, ctx) => {
		const pathname = `${routes.orgWorkflows.href({ orgSlug: data.orgSlug })}/${encodeURIComponent(data.workflowId)}`
		const scope = await workflowsScope(ctx, data.orgSlug, pathname)
		return loadAccountWorkflowDetail({
			...scope,
			workflowId: data.workflowId,
		})
	},
})

export const cancelWorkflowRun = defineServerFn({
	id: 'workflows/cancelWorkflowRun',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema.optional(),
		workflowId: z.string().trim().min(1),
		runId: z.string().trim().min(1),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: data.orgSlug ? { orgSlug: data.orgSlug } : undefined },
			async (context) =>
				requireOperationResult(
					await cancelAccountWorkflowRun({
						...context,
						workflowId: data.workflowId,
						runId: data.runId,
					}),
				),
		),
})
