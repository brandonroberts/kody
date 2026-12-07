import * as Sentry from '@sentry/cloudflare'
import { mediaType } from '@kody-internal/shared/media-type.ts'
import {
	createAuthCookie,
	isSecureRequest,
	setAuthSessionSecret,
} from '#app/auth-session.ts'
import { readAuthenticatedAppUser } from '#app/authenticated-user.ts'
import { redirectToLoginWhenUnauthenticated } from '#app/auth-redirect.ts'
import {
	continueNavigationResponse,
	isCrossOriginRedirect,
} from '#app/continue-navigation.ts'
import { desktopAuthHash } from '#app/desktop-auth-request.ts'
import { createAuthProviderCallbackHandler } from '#app/handlers/auth-provider.ts'
import { createAuthHandler } from '#app/handlers/auth.ts'
import { createSessionHandler } from '#app/handlers/session.ts'
import { createStripeWebhookHandler } from '#app/handlers/stripe-webhook.ts'
import { createWebhookIngressHandler } from '#app/handlers/webhook-ingress.ts'
import { packageAppHandoffQueryParam } from '#app/package-app-handoff.ts'
import { parsePackageAppOauthClientId } from '#app/package-app-oauth-client-id.ts'
import { resolvePackageAppOrgOwnerByHandle } from '#app/package-app-owner.ts'
import {
	approvePackageAppRun,
	needsPackageAppRunConsentForPerson,
} from '#app/package-app-run-consent.ts'
import { viewerCanExecutePackageApp } from '#app/package-viewer-access.ts'
import { verifyPublicFormProtection } from '#app/public-form-protection.ts'
import type { AuthFormError } from '#universal/auth-form-errors.ts'
import { packageAppOauthPaths } from '#universal/package-app-oauth-paths.ts'
import {
	normalizeRedirectTo,
	resolvePostAuthLandingPath,
} from '#universal/safe-redirect.ts'
import { withAccountWriteLease } from '#worker/account/deletion-state.ts'
import {
	auditDatabaseFromEnv,
	getRequestIp,
	logAuditEvent,
} from '#worker/audit-log.ts'
import {
	handleAuthorizeRequest,
	handleAuthorizeRouteException,
	tryHandleSilentOidcAuthorize,
} from '#worker/oauth-handlers.ts'
import { findPendingPackageAppDeviceAuthorization } from '#worker/oauth-device/verification.ts'
import { personalOrgIdForPerson } from '#worker/orgs/personal-org-id.ts'
import { resolveSavedPackageForPackageAppSlug } from '#worker/package-invocations/module-artifacts.ts'
import { getPackageNameLeaf } from '#worker/package-registry/package-name.ts'
import { parsePackageAppPath } from '#worker/package-runtime/package-app-serve.ts'
import { isCredentialInvalidatedByStoredPasswordChange } from '#worker/password-change-lockout.ts'
import { discardUnreadRequestBody } from '#worker/request-body.ts'
import {
	decodeSegment,
	type DocumentResponseHints,
	type HttpRouteContext,
	methodNotAllowed,
	stripHeadBody,
} from './types.ts'

const maxFormBytes = 16 * 1024

function isSameOriginFormPost(request: Request) {
	const requestOrigin = new URL(request.url).origin
	const origin = request.headers.get('Origin')
	if (origin) return origin === requestOrigin
	const site = request.headers.get('Sec-Fetch-Site')
	if (site) return site === 'same-origin'
	const referer = request.headers.get('Referer')
	if (!referer) return false
	try {
		return new URL(referer).origin === requestOrigin
	} catch {
		return false
	}
}

function isSameOriginStrictPost(request: Request) {
	const origin = request.headers.get('Origin')
	const requestOrigin = new URL(request.url).origin
	if (origin) return origin === requestOrigin
	return request.headers.get('Sec-Fetch-Site') === 'same-origin'
}

async function readUrlEncodedForm(request: Request) {
	const contentType = mediaType(request.headers.get('Content-Type'))
	if (contentType !== 'application/x-www-form-urlencoded') return null
	const declared = Number(request.headers.get('Content-Length') ?? '0')
	if (declared > maxFormBytes || !request.body) return null
	const reader = request.body.getReader()
	const chunks: Array<Uint8Array> = []
	let total = 0
	try {
		while (true) {
			const { done, value } = await reader.read()
			if (done) break
			total += value.byteLength
			if (total > maxFormBytes) {
				await reader.cancel().catch(() => {})
				return null
			}
			chunks.push(value)
		}
	} catch {
		await reader.cancel().catch(() => {})
		return null
	}
	const bytes = new Uint8Array(total)
	let offset = 0
	for (const chunk of chunks) {
		bytes.set(chunk, offset)
		offset += chunk.byteLength
	}
	return new URLSearchParams(new TextDecoder().decode(bytes))
}

function formString(form: URLSearchParams, name: string) {
	const value = form.get(name)
	return typeof value === 'string' ? value : ''
}

function seeOther(location: string, setCookies: Array<string> = []) {
	const headers = new Headers({
		Location: location,
		'Cache-Control': 'no-store',
	})
	for (const cookie of setCookies) headers.append('Set-Cookie', cookie)
	return new Response(null, { status: 303, headers })
}

function seeOtherWithHeaders(location: string, extraHeaders?: HeadersInit) {
	const headers = new Headers(extraHeaders)
	headers.set('Location', location)
	headers.set('Cache-Control', 'no-store')
	return new Response(null, { status: 303, headers })
}

function signedInLanding(redirectTo: string | null, cookies: Array<string>) {
	const landing = resolvePostAuthLandingPath(redirectTo) ?? '/account'
	if (
		new URL(landing, 'https://kody.invalid').pathname !==
		packageAppOauthPaths.authorize
	) {
		return seeOther(landing, cookies)
	}
	return continueNavigationResponse({ location: landing, setCookies: cookies })
}

function authErrorPagePath(
	path: '/login' | '/verify',
	redirectTo: string | null,
	error: AuthFormError,
) {
	const params = new URLSearchParams()
	if (redirectTo) params.set('redirectTo', redirectTo)
	params.set('formError', error)
	return `${path}?${params.toString()}`
}

function errorForStatus(status: number, error: unknown): AuthFormError {
	if (status === 429) return 'rate_limited'
	if (status >= 500) return 'unavailable'
	if (typeof error === 'string' && /human verification/i.test(error)) {
		return 'human_check'
	}
	return 'invalid'
}

function protectionFields(form: URLSearchParams) {
	return {
		kody_hp: formString(form, 'kody_hp'),
		turnstileToken:
			formString(form, 'turnstileToken') ||
			formString(form, 'cf-turnstile-response'),
	}
}

export async function handleOAuthAuthorizePost(
	request: Request,
	env: Env,
): Promise<Response> {
	try {
		if (
			request.headers
				.get('Content-Type')
				?.includes('application/x-www-form-urlencoded')
		) {
			const formData = await request.clone().formData()
			if (formData.has('email') || formData.has('password')) {
				const protection = await verifyPublicFormProtection({
					env,
					request,
					body: Object.fromEntries(formData),
				})
				if (!protection.ok) {
					await discardUnreadRequestBody(request)
					return protection.response
				}
			}
		}
		return await handleAuthorizeRequest(request, env)
	} catch (error) {
		Sentry.captureException(error)
		return handleAuthorizeRouteException(request)
	}
}

async function handleDesktopSessionPost(
	request: Request,
	env: Env,
): Promise<Response> {
	const headers = { 'Cache-Control': 'private, no-store' }
	const reject = () =>
		Response.json(
			{ error: 'Desktop sign-in expired. Please try again.' },
			{ status: 400, headers },
		)
	if (
		request.headers.get('Content-Type')?.split(';')[0]?.trim() !==
			'application/json' ||
		(request.headers.has('Origin') &&
			request.headers.get('Origin') !== new URL(request.url).origin)
	) {
		return reject()
	}
	let data: { code?: unknown; verifier?: unknown }
	try {
		data = (await request.json()) as { code?: unknown; verifier?: unknown }
	} catch {
		return reject()
	}
	if (
		typeof data?.code !== 'string' ||
		!/^[A-Za-z0-9_-]{43}$/.test(data.code) ||
		typeof data.verifier !== 'string' ||
		!/^[A-Za-z0-9_-]{43}$/.test(data.verifier)
	) {
		return reject()
	}
	const now = Date.now()
	const grant = await env.APP_DB.prepare(
		'DELETE FROM desktop_login_grants WHERE code_hash = ? AND challenge = ? AND expires_at >= ? RETURNING *',
	)
		.bind(
			await desktopAuthHash(data.code),
			await desktopAuthHash(data.verifier),
			now,
		)
		.first<{
			person_id: string
			session_issued_at: number
			session_expires_at: number
			remember_me: number
		}>()
	if (!grant || grant.session_expires_at < now) return reject()
	const user = await env.APP_DB.prepare(
		'SELECT email, password_changed_at FROM users WHERE stable_user_id = ? AND deleted_at IS NULL AND deleting_at IS NULL AND suspended_at IS NULL',
	)
		.bind(grant.person_id)
		.first<{ email: string; password_changed_at: string | null }>()
	if (
		!user ||
		isCredentialInvalidatedByStoredPasswordChange({
			issuedAtMs: grant.session_issued_at,
			storedPasswordChangedAt: user.password_changed_at,
		})
	) {
		return reject()
	}
	setAuthSessionSecret(env.COOKIE_SECRET)
	const cookie = await createAuthCookie(
		{
			stableUserId: grant.person_id,
			email: user.email,
			rememberMe: grant.remember_me === 1,
		},
		isSecureRequest(request),
	)
	await logAuditEvent({
		db: auditDatabaseFromEnv(env),
		category: 'auth',
		action: 'login',
		result: 'success',
		email: user.email,
		ip: getRequestIp(request) ?? undefined,
		path: '/desktop/session',
	})
	return new Response(null, {
		status: 204,
		headers: { ...headers, 'Set-Cookie': cookie },
	})
}

async function handleLoginDocumentPost(
	request: Request,
	env: Env,
): Promise<Response> {
	const url = new URL(request.url)
	const redirectTo = normalizeRedirectTo(url.searchParams.get('redirectTo'))
	if (!isSameOriginFormPost(request)) {
		await discardUnreadRequestBody(request)
		return new Response('Cross-origin sign-in is not allowed.', {
			status: 403,
			headers: { 'Cache-Control': 'no-store' },
		})
	}
	const form = await readUrlEncodedForm(request)
	if (!form) {
		await discardUnreadRequestBody(request)
		return seeOther(authErrorPagePath('/login', redirectTo, 'invalid'))
	}
	const { authenticateWebsite } =
		await import('#worker/identity/auth-operations.ts')
	setAuthSessionSecret(env.COOKIE_SECRET)
	const result = await authenticateWebsite({
		env,
		request,
		url: new URL('/login', request.url),
		body: {
			email: formString(form, 'email'),
			password: formString(form, 'password'),
			mode: 'login',
			rememberMe: form.get('rememberMe') === 'on',
			...protectionFields(form),
		},
	})
	const cookies = result.headers.getSetCookie()
	if (result.status >= 400) {
		const data = result.data as { error?: unknown }
		return seeOther(
			authErrorPagePath(
				'/login',
				redirectTo,
				errorForStatus(result.status, data.error),
			),
			cookies,
		)
	}
	const data = result.data as {
		requiresTwoFactor?: unknown
		accountRestoreRequired?: unknown
	}
	if (data.accountRestoreRequired === true) {
		return seeOther('/restore-account', cookies)
	}
	if (data.requiresTwoFactor === true) {
		return seeOther(
			redirectTo
				? `/verify?redirectTo=${encodeURIComponent(redirectTo)}`
				: '/verify',
			cookies,
		)
	}
	return signedInLanding(redirectTo, cookies)
}

async function handleVerifyDocumentPost(
	request: Request,
	env: Env,
): Promise<Response> {
	const url = new URL(request.url)
	const redirectTo = normalizeRedirectTo(url.searchParams.get('redirectTo'))
	if (!isSameOriginFormPost(request)) {
		await discardUnreadRequestBody(request)
		return new Response('Cross-origin sign-in is not allowed.', {
			status: 403,
			headers: { 'Cache-Control': 'no-store' },
		})
	}
	const form = await readUrlEncodedForm(request)
	if (!form) {
		await discardUnreadRequestBody(request)
		return seeOther(authErrorPagePath('/verify', redirectTo, 'invalid'))
	}
	const { verifyWebsiteTwoFactor } =
		await import('#worker/identity/verify-operations.ts')
	const result = await verifyWebsiteTwoFactor({
		env,
		request,
		url: new URL('/verify', request.url),
		body: { code: formString(form, 'code'), ...protectionFields(form) },
	})
	const cookies = result.headers.getSetCookie()
	const data = result.data as { ok?: unknown; code?: unknown; error?: unknown }
	if (result.status >= 400 || data.ok !== true) {
		if (data.code === 'expired') {
			return seeOther(
				authErrorPagePath('/login', redirectTo, 'expired'),
				cookies,
			)
		}
		return seeOther(
			authErrorPagePath(
				'/verify',
				redirectTo,
				errorForStatus(result.status, data.error),
			),
			cookies,
		)
	}
	return signedInLanding(redirectTo, cookies)
}

export async function handleRestoreAccountDocumentPost(
	request: Request,
	env: Env,
): Promise<Response> {
	if (!isSameOriginFormPost(request)) {
		await discardUnreadRequestBody(request)
		return new Response('Cross-origin sign-in is not allowed.', {
			status: 403,
			headers: { 'Cache-Control': 'no-store' },
		})
	}
	const form = await readUrlEncodedForm(request)
	if (!form) {
		await discardUnreadRequestBody(request)
		return seeOther(authErrorPagePath('/login', null, 'expired'))
	}
	const { restoreDeletedAccount, leaveAccountRecovery } =
		await import('#worker/identity/account-recovery-operations.ts')
	setAuthSessionSecret(env.COOKIE_SECRET)
	const csrf = formString(form, 'csrf')
	const intent = form.get('intent')
	const result =
		intent === 'restore'
			? await restoreDeletedAccount({ env, request, body: { csrf } })
			: await leaveAccountRecovery({
					env,
					request,
					body: { csrf, startNewAccount: intent === 'new-account' },
				})
	const cookies = result.headers.getSetCookie()
	const data = result.data as { ok?: unknown; redirectTo?: unknown }
	if (data.ok !== true || typeof data.redirectTo !== 'string') {
		return seeOther(authErrorPagePath('/login', null, 'expired'), cookies)
	}
	return seeOther(data.redirectTo, cookies)
}

async function handlePackageAppRunConsentPost(
	request: Request,
	env: Env,
): Promise<Response> {
	const headers = {
		'Cache-Control': 'private, no-store',
		'Referrer-Policy': 'same-origin',
	}
	if (!isSameOriginFormPost(request)) {
		await discardUnreadRequestBody(request)
		return new Response(null, { status: 403, headers })
	}
	const form = await readUrlEncodedForm(request)
	const decision = form?.get('decision')
	if (decision !== 'approve' && decision !== 'decline') {
		await discardUnreadRequestBody(request)
		return new Response(null, { status: 400, headers })
	}
	const url = new URL(request.url)
	const user = await readAuthenticatedAppUser(request, env)
	if (!user) return redirectToLoginWhenUnauthenticated(request, env)
	const returnTo = normalizeRedirectTo(url.searchParams.get('returnTo'))
	if (!returnTo) return new Response(null, { status: 404, headers })
	const entry = new URL(returnTo, url.origin)
	const target = parsePackageAppPath(entry.pathname)
	if (!target?.openHandoff) return new Response(null, { status: 404, headers })
	entry.searchParams.delete(packageAppHandoffQueryParam)
	const org = await resolvePackageAppOrgOwnerByHandle({
		env,
		handle: target.username,
	})
	const app =
		org &&
		(await resolveSavedPackageForPackageAppSlug({
			db: env.APP_DB,
			userId: org.userId,
			slug: target.kodyId,
		}))
	if (
		!org ||
		!app?.savedPackage.hasApp ||
		app.retired ||
		!(await viewerCanExecutePackageApp({
			env,
			viewer: user.mcpUser,
			ownerId: org.userId,
			appId: app.savedPackage.id,
		}))
	) {
		return new Response(null, { status: 404, headers })
	}
	const personId = user.mcpUser.userId
	let destination = `${entry.pathname}${entry.search}`
	const resume = url.searchParams.get('resume')
	if (resume !== null) {
		const safeResume = normalizeRedirectTo(resume)
		const authorize = safeResume && new URL(safeResume, url.origin)
		if (!authorize || authorize.pathname !== packageAppOauthPaths.authorize) {
			return new Response(null, { status: 404, headers })
		}
		const deviceCode = authorize.searchParams.get('device_user_code')
		let clientId = authorize.searchParams.get('client_id')
		if (deviceCode) {
			const device = await findPendingPackageAppDeviceAuthorization({
				request,
				env,
				user: { personId, email: user.email },
				userCode: deviceCode,
			})
			if (device.kind !== 'found') {
				return new Response(null, { status: 404, headers })
			}
			clientId = device.row.client_id
		}
		const client = parsePackageAppOauthClientId(clientId)
		if (
			!client ||
			client.username !== target.username ||
			client.kodyId !== target.kodyId
		) {
			return new Response(null, { status: 404, headers })
		}
		destination = `${authorize.pathname}${authorize.search}`
	}
	const packageId = app.savedPackage.id
	const publisherId = org.userId
	if (
		form?.get('packageId') !== packageId ||
		form.get('publisherId') !== publisherId ||
		form.get('personId') !== personId
	) {
		return new Response(null, { status: 409, headers })
	}
	if (decision === 'decline') {
		url.searchParams.set('declined', '1')
		return new Response(null, {
			status: 303,
			headers: { ...headers, Location: `${url.pathname}${url.search}` },
		})
	}
	const needsConsent = await needsPackageAppRunConsentForPerson({
		db: env.APP_DB,
		packageId,
		ownerId: publisherId,
		personId,
	})
	if (needsConsent) {
		await withAccountWriteLease({
			db: env.APP_DB,
			stableUserId: personalOrgIdForPerson(user.mcpUser),
			holder: 'website:package-app-run-consent',
			env,
			write: () => approvePackageAppRun(env.APP_DB, personId, packageId),
		})
	}
	// Ensure getPackageNameLeaf stays referenced if needed; continue cross-origin safely
	void getPackageNameLeaf(app.savedPackage.name)
	return continueNavigationResponse({ location: destination })
}

async function handleDevicePost(request: Request, env: Env): Promise<Response> {
	if (!isSameOriginStrictPost(request)) {
		await discardUnreadRequestBody(request)
		return new Response('Forbidden', { status: 403 })
	}
	setAuthSessionSecret(env.COOKIE_SECRET)
	const contentType = mediaType(request.headers.get('Content-Type'))
	const form =
		contentType === 'application/x-www-form-urlencoded'
			? await request.formData().catch(() => null)
			: null
	if (!form) {
		await discardUnreadRequestBody(request)
		return new Response('Unsupported form submission', { status: 415 })
	}
	const userCode = String(form.get('user_code') ?? '').trim()
	const decisionValue = String(form.get('decision') ?? '')
	const orgValue = String(form.get('org') ?? '').trim()
	const location = new URL('/device', request.url)
	const user = await readAuthenticatedAppUser(request, env)
	if (!user) {
		if (userCode) location.searchParams.set('user_code', userCode)
		return seeOther(`${location.pathname}${location.search}`)
	}
	if (decisionValue !== 'approve' && decisionValue !== 'deny') {
		return new Response('Unknown decision', { status: 400 })
	}
	const { decideDeviceAuthorizationForPerson } =
		await import('#worker/oauth-device/verification.ts')
	const result = await decideDeviceAuthorizationForPerson({
		request,
		env,
		user: { personId: user.mcpUser.userId, email: user.email },
		userCode,
		decision: decisionValue,
		orgSlug: orgValue || null,
		confirmFullAccount: form.get('confirm') === 'full_account',
	})
	if (result.kind === 'approved' || result.kind === 'denied') {
		location.searchParams.set('result', result.kind)
		if (result.account) location.searchParams.set('kind', 'account')
		return seeOther(`${location.pathname}${location.search}`)
	}
	if (userCode) location.searchParams.set('user_code', userCode)
	location.searchParams.set('error', result.kind)
	return seeOther(`${location.pathname}${location.search}`)
}

async function handleAgentClaimPost(
	request: Request,
	env: Env,
): Promise<Response> {
	if (!isSameOriginStrictPost(request)) {
		await discardUnreadRequestBody(request)
		return new Response('Forbidden', { status: 403 })
	}
	setAuthSessionSecret(env.COOKIE_SECRET)
	const contentType = mediaType(request.headers.get('Content-Type'))
	const form =
		contentType === 'application/x-www-form-urlencoded'
			? await request.formData().catch(() => null)
			: null
	if (!form) {
		await discardUnreadRequestBody(request)
		return new Response('Unsupported form submission', { status: 415 })
	}
	const attemptToken = String(form.get('claim_attempt_token') ?? '').trim()
	const userCode = String(form.get('user_code') ?? '').trim()
	const decisionValue = String(form.get('decision') ?? '')
	const orgValue = String(form.get('org') ?? '').trim()
	const location = new URL('/agent/claim', request.url)
	if (attemptToken) {
		location.searchParams.set('claim_attempt_token', attemptToken)
	}
	const user = await readAuthenticatedAppUser(request, env)
	if (!user) return seeOther(`${location.pathname}${location.search}`)
	if (decisionValue !== 'approve' && decisionValue !== 'deny') {
		return new Response('Unknown decision', { status: 400 })
	}
	const { decideAgentClaimForPerson } =
		await import('#worker/agent-registration/verification.ts')
	const result = await decideAgentClaimForPerson({
		request,
		env,
		user: { personId: user.mcpUser.userId, email: user.email },
		attemptToken: attemptToken || null,
		userCode: userCode || null,
		decision: decisionValue,
		orgSlug: orgValue || null,
	})
	if (result.kind === 'approved' || result.kind === 'denied') {
		const done = new URL('/agent/claim', request.url)
		done.searchParams.set('result', result.kind)
		return seeOther(`${done.pathname}${done.search}`)
	}
	if (result.kind === 'not_found' || result.kind === 'email_mismatch') {
		return seeOther(`${location.pathname}${location.search}`)
	}
	location.searchParams.set('error', result.kind)
	return seeOther(`${location.pathname}${location.search}`)
}

export async function handleGuestClaimPost(
	request: Request,
	env: Env,
	code: string,
): Promise<Response> {
	if (!isSameOriginStrictPost(request)) {
		await discardUnreadRequestBody(request)
		return new Response('Forbidden', { status: 403 })
	}
	setAuthSessionSecret(env.COOKIE_SECRET)
	const contentType = mediaType(request.headers.get('Content-Type'))
	const form =
		contentType === 'application/x-www-form-urlencoded'
			? await request.formData().catch(() => null)
			: null
	if (!form) {
		await discardUnreadRequestBody(request)
		return new Response('Unsupported form submission', { status: 415 })
	}
	const [
		{ readGuestAccountByClaimCode, guestEmailDomain },
		claim,
		{ startGuestClaim, finishGuestClaim, GuestClaimCodeError },
		{ startWebsiteOAuth },
		{ getAppBaseUrl },
	] = await Promise.all([
		import('#worker/guest/guest-accounts.ts'),
		import('#worker/guest/guest-claim.ts'),
		import('#worker/guest/guest-claim-code.ts'),
		import('#worker/identity/oauth-start-operation.ts'),
		import('#worker/app-base-url.ts'),
	])
	const pagePath = `/claim/${encodeURIComponent(code)}`
	const fail = (error: string, extra?: Record<string, string>) =>
		seeOther(`${pagePath}?${new URLSearchParams({ error, ...extra })}`)
	const guest = await readGuestAccountByClaimCode(env, code)
	if (!guest || guest.claimedAt) return fail('already_claimed')
	const action = String(form.get('action') ?? '')
	const baseUrl = getAppBaseUrl({ env, requestUrl: request.url })
	const field = (name: string) => String(form.get(name) ?? '').trim()
	const loginAs = async (personId: string) => {
		const row = await env.APP_DB.prepare(
			`SELECT email FROM users WHERE stable_user_id = ? AND deleted_at IS NULL`,
		)
			.bind(personId)
			.first<{ email: string }>()
		if (!row) return undefined
		return createAuthCookie(
			{ stableUserId: personId as never, email: row.email, rememberMe: true },
			isSecureRequest(request),
		)
	}
	try {
		if (action === 'email_start') {
			const started = await startGuestClaim({
				env,
				guest,
				email: field('email'),
				username: field('username') || null,
				merge: field('mode') === 'merge',
				requestUrl: request.url,
				requestIp: getRequestIp(request),
			})
			const next = new URLSearchParams({ step: 'code', email: started.email })
			if (started.devCode) next.set('dev_code', started.devCode)
			return seeOther(`${pagePath}?${next}`)
		}
		if (action === 'email_finish') {
			const comesWith = await claim.guestComesWithCounts(env, guest)
			const result = await finishGuestClaim({
				env,
				guest,
				code: field('code'),
				baseUrl,
				method: 'email_code',
				requestIp: getRequestIp(request),
			})
			const setCookie =
				result.mode === 'new' ? await loginAs(result.personId) : undefined
			return seeOtherWithHeaders(
				claim.guestClaimDonePath(code, result.mode, comesWith),
				setCookie ? { 'Set-Cookie': setCookie } : undefined,
			)
		}
		if (action === 'merge_signed_in') {
			const user = await readAuthenticatedAppUser(request, env)
			if (!user || user.email.endsWith(`@${guestEmailDomain}`)) {
				return fail('no_account')
			}
			const target = await claim.findClaimTargetByDbId(env.APP_DB, user.userId)
			if (!target) return fail('account_unavailable')
			const comesWith = await claim.guestComesWithCounts(env, guest)
			const result = await claim.mergeGuestIntoAccount({
				env,
				guest,
				target,
				baseUrl,
				method: 'signed_in_merge',
			})
			return seeOther(claim.guestClaimDonePath(code, result.mode, comesWith))
		}
		if (action === 'provider') {
			const provider = field('provider')
			const started = await startWebsiteOAuth({
				env,
				request,
				url: new URL(request.url),
				body: {},
				provider,
				guestClaim: { code, username: field('username') || null },
			})
			const data = started.data as { ok: boolean; authorizeUrl?: string }
			if (!data.ok || !data.authorizeUrl) return fail('provider_unavailable')
			return seeOtherWithHeaders(data.authorizeUrl, started.headers)
		}
		return new Response('Unknown claim action', { status: 400 })
	} catch (error) {
		if (error instanceof GuestClaimCodeError) {
			const keepCodeStep =
				action === 'email_finish' &&
				(error.code === 'code_invalid' || error.code === 'code_missing')
			return fail(
				error.code,
				keepCodeStep ? { step: 'code', email: field('email') } : undefined,
			)
		}
		if (error instanceof claim.GuestClaimError) return fail(error.code)
		throw error
	}
}

async function handleNewsletterPost(
	request: Request,
	env: Env,
	isConfirm: boolean,
	ctx?: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response> {
	if (!isSameOriginStrictPost(request)) {
		await discardUnreadRequestBody(request)
		return new Response('Forbidden', { status: 403 })
	}
	const contentType = mediaType(request.headers.get('Content-Type'))
	if (contentType !== 'application/x-www-form-urlencoded') {
		await discardUnreadRequestBody(request)
		return new Response('Unsupported form submission', { status: 415 })
	}
	const form = await request.formData().catch(() => null)
	if (!form) {
		await discardUnreadRequestBody(request)
		return new Response('Unsupported form submission', { status: 415 })
	}
	const fields: Record<string, string> = {}
	for (const [name, value] of form) {
		if (typeof value === 'string') fields[name] = value
	}
	const location = new URL('/newsletter', request.url)
	if (isConfirm) {
		const { confirmNewsletterSignup } =
			await import('#worker/newsletter/signup.ts')
		const result = await confirmNewsletterSignup({
			env,
			request,
			token: fields.token ?? null,
		})
		if (result.ok) location.searchParams.set('status', 'confirmed')
		else location.searchParams.set('error', result.error)
	} else {
		const { requestNewsletterSignup } =
			await import('#worker/newsletter/signup.ts')
		const waitUntil = ctx
			? (promise: Promise<unknown>) => ctx.waitUntil(promise)
			: (promise: Promise<unknown>) => {
					void promise
				}
		const result = await requestNewsletterSignup({
			env,
			request,
			form: fields,
			waitUntil,
		})
		if (result.ok) location.searchParams.set('status', 'sent')
		else location.searchParams.set('error', result.error)
	}
	return seeOther(`${location.pathname}${location.search}`)
}

async function handlePackageAppOauthHostAuthRoute(
	request: Request,
	env: Env,
	url: URL,
): Promise<Response> {
	const { getPackageAppBaseUrl } = await import('#worker/app-base-url.ts')
	if (getPackageAppBaseUrl({ env })) {
		return new Response('Not found.', { status: 404 })
	}
	const { handlePackageAppOauthHostAuth } =
		await import('#app/package-app-oauth-host-auth.ts')
	return (
		(await handlePackageAppOauthHostAuth({ env, request, url })) ??
		new Response('Not found.', { status: 404 })
	)
}

export async function dispatchAuthAndProtocolRoute({
	request,
	env,
	url,
	ctx,
}: HttpRouteContext): Promise<Response | null> {
	const pathname = url.pathname
	const method = request.method.toUpperCase()

	// POST /webhooks/stripe
	if (pathname === '/webhooks/stripe') {
		if (method !== 'POST') return methodNotAllowed(['POST'], request)
		return createStripeWebhookHandler(env)({ request })
	}

	// POST /@:username/webhooks/:packageKodyId/:webhookName/:urlSecret
	if (/^\/@[^/]+\/webhooks\/[^/]+\/[^/]+\/[^/]+$/.test(pathname)) {
		if (method !== 'POST') return methodNotAllowed(['POST'], request)
		return createWebhookIngressHandler(env)({ request })
	}

	// POST /auth
	if (pathname === '/auth') {
		if (method !== 'POST') return methodNotAllowed(['POST'], request)
		return createAuthHandler(env)({ request })
	}

	// GET/HEAD /auth/:provider/callback
	const authCallbackMatch = /^\/auth\/([^/]+)\/callback$/.exec(pathname)
	if (authCallbackMatch) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		const provider = decodeSegment(authCallbackMatch[1]!)
		if (!provider) return new Response('Not found', { status: 404 })
		return stripHeadBody(
			request,
			await createAuthProviderCallbackHandler(env)({
				request,
				params: { provider },
			}),
		)
	}

	// GET/HEAD /session
	if (pathname === '/session') {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		return stripHeadBody(request, await createSessionHandler(env)({ request }))
	}

	// POST /desktop/session
	if (pathname === '/desktop/session') {
		if (method !== 'POST') return methodNotAllowed(['POST'], request)
		return handleDesktopSessionPost(request, env)
	}

	// /oauth/authorize (GET silent redirect or SSR consent, POST decision, HEAD/other 405!)
	if (pathname === '/oauth/authorize') {
		if (method === 'GET') {
			try {
				const silent = await tryHandleSilentOidcAuthorize(request, env)
				return silent ?? null
			} catch (error) {
				Sentry.captureException(error)
				return handleAuthorizeRouteException(request)
			}
		}
		if (method === 'POST') {
			return handleOAuthAuthorizePost(request, env)
		}
		return new Response('Method not allowed', {
			status: 405,
			headers: { Allow: 'GET, POST' },
		})
	}

	// /oauth/callback (GET/HEAD SSR with 400 status hint on ?error; other methods 405)
	if (pathname === '/oauth/callback') {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		return null
	}

	// /oauth/package-app/authorize
	if (pathname === '/oauth/package-app/authorize') {
		if (method === 'GET' || method === 'HEAD') {
			const { handlePackageAppOauthAuthorizeRequest } =
				await import('#app/package-app-oauth-authorize.ts')
			const result = await handlePackageAppOauthAuthorizeRequest(request, env, {
				allowConsentSkip: true,
			})
			return result instanceof Response ? stripHeadBody(request, result) : null
		}
		if (method === 'POST') {
			const { handlePackageAppOauthAuthorizeRequest } =
				await import('#app/package-app-oauth-authorize.ts')
			const result = await handlePackageAppOauthAuthorizeRequest(request, env, {
				allowConsentSkip: true,
			})
			if (!(result instanceof Response)) {
				throw new Error(
					'Authorization decisions must return a protocol response',
				)
			}
			if (!isCrossOriginRedirect(result, request.url)) return result
			return continueNavigationResponse({
				location: result.headers.get('Location') ?? '/',
				setCookies: result.headers.getSetCookie(),
			})
		}
		return new Response('Method not allowed.', {
			status: 405,
			headers: { Allow: 'GET, HEAD, POST', 'Cache-Control': 'no-store' },
		})
	}

	// /oauth/package-app/device
	if (pathname === '/oauth/package-app/device') {
		if (method === 'GET' || method === 'HEAD') {
			setAuthSessionSecret(env.COOKIE_SECRET)
			const { handlePackageAppDeviceSignInDocument } =
				await import('#app/package-app-device-sign-in.ts')
			const result = await handlePackageAppDeviceSignInDocument({
				request,
				env,
			})
			return result instanceof Response ? stripHeadBody(request, result) : null
		}
		if (method === 'POST') {
			const { startPackageAppDeviceSignIn } =
				await import('#app/package-app-device-sign-in.ts')
			return startPackageAppDeviceSignIn({ request, env })
		}
		return new Response('Method not allowed.', {
			status: 405,
			headers: { Allow: 'GET, HEAD, POST', 'Cache-Control': 'no-store' },
		})
	}

	// /oauth/package-app/run-as-me
	if (pathname === '/oauth/package-app/run-as-me' && method === 'POST') {
		return handlePackageAppRunConsentPost(request, env)
	}

	// /-/auth/* and /_kody/auth/*
	if (pathname.startsWith('/-/auth/') || pathname.startsWith('/_kody/auth/')) {
		return handlePackageAppOauthHostAuthRoute(request, env, url)
	}

	// /login (POST plain HTML form)
	if (pathname === '/login' && method === 'POST') {
		return handleLoginDocumentPost(request, env)
	}

	// /login/device
	if (pathname === '/login/device') {
		if (method === 'GET' || method === 'HEAD') {
			setAuthSessionSecret(env.COOKIE_SECRET)
			const { handleAccountDeviceSignInDocument } =
				await import('#app/account-device-sign-in.ts')
			const result = await handleAccountDeviceSignInDocument({ request, env })
			return result instanceof Response ? stripHeadBody(request, result) : null
		}
		if (method === 'POST') {
			const { startAccountDeviceSignIn } =
				await import('#app/account-device-sign-in.ts')
			return startAccountDeviceSignIn({ request, env })
		}
		return new Response('Method not allowed.', {
			status: 405,
			headers: { Allow: 'GET, HEAD, POST', 'Cache-Control': 'no-store' },
		})
	}

	// /verify (POST plain HTML form)
	if (pathname === '/verify' && method === 'POST') {
		return handleVerifyDocumentPost(request, env)
	}

	// /restore-account (POST plain HTML form)
	if (pathname === '/restore-account' && method === 'POST') {
		return handleRestoreAccountDocumentPost(request, env)
	}

	// /device (POST consent form, other non-GET/HEAD methods 405)
	if (pathname === '/device') {
		if (method === 'POST') return handleDevicePost(request, env)
		if (method !== 'GET' && method !== 'HEAD') {
			return new Response('Method not allowed', {
				status: 405,
				headers: { Allow: 'GET, POST' },
			})
		}
		return null
	}

	// /agent/claim (POST consent form, other non-GET/HEAD methods 405)
	if (pathname === '/agent/claim') {
		if (method === 'POST') return handleAgentClaimPost(request, env)
		if (method !== 'GET' && method !== 'HEAD') {
			return new Response('Method not allowed', {
				status: 405,
				headers: { Allow: 'GET, POST' },
			})
		}
		return null
	}

	// /claim/:code (POST guest claim, other non-GET/HEAD methods 405)
	const guestClaimMatch = /^\/claim\/([^/]+)$/.exec(pathname)
	if (guestClaimMatch) {
		if (method === 'POST') {
			const code = decodeSegment(guestClaimMatch[1]!)
			if (!code) return new Response('Not found', { status: 404 })
			return handleGuestClaimPost(request, env, code)
		}
		if (method !== 'GET' && method !== 'HEAD') {
			return new Response('Method Not Allowed', {
				status: 405,
				headers: { Allow: 'GET, POST' },
			})
		}
		return null
	}

	// /newsletter and /newsletter/confirm
	if (pathname === '/newsletter' || pathname === '/newsletter/confirm') {
		if (method === 'POST') {
			return handleNewsletterPost(
				request,
				env,
				pathname === '/newsletter/confirm',
				ctx,
			)
		}
		if (method !== 'GET' && method !== 'HEAD') {
			return new Response('Method not allowed', {
				status: 405,
				headers: { Allow: 'GET, HEAD, POST' },
			})
		}
		return null
	}

	return null
}

/**
 * Resolves document-level HTTP status/header hints for routes that fall through
 * from `dispatchHttpRoute` to Angular SSR (e.g. `/oauth/callback?error=...`
 * preserving HTTP 400, or device sign-in pages emitting `Refresh` headers).
 */
export async function resolveAuthDocumentHints(
	request: Request,
	env: Env,
): Promise<DocumentResponseHints | null> {
	const url = new URL(request.url)
	const pathname = url.pathname

	if (pathname === '/oauth/callback') {
		const hasError =
			url.searchParams.has('error') || url.searchParams.has('error_description')
		return { status: hasError ? 400 : 200 }
	}

	if (pathname === '/oauth/package-app/authorize') {
		return {
			headers: {
				'Cache-Control': 'private, no-store',
				'Referrer-Policy': 'no-referrer',
			},
		}
	}

	if (pathname === '/oauth/package-app/device') {
		const {
			handlePackageAppDeviceSignInDocument,
			packageAppDeviceRefreshSeconds,
		} = await import('#app/package-app-device-sign-in.ts')
		setAuthSessionSecret(env.COOKIE_SECRET)
		const result = await handlePackageAppDeviceSignInDocument({ request, env })
		if (result instanceof Response) return null
		const headers: Record<string, string> = {
			'Cache-Control': 'private, no-store',
			'Referrer-Policy': 'no-referrer',
		}
		if (result.pending) {
			headers.Refresh = String(packageAppDeviceRefreshSeconds)
		}
		return { headers }
	}

	if (pathname === '/login/device') {
		const { handleAccountDeviceSignInDocument } =
			await import('#app/account-device-sign-in.ts')
		setAuthSessionSecret(env.COOKIE_SECRET)
		const result = await handleAccountDeviceSignInDocument({ request, env })
		if (result instanceof Response) return null
		const headers: Record<string, string> = {
			'Cache-Control': 'private, no-store',
			'Referrer-Policy': 'no-referrer',
		}
		if (result.refreshSeconds !== null) {
			headers.Refresh = String(result.refreshSeconds)
		}
		return { headers }
	}

	return null
}
