import type { QueryClient } from '@tanstack/angular-query'
import {
	createPageQuery,
	createRpcClient,
	type DirectRpcInvoker,
	type RpcMethod,
} from '#angular/core/index.ts'
import type { AdminAccountDeletionApprovalState } from '#universal/admin-account-deletion.ts'
import type { ResolvedDocumentHead } from '#universal/document-head.ts'
import type { EmailMessageView } from '#universal/email-message-view.ts'
import type { FeatureFlagAudience } from '#universal/feature-flags/audiences.ts'
import type { AdminFeatureFlag } from '#universal/feature-flags/types.ts'
import type {
	AdminCodemodRunItemsLoaderData,
	AdminCodemodsLoaderData,
	AdminCommunityReportsLoaderData,
	AdminFeatureFlagsLoaderData,
	AdminInsightsLoaderData,
	AdminPlanName,
	AdminPlatformFeedbackDetail,
	AdminPlatformFeedbackListItem,
	AdminPlatformFeedbackLoaderData,
	AdminPlatformIntegrationApp,
	AdminPlatformIntegrationsLoaderData,
	AdminProviderMarksLoaderData,
	AdminReservedUsernamesLoaderData,
	AdminRolesLoaderData,
	AdminStarterTemplatesLoaderData,
	AdminSystemEmailLoaderData,
	AdminUserListItem,
	AdminUsersLoaderData,
	AdminUsersMutationData,
} from '#universal/loader-data.ts'
import {
	isPermissionDeniedError,
	PermissionDeniedError,
} from '#universal/permission-denied.ts'
import type { RoleName } from '#universal/permissions.ts'
import type { EntitlementLadder } from '#universal/plans.ts'
import type { OrgRole } from '@kody-internal/shared/request-context.ts'

// ---------- Generic Admin Envelope & 403 Helpers ----------

export type AdminForbiddenEnvelope = {
	forbidden: true
	head?: ResolvedDocumentHead
}

export type AdminAllowedEnvelope<TPayload> = {
	forbidden: false
	payload: TPayload
	head?: ResolvedDocumentHead
}

export type AdminPageEnvelope<TPayload> =
	| AdminForbiddenEnvelope
	| AdminAllowedEnvelope<TPayload>

export const ADMIN_FORBIDDEN_MESSAGE =
	'Admin access is required to view this page.'

export function isAdminForbiddenResult(
	result: unknown,
): result is AdminForbiddenEnvelope {
	return (
		typeof result === 'object' &&
		result !== null &&
		'forbidden' in result &&
		(result as { forbidden?: unknown }).forbidden === true
	)
}

export function toAdminForbiddenError(
	message: string = ADMIN_FORBIDDEN_MESSAGE,
): PermissionDeniedError {
	return new PermissionDeniedError(message, { permission: 'admin:access' })
}

export function isAdminRpcForbiddenError(error: unknown): boolean {
	if (isPermissionDeniedError(error)) return true
	if (
		typeof error === 'object' &&
		error !== null &&
		'status' in error &&
		(error as { status?: unknown }).status === 403
	) {
		return true
	}
	return false
}

/**
 * Resolve a forbidden `PermissionDeniedError` from either a `{ forbidden: true }`
 * response envelope or a thrown 403 / `PermissionDeniedError` query error.
 */
export function resolveAdminAccessError(
	data: unknown,
	error: unknown,
): PermissionDeniedError | null {
	if (isAdminForbiddenResult(data)) {
		return toAdminForbiddenError()
	}
	if (error instanceof PermissionDeniedError) {
		return error
	}
	if (isPermissionDeniedError(error)) {
		return toAdminForbiddenError(error.message || ADMIN_FORBIDDEN_MESSAGE)
	}
	if (isAdminRpcForbiddenError(error)) {
		const message =
			error instanceof Error && error.message
				? error.message
				: ADMIN_FORBIDDEN_MESSAGE
		return toAdminForbiddenError(message)
	}
	return null
}

// ---------- Filter Types & Normalization ----------

export type AdminUsersVerificationFilter = 'all' | 'verified' | 'unverified'
export type AdminUsersStatusFilter = 'all' | 'active' | 'suspended' | 'deleting'

export type LoadAdminUsersInput = {
	query: string
	role: string
	verification: AdminUsersVerificationFilter
	status: AdminUsersStatusFilter
	pageSize: number
	selectedStableUserId: string | null
	detail: boolean
	returnTo: string
}

export function normalizeAdminUsersFilter(input: {
	query?: string | null
	role?: string | null
	verification?: string | null
	status?: string | null
	pageSize?: number | string | null
	selectedStableUserId?: string | null
	detail?: boolean
	returnTo?: string
}): LoadAdminUsersInput {
	const verification: AdminUsersVerificationFilter =
		input.verification === 'verified' || input.verification === 'unverified'
			? input.verification
			: 'all'
	const status: AdminUsersStatusFilter =
		input.status === 'active' ||
		input.status === 'suspended' ||
		input.status === 'deleting'
			? input.status
			: 'all'
	const rawSize =
		typeof input.pageSize === 'number'
			? input.pageSize
			: Number.parseInt(String(input.pageSize ?? '25'), 10)
	const pageSize =
		Number.isFinite(rawSize) && rawSize > 0
			? Math.min(100, Math.floor(rawSize))
			: 25
	const selectedStableUserId =
		typeof input.selectedStableUserId === 'string' &&
		input.selectedStableUserId.trim().length > 0
			? input.selectedStableUserId.trim()
			: null
	const detail = input.detail === true
	const defaultReturnTo =
		detail && selectedStableUserId
			? `/admin/users/${encodeURIComponent(selectedStableUserId)}`
			: '/admin/users'
	return {
		query: (input.query ?? '').trim(),
		role:
			input.role && input.role.trim().length > 0 ? input.role.trim() : 'all',
		verification,
		status,
		pageSize,
		selectedStableUserId,
		detail,
		returnTo: input.returnTo ?? defaultReturnTo,
	}
}

export function buildAdminUsersSearchParams(
	filter: Pick<
		LoadAdminUsersInput,
		'query' | 'role' | 'verification' | 'status' | 'pageSize'
	>,
): Record<string, string | null> {
	return {
		q: filter.query || null,
		role: filter.role !== 'all' ? filter.role : null,
		verification: filter.verification !== 'all' ? filter.verification : null,
		status: filter.status !== 'all' ? filter.status : null,
		pageSize: filter.pageSize !== 25 ? String(filter.pageSize) : null,
	}
}

export type AdminOrgsStatusFilter = 'live' | 'deleted' | 'all'
export type AdminOrgsKindFilter = 'personal' | 'team' | 'all'

export type LoadAdminOrgsInput = {
	query: string
	status: AdminOrgsStatusFilter
	kind: AdminOrgsKindFilter
	page: number
	pageSize: number
	returnTo: string
}

export function normalizeAdminOrgsFilter(input: {
	query?: string | null
	status?: string | null
	kind?: string | null
	page?: number | string | null
	pageSize?: number | string | null
	returnTo?: string
}): LoadAdminOrgsInput {
	const status: AdminOrgsStatusFilter =
		input.status === 'deleted' || input.status === 'all' ? input.status : 'live'
	const kind: AdminOrgsKindFilter =
		input.kind === 'personal' || input.kind === 'team' ? input.kind : 'all'
	const rawPage =
		typeof input.page === 'number'
			? input.page
			: Number.parseInt(String(input.page ?? '1'), 10)
	const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.floor(rawPage) : 1
	const rawSize =
		typeof input.pageSize === 'number'
			? input.pageSize
			: Number.parseInt(String(input.pageSize ?? '25'), 10)
	const pageSize =
		Number.isFinite(rawSize) && rawSize > 0
			? Math.min(100, Math.floor(rawSize))
			: 25
	return {
		query: (input.query ?? '').trim(),
		status,
		kind,
		page,
		pageSize,
		returnTo: input.returnTo ?? '/admin/orgs',
	}
}

export function buildAdminOrgsSearchParams(
	filter: Pick<
		LoadAdminOrgsInput,
		'query' | 'status' | 'kind' | 'page' | 'pageSize'
	>,
): Record<string, string | null> {
	return {
		q: filter.query || null,
		status: filter.status !== 'live' ? filter.status : null,
		kind: filter.kind !== 'all' ? filter.kind : null,
		page: filter.page > 1 ? String(filter.page) : null,
		pageSize: filter.pageSize !== 25 ? String(filter.pageSize) : null,
	}
}

// ---------- Orgs Payload Types (matching server/handlers/admin.ts) ----------

export type AdminOrgListItem = {
	id: string
	slug: string
	displayName: string | null
	kind: 'personal' | 'team'
	manualPlan: AdminPlanName
	stripePlan: AdminPlanName | null
	effectivePlan: AdminPlanName
	seats: number
	creditBalanceMicroUsd: number | null
	suspendedAt: string | null
	deletedAt: string | null
	deletingAt: string | null
	createdAt: string
}

export type AdminOrgsPayload = {
	items: Array<AdminOrgListItem>
	total: number
	page: number
	pageSize: number
}

export type AdminOrgWalletLedgerItem = {
	kind: 'top_up' | 'auto_refill' | 'admin_grant' | 'debit'
	amountMicroUsd: number
	description: string
	createdAt: string
	grantedByUsername: string | null
	note: string | null
}

export type AdminOrgDetailPayload = {
	org: {
		id: string
		slug: string
		displayName: string | null
		kind: 'personal' | 'team'
		createdAt: string
		updatedAt: string
		suspendedAt: string | null
	}
	softDelete: {
		deletedAt: string | null
		deletingAt: string | null
		restoreDeadline: string | null
	} | null
	plan: {
		manualPlan: AdminPlanName
		stripePlan: AdminPlanName | null
		effectivePlan: AdminPlanName
		entitlementLadder: EntitlementLadder
		stripeCustomerLinked: boolean
		adminCreditsEligible: boolean
		stripeCreditsEligible: boolean
		creditsEligible: boolean
	}
	seats: { live: number; billingOnly: number; comped: number | null }
	members: Array<{
		stableUserId: string
		username: string
		role: OrgRole
		joinedAt: string
		membershipDeletedAt: string | null
		userDeletedAt: string | null
		individualBudgetMicroUsd: number | null
		effectiveBudgetMicroUsd: number | null
	}>
	budgets: {
		defaultUserBudgetMicroUsd: number | null
		automationBudgetMicroUsd: number | null
	}
	wallet: {
		plan: AdminPlanName
		eligible: boolean
		adminCreditsEligible: boolean
		unlocked: boolean
		balanceMicroUsd: number
		recent: Array<AdminOrgWalletLedgerItem>
	}
	teamsCount: number
}

export type AdminFileStorageQuotaData = {
	includedBytes: number
	defaultBytes: number
	overrideBytes: number | null
}

// ---------- Extended Section Payload Types ----------

export type AdminBannerTone = 'info' | 'warning' | 'danger' | 'success'

export type AdminBannerItem = {
	id: string
	title: string
	body: string
	tone: AdminBannerTone
	ctaLabel: string | null
	ctaHref: string | null
	enabled: boolean
	archivedAt: string | null
	startsAt: string | null
	endsAt: string | null
	createdAt: string
	updatedAt: string
}

export type AdminBannersLoaderData = {
	ok: true
	banners: Array<AdminBannerItem>
}

export type AdminClientVersionSeriesEntry = {
	client: 'cli' | 'desktop'
	total: number
	points: Array<{ ageDays: number; percentOlder: number | null }>
}

export type AdminClientVersionsLoaderData = {
	ok: true
	activeDays: number
	generatedAt: string
	series: Array<{
		mode: 'installs' | 'users'
		clients: Array<AdminClientVersionSeriesEntry>
	}>
	versions: Array<{
		client: 'cli' | 'desktop'
		version: string
		ageDays: number | null
		installs: number
		users: number
	}>
}

export type AdminSessionInsightsLoaderData = {
	ok: true
	windowDays: number
	optedInOrgs: number
	summary: {
		sessions: number
		endedWithoutErrors: number
		recovered: number
		stuck: number
		nudgedSessions: number
	} | null
	categories: Array<{
		id: string
		name: string
		status: 'active' | 'fixed' | 'retired'
		sessions: number | null
		recoveryRate: number | null
		stuckKind: string | null
	}>
	labelChecks: Array<{
		label: string
		ok: boolean
		detail: string
	}>
}

export type AdminAccountDeletionLoaderData = {
	ok: true
	approvalId: string
	approval: AdminAccountDeletionApprovalState
}

export type AdminIndexOverviewPayload = {
	ok: true
	summary?: {
		totalUsers?: number
		totalOrgs?: number
		activeFlags?: number
		openReports?: number
		openFeedback?: number
	}
}

// ---------- Landed RPC Descriptors (matching handlers/admin.ts) ----------

export const loadAdminIndexRpc = createRpcClient<
	{ returnTo?: string },
	AdminPageEnvelope<AdminIndexOverviewPayload>
>({
	id: 'admin/loadAdminIndex',
	method: 'GET',
})

export const loadAdminUsersRpc = createRpcClient<
	LoadAdminUsersInput,
	AdminPageEnvelope<AdminUsersLoaderData>
>({
	id: 'admin/loadAdminUsers',
	method: 'GET',
})

export const loadAdminOrgsRpc = createRpcClient<
	LoadAdminOrgsInput,
	AdminPageEnvelope<AdminOrgsPayload>
>({
	id: 'admin/loadAdminOrgs',
	method: 'GET',
})

export const loadAdminOrgRpc = createRpcClient<
	{ slug: string; returnTo: string },
	AdminPageEnvelope<AdminOrgDetailPayload>
>({
	id: 'admin/loadAdminOrg',
	method: 'GET',
})

export const loadAdminFeatureFlagsRpc = createRpcClient<
	void,
	AdminPageEnvelope<AdminFeatureFlagsLoaderData>
>({
	id: 'admin/loadAdminFeatureFlags',
	method: 'GET',
})

export const loadAdminRolesRpc = createRpcClient<
	{ returnTo?: string },
	AdminPageEnvelope<AdminRolesLoaderData>
>({
	id: 'admin/loadAdminRoles',
	method: 'GET',
})

export type SetAdminGlobalFeatureFlagInput = {
	flag: string
	enabled: boolean
	rolloutPercent?: number | null
	note?: string | null
	audience?: FeatureFlagAudience | null
}

export const setAdminGlobalFeatureFlagRpc = createRpcClient<
	SetAdminGlobalFeatureFlagInput,
	{ ok: true; featureFlags?: Array<AdminFeatureFlag> }
>({
	id: 'admin/setAdminGlobalFeatureFlag',
	method: 'POST',
})

// ---------- Extended Admin RPC Descriptors ----------

export const loadAdminReservedUsernamesRpc = createRpcClient<
	{ returnTo?: string },
	AdminPageEnvelope<AdminReservedUsernamesLoaderData>
>({
	id: 'admin/loadAdminReservedUsernames',
	method: 'GET',
})

export const reserveAdminUsernamesRpc = createRpcClient<
	{ usernames: Array<string> },
	AdminReservedUsernamesLoaderData
>({
	id: 'admin/reserveAdminUsernames',
	method: 'POST',
})

export const releaseAdminUsernamesRpc = createRpcClient<
	{ usernames: Array<string> },
	AdminReservedUsernamesLoaderData
>({
	id: 'admin/releaseAdminUsernames',
	method: 'POST',
})

export const loadAdminBannersRpc = createRpcClient<
	{ includeArchived?: boolean },
	AdminPageEnvelope<AdminBannersLoaderData>
>({
	id: 'admin/loadAdminBanners',
	method: 'GET',
})

export const createAdminBannerRpc = createRpcClient<
	{
		title: string
		body: string
		tone: AdminBannerTone
		ctaLabel?: string | null
		ctaHref?: string | null
		enabled?: boolean
	},
	{ ok: true; banner: AdminBannerItem }
>({
	id: 'admin/createAdminBanner',
	method: 'POST',
})

export const toggleAdminBannerRpc = createRpcClient<
	{ id: string; enabled: boolean },
	{ ok: true; banner: AdminBannerItem }
>({
	id: 'admin/toggleAdminBanner',
	method: 'POST',
})

export const archiveAdminBannerRpc = createRpcClient<
	{ id: string },
	{ ok: true; banner: AdminBannerItem }
>({
	id: 'admin/archiveAdminBanner',
	method: 'POST',
})

export const loadAdminPlatformIntegrationsRpc = createRpcClient<
	{ slug?: string | null },
	AdminPageEnvelope<AdminPlatformIntegrationsLoaderData>
>({
	id: 'admin/loadAdminPlatformIntegrations',
	method: 'GET',
})

export const saveAdminPlatformIntegrationRpc = createRpcClient<
	{
		slug: string
		provider: string
		label: string | null
		description: string | null
		clientId: string
		clientSecret?: string
		tokenUrl: string
		authorizeUrl: string
		deviceAuthorizationUrl: string | null
		apiBaseUrl: string | null
		flow: AdminPlatformIntegrationApp['flow']
		tokenExchangeStyle: AdminPlatformIntegrationApp['tokenExchangeStyle']
		scopeSeparator: string | null
		extraAuthorizeParams: Record<string, string>
		allowedScopes: Array<string>
		defaultScopes: Array<string>
		requiredHosts: Array<string>
		enabled: boolean
		visibility: 'draft' | 'published'
	},
	{ ok: true; app: AdminPlatformIntegrationApp }
>({
	id: 'admin/saveAdminPlatformIntegration',
	method: 'POST',
})

export const toggleAdminPlatformIntegrationRpc = createRpcClient<
	{
		slug: string
		enabled?: boolean
		visibility?: 'draft' | 'published'
	},
	{ ok: true; app: AdminPlatformIntegrationApp }
>({
	id: 'admin/toggleAdminPlatformIntegration',
	method: 'POST',
})

export const deleteAdminPlatformIntegrationRpc = createRpcClient<
	{ slug: string },
	{ ok: true }
>({
	id: 'admin/deleteAdminPlatformIntegration',
	method: 'POST',
})

export const loadAdminProviderMarksRpc = createRpcClient<
	void,
	AdminPageEnvelope<AdminProviderMarksLoaderData>
>({
	id: 'admin/loadAdminProviderMarks',
	method: 'GET',
})

export const saveAdminProviderMarkRpc = createRpcClient<
	{
		slug: string
		label: string
		aliases: Array<string>
		svgMarkup?: string
	},
	{ ok: true }
>({
	id: 'admin/saveAdminProviderMark',
	method: 'POST',
})

export const deleteAdminProviderMarkRpc = createRpcClient<
	{ slug: string },
	{ ok: true }
>({
	id: 'admin/deleteAdminProviderMark',
	method: 'POST',
})

export const loadAdminStarterTemplatesRpc = createRpcClient<
	{ packageId?: string | null; candidate?: string | null },
	AdminPageEnvelope<AdminStarterTemplatesLoaderData>
>({
	id: 'admin/loadAdminStarterTemplates',
	method: 'GET',
})

export const addAdminStarterTemplateRpc = createRpcClient<
	{ package: string; rank?: number; enabled: boolean },
	{ ok: true }
>({
	id: 'admin/addAdminStarterTemplate',
	method: 'POST',
})

export const updateAdminStarterTemplateRpc = createRpcClient<
	{ packageId: string; rank?: number; enabled?: boolean; note?: string },
	{ ok: true }
>({
	id: 'admin/updateAdminStarterTemplate',
	method: 'POST',
})

export const reorderAdminStarterTemplatesRpc = createRpcClient<
	{ packageIds: Array<string> },
	{ ok: true }
>({
	id: 'admin/reorderAdminStarterTemplates',
	method: 'POST',
})

export const removeAdminStarterTemplateRpc = createRpcClient<
	{ packageId: string },
	{ ok: true }
>({
	id: 'admin/removeAdminStarterTemplate',
	method: 'POST',
})

export const loadAdminCodemodsRpc = createRpcClient<
	void,
	AdminPageEnvelope<AdminCodemodsLoaderData>
>({
	id: 'admin/loadAdminCodemods',
	method: 'GET',
})

export const loadAdminCodemodRunItemsRpc = createRpcClient<
	{ runId: string; afterId?: string | null },
	AdminPageEnvelope<AdminCodemodRunItemsLoaderData>
>({
	id: 'admin/loadAdminCodemodRunItems',
	method: 'GET',
})

export type StepAdminCodemodRunInput = {
	codemodId: string
	mode: 'scan' | 'dry-run' | 'apply' | 'revert'
	runId?: string | null
	scopeUserId?: string | null
	packageIds?: Array<string>
	revertOfRunId?: string | null
}

export type StepAdminCodemodRunResult = {
	ok: true
	runId: string
	done: boolean
	summary: Record<string, number>
	items: Array<{
		itemId: string
		userId: string
		packageId: string
		kodyId: string
		status: string
		changedPaths: Array<string>
		findings: Array<{ path: string | null; message: string }>
		error: string | null
	}>
}

export const stepAdminCodemodRunRpc = createRpcClient<
	StepAdminCodemodRunInput,
	StepAdminCodemodRunResult
>({
	id: 'admin/stepAdminCodemodRun',
	method: 'POST',
})

export const loadAdminCommunityReportsRpc = createRpcClient<
	{ status?: string },
	AdminPageEnvelope<AdminCommunityReportsLoaderData>
>({
	id: 'admin/loadAdminCommunityReports',
	method: 'GET',
})

export const resolveAdminCommunityReportRpc = createRpcClient<
	{
		reportId: string
		status: 'resolved' | 'dismissed'
		resolutionNote: string
	},
	{ ok: true }
>({
	id: 'admin/resolveAdminCommunityReport',
	method: 'POST',
})

export const loadAdminInsightsRpc = createRpcClient<
	void,
	AdminPageEnvelope<AdminInsightsLoaderData>
>({
	id: 'admin/loadAdminInsights',
	method: 'GET',
})

export const loadAdminClientVersionsRpc = createRpcClient<
	void,
	AdminPageEnvelope<AdminClientVersionsLoaderData>
>({
	id: 'admin/loadAdminClientVersions',
	method: 'GET',
})

export const loadAdminSessionInsightsRpc = createRpcClient<
	void,
	AdminPageEnvelope<AdminSessionInsightsLoaderData>
>({
	id: 'admin/loadAdminSessionInsights',
	method: 'GET',
})

export const markAdminSessionPatternFixedRpc = createRpcClient<
	{ categoryId: string },
	{ ok: true }
>({
	id: 'admin/markAdminSessionPatternFixed',
	method: 'POST',
})

export const retireAdminSessionCategoryRpc = createRpcClient<
	{ categoryId: string },
	{ ok: true }
>({
	id: 'admin/retireAdminSessionCategory',
	method: 'POST',
})

export const loadAdminPlatformFeedbackRpc = createRpcClient<
	{
		status?: AdminPlatformFeedbackListItem['status'] | null
		category?: AdminPlatformFeedbackListItem['category'] | null
		selectedId?: string | null
		page?: number
	},
	AdminPageEnvelope<AdminPlatformFeedbackLoaderData>
>({
	id: 'admin/loadAdminPlatformFeedback',
	method: 'GET',
})

export const updateAdminPlatformFeedbackRpc = createRpcClient<
	{
		id: string
		status: AdminPlatformFeedbackListItem['status']
		adminNote?: string
		resolutionNote?: string
		resolutionPrUrls?: Array<string>
	},
	{ ok: true; feedback?: AdminPlatformFeedbackDetail }
>({
	id: 'admin/updateAdminPlatformFeedback',
	method: 'POST',
})

export const loadAdminSystemEmailRpc = createRpcClient<
	{ view?: EmailMessageView; selectedId?: string | null; page?: number },
	AdminPageEnvelope<AdminSystemEmailLoaderData>
>({
	id: 'admin/loadAdminSystemEmail',
	method: 'GET',
})

export const sendAdminTestSystemEmailRpc = createRpcClient<
	{ to: string; template: string; subject: string; body: string },
	{ ok: true; messageId?: string }
>({
	id: 'admin/sendAdminTestSystemEmail',
	method: 'POST',
})

export const archiveAdminSystemEmailRpc = createRpcClient<
	{ messageId: string },
	{ ok: true }
>({
	id: 'admin/archiveAdminSystemEmail',
	method: 'POST',
})

export const loadAdminAccountDeletionRpc = createRpcClient<
	{ approvalId: string },
	AdminPageEnvelope<AdminAccountDeletionLoaderData>
>({
	id: 'admin/loadAdminAccountDeletion',
	method: 'GET',
})

export const approveAdminAccountDeletionRpc = createRpcClient<
	{ approvalId: string; acknowledge: boolean },
	{ ok: true; handle: string }
>({
	id: 'admin/approveAdminAccountDeletion',
	method: 'POST',
})

// ---------- User, Role, Flag Override & Org Quota Mutations ----------

export const createAdminUserRpc = createRpcClient<
	{ email: string; username?: string },
	AdminUsersMutationData
>({
	id: 'admin/createAdminUser',
	method: 'POST',
})

export const suspendAdminUserRpc = createRpcClient<
	{ stableUserId: string },
	AdminUsersMutationData
>({
	id: 'admin/suspendAdminUser',
	method: 'POST',
})

export const unsuspendAdminUserRpc = createRpcClient<
	{ stableUserId: string },
	AdminUsersMutationData
>({
	id: 'admin/unsuspendAdminUser',
	method: 'POST',
})

export const assignAdminUserRoleRpc = createRpcClient<
	{ stableUserId: string; role: RoleName },
	AdminUsersMutationData
>({
	id: 'admin/assignAdminUserRole',
	method: 'POST',
})

export const removeAdminUserRoleRpc = createRpcClient<
	{ stableUserId: string; role: RoleName },
	AdminUsersMutationData
>({
	id: 'admin/removeAdminUserRole',
	method: 'POST',
})

export const verifyAdminUserEmailRpc = createRpcClient<
	{ stableUserId: string },
	AdminUsersMutationData
>({
	id: 'admin/verifyAdminUserEmail',
	method: 'POST',
})

export const mintAdminUserVerificationUrlRpc = createRpcClient<
	{ stableUserId: string },
	AdminUsersMutationData
>({
	id: 'admin/mintAdminUserVerificationUrl',
	method: 'POST',
})

export const resumeAdminUserEmailRpc = createRpcClient<
	{ stableUserId: string },
	AdminUsersMutationData
>({
	id: 'admin/resumeAdminUserEmail',
	method: 'POST',
})

export const verifyAdminUserEmailDestinationRpc = createRpcClient<
	{ stableUserId: string; destinationEmail: string },
	AdminUsersMutationData
>({
	id: 'admin/verifyAdminUserEmailDestination',
	method: 'POST',
})

export const requestAdminAccountDeletionRpc = createRpcClient<
	{ stableUserId: string },
	{ ok: true; approvalId: string; approvalPath: string }
>({
	id: 'admin/requestAdminAccountDeletion',
	method: 'POST',
})

export const readAdminFileStorageQuotaRpc = createRpcClient<
	{ orgId?: string },
	AdminFileStorageQuotaData
>({
	id: 'admin/readAdminFileStorageQuota',
	method: 'GET',
})

export const updateAdminFileStorageQuotaRpc = createRpcClient<
	{ orgId?: string; bytes: number | null; reason: string },
	AdminFileStorageQuotaData
>({
	id: 'admin/updateAdminFileStorageQuota',
	method: 'POST',
})

export const setAdminFeatureFlagOverrideRpc = createRpcClient<
	{ key: string; username?: string; stableUserId?: string; enabled: boolean },
	{ ok: true }
>({
	id: 'admin/setAdminFeatureFlagOverride',
	method: 'POST',
})

export const clearAdminFeatureFlagOverrideRpc = createRpcClient<
	{ key: string; stableUserId?: string; username?: string },
	{ ok: true }
>({
	id: 'admin/clearAdminFeatureFlagOverride',
	method: 'POST',
})

export const setAdminFeatureFlagOrgOverrideRpc = createRpcClient<
	{ key: string; orgSlug: string; enabled: boolean; note?: string },
	{ ok: true }
>({
	id: 'admin/setAdminFeatureFlagOrgOverride',
	method: 'POST',
})

export const clearAdminFeatureFlagOrgOverrideRpc = createRpcClient<
	{ key: string; orgSlug: string },
	{ ok: true }
>({
	id: 'admin/clearAdminFeatureFlagOrgOverride',
	method: 'POST',
})

export const deleteAdminStaleFeatureFlagRpc = createRpcClient<
	{ key: string },
	{ ok: true }
>({
	id: 'admin/deleteAdminStaleFeatureFlag',
	method: 'POST',
})

// ---------- Page Query Builders (freshAuthorization: true) ----------

type BoundRpcCaller = {
	call<TInput = void, TOutput = unknown>(
		id: string,
		method: RpcMethod,
		input: TInput,
		options?: { signal?: AbortSignal },
	): Promise<TOutput>
}

export function createBoundAdminPageQuery<TInput, TData>(
	resource: string,
	descriptor: { id: string; method: RpcMethod },
	caller: BoundRpcCaller,
) {
	return createPageQuery<TInput, TData>(
		resource,
		({ data, signal }) =>
			caller.call<TInput, TData>(descriptor.id, descriptor.method, data, {
				signal,
			}),
		{ freshAuthorization: true },
	)
}

export function makeAdminUsersPageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<
		LoadAdminUsersInput,
		AdminPageEnvelope<AdminUsersLoaderData>
	>(
		'loadAdminUsers',
		({ data, signal }) => loadAdminUsersRpc({ data, signal, directInvoker }),
		{ freshAuthorization: true },
	)
}

export function makeAdminOrgsPageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<
		LoadAdminOrgsInput,
		AdminPageEnvelope<AdminOrgsPayload>
	>(
		'loadAdminOrgs',
		({ data, signal }) => loadAdminOrgsRpc({ data, signal, directInvoker }),
		{ freshAuthorization: true },
	)
}

export function makeAdminFeatureFlagsPageQuery(
	directInvoker?: DirectRpcInvoker,
) {
	return createPageQuery<void, AdminPageEnvelope<AdminFeatureFlagsLoaderData>>(
		'loadAdminFeatureFlags',
		({ data, signal }) =>
			loadAdminFeatureFlagsRpc({ data, signal, directInvoker }),
		{ freshAuthorization: true },
	)
}

export function makeAdminRolesPageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<
		{ returnTo?: string },
		AdminPageEnvelope<AdminRolesLoaderData>
	>(
		'loadAdminRoles',
		({ data, signal }) => loadAdminRolesRpc({ data, signal, directInvoker }),
		{ freshAuthorization: true },
	)
}

// ---------- Query Cache Reconciliation Helpers ----------

/**
 * Optimistically or post-mutation reconcile a global feature flag change across
 * every cached `loadAdminFeatureFlags` page query for the active actor.
 */
export function reconcileGlobalFeatureFlagCache(
	queryClient: QueryClient,
	input: {
		flagKey: string
		enabled: boolean
		rolloutPercent?: number | null
		audience?: FeatureFlagAudience
		note?: string
		updatedAt?: string
	},
): void {
	const updatedAt = input.updatedAt ?? new Date().toISOString()
	queryClient.setQueriesData<AdminPageEnvelope<AdminFeatureFlagsLoaderData>>(
		{
			predicate: (query) =>
				Array.isArray(query.queryKey) &&
				query.queryKey[0] === 'page' &&
				query.queryKey[2] === 'loadAdminFeatureFlags',
		},
		(current) => {
			if (!current || current.forbidden) return current
			return {
				...current,
				payload: {
					...current.payload,
					featureFlags: current.payload.featureFlags.map((flag) => {
						if (flag.key !== input.flagKey) return flag
						return {
							...flag,
							global: {
								enabled: input.enabled,
								rolloutPercent:
									input.rolloutPercent !== undefined
										? input.rolloutPercent
										: (flag.global?.rolloutPercent ?? null),
								audience:
									input.audience ??
									flag.global?.audience ??
									flag.defaultAudience ??
									'everyone',
								note:
									input.note !== undefined
										? input.note
										: (flag.global?.note ?? ''),
								updatedByStableUserId:
									flag.global?.updatedByStableUserId ?? null,
								updatedAt,
							},
						}
					}),
				},
			}
		},
	)
}

/**
 * Reconcile an updated user record into all cached `loadAdminUsers` queries
 * (both list rows and `selectedUser`).
 */
export function reconcileAdminUserInCache(
	queryClient: QueryClient,
	updatedUser: AdminUserListItem,
): void {
	queryClient.setQueriesData<AdminPageEnvelope<AdminUsersLoaderData>>(
		{
			predicate: (query) =>
				Array.isArray(query.queryKey) &&
				query.queryKey[0] === 'page' &&
				query.queryKey[2] === 'loadAdminUsers',
		},
		(current) => {
			if (!current || current.forbidden) return current
			return {
				...current,
				payload: {
					...current.payload,
					users: current.payload.users.map((user) =>
						user.stableUserId === updatedUser.stableUserId ? updatedUser : user,
					),
					selectedUser:
						current.payload.selectedUser?.stableUserId ===
						updatedUser.stableUserId
							? updatedUser
							: current.payload.selectedUser,
				},
			}
		},
	)
}

/**
 * Reconcile a role assignment or revocation directly into cached `loadAdminUsers`
 * queries when a mutation completes without returning a full `updatedUser`.
 */
export function reconcileAdminUserRoleInCache(
	queryClient: QueryClient,
	input: {
		stableUserId: string
		role: RoleName
		action: 'assign' | 'revoke'
	},
): void {
	const applyRole = (user: AdminUserListItem): AdminUserListItem => {
		if (user.stableUserId !== input.stableUserId) return user
		const nextRoles =
			input.action === 'assign'
				? Array.from(new Set([...user.roles, input.role]))
				: user.roles.filter((role) => role !== input.role)
		return { ...user, roles: nextRoles }
	}
	queryClient.setQueriesData<AdminPageEnvelope<AdminUsersLoaderData>>(
		{
			predicate: (query) =>
				Array.isArray(query.queryKey) &&
				query.queryKey[0] === 'page' &&
				query.queryKey[2] === 'loadAdminUsers',
		},
		(current) => {
			if (!current || current.forbidden) return current
			return {
				...current,
				payload: {
					...current.payload,
					users: current.payload.users.map(applyRole),
					selectedUser: current.payload.selectedUser
						? applyRole(current.payload.selectedUser)
						: null,
				},
			}
		},
	)
}

/**
 * Reconcile a community report resolution/dismissal into cached `loadAdminCommunityReports` queries.
 */
export function reconcileAdminCommunityReportInCache(
	queryClient: QueryClient,
	input: {
		reportId: string
		status: 'resolved' | 'dismissed'
		resolutionNote: string
		resolvedAt?: string
	},
): void {
	const resolvedAt = input.resolvedAt ?? new Date().toISOString()
	queryClient.setQueriesData<
		AdminPageEnvelope<AdminCommunityReportsLoaderData>
	>(
		{
			predicate: (query) =>
				Array.isArray(query.queryKey) &&
				query.queryKey[0] === 'page' &&
				query.queryKey[2] === 'loadAdminCommunityReports',
		},
		(current) => {
			if (!current || current.forbidden) return current
			return {
				...current,
				payload: {
					...current.payload,
					reports: current.payload.reports.map((report) =>
						report.id === input.reportId
							? {
									...report,
									status: input.status,
									resolutionNote: input.resolutionNote,
									resolvedAt,
								}
							: report,
					),
				},
			}
		},
	)
}
