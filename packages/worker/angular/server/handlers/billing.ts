import { z } from 'zod'
import {
	saveWebsiteCreditSettings,
	startWebsiteCreditTopUp,
} from '#app/handlers/account-credits.ts'
import {
	attachWebsiteReferral,
	loadOrgBillingPageData,
	openWebsiteBillingPortal,
	resolveOrgBillingAccess,
	startWebsiteCheckout,
	submitWebsiteCancellationFeedback,
} from '#app/handlers/org-billing.ts'
import { loadOrgUsagePageResult } from '#app/handlers/org-usage.ts'
import {
	cancelWebsitePlanTransfer,
	retryWebsitePlanTransfer,
	startWebsitePlanTransfer,
} from '#app/handlers/plan-transfer.ts'
import { requireOperationResult } from '#app/operation-result.ts'
import { loadAuthorizedOrgCredits } from '#app/org-credits-access.ts'
import { InvalidCreditLedgerCursorError } from '#app/org-credits-data.ts'
import { orgBillingPath, orgUsagePath } from '#universal/org-pages.ts'
import { PermissionDeniedError } from '#universal/permission-denied.ts'
import {
	applyPromoCodeFromLink,
	evaluateCheckoutLinkForSession,
} from '#worker/billing/checkout-link.ts'
import { defineServerFn } from '../rpc.ts'
import {
	loadDocumentHead,
	loadPersonalCollection,
	loadScopedCollection,
	notFound,
	redirect,
	WebsiteAuthenticationError,
	withWebsiteMutation,
	withWebsiteRead,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const orgInput = z.object({ orgSlug: z.string().min(1) })
const creditSettingsInput = orgInput.extend({
	autoRefill: z.object({
		enabled: z.boolean(),
		thresholdCents: z.number().nullable(),
		amountCents: z.number().nullable(),
		monthlyCapCents: z.number().nullable(),
	}),
	notify: z.object({
		autoRefilled: z.boolean(),
		monthlyCap: z.boolean(),
		lowBalance: z.boolean(),
	}),
})

export const loadBillingPage = defineServerFn({
	id: 'billing/loadBillingPage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		billing: z.string().nullable().default(null),
		error: z.string().nullable().default(null),
		code: z.string().max(64).nullish(),
	}),
	handler: async (data, ctx) => {
		const pathname = orgBillingPath(data.orgSlug)
		const params = new URLSearchParams()
		if (data.billing !== null) params.set('billing', data.billing)
		if (data.error !== null) params.set('error', data.error)
		const search = params.size ? `?${params}` : ''
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'billing',
			returnTo: pathname + search,
		})
		const access = await resolveOrgBillingAccess({
			env: bindings,
			user,
			orgSlug: data.orgSlug,
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		const promoNotice = data.code
			? await applyPromoCodeFromLink({
					env: bindings,
					orgId: access.org.id,
					code: data.code,
				})
			: null
		const payload = await loadOrgBillingPageData({
			env: bindings,
			request,
			user,
			org: access.org,
			billingStatus: data.billing,
			billingError: data.error,
			promoNotice,
		})
		return {
			payload,
			head: loadDocumentHead(ctx, 'orgBilling', pathname, undefined, search),
		}
	},
})

export const loadUsagePage = defineServerFn({
	id: 'billing/loadUsagePage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema.optional(),
		credits: z.string().nullable().default(null),
		error: z.string().nullable().default(null),
		topup: z.string().nullable().default(null),
		sessionId: z.string().nullable().default(null),
	}),
	handler: async (data, ctx) => {
		const pathname = data.orgSlug
			? orgUsagePath(data.orgSlug)
			: '/account/usage'
		const { bindings, request, user } = data.orgSlug
			? await loadScopedCollection(ctx, {
					orgSlug: data.orgSlug,
					section: 'usage',
					returnTo: pathname,
				})
			: await loadPersonalCollection(ctx, pathname)
		const result = await loadOrgUsagePageResult({
			env: bindings,
			request,
			user,
			orgSlug: data.orgSlug,
			creditsStatus: data.credits,
			errorCode: data.error,
			topupStatus: data.topup,
			sessionId: data.sessionId,
		})
		if ('redirectTo' in result && result.redirectTo) {
			redirect({ href: result.redirectTo, status: 302 })
		}
		if ('status' in result && result.status === 404) notFound()
		if ('status' in result && result.status === 403) {
			throw new PermissionDeniedError(
				'error' in result && typeof result.error === 'string'
					? result.error
					: 'Billing access denied.',
			)
		}
		return {
			payload: result,
			head: loadDocumentHead(ctx, 'orgUsage', pathname),
		}
	},
})

export const loadCreditsPage = defineServerFn({
	id: 'billing/loadCreditsPage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		cursor: z.string().nullable().optional(),
		search: z.string().optional(),
	}),
	handler: async (data, ctx) => {
		const pathname = `/@${data.orgSlug}/-/credits`
		const search = new URLSearchParams(data.search ?? '')
		if (data.cursor != null) search.set('cursor', data.cursor)
		const href = pathname + (search.size ? `?${search}` : '')
		try {
			return await withWebsiteRead(
				ctx,
				{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
				async ({ env, user }) => {
					const payload = await loadAuthorizedOrgCredits({
						env,
						user,
						cursor: data.cursor,
					})
					if (!payload) notFound()
					return {
						payload,
						head: loadDocumentHead(
							ctx,
							'orgCredits',
							pathname,
							{ orgCredits: payload },
							search.toString(),
						),
					}
				},
			)
		} catch (error) {
			if (error instanceof WebsiteAuthenticationError) {
				redirect({ href: `/login?redirectTo=${encodeURIComponent(href)}` })
			}
			if (error instanceof InvalidCreditLedgerCursorError) {
				search.delete('cursor')
				redirect({ href: pathname + (search.size ? `?${search}` : '') })
			}
			throw error
		}
	},
})

export const startCheckout = defineServerFn({
	id: 'billing/startCheckout',
	method: 'POST',
	input: orgInput.extend({
		plan: z.literal('pro'),
		interval: z.enum(['month', 'year']),
		promoCode: z.string().optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async (context) =>
				requireOperationResult(
					await startWebsiteCheckout({
						...context,
						orgSlug: data.orgSlug,
						body: data,
					}),
				),
		),
})

export const startCheckoutFromLink = defineServerFn({
	id: 'billing/startCheckoutFromLink',
	method: 'POST',
	input: orgInput.extend({ interval: z.enum(['month', 'year']) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async (context) => {
				const decision = await evaluateCheckoutLinkForSession({
					env: context.env,
					person: context.user.mcpUser,
					org: data.orgSlug,
					plan: 'pro',
					interval: data.interval,
					baseUrl: context.request.url,
					now: new Date(),
				})
				if (!decision.ok) throw new Error(decision.reason)
				const result = requireOperationResult(
					await startWebsiteCheckout({
						...context,
						orgSlug: data.orgSlug,
						body: { plan: 'pro', interval: data.interval },
						newSubscriptionOnly: true,
					}),
				)
				return { url: result.url }
			},
		),
})

export const addReferrer = defineServerFn({
	id: 'billing/addReferrer',
	method: 'POST',
	input: orgInput.extend({ referrer: z.string().max(256) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async (context) =>
				requireOperationResult(
					await attachWebsiteReferral({
						...context,
						orgSlug: data.orgSlug,
						body: data,
					}),
				),
		),
})

export const startCreditTopUp = defineServerFn({
	id: 'billing/startCreditTopUp',
	method: 'POST',
	input: orgInput.extend({ amountCents: z.number() }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async (context) =>
				requireOperationResult(
					await startWebsiteCreditTopUp({
						...context,
						orgSlug: data.orgSlug,
						body: data,
					}),
				),
		),
})

export const saveCreditSettings = defineServerFn({
	id: 'billing/saveCreditSettings',
	method: 'POST',
	input: creditSettingsInput,
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async (context) =>
				requireOperationResult(
					await saveWebsiteCreditSettings({
						...context,
						orgSlug: data.orgSlug,
						body: data,
					}),
				),
		),
})

export const sendCancellationFeedback = defineServerFn({
	id: 'billing/sendCancellationFeedback',
	method: 'POST',
	input: z.object({ details: z.string().trim().min(1).max(8000) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) =>
			requireOperationResult(
				await submitWebsiteCancellationFeedback({ ...context, body: data }),
			),
		),
})

export const openBillingPortal = defineServerFn({
	id: 'billing/openBillingPortal',
	method: 'POST',
	input: orgInput,
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async (context) =>
				requireOperationResult(
					await openWebsiteBillingPortal({
						...context,
						orgSlug: data.orgSlug,
					}),
				),
		),
})

export const startPlanTransfer = defineServerFn({
	id: 'billing/startPlanTransfer',
	method: 'POST',
	input: z.object({
		sourceOrgSlug: orgSlugSchema,
		targetOrgSlug: orgSlugSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.sourceOrgSlug } },
			async (context) =>
				requireOperationResult(
					await startWebsitePlanTransfer({ ...context, body: data }),
				),
		),
})

export const retryPlanTransfer = defineServerFn({
	id: 'billing/retryPlanTransfer',
	method: 'POST',
	input: z.object({ orgSlug: orgSlugSchema, transferId: z.string().min(1) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async (context) =>
				requireOperationResult(
					await retryWebsitePlanTransfer({ ...context, ...data }),
				),
		),
})

export const cancelPlanTransfer = defineServerFn({
	id: 'billing/cancelPlanTransfer',
	method: 'POST',
	input: z.object({ orgSlug: orgSlugSchema, transferId: z.string().min(1) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async (context) =>
				requireOperationResult(
					await cancelWebsitePlanTransfer({ ...context, ...data }),
				),
		),
})
