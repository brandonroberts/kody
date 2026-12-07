import { createCookie } from 'remix/cookie'
import {
	isAuthSessionExpired,
	readParsedAuthSession,
	setAuthSessionSecret,
} from '../worker/src/app/auth-session.ts'
import { isCredentialInvalidatedByStoredPasswordChange } from '../worker/src/password-change-lockout.ts'

type Service = { fetch(request: Request): Promise<Response> }

export type CanaryLane = 'angular' | 'legacy'

export const CANARY_LANE_HEADER = 'X-Kody-Canary-Lane'
export const ANGULAR_CONTROL_PREFIX = '/__ng/'
export const ANGULAR_PREFERENCE_COOKIE = '__Host-kody_ng'

export type RoutingEnv = {
	LEGACY: Service
	ANGULAR: Service
	APP_DB: Pick<D1Database, 'prepare'>
	COOKIE_SECRET: string
	ANGULAR_ROLLOUT_SECRET: string
	APP_BASE_URL: string
	ANGULAR_ALLOWED_PERSON_IDS: string
	ANGULAR_RELEASE: string
	ANGULAR_ASSET_MANIFEST_SHA256: string
}

export type AssetManifest = {
	release: string
	assetPaths: ReadonlyArray<string>
	digest: string
}

type Config = {
	origin: string
	allowed: ReadonlySet<string>
	release: string
	prefix: string
	assets: ReadonlyMap<string, string>
}

type User = {
	stable_user_id: string
	password_changed_at: string | null
	suspended_at: string | null
	deleting_at: string | null
	deleted_at: string | null
}

const preferenceLifetime = 30 * 24 * 60 * 60

function hasControlOrSpaceChar(value: string) {
	for (const character of value) {
		const code = character.charCodeAt(0)
		if (code <= 32 || code === 127) return true
	}
	return false
}

function hasControlChar(value: string) {
	for (const character of value) {
		const code = character.charCodeAt(0)
		if (code <= 31 || code === 127) return true
	}
	return false
}

function isUnsafeAssetPath(path: string) {
	if (typeof path !== 'string' || !path || path.startsWith('/')) return true
	if (/[\\%?#]/.test(path) || hasControlOrSpaceChar(path)) return true
	if (
		path
			.split('/')
			.some((segment) => !segment || segment === '.' || segment === '..')
	)
		return true
	if (
		path === '_rpc' ||
		path.startsWith('_rpc/') ||
		path === '_serverFn' ||
		path.startsWith('_serverFn/')
	)
		return true
	return false
}

function isSafeRpcSubpath(subpath: string) {
	if (!subpath || hasControlOrSpaceChar(subpath)) return false
	if (/[\\?#]/.test(subpath)) return false
	if (/%2f|%5c|%00/i.test(subpath)) return false
	const segments = subpath.split('/')
	for (const segment of segments) {
		if (!segment) return false
		let decoded: string
		try {
			decoded = decodeURIComponent(segment)
		} catch {
			return false
		}
		if (
			!decoded ||
			decoded === '.' ||
			decoded === '..' ||
			decoded.includes('/') ||
			decoded.includes('\\') ||
			hasControlOrSpaceChar(decoded)
		)
			return false
	}
	return true
}

function config(
	env: RoutingEnv,
	manifest: AssetManifest,
	actualDigest: string,
): Config {
	const origin = new URL(env.APP_BASE_URL)
	if (
		origin.protocol !== 'https:' ||
		origin.href !== `${origin.origin}/` ||
		origin.username ||
		origin.password
	)
		throw new Error('A canonical HTTPS origin is required')
	const ids: unknown = JSON.parse(env.ANGULAR_ALLOWED_PERSON_IDS)
	if (
		!Array.isArray(ids) ||
		ids.length === 0 ||
		ids.some((id) => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) ||
		new Set(ids).size !== ids.length
	)
		throw new Error('Configure a non-empty deduplicated person ID allowlist')
	if (!/^[a-f0-9]{40}$/.test(env.ANGULAR_RELEASE))
		throw new Error('Configure an immutable release SHA')
	const prefix = `${ANGULAR_CONTROL_PREFIX}${env.ANGULAR_RELEASE}/`
	if (
		manifest.release !== env.ANGULAR_RELEASE ||
		!/^[a-f0-9]{64}$/.test(manifest.digest) ||
		manifest.digest !== actualDigest ||
		env.ANGULAR_ASSET_MANIFEST_SHA256 !== actualDigest
	)
		throw new Error('Bundled asset manifest must match the reviewed release')
	const paths = manifest.assetPaths
	if (
		!Array.isArray(paths) ||
		paths.length === 0 ||
		new Set(paths).size !== paths.length ||
		paths.some(isUnsafeAssetPath)
	)
		throw new Error('Configure an exact static asset manifest')
	if (
		!env.COOKIE_SECRET ||
		env.ANGULAR_ROLLOUT_SECRET.length < 32 ||
		env.ANGULAR_ROLLOUT_SECRET === env.COOKIE_SECRET
	)
		throw new Error('Configure session and rollout signing secrets')
	return {
		origin: origin.origin,
		allowed: new Set(ids),
		release: env.ANGULAR_RELEASE,
		prefix,
		assets: new Map(
			paths.flatMap((path) => {
				const literal = prefix + path
				const canonical =
					prefix + path.split('/').map(encodeURIComponent).join('/')
				return [
					[literal, canonical],
					[canonical, canonical],
				] as const
			}),
		),
	}
}

function preferenceCookie(env: RoutingEnv) {
	return createCookie(ANGULAR_PREFERENCE_COOKIE, {
		httpOnly: true,
		secure: true,
		sameSite: 'Lax',
		path: '/',
		maxAge: preferenceLifetime,
		secrets: [env.ANGULAR_ROLLOUT_SECRET],
	})
}

async function currentPerson(
	request: Request,
	env: RoutingEnv,
	settings: Config,
) {
	setAuthSessionSecret(env.COOKIE_SECRET)
	const parsed = await readParsedAuthSession(request)
	if (
		!parsed ||
		isAuthSessionExpired({
			issuedAt: parsed.issuedAt,
			rememberMe: parsed.session.rememberMe,
		})
	)
		return null
	const person = parsed.session.stableUserId
	if (!settings.allowed.has(person)) return null
	const user = await env.APP_DB.prepare(
		`SELECT stable_user_id, password_changed_at, suspended_at, deleting_at, deleted_at FROM users WHERE stable_user_id = ? LIMIT 1`,
	)
		.bind(person)
		.first<User>()
	if (
		!user ||
		user.stable_user_id !== person ||
		user.suspended_at ||
		user.deleting_at ||
		user.deleted_at ||
		isCredentialInvalidatedByStoredPasswordChange({
			issuedAtMs: parsed.issuedAt,
			storedPasswordChangedAt: user.password_changed_at,
		})
	)
		return null
	return person
}

function response(status: number, body: string, headers?: HeadersInit) {
	const resultHeaders = new Headers(headers)
	resultHeaders.set('Cache-Control', 'private, no-store')
	if (!resultHeaders.has('Content-Type'))
		resultHeaders.set('Content-Type', 'text/plain; charset=utf-8')
	return new Response(body, { status, headers: resultHeaders })
}

function escapeHtmlAttr(value: string) {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('"', '&quot;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
}

/**
 * Restrict opt-in / opt-out redirect targets to same-origin relative paths
 * outside the `/__ng/` control prefix so control endpoints can never be abused
 * as open redirects or redirect loops.
 */
export function sanitizeSafeRedirectPath(
	raw: string | null | undefined,
	canonicalOrigin: string,
): string {
	if (!raw) return '/'
	const trimmed = raw.trim()
	if (
		!trimmed ||
		!trimmed.startsWith('/') ||
		trimmed.startsWith('//') ||
		trimmed.startsWith('/\\') ||
		trimmed.includes('\\') ||
		hasControlChar(trimmed)
	)
		return '/'
	let parsed: URL
	try {
		parsed = new URL(trimmed, canonicalOrigin)
	} catch {
		return '/'
	}
	if (
		parsed.origin !== canonicalOrigin ||
		!parsed.pathname.startsWith('/') ||
		parsed.pathname.startsWith('//') ||
		parsed.pathname === '/__ng' ||
		parsed.pathname.startsWith(ANGULAR_CONTROL_PREFIX)
	)
		return '/'
	return `${parsed.pathname}${parsed.search}${parsed.hash}`
}

async function resolveControlRedirect(
	request: Request,
	canonicalOrigin: string,
): Promise<string> {
	const url = new URL(request.url)
	let raw =
		url.searchParams.get('redirectTo') ?? url.searchParams.get('returnTo')
	if (
		request.method === 'POST' &&
		request.headers
			.get('Content-Type')
			?.toLowerCase()
			.startsWith('application/x-www-form-urlencoded')
	) {
		try {
			const params = new URLSearchParams(await request.clone().text())
			const fromForm = params.get('redirectTo') ?? params.get('returnTo')
			if (fromForm) raw = fromForm
		} catch {
			/* Malformed form body falls back to query param or root. */
		}
	}
	return sanitizeSafeRedirectPath(raw, canonicalOrigin)
}

function control(request: Request) {
	const path = new URL(request.url).pathname
	return path === `${ANGULAR_CONTROL_PREFIX}opt-in`
		? 'in'
		: path === `${ANGULAR_CONTROL_PREFIX}opt-out`
			? 'out'
			: null
}

async function handleControl(
	request: Request,
	env: RoutingEnv,
	settings: Config,
	action: 'in' | 'out',
) {
	if (!['GET', 'POST'].includes(request.method))
		return response(405, 'Method not allowed.', { Allow: 'GET, POST' })
	if (
		request.method === 'POST' &&
		(request.headers.get('Origin') !== settings.origin ||
			request.headers.get('Sec-Fetch-Site') === 'cross-site')
	)
		return response(403, 'Use the form on this origin.')
	// Turning the preference off stays possible after the user's session expires.
	const person =
		action === 'in' ? await currentPerson(request, env, settings) : null
	if (action === 'in' && !person)
		return response(403, 'This rollout is available only to approved accounts.')
	const safeRedirect = await resolveControlRedirect(request, settings.origin)
	if (request.method === 'GET') {
		const label =
			action === 'in' ? 'Use Angular canary' : 'Use the existing app'
		const hiddenRedirect =
			safeRedirect !== '/'
				? `<input type="hidden" name="redirectTo" value="${escapeHtmlAttr(safeRedirect)}">`
				: ''
		return new Response(
			`<!doctype html><html><head><meta charset="utf-8"><title>${label}</title></head><body><form method="post">${hiddenRedirect}<button type="submit">${label}</button></form></body></html>`,
			{
				headers: {
					'Content-Type': 'text/html; charset=utf-8',
					'Cache-Control': 'private, no-store',
					'Content-Security-Policy':
						"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
					'X-Content-Type-Options': 'nosniff',
				},
			},
		)
	}
	const cookie = preferenceCookie(env)
	const value =
		action === 'in'
			? {
					v: 1,
					person,
					release: settings.release,
					expiresAt: Date.now() + preferenceLifetime * 1000,
				}
			: ''
	const serialized = await cookie.serialize(
		JSON.stringify(value),
		action === 'out' ? { maxAge: 0, expires: new Date(0) } : {},
	)
	return response(303, '', {
		Location: safeRedirect,
		'Set-Cookie': serialized,
	})
}

/**
 * Protocols and requests belonging to a mounted legacy app never switch lanes.
 * Remove when: post-cutover Angular canary cleanup (<7d SLA) deletes `packages/angular-routing-worker`.
 */
export function isLegacyRequest(request: Request) {
	const url = new URL(request.url)
	const path = url.pathname
	if (
		!['GET', 'HEAD'].includes(request.method) ||
		request.headers.get('Upgrade')
	)
		return true
	if (
		/^\/(?:mcp|oauth|oidc|auth|session|api|webhooks|_kody\/auth|-\/auth|__maintenance|__platform|__runtime|__jobs)(?:\/|$)/.test(
			path,
		)
	)
		return true
	if (
		path.startsWith('/.well-known/') ||
		path.startsWith('/_serverFn/') ||
		path.startsWith('/_rpc/') ||
		path === '/health' ||
		path.startsWith('/health/') ||
		path === '/sentry-tunnel'
	)
		return true
	if (
		/^\/@[^/]+\/webhooks\//.test(path) ||
		/\.git(?:\/|$)/.test(path) ||
		/^\/@[^/]+\/packages\//.test(path)
	)
		return true
	if (
		path === '/account/mcp-servers/oauth/callback' ||
		/\/(?:raw|assets|icon)\//.test(path)
	)
		return true
	if (
		/\.(?:json|md|txt|xml|js|css|woff2?|png|ico|webp|svg|jpg|jpeg|gif|map)$/.test(
			path,
		)
	)
		return true
	if (url.searchParams.has('__frame') || url.searchParams.has('_data'))
		return true
	const destination = request.headers.get('Sec-Fetch-Dest')
	if (destination && destination !== 'document') return true
	return !request.headers.get('Accept')?.includes('text/html')
}

async function selectedAngular(
	request: Request,
	env: RoutingEnv,
	settings: Config,
) {
	const signed = await preferenceCookie(env).parse(
		request.headers.get('Cookie'),
	)
	if (typeof signed !== 'string' || !signed) return false
	const preference: unknown = JSON.parse(signed)
	if (
		!preference ||
		typeof preference !== 'object' ||
		!('v' in preference) ||
		preference.v !== 1 ||
		!('person' in preference) ||
		typeof preference.person !== 'string' ||
		!('release' in preference) ||
		preference.release !== settings.release ||
		!('expiresAt' in preference) ||
		typeof preference.expiresAt !== 'number' ||
		!Number.isFinite(preference.expiresAt) ||
		preference.expiresAt <= Date.now()
	)
		return false
	if (!settings.allowed.has(preference.person)) return false
	return (await currentPerson(request, env, settings)) === preference.person
}

function withCanaryLaneHeader(source: Response, lane: CanaryLane) {
	// WebSocket 101 Switching Protocols responses cannot be reconstructed.
	if (source.status === 101) return source
	const headers = new Headers(source.headers)
	headers.set(CANARY_LANE_HEADER, lane)
	return new Response(source.body, {
		status: source.status,
		statusText: source.statusText,
		headers,
	})
}

function privateResponse(source: Response, lane: CanaryLane) {
	if (source.status === 101) return source
	const headers = new Headers(source.headers)
	headers.set('Cache-Control', 'private, no-store')
	headers.set('CDN-Cache-Control', 'no-store')
	headers.set('Cloudflare-CDN-Cache-Control', 'no-store')
	headers.delete('Surrogate-Control')
	const vary =
		headers
			.get('Vary')
			?.split(',')
			.map((value) => value.trim())
			.filter(Boolean) ?? []
	if (
		!vary.includes('*') &&
		!vary.some((value) => value.toLowerCase() === 'cookie')
	)
		vary.push('Cookie')
	headers.set('Vary', vary.join(', '))
	headers.set(CANARY_LANE_HEADER, lane)
	return new Response(source.body, {
		status: source.status,
		statusText: source.statusText,
		headers,
	})
}

async function forward(service: Service, request: Request, lane: CanaryLane) {
	try {
		return await service.fetch(request)
	} catch {
		return response(502, 'The selected app is unavailable. Reload to retry.', {
			[CANARY_LANE_HEADER]: lane,
		})
	}
}

async function routeRequest(
	request: Request,
	env: RoutingEnv,
	manifest: AssetManifest,
	digest: () => Promise<string>,
) {
	let settings: Config
	try {
		settings = config(env, manifest, await digest())
	} catch {
		return new URL(request.url).pathname.startsWith(ANGULAR_CONTROL_PREFIX)
			? response(503, 'Angular rollout is not configured.')
			: withCanaryLaneHeader(
					await forward(env.LEGACY, request, 'legacy'),
					'legacy',
				)
	}
	if (new URL(request.url).origin !== settings.origin)
		return withCanaryLaneHeader(
			await forward(env.LEGACY, request, 'legacy'),
			'legacy',
		)
	const action = control(request)
	if (action) {
		try {
			return await handleControl(request, env, settings, action)
		} catch {
			return response(503, 'Rollout preference could not be updated.')
		}
	}
	const path = new URL(request.url).pathname
	// Candidate assets must exist in the pinned SHA-256 manifest AND belong to
	// an active allowlisted session; never fall through to SSR or legacy.
	// Remove when: post-cutover Angular canary cleanup (<7d SLA) deletes `packages/angular-routing-worker`.
	const canonicalAssetPath = settings.assets.get(path)
	if (canonicalAssetPath) {
		if (!['GET', 'HEAD'].includes(request.method))
			return response(405, 'Method not allowed.', { Allow: 'GET, HEAD' })
		try {
			if (!(await currentPerson(request, env, settings)))
				return response(
					403,
					'This rollout is available only to approved accounts.',
				)
		} catch {
			return response(503, 'Session eligibility could not be verified.')
		}
		// Cloudflare assets canonicalize reserved filename characters, such as @.
		// Forward directly to that exact manifest-derived URL to avoid redirects.
		const assetUrl = new URL(request.url)
		assetUrl.pathname = canonicalAssetPath
		return privateResponse(
			await forward(env.ANGULAR, new Request(assetUrl, request), 'angular'),
			'angular',
		)
	}
	if (path.startsWith(`${settings.prefix}_rpc/`)) {
		if (request.headers.get('Upgrade'))
			return response(400, 'RPC endpoints do not accept WebSocket upgrades.')
		const subpath = path.slice(`${settings.prefix}_rpc/`.length)
		if (!isSafeRpcSubpath(subpath))
			return response(404, 'Unknown Angular release.')
		try {
			// Eligible mounted tabs remain functional after their preference is off.
			if (!(await currentPerson(request, env, settings)))
				return response(
					403,
					'This rollout is available only to approved accounts.',
				)
		} catch {
			return response(503, 'Session eligibility could not be verified.')
		}
		return privateResponse(
			await forward(env.ANGULAR, request, 'angular'),
			'angular',
		)
	}
	if (path.startsWith(ANGULAR_CONTROL_PREFIX))
		return response(404, 'Unknown Angular release.')
	if (isLegacyRequest(request))
		return withCanaryLaneHeader(
			await forward(env.LEGACY, request, 'legacy'),
			'legacy',
		)
	let angular = false
	try {
		angular = await selectedAngular(request, env, settings)
	} catch {
		/* Authentication/configuration failure keeps documents on the existing app. */
	}
	// Never retry on the other app, even GET token links can have side effects.
	return angular
		? privateResponse(await forward(env.ANGULAR, request, 'angular'), 'angular')
		: withCanaryLaneHeader(
				await forward(env.LEGACY, request, 'legacy'),
				'legacy',
			)
}

/** Each immutable deployment bundles its exact assets, never a public path prefix. */
export function createRoutingWorker(input: AssetManifest) {
	const manifest = Object.freeze({
		release: input.release,
		digest: input.digest,
		assetPaths: Object.freeze([...input.assetPaths]),
	})
	let digest: Promise<string> | undefined
	const actualDigest = () =>
		(digest ??= crypto.subtle
			.digest(
				'SHA-256',
				new TextEncoder().encode(
					JSON.stringify([...manifest.assetPaths].sort()),
				),
			)
			.then((bytes) =>
				[...new Uint8Array(bytes)]
					.map((byte) => byte.toString(16).padStart(2, '0'))
					.join(''),
			))
	return {
		fetch: (request: Request, env: RoutingEnv) =>
			routeRequest(request, env, manifest, actualDigest),
	}
}

// The source config is inactive until a generated entry supplies a pinned manifest.
// oxlint-disable-next-line import/no-default-export -- Cloudflare Worker module entrypoint requires a default export.
export default createRoutingWorker({ release: '', assetPaths: [], digest: '' })
