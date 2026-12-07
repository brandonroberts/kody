export type CheckStatus = 'PASS' | 'FAIL' | 'SKIP'

export type ValidationPhase = 'wave1' | 'mvp'

export type ValidationCheckSummary = {
	id: string
	category:
		| 'build'
		| 'startup'
		| 'ssr-csp-cache'
		| 'http-contracts'
		| 'auth-private-ssr'
		| 'browser'
	name: string
	status: CheckStatus
	measured: string
	budget: string
	detail?: string
}

export type BuildVerificationReport = {
	viteBuildMs: number
	viteBuildPassed: boolean
	viteBuildError?: string
	serverDirName: 'server' | 'ssr' | null
	boundaryCheckPassed: boolean
	boundaryCheckError?: string
	boundaryEnvironments: Array<{
		environment: string
		mapCount: number
		totalSources: number
		angularCoreCount: number
	}>
	dryRunPassed: boolean
	dryRunError?: string
	totalUploadMiB: number | null
	gzipUploadMiB: number | null
	uploadBudgetMiB: number
	clientJsTotalGzipKb: number | null
	clientLargestChunkGzipKb: number | null
	clientChunkCount: number
	twoByteServerModules: Array<string>
}

export type StartupSample = {
	activeMs: number
	garbageCollectionMs: number
	idleMs: number
}

export type StartupReport = {
	skipped: boolean
	passed: boolean
	error?: string
	budgetMs: number
	bestActiveMs: number | null
	samples: Array<StartupSample>
}

export type CspInspection = {
	present: boolean
	rawHeader: string | null
	scriptSrc: string | null
	hasSelfInScriptSrc: boolean
	hasUnsafeInlineInScriptSrc: boolean
	nonce: string | null
	inlineScriptCount: number
	unmatchedInlineScripts: number
}

export type PublicSsrAndCacheReport = {
	passed: boolean
	error?: string
	route: string
	status: number | null
	htmlBytes: number
	title: string | null
	metaDescription: string | null
	canonicalUrl: string | null
	hasVisibleBodyText: boolean
	cspFirstRequest: CspInspection
	cspSecondRequest: CspInspection
	nonceRotatedAcrossRequests: boolean
	secondRequestNonceMatchesAllScripts: boolean
	firstCacheHeader: string | null
	secondCacheHeader: string | null
	burstRequests: number
	burstFailures: number
	burstTtfbMedianMs: number | null
	burstTtfbP95Ms: number | null
}

export type HttpContractProbeResult = {
	name: string
	method: 'GET' | 'HEAD' | 'POST'
	path: string
	expectedStatuses: ReadonlyArray<number>
	actualStatus: number | null
	contentType: string | null
	passed: boolean
	detail?: string
}

export type HttpContractsReport = {
	passed: boolean
	results: Array<HttpContractProbeResult>
}

export type AuthenticatedRouteProbe = {
	path: string
	status: number | null
	passed: boolean
	cacheControl: string | null
	serverTiming: string | null
	roundTripsHeader: string | null
	roundTripDepth: number | null
	hasExpectedContent: boolean
	detail?: string
}

export type AuthenticatedSsrReport = {
	skipped: boolean
	passed: boolean
	loginStatus: number | null
	sessionEmail: string | null
	error?: string
	routes: Array<AuthenticatedRouteProbe>
}

export type CpuNavSample = {
	from: string
	to: string
	durationMs: number
	loadingFlashes: number
}

export type AccessibilityRouteResult = {
	path: string
	axeViolations: Array<string>
	focusProblems: Array<string>
	focusStopsChecked: number
	passed: boolean
}

export type BrowserVerificationReport = {
	skipped: boolean
	passed: boolean
	error?: string
	jsDisabledSsr: {
		passed: boolean
		title: string | null
		textLength: number
		detail?: string
	}
	hydration: {
		passed: boolean
		routesChecked: Array<string>
		consoleErrors: Array<string>
		pageErrors: Array<string>
		cspViolations: Array<string>
		hydrationErrors: Array<string>
	}
	spaNoFlash: {
		skipped: boolean
		passed: boolean
		transitionsChecked: number
		totalFlashes: number
		detail?: string
	}
	backForwardScroll: {
		skipped: boolean
		passed: boolean
		scrollBeforeNav: number | null
		scrollAfterBack: number | null
		detail?: string
	}
	cpuNavTiming: {
		skipped: boolean
		passed: boolean
		normalMedianMs: number | null
		slowCpu4xMedianMs: number | null
		slowCpu4xP95Ms: number | null
		samplesNormal: Array<CpuNavSample>
		samples4x: Array<CpuNavSample>
		detail?: string
	}
	logoutAccountSwitchIsolation: {
		skipped: boolean
		passed: boolean
		staleFramesDetected: boolean
		detail?: string
	}
	deploySkewReload: {
		skipped: boolean
		passed: boolean
		reloadedOnce: boolean
		detail?: string
	}
	accessibility: {
		skipped: boolean
		passed: boolean
		routes: Array<AccessibilityRouteResult>
	}
}

export type ValidationRunReport = {
	timestampIso: string
	phase: ValidationPhase
	gitSha: string
	gitBranch: string
	nodeVersion: string
	npmVersion: string
	hostCpus: number
	hostMemoryGb: number
	origin: string
	overallPassed: boolean
	checks: Array<ValidationCheckSummary>
	build: BuildVerificationReport
	startup: StartupReport
	publicSsr: PublicSsrAndCacheReport
	httpContracts: HttpContractsReport
	authenticatedSsr: AuthenticatedSsrReport
	browser: BrowserVerificationReport
}
