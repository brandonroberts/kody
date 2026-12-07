import { expect, test } from 'vitest'
import { parseWranglerDryRunUpload } from './build-and-startup.ts'
import {
	computePercentile,
	extractHtmlHeadMetadata,
	inspectCspAndScripts,
	parseRoundTripDepth,
} from './http-probes.ts'
import { buildCheckSummaries, renderValidationMarkdown } from './report.ts'
import type { ValidationRunReport } from './types.ts'

test('parseWranglerDryRunUpload parses KiB and MiB lines into MiB', () => {
	expect(
		parseWranglerDryRunUpload(
			'Total Upload: 49152.00 KiB / gzip: 13312.00 KiB',
		),
	).toEqual({
		totalUploadMiB: 48,
		gzipUploadMiB: 13,
	})
	expect(
		parseWranglerDryRunUpload('Total Upload: 51.25 MiB / gzip: 12.50 MiB'),
	).toEqual({
		totalUploadMiB: 51.25,
		gzipUploadMiB: 12.5,
	})
	expect(parseWranglerDryRunUpload('no upload line here')).toBeNull()
})

test('inspectCspAndScripts validates strict script-src nonce and rejects unsafe-inline', () => {
	const html = `<!doctype html>
<html>
  <head>
    <title>Kody</title>
    <meta name="description" content="Your agents' cloud">
    <link rel="canonical" href="https://kody.codes/">
    <script type="application/json" id="ng-state">{"ok":true}</script>
    <script nonce="abc123">window.__boot = true</script>
  </head>
  <body><main>Welcome to Kody agents cloud platform.</main></body>
</html>`

	const strictCsp =
		"default-src 'self'; script-src 'self' 'nonce-abc123'; style-src 'self' 'unsafe-inline'"
	const good = inspectCspAndScripts(strictCsp, html)
	expect(good.present).toBe(true)
	expect(good.hasSelfInScriptSrc).toBe(true)
	expect(good.hasUnsafeInlineInScriptSrc).toBe(false)
	expect(good.nonce).toBe('abc123')
	expect(good.inlineScriptCount).toBe(1)
	expect(good.unmatchedInlineScripts).toBe(0)

	const mismatched = inspectCspAndScripts(
		"default-src 'self'; script-src 'self' 'nonce-rotated999'",
		html,
	)
	expect(mismatched.unmatchedInlineScripts).toBe(1)

	const unsafe = inspectCspAndScripts(
		"default-src 'self'; script-src 'self' 'unsafe-inline' 'nonce-abc123'",
		html,
	)
	expect(unsafe.hasUnsafeInlineInScriptSrc).toBe(true)

	const meta = extractHtmlHeadMetadata(html)
	expect(meta.title).toBe('Kody')
	expect(meta.metaDescription).toBe("Your agents' cloud")
	expect(meta.canonicalUrl).toBe('https://kody.codes/')
	expect(meta.hasVisibleBodyText).toBe(true)
})

test('parseRoundTripDepth and computePercentile handle edge cases', () => {
	expect(
		parseRoundTripDepth('depth=4; ms=12; chain="D1 users -> D1 orgs"'),
	).toBe(4)
	expect(parseRoundTripDepth(null)).toBeNull()
	expect(computePercentile([10, 50, 20, 40, 30], 50)).toBe(30)
	expect(computePercentile([10, 50, 20, 40, 30], 95)).toBe(50)
	expect(computePercentile([], 50)).toBeNull()
})

test('renderValidationMarkdown emits summary table and measured numbers', () => {
	const csp = inspectCspAndScripts(
		"default-src 'self'; script-src 'self' 'nonce-n1'",
		'<html><head><title>Kody</title></head><body><script nonce="n1">1</script>Hello Kody agents cloud!</body></html>',
	)
	const base = {
		timestampIso: '2026-12-07T05:00:00.000Z',
		phase: 'mvp' as const,
		gitSha: 'abc1234',
		gitBranch: 'feat/angular-port',
		nodeVersion: 'v26.14.0',
		npmVersion: '11.21.3',
		hostCpus: 8,
		hostMemoryGb: 32,
		origin: 'http://127.0.0.1:4321',
		build: {
			viteBuildMs: 4200,
			viteBuildPassed: true,
			serverDirName: 'server' as const,
			boundaryCheckPassed: true,
			boundaryEnvironments: [
				{
					environment: 'client',
					mapCount: 5,
					totalSources: 120,
					angularCoreCount: 12,
				},
				{
					environment: 'server',
					mapCount: 5,
					totalSources: 180,
					angularCoreCount: 12,
				},
			],
			dryRunPassed: true,
			totalUploadMiB: 45.2,
			gzipUploadMiB: 12.1,
			uploadBudgetMiB: 64,
			clientJsTotalGzipKb: 142.5,
			clientLargestChunkGzipKb: 64.2,
			clientChunkCount: 14,
			twoByteServerModules: [],
		},
		startup: {
			skipped: false,
			passed: true,
			budgetMs: 280,
			bestActiveMs: 118.4,
			samples: [{ activeMs: 118.4, garbageCollectionMs: 8.1, idleMs: 160 }],
		},
		publicSsr: {
			passed: true,
			route: '/',
			status: 200,
			htmlBytes: 12400,
			title: 'Kody',
			metaDescription: 'Agents cloud',
			canonicalUrl: 'https://kody.codes/',
			hasVisibleBodyText: true,
			cspFirstRequest: csp,
			cspSecondRequest: { ...csp, nonce: 'n2' },
			nonceRotatedAcrossRequests: true,
			secondRequestNonceMatchesAllScripts: true,
			firstCacheHeader: 'MISS',
			secondCacheHeader: 'HIT',
			burstRequests: 20,
			burstFailures: 0,
			burstTtfbMedianMs: 12.4,
			burstTtfbP95Ms: 21.8,
		},
		httpContracts: {
			passed: true,
			results: [
				{
					name: 'Health endpoint',
					method: 'GET' as const,
					path: '/health',
					expectedStatuses: [200],
					actualStatus: 200,
					contentType: 'application/json',
					passed: true,
				},
			],
		},
		authenticatedSsr: {
			skipped: false,
			passed: true,
			loginStatus: 200,
			sessionEmail: 'kody@example.com',
			routes: [
				{
					path: '/account',
					status: 200,
					passed: true,
					cacheControl: 'private, no-store',
					serverTiming: 'd1;dur=4.2',
					roundTripsHeader: 'depth=2; ms=4; chain="D1 users"',
					roundTripDepth: 2,
					hasExpectedContent: true,
				},
			],
		},
		browser: {
			skipped: false,
			passed: true,
			jsDisabledSsr: { passed: true, title: 'Kody', textLength: 240 },
			hydration: {
				passed: true,
				routesChecked: ['/'],
				consoleErrors: [],
				pageErrors: [],
				cspViolations: [],
				hydrationErrors: [],
			},
			spaNoFlash: {
				skipped: false,
				passed: true,
				transitionsChecked: 4,
				totalFlashes: 0,
			},
			backForwardScroll: {
				skipped: false,
				passed: true,
				scrollBeforeNav: 320,
				scrollAfterBack: 318,
			},
			cpuNavTiming: {
				skipped: false,
				passed: true,
				normalMedianMs: 42.1,
				slowCpu4xMedianMs: 195.3,
				slowCpu4xP95Ms: 220.4,
				samplesNormal: [],
				samples4x: [],
			},
			logoutAccountSwitchIsolation: {
				skipped: false,
				passed: true,
				staleFramesDetected: false,
			},
			deploySkewReload: {
				skipped: false,
				passed: true,
				reloadedOnce: true,
			},
			accessibility: {
				skipped: false,
				passed: true,
				routes: [
					{
						path: '/',
						axeViolations: [],
						focusProblems: [],
						focusStopsChecked: 12,
						passed: true,
					},
				],
			},
		},
	}
	const { checks, overallPassed } = buildCheckSummaries(base)
	expect(overallPassed).toBe(true)
	const full: ValidationRunReport = { ...base, checks, overallPassed }
	const md = renderValidationMarkdown(full)
	expect(md).toContain('# Angular Port Validation Report')
	expect(md).toContain('| Overall Verdict | **PASS** |')
	expect(md).toContain('45.20 MiB')
	expect(md).toContain('118.4 ms')
	expect(md).toContain('195.3 ms')
})
