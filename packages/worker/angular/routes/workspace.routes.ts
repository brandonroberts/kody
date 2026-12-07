import {
	UrlSegment,
	type Routes,
	type UrlMatchResult,
	type UrlMatcher,
} from '@angular/router'
import {
	createKodyPageResolver,
	kodyRouteAccessGuard,
} from '#angular/core/index.ts'
import {
	orgAppsQuery,
	orgBillingCheckoutQuery,
	orgBillingMovePlanQuery,
	orgBillingQuery,
	orgBillingSuccessQuery,
	orgGrantsQuery,
	orgMembersQuery,
	orgMemoriesQuery,
	orgOverviewQuery,
	orgProfilesQuery,
	orgRepositoriesQuery,
	orgSettingsQuery,
	orgSkillsQuery,
	orgTeamsQuery,
	orgUsageQuery,
	packageFilesQuery,
} from '../pages/workspace/workspace-rpc.ts'

const ORG_SLUG_RE = /^[a-zA-Z0-9_-]+$/
const PACKAGE_DETAIL_TABS = new Set([
	'settings',
	'credentials',
	'collaborators',
	'triggers',
	'files',
	'merge-requests',
	'approve-publish',
	'forks',
])

/**
 * Matches `/@<orgSlug>/-/...` and extracts `orgSlug` without the leading `@`.
 * Does NOT match public `/@<username>` profile URLs.
 */
export const orgWorkspacePrefixMatcher: UrlMatcher = (
	segments: Array<UrlSegment>,
): UrlMatchResult | null => {
	if (segments.length < 2) return null
	const first = segments[0]?.path ?? ''
	const second = segments[1]?.path ?? ''
	if (!first.startsWith('@') || second !== '-') return null
	const slug = first.slice(1)
	if (!ORG_SLUG_RE.test(slug)) return null
	return {
		consumed: [segments[0]!, segments[1]!],
		posParams: {
			orgSlug: new UrlSegment(slug, {}),
		},
	}
}

/**
 * Matches package detail sub-routes:
 * `/@<orgSlug>/<packageName>/{settings,credentials,collaborators,triggers,files,merge-requests}`
 * (including nested file paths under `/files/...`).
 */
export const orgPackageDetailMatcher: UrlMatcher = (
	segments: Array<UrlSegment>,
): UrlMatchResult | null => {
	if (segments.length < 3) return null
	const first = segments[0]?.path ?? ''
	const packageName = segments[1]?.path ?? ''
	const tab = segments[2]?.path ?? ''
	if (!first.startsWith('@') || packageName === '-') return null
	const slug = first.slice(1)
	if (!ORG_SLUG_RE.test(slug) || !PACKAGE_DETAIL_TABS.has(tab)) return null
	const filePath = segments
		.slice(3)
		.map((s) => s.path)
		.join('/')
	return {
		consumed: segments,
		posParams: {
			orgSlug: new UrlSegment(slug, {}),
			packageName: new UrlSegment(packageName, {}),
			tab: new UrlSegment(tab, {}),
			filePath: new UrlSegment(filePath, {}),
		},
	}
}

/**
 * Lazy-loaded Org Workspace Core routes (`/@:orgSlug/-/*` + package detail tabs).
 * Every route uses `loadComponent` so workspace code stays out of the shared
 * entry chunk and origin Worker startup graph.
 */
export const workspaceRoutes: Routes = [
	{
		matcher: orgWorkspacePrefixMatcher,
		canActivate: [kodyRouteAccessGuard],
		data: {
			sessionVerification: 'page-data',
			orgScope: {},
		},
		loadComponent: () =>
			import('../pages/workspace/workspace-layout.component.ts').then(
				(m) => m.WorkspaceLayoutRouteComponent,
			),
		children: [
			{
				path: '',
				pathMatch: 'full',
				redirectTo: 'overview',
			},
			{
				path: 'overview',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-overview',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgOverviewQuery(actorKey, {
								slug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-overview-page.component.ts').then(
						(m) => m.WorkspaceOverviewPageComponent,
					),
			},
			{
				path: 'repositories',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-repositories',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'repositories' },
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgRepositoriesQuery(actorKey, {
								slug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
								query: '',
								includeSignifierCounts: true,
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-repositories-page.component.ts').then(
						(m) => m.WorkspaceRepositoriesPageComponent,
					),
			},
			{
				path: 'repositories/new',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-repositories-new',
					createMode: true,
					sessionVerification: 'required',
					orgScope: { section: 'repositories' },
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-repositories-page.component.ts').then(
						(m) => m.WorkspaceRepositoriesPageComponent,
					),
			},
			{
				path: 'apps',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-apps',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					presentationSearchKeys: ['view'],
					orgScope: { section: 'apps' },
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgAppsQuery(actorKey, {
								slug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-apps-page.component.ts').then(
						(m) => m.WorkspaceAppsPageComponent,
					),
			},
			{
				path: 'skills',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-skills',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					presentationSearchKeys: ['q', 'sort', 'pageSize', 'view', 'page'],
					orgScope: { section: 'skills' },
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgSkillsQuery(actorKey, {
								orgSlug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-skills-page.component.ts').then(
						(m) => m.WorkspaceSkillsPageComponent,
					),
			},
			{
				path: 'packages',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-packages',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgRepositoriesQuery(actorKey, {
								slug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
								query: '',
								includeSignifierCounts: true,
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-packages-page.component.ts').then(
						(m) => m.WorkspacePackagesPageComponent,
					),
			},
			{
				path: 'usage',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-usage',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgUsageQuery(actorKey, {
								orgSlug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
								credits: route.queryParams['credits']
									? String(route.queryParams['credits'])
									: null,
								error: route.queryParams['error']
									? String(route.queryParams['error'])
									: null,
								topup: route.queryParams['topup']
									? String(route.queryParams['topup'])
									: null,
								sessionId: route.queryParams['session_id']
									? String(route.queryParams['session_id'])
									: null,
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-usage-page.component.ts').then(
						(m) => m.WorkspaceUsagePageComponent,
					),
			},
			{
				path: 'billing',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-billing',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgBillingQuery(actorKey, {
								orgSlug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
								billing: route.queryParams['billing']
									? String(route.queryParams['billing'])
									: null,
								error: route.queryParams['error']
									? String(route.queryParams['error'])
									: null,
								code: route.queryParams['code']
									? String(route.queryParams['code'])
									: null,
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-billing-page.component.ts').then(
						(m) => m.WorkspaceBillingPageComponent,
					),
			},
			{
				path: 'billing/checkout',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-billing-checkout',
					billingCheckout: true,
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgBillingCheckoutQuery(actorKey, {
								orgSlug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
								plan: route.queryParams['plan']
									? String(route.queryParams['plan'])
									: null,
								interval: route.queryParams['interval']
									? String(route.queryParams['interval'])
									: null,
								promoCode: route.queryParams['promoCode']
									? String(route.queryParams['promoCode'])
									: route.queryParams['code']
										? String(route.queryParams['code'])
										: null,
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-billing-page.component.ts').then(
						(m) => m.WorkspaceBillingPageComponent,
					),
			},
			{
				path: 'billing/success',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-billing-success',
					billingSuccess: true,
					hasPageResolver: true,
					preload: false,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgBillingSuccessQuery(actorKey, {
								orgSlug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
								sessionId: route.queryParams['session_id']
									? String(route.queryParams['session_id'])
									: null,
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-billing-page.component.ts').then(
						(m) => m.WorkspaceBillingPageComponent,
					),
			},
			{
				path: 'billing/move-plan',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-billing-move-plan',
					movePlan: true,
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgBillingMovePlanQuery(actorKey, {
								orgSlug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
								to: route.queryParams['to']
									? String(route.queryParams['to'])
									: null,
								interval: route.queryParams['interval']
									? String(route.queryParams['interval'])
									: null,
								billing: route.queryParams['billing']
									? String(route.queryParams['billing'])
									: null,
								transferId: route.queryParams['transferId']
									? String(route.queryParams['transferId'])
									: null,
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-billing-page.component.ts').then(
						(m) => m.WorkspaceBillingPageComponent,
					),
			},
			{
				path: 'credits',
				redirectTo: 'usage',
				pathMatch: 'full',
			},
			{
				path: 'agents',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-agents',
					agentView: 'list',
					sessionVerification: 'page-data',
					orgScope: { section: 'agents' },
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-agents-follows-pages.component.ts').then(
						(m) => m.WorkspaceAgentsPageComponent,
					),
			},
			{
				path: 'agents/new',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-agents-new',
					agentView: 'new',
					sessionVerification: 'page-data',
					orgScope: { section: 'agents' },
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-agents-follows-pages.component.ts').then(
						(m) => m.WorkspaceAgentsPageComponent,
					),
			},
			{
				path: 'agents/new/:agent',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-agents-new-agent',
					agentView: 'new-agent',
					sessionVerification: 'page-data',
					orgScope: { section: 'agents' },
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-agents-follows-pages.component.ts').then(
						(m) => m.WorkspaceAgentsPageComponent,
					),
			},
			{
				path: 'follows',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-follows',
					sessionVerification: 'page-data',
					orgScope: { section: 'follows' },
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-agents-follows-pages.component.ts').then(
						(m) => m.WorkspaceFollowsPageComponent,
					),
			},
			{
				path: 'members',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-members',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgMembersQuery(actorKey, {
								slug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-members-page.component.ts').then(
						(m) => m.WorkspaceMembersPageComponent,
					),
			},
			{
				path: 'teams',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-teams',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgTeamsQuery(actorKey, {
								slug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-teams-page.component.ts').then(
						(m) => m.WorkspaceTeamsPageComponent,
					),
			},
			{
				path: 'grants',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-grants',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgGrantsQuery(actorKey, {
								slug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-grants-page.component.ts').then(
						(m) => m.WorkspaceGrantsPageComponent,
					),
			},
			{
				path: 'settings',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-settings',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: {},
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgSettingsQuery(actorKey, {
								slug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-settings-page.component.ts').then(
						(m) => m.WorkspaceSettingsPageComponent,
					),
			},
			{
				path: 'profiles',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-profiles',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'profiles' },
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgProfilesQuery(actorKey, {
								orgSlug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-profiles-page.component.ts').then(
						(m) => m.WorkspaceProfilesPageComponent,
					),
			},
			{
				path: 'activity',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-activity',
					sessionVerification: 'page-data',
					presentationSearchKeys: [
						'view',
						'status',
						'surface',
						'error_triage',
						'triage',
						'cursor',
					],
					orgScope: { section: 'activity' },
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-activity-page.component.ts').then(
						(m) => m.WorkspaceActivityPageComponent,
					),
			},
			{
				path: 'activity/:runId',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-activity-detail',
					sessionVerification: 'page-data',
					orgScope: { section: 'activity' },
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-activity-page.component.ts').then(
						(m) => m.WorkspaceActivityPageComponent,
					),
			},
			{
				path: 'waiting',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-waiting',
					sessionVerification: 'page-data',
					orgScope: { section: 'waiting' },
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-waiting-page.component.ts').then(
						(m) => m.WorkspaceWaitingPageComponent,
					),
			},
			{
				path: 'memories',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-memories',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					presentationSearchKeys: ['q'],
					orgScope: { section: 'memories' },
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgMemoriesQuery(actorKey, {
								orgSlug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-memories-page.component.ts').then(
						(m) => m.WorkspaceMemoriesPageComponent,
					),
			},
			{
				path: 'memories/:memoryId',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-memories-detail',
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'memories' },
				},
				resolve: {
					pageData: createKodyPageResolver({
						query: ({ actorKey, route }) =>
							orgMemoriesQuery(actorKey, {
								orgSlug: String(
									route.parent?.params['orgSlug'] ??
										route.params['orgSlug'] ??
										'',
								),
								memoryId: route.params['memoryId']
									? String(route.params['memoryId'])
									: undefined,
							}),
					}),
				},
				loadComponent: () =>
					import('../pages/workspace/workspace-memories-page.component.ts').then(
						(m) => m.WorkspaceMemoriesPageComponent,
					),
			},
		],
	},
	{
		matcher: orgPackageDetailMatcher,
		canActivate: [kodyRouteAccessGuard],
		data: {
			routeId: 'org-package-detail-tab',
			hasPageResolver: true,
			sessionVerification: 'page-data',
		},
		resolve: {
			pageData: createKodyPageResolver({
				query: ({ actorKey, route }) =>
					packageFilesQuery(actorKey, {
						username: String(route.params['orgSlug'] ?? ''),
						kodyId: String(route.params['packageName'] ?? ''),
						filePath: String(route.params['filePath'] ?? ''),
					}),
			}),
		},
		loadComponent: () =>
			import('../pages/workspace/workspace-package-detail-page.component.ts').then(
				(m) => m.WorkspacePackageDetailPageComponent,
			),
	},
]
