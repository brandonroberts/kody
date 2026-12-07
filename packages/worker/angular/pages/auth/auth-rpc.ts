/**
 * Typed client RPC definitions and shared response shapes for Auth, OAuth,
 * Onboarding, Device, Claim, and Connect pages.
 *
 * Uses `#angular/core/index.ts` `injectRpcCaller` so SSR executes in-process
 * (zero loopback fetch) and client bundles never import server modules.
 */

import type { OAuthAuthorizeClientFailure } from '#universal/oauth-authorize-client-failure.ts'

export type AuthProviderSummary = {
	id: string
	label: string
}

export type AuthPageConfig = {
	authConfig: {
		ok: true
		turnstileSiteKey: string | null
		providers: ReadonlyArray<AuthProviderSummary>
	}
}

export type AuthOperationResponse = {
	ok?: boolean
	error?: string
	message?: string
	redirectTo?: string
	requiresTwoFactor?: boolean
	requiresUsername?: boolean
	pendingSignup?: boolean
	authorizationUrl?: string
	url?: string
	options?: unknown
	available?: boolean
	reason?: string
}

export type VerifyTokenOutcome = {
	ok?: boolean
	status?: string
	title?: string
	message?: string
	error?: string
	email?: string
	redirectTo?: string
}

export type OAuthAuthorizePayload = {
	data: {
		ok?: boolean
		error?: string
		clientName?: string
		clientId?: string
		redirectUri?: string
		scope?: string
		scopes?: ReadonlyArray<string>
		requiresSignIn?: boolean
		allowGuest?: boolean
		state?: string
		hiddenFields?: Record<string, string>
		clientFailure?: OAuthAuthorizeClientFailure | null
	}
	session: {
		username?: string | null
		email?: string | null
	} | null
	authProviders?: {
		providers?: ReadonlyArray<AuthProviderSummary>
		turnstileSiteKey?: string | null
	}
}

export type OAuthDecisionResult = {
	successful: boolean
	ok?: boolean
	error?: string
	redirectTo?: string
	message?: string
	guest?: {
		redirectTo: string
		claimUrl: string
		expiresAt: string
	}
	clientReset?: boolean
}

export type DevicePageData = {
	loggedIn: boolean
	userCode: string
	result: string | null
	error: string | null
	kind: string | null
}

export type AgentClaimPageData = {
	loggedIn: boolean
	attemptToken: string
	result: string | null
	error: string | null
}

export type GuestClaimPageData = {
	code: string
	claimed: boolean
	loggedIn: boolean
	signedInAccount?: { username: string } | null
	search: string
}

export type PackageAppConsentData = {
	packageName?: string
	ownerUsername?: string
	scopes?: ReadonlyArray<string>
	hiddenFields?: Record<string, string>
}

export function extractErrorMessage(
	error: unknown,
	fallback = 'Something went wrong. Please try again.',
): string {
	if (error instanceof Error && error.message.trim()) return error.message
	if (
		typeof error === 'object' &&
		error !== null &&
		'message' in error &&
		typeof (error as { message?: unknown }).message === 'string'
	) {
		return (error as { message: string }).message
	}
	return fallback
}

/** Navigate with full document reload so fresh session cookies + `<meta name="kody:actor">` take effect. */
export function navigateWithFreshDocument(href: string): void {
	if (typeof window !== 'undefined') {
		window.location.assign(href)
	}
}
