import type { Routes } from '@angular/router'
import { wrapLazyRouteImport } from '#angular/core/index.ts'

/**
 * Auth, verification, password reset, onboarding, OAuth, device/claim, and
 * connect routes. Every component is lazy-loaded (`loadComponent`) with
 * `wrapLazyRouteImport` so post-deploy chunk misses recover cleanly and
 * origin startup stays minimal.
 */
export const authRoutes: Routes = [
	{
		path: 'login',
		data: { routeId: 'login', sessionVerification: 'public' },
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/login-page.component.ts').then(
				(m) => m.LoginPageComponent,
			),
		),
	},
	{
		path: 'login/device',
		data: {
			routeId: 'loginDevice',
			deviceMode: 'device',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/device-claim-pages.component.ts').then(
				(m) => m.DeviceClaimPageComponent,
			),
		),
	},
	{
		path: 'signup',
		data: {
			routeId: 'signup',
			chooseUsername: false,
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/signup-page.component.ts').then(
				(m) => m.SignupPageComponent,
			),
		),
	},
	{
		path: 'signup/choose-username',
		data: {
			routeId: 'signupChooseUsername',
			chooseUsername: true,
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/signup-page.component.ts').then(
				(m) => m.SignupPageComponent,
			),
		),
	},
	{
		path: 'verify',
		data: { routeId: 'verify', sessionVerification: 'public' },
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/verify-two-factor-page.component.ts').then(
				(m) => m.VerifyTwoFactorPageComponent,
			),
		),
	},
	{
		path: 'verify-email',
		data: {
			routeId: 'verifyEmail',
			tokenKind: 'verify-email',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/verify-token-page.component.ts').then(
				(m) => m.VerifyTokenPageComponent,
			),
		),
	},
	{
		path: 'verify-email-change',
		data: {
			routeId: 'verifyEmailChange',
			tokenKind: 'verify-email-change',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/verify-token-page.component.ts').then(
				(m) => m.VerifyTokenPageComponent,
			),
		),
	},
	{
		path: 'verify-email-claim-release',
		data: {
			routeId: 'verifyEmailClaimRelease',
			tokenKind: 'verify-email-claim-release',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/verify-token-page.component.ts').then(
				(m) => m.VerifyTokenPageComponent,
			),
		),
	},
	{
		path: 'verify-email-destination',
		data: {
			routeId: 'verifyEmailDestination',
			tokenKind: 'verify-email-destination',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/verify-token-page.component.ts').then(
				(m) => m.VerifyTokenPageComponent,
			),
		),
	},
	{
		path: 'unsubscribe/tips',
		data: {
			routeId: 'unsubscribeTips',
			tokenKind: 'unsubscribe-tips',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/verify-token-page.component.ts').then(
				(m) => m.VerifyTokenPageComponent,
			),
		),
	},
	{
		path: 'forgot-password',
		data: { routeId: 'forgotPassword', sessionVerification: 'public' },
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/password-reset-page.component.ts').then(
				(m) => m.PasswordResetPageComponent,
			),
		),
	},
	{
		path: 'reset-password',
		data: { routeId: 'resetPassword', sessionVerification: 'public' },
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/password-reset-page.component.ts').then(
				(m) => m.PasswordResetPageComponent,
			),
		),
	},
	{
		path: 'restore-account',
		data: { routeId: 'restoreAccount', sessionVerification: 'public' },
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/restore-account-page.component.ts').then(
				(m) => m.RestoreAccountPageComponent,
			),
		),
	},
	{
		path: 'pending-verification',
		data: { routeId: 'pendingVerification', sessionVerification: 'public' },
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/pending-verification-page.component.ts').then(
				(m) => m.PendingVerificationPageComponent,
			),
		),
	},
	{
		path: 'join/:token',
		data: { routeId: 'joinInvite', sessionVerification: 'public' },
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/pending-verification-page.component.ts').then(
				(m) => m.JoinInvitePageComponent,
			),
		),
	},
	{
		path: 'onboarding',
		data: { routeId: 'onboarding', step: 1, sessionVerification: 'public' },
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/onboarding-page.component.ts').then(
				(m) => m.OnboardingPageComponent,
			),
		),
	},
	{
		path: 'onboarding/step-1',
		data: {
			routeId: 'onboardingStep1',
			step: 1,
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/onboarding-page.component.ts').then(
				(m) => m.OnboardingPageComponent,
			),
		),
	},
	{
		path: 'onboarding/step-1/:agent',
		data: {
			routeId: 'onboardingStep1Agent',
			step: 1,
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/onboarding-page.component.ts').then(
				(m) => m.OnboardingPageComponent,
			),
		),
	},
	{
		path: 'onboarding/step-2',
		data: {
			routeId: 'onboardingStep2',
			step: 2,
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/onboarding-page.component.ts').then(
				(m) => m.OnboardingPageComponent,
			),
		),
	},
	{
		path: 'onboarding/step-2/:service',
		data: {
			routeId: 'onboardingStep2Service',
			step: 2,
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/onboarding-page.component.ts').then(
				(m) => m.OnboardingPageComponent,
			),
		),
	},
	{
		path: 'onboarding/step-3',
		data: {
			routeId: 'onboardingStep3',
			step: 3,
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/onboarding-page.component.ts').then(
				(m) => m.OnboardingPageComponent,
			),
		),
	},
	{
		path: 'onboarding/step-3/:agent',
		data: {
			routeId: 'onboardingStep3Agent',
			step: 3,
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/onboarding-page.component.ts').then(
				(m) => m.OnboardingPageComponent,
			),
		),
	},
	{
		path: 'oauth/authorize',
		data: {
			routeId: 'oauthAuthorize',
			oauthMode: 'authorize',
			sessionVerification: 'page-data',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/oauth-authorize-page.component.ts').then(
				(m) => m.OAuthAuthorizePageComponent,
			),
		),
	},
	{
		path: 'oauth/callback',
		data: {
			routeId: 'oauthCallback',
			oauthMode: 'callback',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/oauth-authorize-page.component.ts').then(
				(m) => m.OAuthAuthorizePageComponent,
			),
		),
	},
	{
		path: 'oauth/package-app/authorize',
		data: {
			routeId: 'packageAppOauthAuthorize',
			oauthMode: 'package-app-authorize',
			sessionVerification: 'page-data',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/oauth-authorize-page.component.ts').then(
				(m) => m.OAuthAuthorizePageComponent,
			),
		),
	},
	{
		path: 'oauth/package-app/device',
		data: {
			routeId: 'packageAppDeviceSignIn',
			oauthMode: 'package-app-device',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/oauth-authorize-page.component.ts').then(
				(m) => m.OAuthAuthorizePageComponent,
			),
		),
	},
	{
		path: 'oauth/package-app/run-as-me',
		data: {
			routeId: 'packageAppRunAsMe',
			oauthMode: 'package-app-run-as-me',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/oauth-authorize-page.component.ts').then(
				(m) => m.OAuthAuthorizePageComponent,
			),
		),
	},
	{
		path: 'device',
		data: {
			routeId: 'device',
			deviceMode: 'device',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/device-claim-pages.component.ts').then(
				(m) => m.DeviceClaimPageComponent,
			),
		),
	},
	{
		path: 'agent/claim',
		data: {
			routeId: 'agentClaim',
			deviceMode: 'agent-claim',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/device-claim-pages.component.ts').then(
				(m) => m.DeviceClaimPageComponent,
			),
		),
	},
	{
		path: 'claim/:code',
		data: {
			routeId: 'guestClaim',
			deviceMode: 'guest-claim',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/device-claim-pages.component.ts').then(
				(m) => m.DeviceClaimPageComponent,
			),
		),
	},
	{
		path: 'desktop/login',
		data: {
			routeId: 'desktopLogin',
			deviceMode: 'desktop-login',
			sessionVerification: 'public',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/device-claim-pages.component.ts').then(
				(m) => m.DeviceClaimPageComponent,
			),
		),
	},
	{
		path: 'connect/oauth',
		data: {
			routeId: 'connectOauth',
			connectKind: 'oauth',
			sessionVerification: 'required',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/connect-pages.component.ts').then(
				(m) => m.ConnectPageComponent,
			),
		),
	},
	{
		path: 'connect/secrets',
		data: {
			routeId: 'connectSecrets',
			connectKind: 'secrets',
			sessionVerification: 'required',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/connect-pages.component.ts').then(
				(m) => m.ConnectPageComponent,
			),
		),
	},
	{
		path: 'connect/secret-set',
		data: {
			routeId: 'connectSecretSet',
			connectKind: 'secret-set',
			sessionVerification: 'required',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/connect-pages.component.ts').then(
				(m) => m.ConnectPageComponent,
			),
		),
	},
	{
		path: 'connect/credential',
		data: {
			routeId: 'connectCredential',
			connectKind: 'credential',
			sessionVerification: 'required',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/connect-pages.component.ts').then(
				(m) => m.ConnectPageComponent,
			),
		),
	},
	{
		path: 'connect/webhook-apply',
		data: {
			routeId: 'connectWebhookApply',
			connectKind: 'webhook-apply',
			sessionVerification: 'required',
		},
		loadComponent: wrapLazyRouteImport(() =>
			import('../pages/auth/connect-pages.component.ts').then(
				(m) => m.ConnectPageComponent,
			),
		),
	},
]
