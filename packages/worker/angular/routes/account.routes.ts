import type { Routes } from '@angular/router'
import {
	kodyRouteAccessGuard,
	wrapLazyRouteImport,
} from '#angular/core/index.ts'

/**
 * Authenticated `/account/*` routes protected by `kodyRouteAccessGuard` and
 * lazy-loaded (`loadComponent` + `wrapLazyRouteImport`).
 */
export const accountRoutes: Routes = [
	{
		path: 'account',
		canActivate: [kodyRouteAccessGuard],
		children: [
			{
				path: '',
				pathMatch: 'full',
				data: {
					routeId: 'account',
					accountView: 'profile',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-profile-page.component.ts').then(
						(m) => m.AccountProfilePageComponent,
					),
				),
			},
			{
				path: 'data',
				data: {
					routeId: 'accountData',
					accountView: 'data',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-profile-page.component.ts').then(
						(m) => m.AccountProfilePageComponent,
					),
				),
			},
			{
				path: 'security',
				data: {
					routeId: 'accountSecurity',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-security-page.component.ts').then(
						(m) => m.AccountSecurityPageComponent,
					),
				),
			},
			{
				path: 'two-factor',
				data: {
					routeId: 'accountTwoFactor',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-two-factor-page.component.ts').then(
						(m) => m.AccountTwoFactorPageComponent,
					),
				),
			},
			{
				path: 'passkeys',
				data: {
					routeId: 'accountPasskeys',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-passkeys-page.component.ts').then(
						(m) => m.AccountPasskeysPageComponent,
					),
				),
			},
			{
				path: 'notifications',
				data: {
					routeId: 'accountNotifications',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-notifications-page.component.ts').then(
						(m) => m.AccountNotificationsPageComponent,
					),
				),
			},
			{
				path: 'organizations',
				data: {
					routeId: 'accountOrganizations',
					createOrg: false,
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-organizations-page.component.ts').then(
						(m) => m.AccountOrganizationsPageComponent,
					),
				),
			},
			{
				path: 'organizations/new',
				data: {
					routeId: 'accountOrganizationsNew',
					createOrg: true,
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-organizations-page.component.ts').then(
						(m) => m.AccountOrganizationsPageComponent,
					),
				),
			},
			{
				path: 'connected-apps',
				data: {
					routeId: 'accountConnectedApps',
					extraView: 'connected-apps',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-extras-pages.component.ts').then(
						(m) => m.AccountExtrasPageComponent,
					),
				),
			},
			{
				path: 'mcp-oauth-clients',
				data: {
					routeId: 'accountMcpOauthClients',
					extraView: 'connected-apps',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-extras-pages.component.ts').then(
						(m) => m.AccountExtrasPageComponent,
					),
				),
			},
			{
				path: 'experiments',
				data: {
					routeId: 'accountExperiments',
					extraView: 'experiments',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-extras-pages.component.ts').then(
						(m) => m.AccountExtrasPageComponent,
					),
				),
			},
			{
				path: 'delete',
				data: {
					routeId: 'accountDelete',
					extraView: 'delete',
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-extras-pages.component.ts').then(
						(m) => m.AccountExtrasPageComponent,
					),
				),
			},
			// Permanent: keep legacy `/account/*` bookmarks redirecting to `/@:orgSlug/-/:section`.
			...[
				'activity',
				'agents',
				'apps',
				'billing',
				'connections',
				'credentials',
				'credits',
				'email',
				'execution-contexts',
				'files',
				'follows',
				'integrations',
				'jobs',
				'mcp-servers',
				'memories',
				'overview',
				'profiles',
				'repositories',
				'secret-providers',
				'secrets',
				'skills',
				'usage',
				'waiting',
				'webhooks',
				'workflows',
			].map((section) => ({
				path: section,
				data: {
					routeId: `accountOrgRedirect:${section}`,
					extraView: 'org-redirect',
					orgSection: section === 'credits' ? 'usage' : section,
					sessionVerification: 'required',
				},
				loadComponent: wrapLazyRouteImport(() =>
					import('../pages/account/account-extras-pages.component.ts').then(
						(m) => m.AccountExtrasPageComponent,
					),
				),
			})),
		],
	},
]
