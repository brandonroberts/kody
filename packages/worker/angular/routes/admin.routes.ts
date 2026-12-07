import type { Routes } from '@angular/router'
import { kodyRouteAccessGuard } from '#angular/core/index.ts'

export const ADMIN_ROUTE_DATA = {
	sessionVerification: 'page-data' as const,
	requiresSessionVerification: true as const,
	freshAuthorization: true as const,
}

/**
 * Lazy-loaded Admin Console routes under `/admin`.
 *
 * Protected at the layout boundary by `kodyRouteAccessGuard` with
 * `sessionVerification: 'page-data'`, `requiresSessionVerification: true`,
 * and `freshAuthorization: true`. Every child page is lazily loaded via
 * `loadComponent`.
 */
export const adminRoutes: Routes = [
	{
		path: 'admin',
		canActivate: [kodyRouteAccessGuard],
		data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-shell' },
		loadComponent: () =>
			import('../pages/admin/admin-shell.component.ts').then(
				(m) => m.AdminShellComponent,
			),
		children: [
			{
				path: '',
				pathMatch: 'full',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-index' },
				loadComponent: () =>
					import('../pages/admin/admin-index-page.component.ts').then(
						(m) => m.AdminIndexPageComponent,
					),
			},
			{
				path: 'users',
				data: {
					...ADMIN_ROUTE_DATA,
					routeId: 'admin-users',
					filterSearchKeys: ['q', 'role', 'verification', 'status', 'pageSize'],
				},
				loadComponent: () =>
					import('../pages/admin/admin-users-page.component.ts').then(
						(m) => m.AdminUsersPageComponent,
					),
			},
			{
				path: 'users/:stableUserId',
				data: {
					...ADMIN_ROUTE_DATA,
					routeId: 'admin-user-detail',
					filterSearchKeys: ['q', 'role', 'verification', 'status', 'pageSize'],
				},
				loadComponent: () =>
					import('../pages/admin/admin-users-page.component.ts').then(
						(m) => m.AdminUsersPageComponent,
					),
			},
			{
				path: 'orgs',
				data: {
					...ADMIN_ROUTE_DATA,
					routeId: 'admin-orgs',
					filterSearchKeys: ['q', 'status', 'kind', 'page', 'pageSize'],
				},
				loadComponent: () =>
					import('../pages/admin/admin-orgs-page.component.ts').then(
						(m) => m.AdminOrgsPageComponent,
					),
			},
			{
				path: 'orgs/:orgSlug',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-org-detail' },
				loadComponent: () =>
					import('../pages/admin/admin-org-detail-page.component.ts').then(
						(m) => m.AdminOrgDetailPageComponent,
					),
			},
			{
				path: 'roles',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-roles' },
				loadComponent: () =>
					import('../pages/admin/admin-roles-page.component.ts').then(
						(m) => m.AdminRolesPageComponent,
					),
			},
			{
				path: 'reserved-usernames',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-reserved-usernames' },
				loadComponent: () =>
					import('../pages/admin/admin-reserved-usernames-page.component.ts').then(
						(m) => m.AdminReservedUsernamesPageComponent,
					),
			},
			{
				path: 'feature-flags',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-feature-flags' },
				loadComponent: () =>
					import('../pages/admin/admin-feature-flags-page.component.ts').then(
						(m) => m.AdminFeatureFlagsPageComponent,
					),
			},
			{
				path: 'banners',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-banners' },
				loadComponent: () =>
					import('../pages/admin/admin-banners-page.component.ts').then(
						(m) => m.AdminBannersPageComponent,
					),
			},
			{
				path: 'platform-integrations',
				data: {
					...ADMIN_ROUTE_DATA,
					routeId: 'admin-platform-integrations',
				},
				loadComponent: () =>
					import('../pages/admin/admin-platform-integrations-page.component.ts').then(
						(m) => m.AdminPlatformIntegrationsPageComponent,
					),
			},
			{
				path: 'platform-integrations/new',
				data: {
					...ADMIN_ROUTE_DATA,
					routeId: 'admin-platform-integrations-new',
					mode: 'new',
				},
				loadComponent: () =>
					import('../pages/admin/admin-platform-integrations-page.component.ts').then(
						(m) => m.AdminPlatformIntegrationsPageComponent,
					),
			},
			{
				path: 'platform-integrations/:slug',
				data: {
					...ADMIN_ROUTE_DATA,
					routeId: 'admin-platform-integrations-detail',
				},
				loadComponent: () =>
					import('../pages/admin/admin-platform-integrations-page.component.ts').then(
						(m) => m.AdminPlatformIntegrationsPageComponent,
					),
			},
			{
				path: 'provider-marks',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-provider-marks' },
				loadComponent: () =>
					import('../pages/admin/admin-provider-marks-page.component.ts').then(
						(m) => m.AdminProviderMarksPageComponent,
					),
			},
			{
				path: 'starter-templates',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-starter-templates' },
				loadComponent: () =>
					import('../pages/admin/admin-starter-templates-page.component.ts').then(
						(m) => m.AdminStarterTemplatesPageComponent,
					),
			},
			{
				path: 'starter-templates/new',
				data: {
					...ADMIN_ROUTE_DATA,
					routeId: 'admin-starter-templates-new',
					mode: 'new',
				},
				loadComponent: () =>
					import('../pages/admin/admin-starter-templates-page.component.ts').then(
						(m) => m.AdminStarterTemplatesPageComponent,
					),
			},
			{
				path: 'starter-templates/:packageId',
				data: {
					...ADMIN_ROUTE_DATA,
					routeId: 'admin-starter-templates-detail',
				},
				loadComponent: () =>
					import('../pages/admin/admin-starter-templates-page.component.ts').then(
						(m) => m.AdminStarterTemplatesPageComponent,
					),
			},
			{
				path: 'codemods',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-codemods' },
				loadComponent: () =>
					import('../pages/admin/admin-codemods-page.component.ts').then(
						(m) => m.AdminCodemodsPageComponent,
					),
			},
			{
				path: 'community-reports',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-community-reports' },
				loadComponent: () =>
					import('../pages/admin/admin-community-reports-page.component.ts').then(
						(m) => m.AdminCommunityReportsPageComponent,
					),
			},
			{
				path: 'insights',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-insights' },
				loadComponent: () =>
					import('../pages/admin/admin-insights-page.component.ts').then(
						(m) => m.AdminInsightsPageComponent,
					),
			},
			{
				path: 'insights/client-versions',
				data: {
					...ADMIN_ROUTE_DATA,
					routeId: 'admin-insights-client-versions',
				},
				loadComponent: () =>
					import('../pages/admin/admin-client-versions-page.component.ts').then(
						(m) => m.AdminClientVersionsPageComponent,
					),
			},
			{
				path: 'insights/sessions',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-insights-sessions' },
				loadComponent: () =>
					import('../pages/admin/admin-session-insights-page.component.ts').then(
						(m) => m.AdminSessionInsightsPageComponent,
					),
			},
			{
				path: 'platform-feedback',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-platform-feedback' },
				loadComponent: () =>
					import('../pages/admin/admin-platform-feedback-page.component.ts').then(
						(m) => m.AdminPlatformFeedbackPageComponent,
					),
			},
			{
				path: 'system-email',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-system-email' },
				loadComponent: () =>
					import('../pages/admin/admin-system-email-page.component.ts').then(
						(m) => m.AdminSystemEmailPageComponent,
					),
			},
			{
				path: 'account-deletions/:approvalId',
				data: { ...ADMIN_ROUTE_DATA, routeId: 'admin-account-deletion' },
				loadComponent: () =>
					import('../pages/admin/admin-account-deletion-approval-page.component.ts').then(
						(m) => m.AdminAccountDeletionApprovalPageComponent,
					),
			},
		],
	},
]
