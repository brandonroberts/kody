import '@angular/compiler'
import { expect, test } from 'vitest'
import { accountRoutes } from '../../routes/account.routes.ts'
import { authRoutes } from '../../routes/auth.routes.ts'

test('authRoutes: every route is lazy-loaded and covers all required auth, onboarding, oauth, device, claim, and connect paths', () => {
	const paths = new Set(authRoutes.map((r) => r.path))
	for (const required of [
		'login',
		'login/device',
		'signup',
		'signup/choose-username',
		'verify',
		'verify-email',
		'verify-email-change',
		'verify-email-claim-release',
		'verify-email-destination',
		'forgot-password',
		'reset-password',
		'restore-account',
		'onboarding',
		'onboarding/step-1',
		'onboarding/step-1/:agent',
		'onboarding/step-2',
		'onboarding/step-2/:service',
		'onboarding/step-3',
		'onboarding/step-3/:agent',
		'oauth/authorize',
		'oauth/callback',
		'device',
		'agent/claim',
		'claim/:code',
		'desktop/login',
		'connect/oauth',
		'connect/secrets',
		'connect/secret-set',
		'connect/credential',
		'connect/webhook-apply',
	]) {
		expect(paths.has(required)).toBe(true)
	}
	for (const route of authRoutes) {
		expect(typeof route.loadComponent).toBe('function')
		expect(route.component).toBeUndefined()
	}
})

test('accountRoutes: protects /account/* with kodyRouteAccessGuard and lazy-loads all account and org-redirect routes', () => {
	expect(accountRoutes).toHaveLength(1)
	const root = accountRoutes[0]!
	expect(root.path).toBe('account')
	expect(root.canActivate?.length).toBeGreaterThan(0)

	const children = root.children ?? []
	const paths = new Set(children.map((r) => r.path))
	for (const required of [
		'',
		'data',
		'security',
		'two-factor',
		'passkeys',
		'notifications',
		'organizations',
		'organizations/new',
		'connected-apps',
		'experiments',
		'delete',
		'credentials',
		'overview',
	]) {
		expect(paths.has(required)).toBe(true)
	}
	for (const child of children) {
		expect(typeof child.loadComponent).toBe('function')
		expect(child.component).toBeUndefined()
	}
})
