import { z } from 'zod'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { getEnv } from '#app/env.ts'
import {
	mintPackageWebhook as mintPackageWebhookOp,
	readPackageWebhooksData,
	removeOrphanedPackageWebhookEndpoint as removeOrphanedPackageWebhookEndpointOp,
	revealPackageWebhook as revealPackageWebhookOp,
	rotatePackageWebhook as rotatePackageWebhookOp,
} from '#app/handlers/package-webhooks.ts'
import { requireOperationResult } from '#app/operation-result.ts'
import { loadAccountWebhooksData } from '#app/package-webhooks-data.ts'
import {
	packageWebhookEndpointInput,
	packageWebhookInput,
} from '#universal/package-access-mutations.ts'
import { routes } from '#universal/routes.ts'
import { defineServerFn } from '../rpc.ts'
import {
	loadDocumentHead,
	loadScopedCollection,
	notFound,
	redirect,
	withWebsiteMutation,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)

export const loadWebhooksPage = defineServerFn({
	id: 'webhooks/loadWebhooksPage',
	method: 'GET',
	input: z.object({ orgSlug: orgSlugSchema }),
	handler: async (data, ctx) => {
		const pathname = routes.orgWebhooks.href({ orgSlug: data.orgSlug })
		const { bindings, user, request } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'webhooks',
			returnTo: pathname,
		})
		const payload = await loadAccountWebhooksData({
			env: bindings,
			user,
			requestUrl: request.url,
		})
		return {
			payload,
			head: loadDocumentHead(ctx, 'orgWebhooks', pathname, {
				accountWebhooks: payload,
			}),
		}
	},
})

export const loadPackageWebhooks = defineServerFn({
	id: 'webhooks/loadPackageWebhooks',
	method: 'GET',
	input: z.object({
		username: z.string().min(1),
		kodyId: z.string().min(1),
	}),
	handler: async (data, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		ctx.responseHeaders.set('Cache-Control', 'no-store')
		const result = await readPackageWebhooksData(ctx.request, data, bindings)
		if (result.status === 404) notFound()
		if (result.status === 302 || result.status === 301) {
			const location =
				'location' in result && typeof result.location === 'string'
					? result.location
					: '/login'
			redirect({ href: location, status: result.status })
		}
		return result.data
	},
})

export const mintPackageWebhook = defineServerFn({
	id: 'webhooks/mintPackageWebhook',
	method: 'POST',
	input: packageWebhookInput,
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ request, env }) =>
			requireOperationResult(
				await mintPackageWebhookOp({
					request,
					env,
					params: { username: data.username, kodyId: data.kodyId },
					webhookName: data.webhookName,
				}),
			),
		),
})

export const rotatePackageWebhook = defineServerFn({
	id: 'webhooks/rotatePackageWebhook',
	method: 'POST',
	input: packageWebhookInput,
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ request, env }) =>
			requireOperationResult(
				await rotatePackageWebhookOp({
					request,
					env,
					params: { username: data.username, kodyId: data.kodyId },
					webhookName: data.webhookName,
				}),
			),
		),
})

export const revealPackageWebhook = defineServerFn({
	id: 'webhooks/revealPackageWebhook',
	method: 'POST',
	input: packageWebhookInput,
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ request, env }) =>
			requireOperationResult(
				await revealPackageWebhookOp({
					request,
					env,
					params: { username: data.username, kodyId: data.kodyId },
					webhookName: data.webhookName,
				}),
			),
		),
})

export const removeOrphanedPackageWebhookEndpoint = defineServerFn({
	id: 'webhooks/removeOrphanedPackageWebhookEndpoint',
	method: 'POST',
	input: packageWebhookEndpointInput,
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ request, env }) =>
			requireOperationResult(
				await removeOrphanedPackageWebhookEndpointOp({
					request,
					env,
					params: { username: data.username, kodyId: data.kodyId },
					endpointId: data.endpointId,
				}),
			),
		),
})
