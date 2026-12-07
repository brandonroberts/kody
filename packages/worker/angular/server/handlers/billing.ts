import { z } from 'zod'
import {
	saveWebsiteCreditSettings,
	startWebsiteCreditTopUp,
} from '#app/handlers/account-credits.ts'
import {
	attachWebsiteReferral,
	completeOrgBillingCheckout,
	loadOrgBillingPageData,
	openWebsiteBillingPortal,
	resolveOrgBillingAccess,
	startWebsiteCheckout,
	submitWebsiteCancellationFeedback,
} from '#app/handlers/org-billing.ts'
import {
	completeOrgCreditTopUp,
	loadOrgUsageLimits,
	loadOrgUsagePageResult,
} from '#app/handlers/org-usage.ts'
import {
	cancelWebsitePlanTransfer,
	loadPlanTransferPageData,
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
			orgSlug: data.orgSlug,
			request,
			env: bindings,
			user,
			permission: 'billing:read',
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		const loaded = await loadOrgBillingPageData({
			env: bindings,
			user,
			org: access.org,
			errorCode: data.error,
			noticeCode: data.billing,
		})
		if (!loaded) notFound()
		const payload = data.code
			? await applyPromoCodeFromLink({
					env: bindings,
					userId: user.mcpUser.userId,
					orgId: access.org.id,
					billing: loaded,
					code: data.code,
					now: new Date(),
				})
			: loaded
		return {
			payload,
			head: loadDocumentHead(ctx, 'orgBilling', pathname, undefined, search),
		}
	},
})

export const loadBillingReferrals = defineServerFn({
	id: 'billing/loadBillingReferrals',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
	}),
	handler: async (data, ctx) => {
		const pathname = orgBillingPath(data.orgSlug)
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'billing',
			returnTo: pathname,
		})
		const access = await resolveOrgBillingAccess({
			orgSlug: data.orgSlug,
			request,
			env: bindings,
			user,
			permission: 'billing:read',
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		const { loadAccountBillingReferrals } =
			await import('#app/account-billing-data.ts')
		return loadAccountBillingReferrals({
			env: bindings,
			userId: user.userId,
			username: user.username,
			stableUserId: user.mcpUser.userId,
			org: access.org,
		})
	},
})

export const loadBillingCheckout = defineServerFn({
	id: 'billing/loadBillingCheckout',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		plan: z.string().nullable().default(null),
		interval: z.string().nullable().default(null),
		promoCode: z.string().nullable().default(null),
	}),
	handler: async (data, ctx) => {
		const pathname = `${orgBillingPath(data.orgSlug)}/checkout`
		const params = new URLSearchParams()
		if (data.plan !== null) params.set('plan', data.plan)
		if (data.interval !== null) params.set('interval', data.interval)
		if (data.promoCode !== null) params.set('promoCode', data.promoCode)
		const search = params.size ? `?${params}` : ''
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'billing',
			returnTo: pathname + search,
		})
		const decision = await evaluateCheckoutLinkForSession({
			env: bindings,
			person: user.mcpUser,
			org: data.orgSlug,
			plan: data.plan,
			interval: data.interval,
			promoCode: data.promoCode,
			baseUrl: request.url,
			now: new Date(),
		})
		const payload = decision.ok
			? {
					ok: true as const,
					org: {
						slug: decision.org.slug,
						displayName: decision.org.displayName,
					},
					interval: decision.interval,
					codeNote: decision.codeNote,
					...(decision.giftTrialCheckout
						? { giftTrialCheckout: decision.giftTrialCheckout }
						: {}),
					offer: decision.offer,
				}
			: {
					ok: false as const,
					orgSlug: data.orgSlug,
					reason: decision.reason,
				}
		return {
			payload,
			head: loadDocumentHead(ctx, 'orgBilling', pathname, undefined, search),
		}
	},
})

export const completeBillingCheckout = defineServerFn({
	id: 'billing/completeBillingCheckout',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		sessionId: z.string().nullable().default(null),
	}),
	handler: async (data, ctx) => {
		const pathname = `${orgBillingPath(data.orgSlug)}/success`
		const params = new URLSearchParams()
		if (data.sessionId) params.set('session_id', data.sessionId)
		const search = params.size ? `?${params}` : ''
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'billing',
			returnTo: pathname + search,
		})
		const result = await completeOrgBillingCheckout({
			request,
			env: bindings,
			user,
			orgSlug: data.orgSlug,
			sessionId: data.sessionId,
		})
		if (result instanceof Response) {
			const location =
				result.headers.get('Location') ?? orgBillingPath(data.orgSlug)
			const parsed = new URL(location, request.url)
			redirect({
				href: parsed.pathname + parsed.search + parsed.hash,
				status: result.status || 302,
			})
		}
		if (!result.ok) {
			if (result.status === 404) notFound()
			throw new PermissionDeniedError(result.error)
		}
		return {
			payload: result,
			head: loadDocumentHead(ctx, 'orgBilling', pathname, undefined, search),
		}
	},
})

export const loadBillingMovePlan = defineServerFn({
	id: 'billing/loadBillingMovePlan',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		to: z.string().nullable().default(null),
		interval: z.string().nullable().default(null),
		billing: z.string().nullable().default(null),
		transferId: z.string().nullable().default(null),
	}),
	handler: async (data, ctx) => {
		const pathname = `${orgBillingPath(data.orgSlug)}/move-plan`
		const params = new URLSearchParams()
		if (data.to) params.set('to', data.to)
		if (data.interval) params.set('interval', data.interval)
		if (data.billing) params.set('billing', data.billing)
		if (data.transferId) params.set('transferId', data.transferId)
		const search = params.size ? `?${params}` : ''
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'billing',
			returnTo: pathname + search,
		})
		const access = await resolveOrgBillingAccess({
			orgSlug: data.orgSlug,
			request,
			env: bindings,
			user,
			permission: 'billing:write',
		})
		if (!access.ok) {
			if (access.status === 404) notFound()
			throw new PermissionDeniedError(access.error)
		}
		const payload = await loadPlanTransferPageData({
			env: bindings,
			user,
			org: access.org,
			targetSlug: data.to,
			interval: data.interval,
			noticeCode: data.billing,
			transferId: data.transferId,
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
		if (!data.orgSlug) {
			const { bindings, user } = await loadPersonalCollection(ctx, pathname)
			const { personalUsageSlug } =
				await import('#app/handlers/account-usage.ts')
			redirect({
				href: orgUsagePath(await personalUsageSlug(bindings, user)),
				status: 302,
			})
		}
		const { bindings, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'usage',
			returnTo: pathname,
		})
		if (data.topup === 'success' && data.sessionId?.trim()) {
			const completed = await completeOrgCreditTopUp({
				env: bindings,
				user,
				orgSlug: data.orgSlug,
				sessionId: data.sessionId,
			})
			if (completed.kind === 'redirect') {
				redirect({ href: completed.href, status: 302 })
			}
			if (completed.status === 404) notFound()
			throw new PermissionDeniedError(completed.error)
		}
		const result = await loadOrgUsagePageResult({
			env: bindings,
			user,
			orgSlug: data.orgSlug,
			credits: data.credits,
			error: data.error,
			topup: data.topup,
			sessionId: data.sessionId,
		})
		if (result.kind === 'denied') {
			if (result.status === 404) notFound()
			throw new PermissionDeniedError(result.error)
		}
		return {
			payload: result.payload,
			head: loadDocumentHead(ctx, 'orgUsage', pathname),
		}
	},
})

export const loadUsageLimits = defineServerFn({
	id: 'billing/loadUsageLimits',
	method: 'GET',
	input: z.object({ orgSlug: orgSlugSchema }),
	handler: async (data, ctx) => {
		const { bindings, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'usage',
			returnTo: orgUsagePath(data.orgSlug),
		})
		const result = await loadOrgUsageLimits({ ...data, env: bindings, user })
		if (result.ok) return result.limits
		if (result.status === 404) notFound()
		throw new PermissionDeniedError(result.error)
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
		targetOrgSlug: orgSlugSchema.optional(),
		targetSlug: orgSlugSchema.optional(),
		interval: z.enum(['month', 'year']).optional(),
		transferId: z.string().min(1).optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.sourceOrgSlug } },
			async (context) =>
				requireOperationResult(
					await startWebsitePlanTransfer({
						...context,
						orgSlug: data.sourceOrgSlug,
						body: {
							targetSlug: data.targetSlug ?? data.targetOrgSlug,
							interval: data.interval,
							transferId: data.transferId ?? crypto.randomUUID(),
						},
					}),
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
					await retryWebsitePlanTransfer({
						...context,
						orgSlug: data.orgSlug,
						body: data,
					}),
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
					await cancelWebsitePlanTransfer({
						...context,
						orgSlug: data.orgSlug,
						body: data,
					}),
				),
		),
})
