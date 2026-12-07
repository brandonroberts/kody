import '@angular/compiler'
import { QueryClient } from '@tanstack/angular-query'
import { expect, test } from 'vitest'
import { kodyRouteAccessGuard, RpcClientError } from '#angular/core/index.ts'
import type { AdminFeatureFlag } from '#universal/feature-flags/types.ts'
import type {
	AdminCommunityReportsLoaderData,
	AdminFeatureFlagsLoaderData,
	AdminUserListItem,
	AdminUsersLoaderData,
} from '#universal/loader-data.ts'
import {
	isPermissionDeniedError,
	PermissionDeniedError,
} from '#universal/permission-denied.ts'
import { ADMIN_ROUTE_DATA, adminRoutes } from '../../routes/admin.routes.ts'
import {
	classifyFeatureFlagRollout,
	filterFeatureFlags,
} from './admin-feature-flags-page.component.ts'
import { parseReservedUsernamesInput } from './admin-reserved-usernames-page.component.ts'
import {
	ADMIN_FORBIDDEN_MESSAGE,
	buildAdminOrgsSearchParams,
	buildAdminUsersSearchParams,
	isAdminForbiddenResult,
	isAdminRpcForbiddenError,
	normalizeAdminOrgsFilter,
	normalizeAdminUsersFilter,
	reconcileAdminCommunityReportInCache,
	reconcileAdminUserInCache,
	reconcileAdminUserRoleInCache,
	reconcileGlobalFeatureFlagCache,
	resolveAdminAccessError,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import { ADMIN_NAV_ITEMS, resolveAdminNavSection } from './admin-shared.ts'

function sampleUser(
	overrides: Partial<AdminUserListItem> = {},
): AdminUserListItem {
	return {
		stableUserId: 'a'.repeat(64),
		username: 'alice',
		email: 'alice@example.com',
		email_verified: true,
		email_verified_at: '2026-10-01T00:00:00.000Z',
		plan: 'free',
		manualPlan: 'free',
		stripePlan: null,
		effectivePlan: 'free',
		secondAgentGiftExpiresAt: null,
		referralCreditExpiresAt: null,
		overlayExpiresAt: null,
		isProOverlay: false,
		overlayType: null,
		entitlementLadder: 'public',
		stripeCustomerLinked: false,
		suspended_at: null,
		email_outbound_paused_at: null,
		email_verification_delivery: null,
		email_verification_delivery_detail: null,
		utm_source: null,
		utm_medium: null,
		utm_campaign: null,
		utm_content: null,
		utm_term: null,
		first_touch_landing_path: null,
		first_touch_referrer: null,
		first_mcp_connected_at: null,
		first_execute_at: null,
		first_search_at: null,
		first_saved_package_at: null,
		mcp_client_name: null,
		last_active_at: null,
		created_at: '2026-10-01T00:00:00.000Z',
		updated_at: '2026-10-01T00:00:00.000Z',
		deleted_at: null,
		deleting_at: null,
		roles: [],
		...overrides,
	}
}

function sampleFlag(
	overrides: Partial<AdminFeatureFlag> = {},
): AdminFeatureFlag {
	return {
		key: 'files-workspace',
		description: 'Workspace Files rollout',
		defaultEnabled: false,
		defaultAudience: 'everyone',
		stale: false,
		successMetric: null,
		global: {
			enabled: false,
			rolloutPercent: null,
			audience: 'everyone',
			note: '',
			updatedByStableUserId: null,
			updatedAt: '2026-11-01T00:00:00.000Z',
		},
		overrides: [],
		orgOverrides: [],
		...overrides,
	}
}

test('adminRoutes guards /admin with kodyRouteAccessGuard and freshAuthorization data', () => {
	expect(adminRoutes).toHaveLength(1)
	const root = adminRoutes[0]!
	expect(root.path).toBe('admin')
	expect(root.canActivate).toEqual([kodyRouteAccessGuard])
	expect(root.data).toMatchObject(ADMIN_ROUTE_DATA)
	expect(root.data?.['sessionVerification']).toBe('page-data')
	expect(root.data?.['requiresSessionVerification']).toBe(true)
	expect(root.data?.['freshAuthorization']).toBe(true)
	expect(typeof root.loadComponent).toBe('function')
	expect(root.component).toBeUndefined()
})

test('adminRoutes defines all required admin sections as lazy-loaded child routes', () => {
	const children = adminRoutes[0]!.children ?? []
	const paths = children.map((child) => child.path)
	const expectedPaths = [
		'',
		'users',
		'users/:stableUserId',
		'orgs',
		'orgs/:orgSlug',
		'roles',
		'reserved-usernames',
		'feature-flags',
		'banners',
		'platform-integrations',
		'platform-integrations/new',
		'platform-integrations/:slug',
		'provider-marks',
		'starter-templates',
		'starter-templates/new',
		'starter-templates/:packageId',
		'codemods',
		'community-reports',
		'insights',
		'insights/client-versions',
		'insights/sessions',
		'platform-feedback',
		'system-email',
		'account-deletions/:approvalId',
	]
	for (const expected of expectedPaths) {
		expect(paths).toContain(expected)
	}
	for (const child of children) {
		expect(typeof child.loadComponent).toBe('function')
		expect(child.component).toBeUndefined()
		expect(child.data?.['sessionVerification']).toBe('page-data')
		expect(child.data?.['requiresSessionVerification']).toBe(true)
		expect(child.data?.['freshAuthorization']).toBe(true)
	}
})

test('admin 403 helpers detect { forbidden: true } envelopes and wrap them as PermissionDeniedError', () => {
	expect(isAdminForbiddenResult({ forbidden: true })).toBe(true)
	expect(isAdminForbiddenResult({ forbidden: false, payload: {} })).toBe(false)
	const err = resolveAdminAccessError({ forbidden: true }, null)
	expect(err).not.toBeNull()
	expect(isPermissionDeniedError(err)).toBe(true)
	expect(err?.message).toBe(ADMIN_FORBIDDEN_MESSAGE)
})

test('admin 403 helpers preserve thrown PermissionDeniedError and convert HTTP 403 RpcClientError', () => {
	const denied = new PermissionDeniedError('Custom denied', {
		permission: 'admin:users',
	})
	expect(resolveAdminAccessError(undefined, denied)).toBe(denied)

	const http403 = new RpcClientError('Forbidden by worker', { status: 403 })
	expect(isAdminRpcForbiddenError(http403)).toBe(true)
	const converted = resolveAdminAccessError(undefined, http403)
	expect(isPermissionDeniedError(converted)).toBe(true)
	expect(converted?.message).toBe('Forbidden by worker')

	const http500 = new RpcClientError('Internal error', { status: 500 })
	expect(isAdminRpcForbiddenError(http500)).toBe(false)
	expect(resolveAdminAccessError(undefined, http500)).toBeNull()
})

test('admin users filter helper normalizes inputs and clamps pageSize', () => {
	expect(
		normalizeAdminUsersFilter({
			query: '  alice ',
			role: 'admin',
			verification: 'verified',
			status: 'suspended',
			pageSize: '250',
			selectedStableUserId: 'user_123',
			detail: true,
		}),
	).toEqual({
		query: 'alice',
		role: 'admin',
		verification: 'verified',
		status: 'suspended',
		pageSize: 100,
		selectedStableUserId: 'user_123',
		detail: true,
		returnTo: '/admin/users/user_123',
	})

	expect(
		buildAdminUsersSearchParams({
			query: '',
			role: 'all',
			verification: 'all',
			status: 'all',
			pageSize: 25,
		}),
	).toEqual({
		q: null,
		role: null,
		verification: null,
		status: null,
		pageSize: null,
	})
})

test('admin orgs filter helper normalizes inputs and builds search params', () => {
	expect(
		normalizeAdminOrgsFilter({
			query: ' acme ',
			status: 'deleted',
			kind: 'team',
			page: '0',
			pageSize: '50',
		}),
	).toEqual({
		query: 'acme',
		status: 'deleted',
		kind: 'team',
		page: 1,
		pageSize: 50,
		returnTo: '/admin/orgs',
	})

	expect(
		buildAdminOrgsSearchParams({
			query: 'acme',
			status: 'live',
			kind: 'team',
			page: 2,
			pageSize: 50,
		}),
	).toEqual({
		q: 'acme',
		status: null,
		kind: 'team',
		page: '2',
		pageSize: '50',
	})
})

test('resolveAdminNavSection highlights the correct nav section across nested admin URLs', () => {
	expect(ADMIN_NAV_ITEMS.length).toBeGreaterThanOrEqual(14)
	expect(resolveAdminNavSection('/admin')).toBe('overview')
	expect(resolveAdminNavSection('/admin/users/abc')).toBe('users')
	expect(resolveAdminNavSection('/admin/account-deletions/req_1')).toBe('users')
	expect(resolveAdminNavSection('/admin/orgs/acme')).toBe('orgs')
	expect(resolveAdminNavSection('/admin/insights/client-versions')).toBe(
		'insights',
	)
	expect(resolveAdminNavSection('/admin/insights/sessions')).toBe('insights')
	expect(resolveAdminNavSection('/admin/platform-integrations/new')).toBe(
		'platform-integrations',
	)
	expect(resolveAdminNavSection('/admin/starter-templates/pkg_1')).toBe(
		'starter-templates',
	)
})

test('reserved username parser and feature flag rollout/search filters work accurately', () => {
	expect(
		parseReservedUsernamesInput('@Admin, support\nsecurity, admin'),
	).toEqual(['admin', 'support', 'security'])

	const flags = [
		sampleFlag({
			key: 'on-flag',
			global: {
				enabled: true,
				rolloutPercent: null,
				audience: 'everyone',
				note: '',
				updatedByStableUserId: null,
				updatedAt: '2026-11-01T00:00:00.000Z',
			},
		}),
		sampleFlag({
			key: 'partial-flag',
			global: {
				enabled: true,
				rolloutPercent: 25,
				audience: 'everyone',
				note: '',
				updatedByStableUserId: null,
				updatedAt: '2026-11-01T00:00:00.000Z',
			},
		}),
		sampleFlag({ key: 'stale-flag', stale: true }),
	]
	expect(classifyFeatureFlagRollout(flags[0]!)).toBe('on')
	expect(classifyFeatureFlagRollout(flags[1]!)).toBe('partial')
	expect(classifyFeatureFlagRollout(flags[2]!)).toBe('stale')
	expect(
		filterFeatureFlags(flags, {
			search: 'partial',
			rollout: 'partial',
			metric: 'all',
		}).map((f) => f.key),
	).toEqual(['partial-flag'])
})

test('reconcileGlobalFeatureFlagCache updates matching cached flag optimistically', () => {
	const client = new QueryClient()
	const key = ['page', 'actor-1', 'loadAdminFeatureFlags', undefined] as const
	const initial: AdminPageEnvelope<AdminFeatureFlagsLoaderData> = {
		forbidden: false,
		payload: {
			ok: true,
			featureFlags: [
				sampleFlag({ key: 'files-workspace' }),
				sampleFlag({ key: 'other-flag' }),
			],
		},
	}
	client.setQueryData(key, initial)

	reconcileGlobalFeatureFlagCache(client, {
		flagKey: 'files-workspace',
		enabled: true,
		rolloutPercent: 50,
		updatedAt: '2026-12-07T00:00:00.000Z',
	})

	const updated =
		client.getQueryData<AdminPageEnvelope<AdminFeatureFlagsLoaderData>>(key)
	expect(updated && !updated.forbidden).toBe(true)
	if (updated && !updated.forbidden) {
		const target = updated.payload.featureFlags.find(
			(f) => f.key === 'files-workspace',
		)
		const untouched = updated.payload.featureFlags.find(
			(f) => f.key === 'other-flag',
		)
		expect(target?.global?.enabled).toBe(true)
		expect(target?.global?.rolloutPercent).toBe(50)
		expect(untouched?.global?.enabled).toBe(false)
	}
})

test('reconcileAdminUserInCache and reconcileAdminUserRoleInCache update both list and selectedUser', () => {
	const client = new QueryClient()
	const alice = sampleUser({ stableUserId: 'u_alice', username: 'alice' })
	const key = ['page', 'actor-1', 'loadAdminUsers', { query: '' }] as const
	const initial: AdminPageEnvelope<AdminUsersLoaderData> = {
		forbidden: false,
		payload: {
			ok: true,
			users: [alice],
			selectedUser: alice,
			selectedUserOrgs: [],
			page: 1,
			pageSize: 25,
			total: 1,
			statusFilter: 'live',
			availableRoles: ['admin'],
			availablePlans: ['free', 'standard', 'pro', 'max'],
		},
	}
	client.setQueryData(key, initial)

	reconcileAdminUserRoleInCache(client, {
		stableUserId: 'u_alice',
		role: 'admin',
		action: 'assign',
	})
	let cached = client.getQueryData<AdminPageEnvelope<AdminUsersLoaderData>>(key)
	if (cached && !cached.forbidden) {
		expect(cached.payload.users[0]?.roles).toEqual(['admin'])
		expect(cached.payload.selectedUser?.roles).toEqual(['admin'])
	}

	reconcileAdminUserInCache(client, {
		...alice,
		suspended_at: '2026-12-07T01:00:00.000Z',
		roles: ['admin'],
	})
	cached = client.getQueryData<AdminPageEnvelope<AdminUsersLoaderData>>(key)
	if (cached && !cached.forbidden) {
		expect(cached.payload.users[0]?.suspended_at).toBe(
			'2026-12-07T01:00:00.000Z',
		)
		expect(cached.payload.selectedUser?.suspended_at).toBe(
			'2026-12-07T01:00:00.000Z',
		)
	}

	reconcileAdminUserRoleInCache(client, {
		stableUserId: 'u_alice',
		role: 'admin',
		action: 'revoke',
	})
	cached = client.getQueryData<AdminPageEnvelope<AdminUsersLoaderData>>(key)
	if (cached && !cached.forbidden) {
		expect(cached.payload.users[0]?.roles).toEqual([])
	}
})

test('reconcileAdminCommunityReportInCache updates status and resolutionNote', () => {
	const client = new QueryClient()
	const key = [
		'page',
		'actor-1',
		'loadAdminCommunityReports',
		{ status: 'open' },
	] as const
	const initial: AdminPageEnvelope<AdminCommunityReportsLoaderData> = {
		forbidden: false,
		payload: {
			ok: true,
			statusFilter: 'open',
			reports: [
				{
					id: 'rep_1',
					listingId: 'lst_1',
					listingName: 'Spam app',
					listingOwnerUserId: 'u_1',
					reporterUserId: 'u_2',
					reason: 'Spam',
					status: 'open',
					createdAt: '2026-12-01T00:00:00.000Z',
					resolvedAt: null,
					resolutionNote: null,
				},
			],
		},
	}
	client.setQueryData(key, initial)

	reconcileAdminCommunityReportInCache(client, {
		reportId: 'rep_1',
		status: 'resolved',
		resolutionNote: 'Removed spam listing',
		resolvedAt: '2026-12-07T02:00:00.000Z',
	})

	const updated =
		client.getQueryData<AdminPageEnvelope<AdminCommunityReportsLoaderData>>(key)
	expect(updated && !updated.forbidden).toBe(true)
	if (updated && !updated.forbidden) {
		expect(updated.payload.reports[0]?.status).toBe('resolved')
		expect(updated.payload.reports[0]?.resolutionNote).toBe(
			'Removed spam listing',
		)
	}
})
