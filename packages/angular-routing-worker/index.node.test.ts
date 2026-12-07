import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createCookie } from 'remix/cookie'
import { createD1FromSqlite } from '../worker/src/test-support/create-d1-from-sqlite.ts'
import {
	createAuthCookie,
	setAuthSessionSecret,
} from '../worker/src/app/auth-session.ts'
import {
	ANGULAR_PREFERENCE_COOKIE,
	CANARY_LANE_HEADER,
	createRoutingWorker,
	isLegacyRequest,
	sanitizeSafeRedirectPath,
	type RoutingEnv,
} from './index.ts'

const origin = 'https://kody.codes'
const personA = 'a'.repeat(64)
const personB = 'b'.repeat(64)
const outsider = 'c'.repeat(64)
const release = '1'.repeat(40)
const prefix = `/__ng/${release}/`
const assetPaths = ['assets/chunk.js', 'page-init.js']
const manifestDigest = createHash('sha256')
	.update(JSON.stringify([...assetPaths].sort()))
	.digest('hex')
const routeRequest = createRoutingWorker({
	release,
	assetPaths,
	digest: manifestDigest,
}).fetch
const sessionSecret = 'synthetic-session-secret-0123456789abcdef'
const rolloutSecret = 'synthetic-rollout-secret-0123456789abcdef'

let sqlite: DatabaseSync
let env: RoutingEnv
const legacy = vi.fn(async (_request: Request) => new Response('legacy'))
const angular = vi.fn(async (_request: Request) => new Response('angular'))

beforeEach(() => {
	sqlite = new DatabaseSync(':memory:')
	sqlite.exec(
		'CREATE TABLE users (stable_user_id TEXT PRIMARY KEY, password_changed_at TEXT, suspended_at TEXT, deleting_at TEXT, deleted_at TEXT)',
	)
	for (const person of [personA, personB, outsider])
		sqlite.prepare('INSERT INTO users (stable_user_id) VALUES (?)').run(person)
	legacy.mockReset().mockImplementation(async () => new Response('legacy'))
	angular.mockReset().mockImplementation(async () => new Response('angular'))
	env = {
		LEGACY: { fetch: legacy },
		ANGULAR: { fetch: angular },
		APP_DB: createD1FromSqlite(sqlite),
		COOKIE_SECRET: sessionSecret,
		ANGULAR_ROLLOUT_SECRET: rolloutSecret,
		APP_BASE_URL: origin,
		ANGULAR_ALLOWED_PERSON_IDS: JSON.stringify([personA, personB]),
		ANGULAR_RELEASE: release,
		ANGULAR_ASSET_MANIFEST_SHA256: manifestDigest,
	}
	setAuthSessionSecret(sessionSecret)
})

afterEach(() => sqlite.close())

function request(path = '/account', cookie = '', init: RequestInit = {}) {
	return new Request(`${origin}${path}`, {
		...init,
		headers: { Accept: 'text/html', Cookie: cookie, ...init.headers },
	})
}

async function session(person = personA, now = Date.now()) {
	return (
		await createAuthCookie(
			{
				stableUserId: person,
				email: 'synthetic@example.com',
				rememberMe: false,
			},
			true,
			now,
		)
	).split(';')[0]!
}

async function optIn(person = personA, query = '') {
	const auth = await session(person)
	const response = await routeRequest(
		request(`/__ng/opt-in${query}`, auth, {
			method: 'POST',
			headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
		}),
		env,
	)
	expect(response.status).toBe(303)
	const setCookie = response.headers.get('Set-Cookie')!
	const preference = setCookie.split(';')[0]!
	return { auth, preference, setCookie, cookie: `${auth}; ${preference}` }
}

async function laneOf(req: Request, bindings = env) {
	const response = await routeRequest(req, bindings)
	return {
		status: response.status,
		body: await response.text(),
		lane: response.headers.get(CANARY_LANE_HEADER),
		response,
	}
}

test('documents stay on legacy until each allowlisted account individually opts in', async () => {
	const anon = await laneOf(request())
	expect(anon.body).toBe('legacy')
	expect(anon.lane).toBe('legacy')

	const auth = await session()
	const beforeOptIn = await laneOf(request('/account', auth))
	expect(beforeOptIn.body).toBe('legacy')
	expect(beforeOptIn.lane).toBe('legacy')

	const optedA = await optIn(personA)
	expect(optedA.setCookie).toContain(`${ANGULAR_PREFERENCE_COOKIE}=`)
	expect(optedA.setCookie).toContain('HttpOnly')
	expect(optedA.setCookie).toContain('Secure')
	expect(optedA.setCookie).toContain('SameSite=Lax')
	expect(optedA.setCookie).toContain('Path=/')

	const afterOptInA = await laneOf(request('/account', optedA.cookie))
	expect(afterOptInA.body).toBe('angular')
	expect(afterOptInA.lane).toBe('angular')

	// Person A's opt-in cookie must never activate Angular for person B.
	const crossUser = await laneOf(
		request('/account', `${await session(personB)}; ${optedA.preference}`),
	)
	expect(crossUser.body).toBe('legacy')
	expect(crossUser.lane).toBe('legacy')

	const optedB = await optIn(personB)
	const afterOptInB = await laneOf(request('/account', optedB.cookie))
	expect(afterOptInB.body).toBe('angular')
	expect(afterOptInB.lane).toBe('angular')
})

test('outsiders cannot opt in or receive candidate SSR, assets, or RPC', async () => {
	const outsiderSession = await session(outsider)
	const optInRes = await routeRequest(
		request('/__ng/opt-in', outsiderSession, {
			method: 'POST',
			headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
		}),
		env,
	)
	expect(optInRes.status).toBe(403)
	expect(optInRes.headers.has('Set-Cookie')).toBe(false)

	const docRes = await laneOf(request('/account', outsiderSession))
	expect(docRes.body).toBe('legacy')
	expect(docRes.lane).toBe('legacy')

	const assetRes = await routeRequest(
		request(`${prefix}page-init.js`, outsiderSession),
		env,
	)
	expect(assetRes.status).toBe(403)

	const rpcRes = await routeRequest(
		request(`${prefix}_rpc/loadAccount`, outsiderSession, {
			method: 'POST',
			body: '{}',
		}),
		env,
	)
	expect(rpcRes.status).toBe(403)
	expect(angular).not.toHaveBeenCalled()
})

test('anonymous users never receive candidate assets or RPC and always fall back to legacy', async () => {
	const docRes = await laneOf(request('/pricing'))
	expect(docRes.body).toBe('legacy')
	expect(docRes.lane).toBe('legacy')

	expect(
		(await routeRequest(request(`${prefix}page-init.js`), env)).status,
	).toBe(403)
	expect(
		(
			await routeRequest(
				request(`${prefix}_rpc/write`, '', { method: 'POST', body: '{}' }),
				env,
			)
		).status,
	).toBe(403)
	expect(angular).not.toHaveBeenCalled()
})

test('tampered, wrong-secret, wrong-release, malformed, and expired preference cookies fall back to legacy', async () => {
	const auth = await session(personA)
	const opted = await optIn(personA)

	// Tampered signature
	const tampered = `${opted.preference}tampered`
	expect((await laneOf(request('/account', `${auth}; ${tampered}`))).lane).toBe(
		'legacy',
	)

	// Signed with COOKIE_SECRET instead of ANGULAR_ROLLOUT_SECRET
	const wrongSecretCookie = (
		await createCookie(ANGULAR_PREFERENCE_COOKIE, {
			httpOnly: true,
			secure: true,
			sameSite: 'Lax',
			path: '/',
			secrets: [sessionSecret],
		}).serialize(
			JSON.stringify({
				v: 1,
				person: personA,
				release,
				expiresAt: Date.now() + 60_000,
			}),
		)
	).split(';')[0]!
	expect(
		(await laneOf(request('/account', `${auth}; ${wrongSecretCookie}`))).lane,
	).toBe('legacy')

	// Expired preference cookie
	const validSigner = createCookie(ANGULAR_PREFERENCE_COOKIE, {
		httpOnly: true,
		secure: true,
		sameSite: 'Lax',
		path: '/',
		secrets: [rolloutSecret],
	})
	const expiredCookie = (
		await validSigner.serialize(
			JSON.stringify({
				v: 1,
				person: personA,
				release,
				expiresAt: Date.now() - 1000,
			}),
		)
	).split(';')[0]!
	expect(
		(await laneOf(request('/account', `${auth}; ${expiredCookie}`))).lane,
	).toBe('legacy')

	// Wrong release SHA in preference cookie
	const staleReleaseCookie = (
		await validSigner.serialize(
			JSON.stringify({
				v: 1,
				person: personA,
				release: '2'.repeat(40),
				expiresAt: Date.now() + 60_000,
			}),
		)
	).split(';')[0]!
	expect(
		(await laneOf(request('/account', `${auth}; ${staleReleaseCookie}`))).lane,
	).toBe('legacy')

	// Malformed JSON inside properly signed cookie
	const malformedCookie = (await validSigner.serialize('{not-json')).split(
		';',
	)[0]!
	expect(
		(await laneOf(request('/account', `${auth}; ${malformedCookie}`))).lane,
	).toBe('legacy')

	expect(angular).not.toHaveBeenCalled()
})

test('suspended, deleting, deleted, password-changed, and expired-session users are locked out', async () => {
	const opted = await optIn(personA)

	// Suspended user
	sqlite
		.prepare('UPDATE users SET suspended_at = ? WHERE stable_user_id = ?')
		.run(new Date().toISOString(), personA)
	expect((await laneOf(request('/account', opted.cookie))).lane).toBe('legacy')
	expect(
		(await routeRequest(request(`${prefix}page-init.js`, opted.auth), env))
			.status,
	).toBe(403)
	expect(
		(await routeRequest(request(`${prefix}_rpc/read`, opted.auth), env)).status,
	).toBe(403)
	expect(
		(
			await routeRequest(
				request('/__ng/opt-in', opted.auth, {
					method: 'POST',
					headers: { Origin: origin },
				}),
				env,
			)
		).status,
	).toBe(403)

	// Reset and test deleting_at
	sqlite
		.prepare(
			'UPDATE users SET suspended_at = NULL, deleting_at = ? WHERE stable_user_id = ?',
		)
		.run(new Date().toISOString(), personA)
	expect((await laneOf(request('/account', opted.cookie))).lane).toBe('legacy')
	expect(
		(await routeRequest(request(`${prefix}_rpc/read`, opted.auth), env)).status,
	).toBe(403)

	// Reset and test deleted_at
	sqlite
		.prepare(
			'UPDATE users SET deleting_at = NULL, deleted_at = ? WHERE stable_user_id = ?',
		)
		.run(new Date().toISOString(), personA)
	expect((await laneOf(request('/account', opted.cookie))).lane).toBe('legacy')
	expect(
		(await routeRequest(request(`${prefix}page-init.js`, opted.auth), env))
			.status,
	).toBe(403)

	// Reset and test password_changed_at invalidation
	sqlite
		.prepare(
			'UPDATE users SET deleted_at = NULL, password_changed_at = ? WHERE stable_user_id = ?',
		)
		.run(new Date(Date.now() + 5000).toISOString(), personA)
	expect((await laneOf(request('/account', opted.cookie))).lane).toBe('legacy')
	expect(
		(await routeRequest(request(`${prefix}page-init.js`, opted.auth), env))
			.status,
	).toBe(403)
	expect(
		(await routeRequest(request(`${prefix}_rpc/read`, opted.auth), env)).status,
	).toBe(403)

	// Reset and test expired session (> 7 days old for non-rememberMe)
	sqlite
		.prepare(
			'UPDATE users SET password_changed_at = NULL WHERE stable_user_id = ?',
		)
		.run(personA)
	const expiredAuth = await session(
		personA,
		Date.now() - 8 * 24 * 60 * 60 * 1000,
	)
	expect(
		(await laneOf(request('/account', `${expiredAuth}; ${opted.preference}`)))
			.lane,
	).toBe('legacy')
	expect(
		(await routeRequest(request(`${prefix}page-init.js`, expiredAuth), env))
			.status,
	).toBe(403)
	expect(angular).not.toHaveBeenCalled()
})

test('opt-in and opt-out enforce same-origin POST, strict CSP, and block open redirects', async () => {
	const auth = await session(personA)

	// Non-GET/POST rejected
	const putRes = await routeRequest(
		request('/__ng/opt-in', auth, { method: 'PUT' }),
		env,
	)
	expect(putRes.status).toBe(405)
	expect(putRes.headers.get('Allow')).toBe('GET, POST')

	// Cross-origin / missing-Origin POST rejected
	for (const headers of [
		{} as Record<string, string>,
		{ Origin: 'https://evil.example' },
		{ Origin: origin, 'Sec-Fetch-Site': 'cross-site' },
	]) {
		const res = await routeRequest(
			request('/__ng/opt-in', auth, { method: 'POST', headers }),
			env,
		)
		expect(res.status).toBe(403)
		expect(res.headers.has('Set-Cookie')).toBe(false)
	}

	// GET form carries strict CSP and preserves only safe relative redirectTo
	const getForm = await routeRequest(
		request('/__ng/opt-in?redirectTo=/@org/-/overview?tab=1', auth),
		env,
	)
	expect(getForm.status).toBe(200)
	expect(getForm.headers.get('Content-Security-Policy')).toContain(
		"form-action 'self'",
	)
	expect(getForm.headers.get('X-Content-Type-Options')).toBe('nosniff')
	expect(await getForm.text()).toContain(
		'name="redirectTo" value="/@org/-/overview?tab=1"',
	)

	// Safe relative redirects succeed via query or form body
	const safeOptIn = await routeRequest(
		request(
			`/__ng/opt-in?redirectTo=${encodeURIComponent('/account?view=packages#list')}`,
			auth,
			{
				method: 'POST',
				headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
			},
		),
		env,
	)
	expect(safeOptIn.status).toBe(303)
	expect(safeOptIn.headers.get('Location')).toBe('/account?view=packages#list')

	const safeFormBodyOptOut = await routeRequest(
		request('/__ng/opt-out', '', {
			method: 'POST',
			headers: {
				Origin: origin,
				'Sec-Fetch-Site': 'same-origin',
				'Content-Type': 'application/x-www-form-urlencoded',
			},
			body: 'redirectTo=%2Fpricing',
		}),
		env,
	)
	expect(safeFormBodyOptOut.status).toBe(303)
	expect(safeFormBodyOptOut.headers.get('Location')).toBe('/pricing')
	expect(safeFormBodyOptOut.headers.get('Set-Cookie')).toContain('Max-Age=0')

	// Open-redirect payloads always sanitize to '/'
	const maliciousTargets = [
		'https://evil.example/phish',
		'http://evil.example',
		'//evil.example/phish',
		'/\\evil.example',
		'/account\\evil',
		'javascript:alert(1)',
		'data:text/html,<script>alert(1)</script>',
		'/\r\nSet-Cookie: pwned=1',
		'/__ng/opt-in',
		'/__ng/opt-out',
	]
	for (const target of maliciousTargets) {
		expect(sanitizeSafeRedirectPath(target, origin)).toBe('/')
		const res = await routeRequest(
			request(`/__ng/opt-out?redirectTo=${encodeURIComponent(target)}`, '', {
				method: 'POST',
				headers: { Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
			}),
			env,
		)
		expect(res.status).toBe(303)
		expect(res.headers.get('Location')).toBe('/')
	}
})

test('invalid configuration fails closed on /__ng/* and falls back to legacy on documents', async () => {
	const brokenConfigs: Array<Partial<RoutingEnv>> = [
		{ APP_BASE_URL: 'http://kody.codes' },
		{ APP_BASE_URL: 'https://kody.codes/subpath' },
		{ APP_BASE_URL: 'https://user:pass@kody.codes' },
		{ ANGULAR_ALLOWED_PERSON_IDS: '[]' },
		{ ANGULAR_ALLOWED_PERSON_IDS: JSON.stringify([personA, personA]) },
		{ ANGULAR_ALLOWED_PERSON_IDS: JSON.stringify(['not-a-hex-hash']) },
		{ ANGULAR_RELEASE: 'short-sha' },
		{ ANGULAR_ASSET_MANIFEST_SHA256: '0'.repeat(64) },
		{ ANGULAR_ROLLOUT_SECRET: 'too-short' },
		{ ANGULAR_ROLLOUT_SECRET: sessionSecret },
		{ COOKIE_SECRET: '' },
	]
	for (const override of brokenConfigs) {
		const brokenEnv = { ...env, ...override }
		expect(
			(await routeRequest(request('/__ng/opt-in'), brokenEnv)).status,
		).toBe(503)
		const doc = await laneOf(request('/account'), brokenEnv)
		expect(doc.status).toBe(200)
		expect(doc.body).toBe('legacy')
		expect(doc.lane).toBe('legacy')
	}
	expect(angular).not.toHaveBeenCalled()
})

test('exact manifest assets and RPC enforce allowlist, path-traversal rejection, and canonical encoding', async () => {
	const auth = await session(personA)

	// Exact manifest asset allowed for allowlisted session
	const assetRes = await laneOf(request(`${prefix}page-init.js`, auth))
	expect(assetRes.status).toBe(200)
	expect(assetRes.body).toBe('angular')
	expect(assetRes.lane).toBe('angular')
	expect(assetRes.response.headers.get('Cache-Control')).toBe(
		'private, no-store',
	)

	// Non-GET/HEAD on asset rejected
	expect(
		(
			await routeRequest(
				request(`${prefix}page-init.js`, auth, { method: 'POST' }),
				env,
			)
		).status,
	).toBe(405)

	// Unlisted, traversal, unknown release, and _rpc lookalike paths rejected (404)
	angular.mockClear()
	legacy.mockClear()
	for (const badPath of [
		`${prefix}account`,
		`${prefix}_rpc`,
		`${prefix}_rpc-lookalike/read`,
		`${prefix}_rpc/..%2fsecret`,
		`${prefix}_rpc/%2e%2e/secret`,
		`${prefix}_rpc/a%00b`,
		`${prefix}assets/unlisted.js`,
		`${prefix}page-init.js/extra`,
		`${prefix}assets/%2e%2e/private.js`,
		`/__ng/${'2'.repeat(40)}/assets/chunk.js`,
	]) {
		expect((await routeRequest(request(badPath, auth), env)).status).toBe(404)
	}
	expect(angular).not.toHaveBeenCalled()
	expect(legacy).not.toHaveBeenCalled()

	// Eligible RPC works even without opt-in cookie (for already-mounted tabs)
	const rpcRes = await laneOf(
		request(`${prefix}_rpc/loadOverview`, auth, { method: 'POST', body: '{}' }),
	)
	expect(rpcRes.status).toBe(200)
	expect(rpcRes.lane).toBe('angular')

	// WebSocket upgrade rejected on RPC
	expect(
		(
			await routeRequest(
				request(`${prefix}_rpc/stream`, auth, {
					headers: { Upgrade: 'websocket' },
				}),
				env,
			)
		).status,
	).toBe(400)

	// D1 failure fails closed (503) on asset & RPC without falling through to legacy
	angular.mockClear()
	legacy.mockClear()
	vi.spyOn(env.APP_DB, 'prepare').mockImplementation(() => {
		throw new Error('D1 unavailable')
	})
	expect(
		(await routeRequest(request(`${prefix}_rpc/read`, auth), env)).status,
	).toBe(503)
	expect(
		(await routeRequest(request(`${prefix}page-init.js`, auth), env)).status,
	).toBe(503)
	expect(angular).not.toHaveBeenCalled()
	expect(legacy).not.toHaveBeenCalled()
})

test('factory freezes manifest paths, supports canonical encoded filenames, and rejects unsafe manifests', async () => {
	const paths = [
		'assets/@__username__._kodyId-Ck-3NbJV.js',
		'assets/chunk+name.js',
	]
	const digest = createHash('sha256')
		.update(JSON.stringify([...paths].sort()))
		.digest('hex')
	const worker = createRoutingWorker({ release, assetPaths: paths, digest })
	paths.push('injected-document')

	const bindings = { ...env, ANGULAR_ASSET_MANIFEST_SHA256: digest }
	const auth = await session(personA)
	expect(
		(await worker.fetch(request(`${prefix}injected-document`, auth), bindings))
			.status,
	).toBe(404)

	for (const asset of paths.slice(0, 2)) {
		const canonical =
			prefix + asset.split('/').map(encodeURIComponent).join('/')
		for (const candidatePath of [prefix + asset, canonical]) {
			const res = await worker.fetch(request(candidatePath, auth), bindings)
			expect(res.status).toBe(200)
			expect(new URL(angular.mock.calls.at(-1)![0].url).pathname).toBe(
				canonical,
			)
		}
	}

	for (const badPath of [
		'assets/%2540__username__._kodyId-Ck-3NbJV.js',
		'assets/%40unknown.js',
		'assets%2F%40__username__._kodyId-Ck-3NbJV.js',
		'assets/%2e%2e/private.js',
	]) {
		expect(
			(await worker.fetch(request(prefix + badPath, auth), bindings)).status,
		).toBe(404)
	}

	// Unsafe manifests are rejected even when digest matches
	for (const invalidPaths of [
		['../document'],
		['_rpc'],
		['_rpc/read'],
		['_serverFn/read'],
		['assets/a%2f.js'],
		['assets/bad\u0007.js'],
		['page-init.js', 'page-init.js'],
	]) {
		const invalidDigest = createHash('sha256')
			.update(JSON.stringify([...invalidPaths].sort()))
			.digest('hex')
		const invalidWorker = createRoutingWorker({
			release,
			assetPaths: invalidPaths,
			digest: invalidDigest,
		})
		expect(
			(
				await invalidWorker.fetch(request(`${prefix}page-init.js`, auth), {
					...env,
					ANGULAR_ASSET_MANIFEST_SHA256: invalidDigest,
				})
			).status,
		).toBe(503)
	}
})

test('protocol routes stay legacy, candidate cache headers are hardened, and failures never retry cross-lane', async () => {
	const opted = await optIn(personA)

	// Protocol and non-document requests stay on legacy even when opted in
	for (const legacyReq of [
		request('/mcp', opted.cookie),
		request('/oauth/authorize', opted.cookie),
		request('/_rpc/legacyCall', opted.cookie),
		request('/_serverFn/legacyCall', opted.cookie),
		request('/health', opted.cookie),
		request('/api/v1/status', opted.cookie),
		request('/account', opted.cookie, {
			headers: { Accept: 'application/json' },
		}),
		request('/account', opted.cookie, {
			headers: { 'Sec-Fetch-Dest': 'script' },
		}),
		request('/account', opted.cookie, { method: 'POST' }),
	]) {
		expect(isLegacyRequest(legacyReq)).toBe(true)
		const res = await laneOf(legacyReq)
		expect(res.lane).toBe('legacy')
		expect(res.body).toBe('legacy')
	}

	// Candidate responses strip public cache directives and add Vary: Cookie + X-Kody-Canary-Lane
	angular.mockResolvedValueOnce(
		new Response('private document', {
			status: 200,
			headers: {
				'Cache-Control': 'public, max-age=3600',
				'CDN-Cache-Control': 'public, max-age=3600',
				'Cloudflare-CDN-Cache-Control': 'public, max-age=3600',
				'Surrogate-Control': 'max-age=3600',
				Vary: 'Accept, Accept-Encoding',
				'Set-Cookie': 'synthetic=preserved; HttpOnly',
			},
		}),
	)
	const selected = await routeRequest(request('/account', opted.cookie), env)
	expect(await selected.text()).toBe('private document')
	expect(selected.headers.get(CANARY_LANE_HEADER)).toBe('angular')
	expect(selected.headers.get('Cache-Control')).toBe('private, no-store')
	expect(selected.headers.get('CDN-Cache-Control')).toBe('no-store')
	expect(selected.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store')
	expect(selected.headers.has('Surrogate-Control')).toBe(false)
	expect(selected.headers.get('Vary')).toBe('Accept, Accept-Encoding, Cookie')
	expect(selected.headers.get('Set-Cookie')).toContain('synthetic=preserved')

	// Legacy responses preserve Cache-Control & Vary while adding X-Kody-Canary-Lane: legacy
	legacy.mockResolvedValueOnce(
		new Response('public legacy', {
			headers: { 'Cache-Control': 'public, max-age=3600', Vary: 'Accept' },
		}),
	)
	const untouched = await routeRequest(request('/pricing'), env)
	expect(untouched.headers.get(CANARY_LANE_HEADER)).toBe('legacy')
	expect(untouched.headers.get('Cache-Control')).toBe('public, max-age=3600')
	expect(untouched.headers.get('Vary')).toBe('Accept')

	// Candidate service failure returns 502 with angular lane header and never retries legacy
	legacy.mockClear()
	angular.mockReset().mockRejectedValue(new Error('candidate unavailable'))
	const failedDoc = await routeRequest(request('/account', opted.cookie), env)
	expect(failedDoc.status).toBe(502)
	expect(failedDoc.headers.get(CANARY_LANE_HEADER)).toBe('angular')
	expect(angular).toHaveBeenCalledTimes(1)
	expect(legacy).not.toHaveBeenCalled()
})
