import { executeUnsubscribeTips } from '#app/handlers/unsubscribe-tips.ts'
import {
	auditDatabaseFromEnv,
	getRequestIp,
	logAuditEvent,
} from '#worker/audit-log.ts'
import { verifyEmailDestinationToken } from '#worker/email/destination-verification.ts'
import { tipsUnsubscribeOneClickBody } from '#worker/usage/tips-unsubscribe.ts'
import type { HttpRouteContext } from './types.ts'

/**
 * Token links mutate on GET and must never be consumed by mail scanners or link
 * checkers probing with HEAD.
 */
export function rejectActionPageHead() {
	return new Response(null, { status: 405, headers: { Allow: 'GET' } })
}

const headRejectedActionPaths = new Set([
	'/verify-email',
	'/verify-email-change',
	'/verify-email-claim-release',
	'/unsubscribe/tips',
	'/account/billing/success',
])

const orgBillingSuccessPattern = /^\/@[^/]+\/-\/billing\/success\/?$/
const orgUsagePattern = /^\/@[^/]+\/-\/usage\/?$/

async function verifyEmailDestinationHead(request: Request, env: Env) {
	const result = await verifyEmailDestinationToken({
		db: env.APP_DB,
		token: new URL(request.url).searchParams.get('token'),
		consume: false,
	})
	return new Response(null, { status: result.ok ? 200 : 400 })
}

async function unsubscribeTipsPost(request: Request, env: Env) {
	const body = (await request.text()).trim()
	if (body && body !== tipsUnsubscribeOneClickBody) {
		void logAuditEvent({
			db: auditDatabaseFromEnv(env),
			category: 'auth',
			action: 'tips_unsubscribe',
			result: 'failure',
			ip: getRequestIp(request) ?? undefined,
			path: '/unsubscribe/tips',
			reason: 'invalid_one_click_body',
		})
		return new Response('Invalid one-click unsubscribe body.', {
			status: 400,
			headers: { 'content-type': 'text/plain; charset=utf-8' },
		})
	}
	const result = await executeUnsubscribeTips({
		request,
		env,
		token: new URL(request.url).searchParams.get('token'),
	})
	return new Response(result.ok ? result.message : result.error, {
		status: result.status ?? 200,
		headers: { 'content-type': 'text/plain; charset=utf-8' },
	})
}

export async function dispatchActionPageRoute({
	request,
	env,
	url,
}: HttpRouteContext): Promise<Response | null> {
	const pathname = url.pathname
	const method = request.method.toUpperCase()

	// RFC 8058 one-click unsubscribe POST
	if (pathname === '/unsubscribe/tips' && method === 'POST') {
		return unsubscribeTipsPost(request, env)
	}

	if (method !== 'HEAD') return null

	// HEAD validates email destination link without consuming or auditing it
	if (pathname === '/verify-email-destination') {
		return verifyEmailDestinationHead(request, env)
	}

	// Token-consuming action pages reject HEAD with 405 Allow: GET
	if (
		headRejectedActionPaths.has(pathname) ||
		orgBillingSuccessPattern.test(pathname)
	) {
		return rejectActionPageHead()
	}

	// Usage top-up completion links reject HEAD so scanners never complete checkout
	if (
		(pathname === '/account/usage' || orgUsagePattern.test(pathname)) &&
		url.searchParams.get('topup') === 'success' &&
		url.searchParams.get('session_id')?.trim()
	) {
		return rejectActionPageHead()
	}

	return null
}
