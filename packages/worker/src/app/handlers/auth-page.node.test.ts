import { ownerIdFromStored } from '@kody-internal/shared/owner-person-ids.ts'
import { expect, test, vi } from 'vitest'
import {
	createAuthCookie,
	setAuthSessionSecret,
	type AuthSession,
} from '#app/auth-session.ts'
import { loadAuthPage } from '../../../angular/server/handlers/auth.ts'
import { invokeServerFnDirect } from '../../../angular/server/rpc.ts'
import { executePreparedD1Batch } from '#worker/test-support/d1-prepared-batch.ts'

const testCookieSecret = 'test-cookie-secret-0123456789abcdef0123456789'

vi.mock('#app/env.ts', () => ({ getEnv: (env: Env) => env }))

function createAuthPageTestEnv(user?: {
	id: number
	email: string
	username: string
	stable_user_id: string
	deleting_at: string | null
}) {
	return {
		COOKIE_SECRET: testCookieSecret,
		APP_DB: {
			prepare(query: string) {
				const normalizedQuery = query.replace(/\s+/g, ' ').trim().toLowerCase()
				return {
					query,
					bind() {
						return {
							query,
							async all() {
								if (
									normalizedQuery.startsWith('select') &&
									normalizedQuery.includes('from "users"')
								) {
									return {
										results: user ? [user] : [],
										meta: { changes: 0 },
									}
								}
								if (normalizedQuery.includes('from user_roles ur')) {
									return { results: [], meta: { changes: 0 } }
								}
								return { results: [], meta: { changes: 0 } }
							},
							async first() {
								return null
							},
							async run() {
								return { meta: { changes: 0 } }
							},
						}
					},
				}
			},
			async batch(statements: Array<{ query?: string }>) {
				return await executePreparedD1Batch(statements)
			},
			async exec() {
				return
			},
		} as unknown as D1Database,
	} as Env
}

test('auth page keeps stale and deleting sessions on the login form', async () => {
	setAuthSessionSecret(testCookieSecret)
	const staleSession: AuthSession = {
		stableUserId: ownerIdFromStored('f').repeat(64),
		email: 'missing@example.com',
		rememberMe: false,
	}
	const staleCookie = await createAuthCookie(staleSession, false)
	const staleResponse = await invokeServerFnDirect(
		loadAuthPage,
		{ redirectTo: '/account' },
		{
			request: new Request('https://example.com/login?redirectTo=%2Faccount', {
				headers: { Cookie: staleCookie },
			}),
			env: createAuthPageTestEnv(),
		},
	)
	expect(staleResponse).not.toHaveProperty('session')
	expect(staleResponse.authConfig.ok).toBe(true)

	const deletingSession: AuthSession = {
		stableUserId: ownerIdFromStored('a').repeat(64),
		email: 'deleting@example.com',
		rememberMe: false,
	}
	const deletingCookie = await createAuthCookie(deletingSession, false)
	const responseHeaders = new Headers()
	const deletingResponse = await invokeServerFnDirect(
		loadAuthPage,
		{ redirectTo: '/account' },
		{
			request: new Request('https://example.com/login?redirectTo=%2Faccount', {
				headers: { Cookie: deletingCookie },
			}),
			env: createAuthPageTestEnv({
				id: 7,
				email: 'deleting@example.com',
				username: 'deleting-user',
				stable_user_id: 'a'.repeat(64),
				deleting_at: '2026-08-31 15:00:00',
			}),
			responseHeaders,
		},
	)
	expect(deletingResponse).not.toHaveProperty('session')
	expect(deletingResponse.authConfig.ok).toBe(true)
	const setCookie = responseHeaders.get('Set-Cookie') ?? ''
	expect(setCookie).toContain('kody_session=')
	expect(setCookie).toContain('Max-Age=0')
})

test('auth page sends a live session back to the marked authorize URL once', async () => {
	setAuthSessionSecret(testCookieSecret)
	const liveSession: AuthSession = {
		stableUserId: ownerIdFromStored('b').repeat(64),
		email: 'live@example.com',
		rememberMe: false,
	}
	const liveCookie = await createAuthCookie(liveSession, false)
	const authorize =
		'/oauth/package-app/authorize?client_id=kody%2Fnewsletter&login_attempt=1'
	const thrown = await invokeServerFnDirect(
		loadAuthPage,
		{ redirectTo: authorize },
		{
			request: new Request(
				`https://example.com/login?redirectTo=${encodeURIComponent(authorize)}`,
				{ headers: { Cookie: liveCookie } },
			),
			env: createAuthPageTestEnv({
				id: 8,
				email: 'live@example.com',
				username: 'live-user',
				stable_user_id: 'b'.repeat(64),
				deleting_at: null,
			}),
		},
	).then(
		() => null,
		(error: unknown) => error,
	)
	expect(thrown).toMatchObject({
		redirect: {
			href: authorize,
			status: 302,
		},
	})
})
