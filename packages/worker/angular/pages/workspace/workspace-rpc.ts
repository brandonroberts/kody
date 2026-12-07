/**
 * Client-safe RPC descriptors, response shapes, and `@tanstack/angular-query`
 * page query factories for the Org Workspace Core pages.
 *
 * Strictly ZERO runtime imports from `#app/*`, `#worker/*`, or `#angular/server/handlers/*`
 * so server-only code never leaks into browser bundles.
 */

import {
	createPageQuery,
	createRpcClient,
	type PageQueryPolicy,
} from '#angular/core/index.ts'

export type OrgSummary = {
	id: string
	slug: string
	displayName?: string | null
	name?: string | null
	personal?: boolean
	role?: string | null
}

export type OverviewAppItem = {
	id?: string
	slug?: string
	name: string
	kodyId?: string
	description?: string | null
	href?: string
	launchUrl?: string
	iconUrl?: string | null
}

export type OrgOverviewData = {
	slug: string
	runHistory: {
		totalRuns?: number
		failedRuns?: number
		successRate?: number
		points?: ReadonlyArray<Record<string, unknown>>
	} | null
	apps: ReadonlyArray<OverviewAppItem>
	canReadBilling: boolean
}

export type WorkspaceRepoItem = {
	id: string
	name: string
	slug?: string
	kodyId?: string
	ownerUsername?: string
	description?: string | null
	visibility?: 'public' | 'private' | string
	locked?: boolean
	updatedAt?: string | null
	openMergeRequests?: number
	triggerCount?: number
}

export type OverviewUpcomingJobItem = {
	id: string
	name?: string
	title?: string
	schedule?: string | null
	nextRunAt?: string | null
	status?: string | null
}

export type OverviewRecentRunItem = {
	id: string
	status?: string
	surface?: string | null
	packageName?: string | null
	summary?: string | null
	createdAt?: string | null
	durationMs?: number | null
	errorMessage?: string | null
}

export type OrgRepositoriesResponse = {
	packages: ReadonlyArray<WorkspaceRepoItem>
	total?: number
	slug?: string
}

export type OrgAppsResponse = {
	apps: ReadonlyArray<OverviewAppItem>
	slug?: string
}

export type OrgSkillItem = {
	id?: string
	name: string
	title?: string
	description?: string | null
	source?: string | null
	version?: string | null
	updatedAt?: string | null
	history?: ReadonlyArray<{
		version: string
		updatedAt?: string | null
		summary?: string | null
	}>
}

export type SkillsPageResponse = {
	skills: ReadonlyArray<OrgSkillItem>
	head?: { title: string; description?: string }
}

export type PackageFilesResponse = {
	kind?: string
	packageName?: string
	kodyId?: string
	ownerUsername?: string
	description?: string | null
	visibility?: 'public' | 'private' | string
	locked?: boolean
	readmeMarkdown?: string | null
	files?: ReadonlyArray<{
		path: string
		name?: string
		kind?: 'file' | 'dir' | string
		size?: number
	}>
	selectedFile?: {
		path: string
		content?: string | null
		language?: string | null
	} | null
	packageId?: string
}

export type BillingPageResponse = {
	payload: import('#universal/loader-data.ts').AccountBillingLoaderData
	head?: { title: string; description?: string }
}

export type BillingCheckoutPageResponse = {
	payload: import('#universal/loader-data.ts').OrgBillingCheckoutLoaderData
	head?: { title: string; description?: string }
}

export type BillingSuccessPageResponse = {
	payload: import('#universal/loader-data.ts').AccountBillingSuccessLoaderData
	head?: { title: string; description?: string }
}

export type BillingMovePlanPageResponse = {
	payload: import('#universal/loader-data.ts').AccountBillingMovePlanLoaderData
	head?: { title: string; description?: string }
}

export type UsageLimitsResponse = {
	entitlementConsumption: ReadonlyArray<
		import('#universal/loader-data.ts').AccountUsageEntitlementConsumption
	>
	warnings: ReadonlyArray<
		import('#universal/loader-data.ts').AccountUsageEntitlementConsumption
	>
}

export type UsagePageResponse = {
	payload: import('#universal/loader-data.ts').AccountUsageLoaderData
	head?: { title: string; description?: string }
}

export type OrgMembersResponse = {
	org?: {
		id: string
		slug: string
		displayName?: string | null
		personal?: boolean
	}
	members?: ReadonlyArray<{
		id?: string
		userId?: string
		username?: string | null
		displayName?: string | null
		email?: string | null
		role: string
		joinedAt?: string | null
	}>
	canManageMembers?: boolean
}

export type OrgTeamsResponse = {
	org?: { id: string; slug: string; displayName?: string | null }
	teams?: ReadonlyArray<{
		id: string
		name: string
		slug?: string
		description?: string | null
		memberCount?: number
	}>
	canManageTeams?: boolean
}

export type OrgGrantsResponse = {
	org?: { id: string; slug: string; displayName?: string | null }
	grants?: ReadonlyArray<{
		id: string
		subjectName?: string | null
		subjectType?: string | null
		permission?: string
		permissions?: ReadonlyArray<string>
		scope?: string | null
		createdAt?: string | null
	}>
	canManageGrants?: boolean
}

export type OrgSettingsResponse = {
	org?: {
		id: string
		slug: string
		displayName?: string | null
		description?: string | null
		profileVisibility?: 'public' | 'private' | string
		personal?: boolean
	}
	canEdit?: boolean
	canManageDomains?: boolean
}

export type ProfilesPageResponse = {
	payload: {
		profiles?: ReadonlyArray<{
			id: string
			name: string
			parentProfileId?: string | null
			expiresAt?: string | null
			revokedAt?: string | null
			grantCount?: number
			tokenCount?: number
		}>
		canCreate?: boolean
	}
	head?: { title: string; description?: string }
}

export type MemoriesPageResponse = {
	payload: {
		memories?: ReadonlyArray<{
			id: string
			title?: string | null
			subject?: string | null
			category?: string | null
			content?: string | null
			updatedAt?: string | null
			deletedAt?: string | null
		}>
		selectedMemory?: {
			id: string
			title?: string | null
			subject?: string | null
			category?: string | null
			content?: string | null
			updatedAt?: string | null
			deletedAt?: string | null
		} | null
		totalCount?: number
	}
	head?: { title: string; description?: string }
}

const OVERVIEW_POLICY: PageQueryPolicy = { staleTime: 10_000 }
const STANDARD_POLICY: PageQueryPolicy = { staleTime: 30_000 }

// RPC client callables
export const rpcLoadOrgOverview = createRpcClient<
	{ slug: string },
	OrgOverviewData
>({
	id: 'org/loadOrgOverview',
	method: 'GET',
})
export const rpcLoadOrgOverviewRepositories = createRpcClient<
	{ slug: string },
	ReadonlyArray<WorkspaceRepoItem>
>({
	id: 'org/loadOrgOverviewRepositories',
	method: 'GET',
})
export const rpcLoadOrgOverviewUpcomingJobs = createRpcClient<
	{ slug: string },
	| ReadonlyArray<OverviewUpcomingJobItem>
	| { jobs?: ReadonlyArray<OverviewUpcomingJobItem> }
>({
	id: 'org/loadOrgOverviewUpcomingJobs',
	method: 'GET',
})
export const rpcLoadOrgOverviewRecentRuns = createRpcClient<
	{ slug: string },
	| ReadonlyArray<OverviewRecentRunItem>
	| { runs?: ReadonlyArray<OverviewRecentRunItem> }
>({
	id: 'org/loadOrgOverviewRecentRuns',
	method: 'GET',
})
export const rpcLoadOrgOverviewRunLocations = createRpcClient<
	{ slug: string },
	Record<string, unknown> | null
>({
	id: 'org/loadOrgOverviewRunLocations',
	method: 'GET',
})
export const rpcLoadOrgOverviewBilling = createRpcClient<
	{ slug: string },
	{ billing: Record<string, unknown> | null }
>({
	id: 'org/loadOrgOverviewBilling',
	method: 'GET',
})
export const rpcLoadOrgOverviewSkills = createRpcClient<
	{ slug: string },
	{ skillMetrics: Record<string, unknown> | null }
>({
	id: 'org/loadOrgOverviewSkills',
	method: 'GET',
})

export const rpcLoadOrgRepositories = createRpcClient<
	{
		slug: string
		query?: string
		limit?: number
		includeSignifierCounts?: boolean
	},
	OrgRepositoriesResponse
>({
	id: 'repos/loadOrgRepositories',
	method: 'GET',
})
export const rpcCreateRepository = createRpcClient<
	{
		ownerSlug: string
		name: string
		description?: string
		visibility: 'private' | 'public'
	},
	{ ok?: boolean; slug?: string; href?: string; error?: string }
>({
	id: 'repos/createRepository',
	method: 'POST',
})

export const rpcLoadOrgApps = createRpcClient<
	{ slug: string },
	OrgAppsResponse
>({
	id: 'org/loadOrgApps',
	method: 'GET',
})

export const rpcLoadSkillsPage = createRpcClient<
	{ orgSlug: string },
	SkillsPageResponse
>({
	id: 'packages/loadSkillsPage',
	method: 'GET',
})

export const rpcLoadPackageFiles = createRpcClient<
	{ username: string; kodyId: string; filePath?: string; ref?: string },
	PackageFilesResponse
>({
	id: 'packages/loadPackageFiles',
	method: 'GET',
})
export const rpcLockPackage = createRpcClient<{ packageId: string }, unknown>({
	id: 'packages/lockPackage',
	method: 'POST',
})
export const rpcUnlockPackage = createRpcClient<{ packageId: string }, unknown>(
	{
		id: 'packages/unlockPackage',
		method: 'POST',
	},
)
export const rpcSetPackageVisibility = createRpcClient<
	{ packageId: string; visibility: 'private' | 'public' },
	unknown
>({
	id: 'packages/setPackageVisibility',
	method: 'POST',
})
export const rpcDeletePackage = createRpcClient<{ packageId: string }, unknown>(
	{
		id: 'packages/deletePackage',
		method: 'POST',
	},
)

export const rpcLoadBillingPage = createRpcClient<
	{
		orgSlug: string
		billing?: string | null
		error?: string | null
		code?: string | null
	},
	BillingPageResponse
>({
	id: 'billing/loadBillingPage',
	method: 'GET',
})
export type BillingReferralsResponse = {
	shareUrl: string
	sharePath: string
	rewardedCount: number
	pendingCount: number
	creditExpiresAt: string | null
	creditActive: boolean
} | null
export const rpcLoadBillingReferrals = createRpcClient<
	{ orgSlug: string },
	BillingReferralsResponse
>({
	id: 'billing/loadBillingReferrals',
	method: 'GET',
})
export const rpcStartCheckout = createRpcClient<
	{
		orgSlug: string
		plan: 'pro'
		interval: 'month' | 'year'
		promoCode?: string
	},
	{ url?: string }
>({
	id: 'billing/startCheckout',
	method: 'POST',
})
export const rpcOpenBillingPortal = createRpcClient<
	{ orgSlug: string },
	{ url?: string }
>({
	id: 'billing/openBillingPortal',
	method: 'POST',
})
export const rpcLoadUsagePage = createRpcClient<
	{
		orgSlug?: string
		credits?: string | null
		error?: string | null
		topup?: string | null
		sessionId?: string | null
	},
	UsagePageResponse
>({
	id: 'billing/loadUsagePage',
	method: 'GET',
})
export const rpcLoadBillingCheckout = createRpcClient<
	{
		orgSlug: string
		plan?: string | null
		interval?: string | null
		promoCode?: string | null
	},
	BillingCheckoutPageResponse
>({
	id: 'billing/loadBillingCheckout',
	method: 'GET',
})
export const rpcCompleteBillingCheckout = createRpcClient<
	{ orgSlug: string; sessionId?: string | null },
	BillingSuccessPageResponse
>({
	id: 'billing/completeBillingCheckout',
	method: 'GET',
})
export const rpcLoadBillingMovePlan = createRpcClient<
	{
		orgSlug: string
		to?: string | null
		interval?: string | null
		billing?: string | null
		transferId?: string | null
	},
	BillingMovePlanPageResponse
>({
	id: 'billing/loadBillingMovePlan',
	method: 'GET',
})
export const rpcLoadUsageLimits = createRpcClient<
	{ orgSlug: string },
	UsageLimitsResponse
>({
	id: 'billing/loadUsageLimits',
	method: 'GET',
})
export const rpcStartCreditTopUp = createRpcClient<
	{ orgSlug: string; amountCents: number },
	{ url?: string }
>({
	id: 'billing/startCreditTopUp',
	method: 'POST',
})
export const rpcSaveCreditSettings = createRpcClient<
	{
		orgSlug: string
		autoRefill: {
			enabled: boolean
			thresholdCents: number | null
			amountCents: number | null
			monthlyCapCents: number | null
		}
		notify: {
			autoRefilled: boolean
			monthlyCap: boolean
			lowBalance: boolean
		}
	},
	unknown
>({
	id: 'billing/saveCreditSettings',
	method: 'POST',
})

export const rpcLoadOrgMembers = createRpcClient<
	{ slug: string },
	OrgMembersResponse
>({
	id: 'org/loadOrgMembers',
	method: 'GET',
})
export const rpcLoadOrgPendingMemberInvites = createRpcClient<
	{ slug: string },
	ReadonlyArray<Record<string, unknown>>
>({
	id: 'org/loadOrgPendingMemberInvites',
	method: 'GET',
})
export const rpcLoadOrgMemberInviteLinks = createRpcClient<
	{ slug: string },
	ReadonlyArray<Record<string, unknown>>
>({
	id: 'org/loadOrgMemberInviteLinks',
	method: 'GET',
})
export const rpcLoadOrgTeams = createRpcClient<
	{ slug: string },
	OrgTeamsResponse
>({
	id: 'org/loadOrgTeams',
	method: 'GET',
})
export const rpcLoadOrgGrants = createRpcClient<
	{ slug: string },
	OrgGrantsResponse
>({
	id: 'org/loadOrgGrants',
	method: 'GET',
})
export const rpcLoadOrgSettings = createRpcClient<
	{ slug: string },
	OrgSettingsResponse
>({
	id: 'org/loadOrgSettings',
	method: 'GET',
})
export const rpcLoadOrgSettingsCustomDomains = createRpcClient<
	{ slug: string },
	Record<string, unknown>
>({
	id: 'org/loadOrgSettingsCustomDomains',
	method: 'GET',
})

export const rpcLoadProfilesPage = createRpcClient<
	{ orgSlug: string; members?: 'all' },
	ProfilesPageResponse
>({
	id: 'profiles/loadProfilesPage',
	method: 'GET',
})
export const rpcLoadProfileTokens = createRpcClient<
	{ orgSlug: string },
	ReadonlyArray<Record<string, unknown>> | Record<string, unknown>
>({
	id: 'profiles/loadProfileTokens',
	method: 'GET',
})
export const rpcCreateProfile = createRpcClient<
	{
		orgSlug: string
		name: string
		parentProfileId: string | null
		expiresAt: string | null
		grants: Array<{
			resourceType: string
			resourceId: string
			permissions: Array<string>
		}>
	},
	unknown
>({
	id: 'profiles/createProfile',
	method: 'POST',
})
export const rpcRevokeProfile = createRpcClient<
	{ orgSlug: string; profileId: string },
	unknown
>({
	id: 'profiles/revokeProfile',
	method: 'POST',
})
export const rpcCreateProfileToken = createRpcClient<
	{
		orgSlug: string
		profileId: string
		name: string
		expiresAt: string | null
	},
	{ token?: string }
>({
	id: 'profiles/createProfileToken',
	method: 'POST',
})
export const rpcRevokeProfileToken = createRpcClient<
	{ orgSlug: string; tokenId: string },
	unknown
>({
	id: 'profiles/revokeProfileToken',
	method: 'POST',
})

export const rpcLoadMemoriesPage = createRpcClient<
	{
		orgSlug: string
		memoryId?: string
		selected?: string
		query?: string
		includeDeleted?: boolean
	},
	MemoriesPageResponse
>({
	id: 'account/loadMemoriesPage',
	method: 'GET',
})

export const rpcLoadWorkflowsPage = createRpcClient<
	{ orgSlug: string; status?: string },
	{ payload?: { runs?: ReadonlyArray<Record<string, unknown>> } }
>({
	id: 'workflows/loadWorkflowsPage',
	method: 'GET',
})

export const rpcLoadOrganizations = createRpcClient<
	void,
	{ organizations?: ReadonlyArray<OrgSummary> }
>({
	id: 'org/loadOrganizations',
	method: 'GET',
})

// Page query factories
export const orgOverviewQuery = createPageQuery(
	'loadOrgOverview',
	rpcLoadOrgOverview,
	OVERVIEW_POLICY,
)
export const orgOverviewReposQuery = createPageQuery(
	'loadOrgOverviewRepositories',
	rpcLoadOrgOverviewRepositories,
	OVERVIEW_POLICY,
)
export const orgOverviewUpcomingJobsQuery = createPageQuery(
	'loadOrgOverviewUpcomingJobs',
	rpcLoadOrgOverviewUpcomingJobs,
	OVERVIEW_POLICY,
)
export const orgOverviewRecentRunsQuery = createPageQuery(
	'loadOrgOverviewRecentRuns',
	rpcLoadOrgOverviewRecentRuns,
	OVERVIEW_POLICY,
)
export const orgOverviewRunLocationsQuery = createPageQuery(
	'loadOrgOverviewRunLocations',
	rpcLoadOrgOverviewRunLocations,
	OVERVIEW_POLICY,
)
export const orgOverviewBillingQuery = createPageQuery(
	'loadOrgOverviewBilling',
	rpcLoadOrgOverviewBilling,
	OVERVIEW_POLICY,
)
export const orgOverviewSkillsQuery = createPageQuery(
	'loadOrgOverviewSkills',
	rpcLoadOrgOverviewSkills,
	OVERVIEW_POLICY,
)
export const orgRepositoriesQuery = createPageQuery(
	'loadOrgRepositories',
	rpcLoadOrgRepositories,
	STANDARD_POLICY,
)
export const orgAppsQuery = createPageQuery(
	'loadOrgApps',
	rpcLoadOrgApps,
	STANDARD_POLICY,
)
export const orgSkillsQuery = createPageQuery(
	'loadSkillsPage',
	rpcLoadSkillsPage,
	STANDARD_POLICY,
)
export const packageFilesQuery = createPageQuery(
	'loadPackageFiles',
	rpcLoadPackageFiles,
	STANDARD_POLICY,
)
export const orgBillingQuery = createPageQuery(
	'loadBillingPage',
	rpcLoadBillingPage,
	{ staleTime: 10_000, freshAuthorization: true },
)
export const orgBillingCheckoutQuery = createPageQuery(
	'loadBillingCheckout',
	rpcLoadBillingCheckout,
	{ staleTime: 0, freshAuthorization: true },
)
export const orgBillingSuccessQuery = createPageQuery(
	'completeBillingCheckout',
	rpcCompleteBillingCheckout,
	{ staleTime: 30_000, freshAuthorization: true },
)
export const orgBillingMovePlanQuery = createPageQuery(
	'loadBillingMovePlan',
	rpcLoadBillingMovePlan,
	{ staleTime: 10_000, freshAuthorization: true },
)
export const orgBillingReferralsQuery = createPageQuery(
	'loadBillingReferrals',
	rpcLoadBillingReferrals,
	STANDARD_POLICY,
)
export const orgUsageQuery = createPageQuery(
	'loadUsagePage',
	rpcLoadUsagePage,
	{ staleTime: 10_000, freshAuthorization: true },
)
export const orgUsageLimitsQuery = createPageQuery(
	'loadUsageLimits',
	rpcLoadUsageLimits,
	{ staleTime: 10_000, freshAuthorization: true },
)
export const orgMembersQuery = createPageQuery(
	'loadOrgMembers',
	rpcLoadOrgMembers,
	{ staleTime: 15_000, freshAuthorization: true },
)
export const orgPendingInvitesQuery = createPageQuery(
	'loadOrgPendingMemberInvites',
	rpcLoadOrgPendingMemberInvites,
	STANDARD_POLICY,
)
export const orgInviteLinksQuery = createPageQuery(
	'loadOrgMemberInviteLinks',
	rpcLoadOrgMemberInviteLinks,
	STANDARD_POLICY,
)
export const orgTeamsQuery = createPageQuery('loadOrgTeams', rpcLoadOrgTeams, {
	staleTime: 15_000,
	freshAuthorization: true,
})
export const orgGrantsQuery = createPageQuery(
	'loadOrgGrants',
	rpcLoadOrgGrants,
	{ staleTime: 15_000, freshAuthorization: true },
)
export const orgSettingsQuery = createPageQuery(
	'loadOrgSettings',
	rpcLoadOrgSettings,
	{ staleTime: 15_000, freshAuthorization: true },
)
export const orgCustomDomainsQuery = createPageQuery(
	'loadOrgSettingsCustomDomains',
	rpcLoadOrgSettingsCustomDomains,
	STANDARD_POLICY,
)
export const orgProfilesQuery = createPageQuery(
	'loadProfilesPage',
	rpcLoadProfilesPage,
	{ staleTime: 15_000, freshAuthorization: true },
)
export const orgProfileTokensQuery = createPageQuery(
	'loadProfileTokens',
	rpcLoadProfileTokens,
	STANDARD_POLICY,
)
export const orgMemoriesQuery = createPageQuery(
	'loadMemoriesPage',
	rpcLoadMemoriesPage,
	STANDARD_POLICY,
)
export const orgWaitingWorkflowsQuery = createPageQuery(
	'loadWaitingWorkflows',
	rpcLoadWorkflowsPage,
	OVERVIEW_POLICY,
)
export const orgListQuery = createPageQuery(
	'loadOrganizations',
	rpcLoadOrganizations,
	STANDARD_POLICY,
)
