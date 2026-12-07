import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type {
	CheckStatus,
	ValidationCheckSummary,
	ValidationRunReport,
} from './types.ts'

function statusBadge(status: CheckStatus): string {
	switch (status) {
		case 'PASS':
			return 'PASS'
		case 'FAIL':
			return 'FAIL'
		case 'SKIP':
			return 'SKIP'
	}
}

function escapeCell(value: string | number | null | undefined): string {
	if (value === null || value === undefined || value === '') return '—'
	return String(value).replaceAll('|', '\\|').replaceAll('\n', ' ')
}

export function buildCheckSummaries(
	report: Omit<ValidationRunReport, 'checks' | 'overallPassed'>,
): {
	checks: Array<ValidationCheckSummary>
	overallPassed: boolean
} {
	const checks: Array<ValidationCheckSummary> = []

	// 1. Build & bundle boundary
	checks.push({
		id: 'vite-build',
		category: 'build',
		name: 'Vite production build',
		status: report.build.viteBuildPassed ? 'PASS' : 'FAIL',
		measured: report.build.viteBuildPassed
			? `${report.build.viteBuildMs} ms`
			: 'failed',
		budget: 'exit 0',
		detail: report.build.viteBuildError,
	})
	checks.push({
		id: 'angular-bundle-boundary',
		category: 'build',
		name: 'Angular bundle boundary (`verify-angular-build.mjs`)',
		status: report.build.boundaryCheckPassed ? 'PASS' : 'FAIL',
		measured: report.build.boundaryCheckPassed
			? report.build.boundaryEnvironments
					.map((e) => `${e.environment}:${e.angularCoreCount} @angular/core`)
					.join(', ')
			: 'leaks or missing @angular/core',
		budget: '@angular/core present; 0 forbidden leaks',
		detail: report.build.boundaryCheckError,
	})
	checks.push({
		id: 'wrangler-total-upload',
		category: 'build',
		name: 'Cloudflare Worker `Total Upload` size',
		status: report.build.dryRunPassed ? 'PASS' : 'FAIL',
		measured:
			report.build.totalUploadMiB !== null
				? `${report.build.totalUploadMiB.toFixed(2)} MiB (gzip: ${report.build.gzipUploadMiB?.toFixed(2) ?? '—'} MiB)`
				: 'unknown',
		budget: `< ${report.build.uploadBudgetMiB} MiB`,
		detail: report.build.dryRunError,
	})
	checks.push({
		id: 'two-byte-ssr-modules',
		category: 'build',
		name: 'SSR ASCII-only codegen (no two-byte V8 heap modules)',
		status: report.build.twoByteServerModules.length === 0 ? 'PASS' : 'FAIL',
		measured: `${report.build.twoByteServerModules.length} non-ASCII modules`,
		budget: '0 modules',
		detail:
			report.build.twoByteServerModules.length > 0
				? report.build.twoByteServerModules.slice(0, 10).join(', ')
				: undefined,
	})

	// 2. Startup CPU
	checks.push({
		id: 'wrangler-startup-cpu',
		category: 'startup',
		name: 'Origin startup active CPU (`wrangler check startup`)',
		status: report.startup.skipped
			? 'SKIP'
			: report.startup.passed
				? 'PASS'
				: 'FAIL',
		measured:
			report.startup.bestActiveMs !== null
				? `${report.startup.bestActiveMs.toFixed(1)} ms best of [${report.startup.samples.map((s) => s.activeMs.toFixed(1)).join(' / ')}]`
				: report.startup.skipped
					? 'skipped'
					: 'failed',
		budget: `<= ${report.startup.budgetMs} ms CI budget`,
		detail: report.startup.error,
	})

	// 3. Public SSR, CSP, edge cache nonce rewrite
	checks.push({
		id: 'public-ssr-csp-cache',
		category: 'ssr-csp-cache',
		name: 'Public SSR HTML, meta/canonical, strict CSP & per-request nonce rewrite',
		status: report.publicSsr.passed ? 'PASS' : 'FAIL',
		measured: `HTTP ${report.publicSsr.status ?? 'ERR'}, ${report.publicSsr.htmlBytes} B, nonce rotated=${String(report.publicSsr.nonceRotatedAcrossRequests)}`,
		budget: "200 HTML, no 'unsafe-inline' script-src, unique nonce per request",
		detail: report.publicSsr.error,
	})

	// 4. Retained HTTP contracts
	const failedContracts = report.httpContracts.results.filter((r) => !r.passed)
	checks.push({
		id: 'retained-http-contracts',
		category: 'http-contracts',
		name: 'Retained HTTP contracts & HEAD token protection',
		status: report.httpContracts.passed ? 'PASS' : 'FAIL',
		measured: `${report.httpContracts.results.length - failedContracts.length}/${report.httpContracts.results.length} passed`,
		budget: '100% pass',
		detail:
			failedContracts.length > 0
				? failedContracts
						.map(
							(c) =>
								`${c.method} ${c.path} got ${c.actualStatus ?? 'ERR'} (expected ${c.expectedStatuses.join('/')})`,
						)
						.join('; ')
				: undefined,
	})

	// 5. Authenticated session + private SSR
	const failedAuthRoutes = report.authenticatedSsr.routes.filter(
		(r) => !r.passed,
	)
	checks.push({
		id: 'auth-private-ssr',
		category: 'auth-private-ssr',
		name: 'Authenticated login, private SSR, D1 replica reads & Server-Timing',
		status: report.authenticatedSsr.skipped
			? 'SKIP'
			: report.authenticatedSsr.passed
				? 'PASS'
				: 'FAIL',
		measured: report.authenticatedSsr.skipped
			? 'skipped'
			: `login=${report.authenticatedSsr.loginStatus ?? 'ERR'}, ${report.authenticatedSsr.routes.length - failedAuthRoutes.length}/${report.authenticatedSsr.routes.length} routes ok`,
		budget: '200 private SSR + Server-Timing',
		detail: report.authenticatedSsr.error,
	})

	// 6. Browser verification
	const browser = report.browser
	if (browser.skipped) {
		checks.push({
			id: 'browser-suite',
			category: 'browser',
			name: 'Playwright browser verification suite',
			status: 'SKIP',
			measured: 'skipped',
			budget: 'all browser probes green',
		})
	} else {
		checks.push({
			id: 'browser-js-disabled',
			category: 'browser',
			name: 'JS-disabled public SSR rendering',
			status: browser.jsDisabledSsr.passed ? 'PASS' : 'FAIL',
			measured: `${browser.jsDisabledSsr.textLength} chars, title="${browser.jsDisabledSsr.title ?? ''}"`,
			budget: 'readable SSR content without JS',
			detail: browser.jsDisabledSsr.detail,
		})
		checks.push({
			id: 'browser-hydration',
			category: 'browser',
			name: 'Client hydration (zero console/page/CSP/hydration errors)',
			status: browser.hydration.passed ? 'PASS' : 'FAIL',
			measured: `${browser.hydration.consoleErrors.length} console, ${browser.hydration.pageErrors.length} page, ${browser.hydration.cspViolations.length} CSP, ${browser.hydration.hydrationErrors.length} hydration errors`,
			budget: '0 errors',
			detail: [
				...browser.hydration.consoleErrors,
				...browser.hydration.pageErrors,
				...browser.hydration.cspViolations,
				...browser.hydration.hydrationErrors,
			]
				.slice(0, 5)
				.join(' | '),
		})
		checks.push({
			id: 'browser-spa-no-flash',
			category: 'browser',
			name: 'Zero loading flashes on SPA navigation',
			status: browser.spaNoFlash.skipped
				? 'SKIP'
				: browser.spaNoFlash.passed
					? 'PASS'
					: 'FAIL',
			measured: browser.spaNoFlash.skipped
				? 'skipped'
				: `${browser.spaNoFlash.totalFlashes} flashes across ${browser.spaNoFlash.transitionsChecked} transitions`,
			budget: '0 flashes',
			detail: browser.spaNoFlash.detail,
		})
		checks.push({
			id: 'browser-back-forward-scroll',
			category: 'browser',
			name: 'Back/Forward navigation & scroll restoration',
			status: browser.backForwardScroll.skipped
				? 'SKIP'
				: browser.backForwardScroll.passed
					? 'PASS'
					: 'FAIL',
			measured: browser.backForwardScroll.skipped
				? 'skipped'
				: `before=${browser.backForwardScroll.scrollBeforeNav ?? '—'}px, back=${browser.backForwardScroll.scrollAfterBack ?? '—'}px`,
			budget: 'URL + title + scroll restored',
			detail: browser.backForwardScroll.detail,
		})
		checks.push({
			id: 'browser-4x-cpu-nav',
			category: 'browser',
			name: '4x CPU slowdown SPA navigation timing',
			status: browser.cpuNavTiming.skipped
				? 'SKIP'
				: browser.cpuNavTiming.passed
					? 'PASS'
					: 'FAIL',
			measured: browser.cpuNavTiming.skipped
				? 'skipped'
				: `1x median=${browser.cpuNavTiming.normalMedianMs ?? '—'} ms, 4x median=${browser.cpuNavTiming.slowCpu4xMedianMs ?? '—'} ms (p95=${browser.cpuNavTiming.slowCpu4xP95Ms ?? '—'} ms)`,
			budget: '<= 456 ms Redact baseline (target <= 273 ms React baseline)',
			detail: browser.cpuNavTiming.detail,
		})
		checks.push({
			id: 'browser-logout-isolation',
			category: 'browser',
			name: 'Logout & account-switch cache isolation',
			status: browser.logoutAccountSwitchIsolation.skipped
				? 'SKIP'
				: browser.logoutAccountSwitchIsolation.passed
					? 'PASS'
					: 'FAIL',
			measured: browser.logoutAccountSwitchIsolation.skipped
				? 'skipped'
				: `staleFrames=${String(browser.logoutAccountSwitchIsolation.staleFramesDetected)}`,
			budget: '0 stale User A frames rendered',
			detail: browser.logoutAccountSwitchIsolation.detail,
		})
		checks.push({
			id: 'browser-deploy-skew',
			category: 'browser',
			name: 'Deploy-skew `X-Kody-Build` one-shot hard reload',
			status: browser.deploySkewReload.skipped
				? 'SKIP'
				: browser.deploySkewReload.passed
					? 'PASS'
					: 'FAIL',
			measured: browser.deploySkewReload.skipped
				? 'skipped'
				: `reloadedOnce=${String(browser.deploySkewReload.reloadedOnce)}`,
			budget: 'hard reload on build mismatch, no loop',
			detail: browser.deploySkewReload.detail,
		})
		const totalAxe = browser.accessibility.routes.reduce(
			(sum, r) => sum + r.axeViolations.length,
			0,
		)
		const totalFocus = browser.accessibility.routes.reduce(
			(sum, r) => sum + r.focusProblems.length,
			0,
		)
		checks.push({
			id: 'browser-a11y-keyboard',
			category: 'browser',
			name: 'Axe WCAG 2.1 AA & keyboard focus walk',
			status: browser.accessibility.skipped
				? 'SKIP'
				: browser.accessibility.passed
					? 'PASS'
					: 'FAIL',
			measured: browser.accessibility.skipped
				? 'skipped'
				: `${totalAxe} axe violations, ${totalFocus} focus problems (${browser.accessibility.routes.length} routes)`,
			budget: '0 critical/serious axe violations, 0 focus problems',
			detail: browser.accessibility.routes
				.flatMap((r) => [
					...r.axeViolations.map((v) => `${r.path} axe: ${v}`),
					...r.focusProblems.map((p) => `${r.path} focus: ${p}`),
				])
				.slice(0, 5)
				.join(' | '),
		})
	}

	const overallPassed = checks.every((check) => check.status !== 'FAIL')
	return { checks, overallPassed }
}

export function renderValidationMarkdown(report: ValidationRunReport): string {
	const lines: Array<string> = []
	lines.push('# Angular Port Validation Report')
	lines.push('')
	lines.push(
		`Generated by \`tools/angular-validation/run-mvp-validation.ts\` on **${report.timestampIso}**.`,
	)
	lines.push('')
	lines.push('| Field | Value |')
	lines.push('| --- | --- |')
	lines.push(
		`| Overall Verdict | **${report.overallPassed ? 'PASS' : 'FAIL'}** |`,
	)
	lines.push(`| Validation Phase | \`${report.phase}\` |`)
	lines.push(
		`| Branch / Commit | \`${report.gitBranch}\` @ \`${report.gitSha}\` |`,
	)
	lines.push(
		`| Runtime | Node \`${report.nodeVersion}\` / npm \`${report.npmVersion}\` |`,
	)
	lines.push(
		`| Host | ${report.hostCpus} vCPU, ${report.hostMemoryGb} GB RAM |`,
	)
	lines.push(`| Target Origin | \`${report.origin}\` |`)
	lines.push('')

	lines.push('## Summary Gate Table')
	lines.push('')
	lines.push('| Check | Status | Measured | Budget / Target |')
	lines.push('| --- | --- | --- | --- |')
	for (const check of report.checks) {
		lines.push(
			`| ${escapeCell(check.name)} | **${statusBadge(check.status)}** | ${escapeCell(check.measured)} | ${escapeCell(check.budget)} |`,
		)
	}
	lines.push('')

	lines.push('## 1. Build, Bundle Boundary & Worker Footprint')
	lines.push('')
	lines.push('| Metric | Measured | Ceiling / Requirement |')
	lines.push('| --- | --- | --- |')
	lines.push(
		`| Vite build time | ${report.build.viteBuildMs} ms | Clean exit |`,
	)
	lines.push(
		`| Server bundle directory | \`dist/${report.build.serverDirName ?? 'missing'}\` | \`dist/server\` or \`dist/ssr\` |`,
	)
	lines.push(
		`| Wrangler \`Total Upload\` | ${report.build.totalUploadMiB !== null ? `${report.build.totalUploadMiB.toFixed(2)} MiB` : '—'} | < ${report.build.uploadBudgetMiB} MiB |`,
	)
	lines.push(
		`| Wrangler gzip upload (ref) | ${report.build.gzipUploadMiB !== null ? `${report.build.gzipUploadMiB.toFixed(2)} MiB` : '—'} | Informational |`,
	)
	lines.push(
		`| Client JS total gzip | ${report.build.clientJsTotalGzipKb !== null ? `${report.build.clientJsTotalGzipKb.toFixed(1)} KB (${report.build.clientChunkCount} chunks)` : '—'} | Tracked vs Start baseline |`,
	)
	lines.push(
		`| Client largest JS chunk gzip | ${report.build.clientLargestChunkGzipKb !== null ? `${report.build.clientLargestChunkGzipKb.toFixed(1)} KB` : '—'} | Route-split heavy deps |`,
	)
	lines.push(
		`| Non-ASCII (two-byte) SSR modules | ${report.build.twoByteServerModules.length} | 0 (preserve 128 MB V8 heap) |`,
	)
	lines.push('')

	if (report.build.boundaryEnvironments.length > 0) {
		lines.push('### Source Map Boundary Inspection')
		lines.push('')
		lines.push(
			'| Environment | Source Maps | Unique Sources | `@angular/core` Entries |',
		)
		lines.push('| --- | --- | --- | --- |')
		for (const env of report.build.boundaryEnvironments) {
			lines.push(
				`| \`${env.environment}\` | ${env.mapCount} | ${env.totalSources} | ${env.angularCoreCount} |`,
			)
		}
		lines.push('')
	}

	lines.push('## 2. Origin Startup CPU (`wrangler check startup`)')
	lines.push('')
	if (report.startup.skipped) {
		lines.push(
			'_Startup CPU profiling was skipped for this run (`--skip-startup`)._',
		)
	} else {
		lines.push('| Sample | Active CPU (ms) | GC (ms) | Idle (ms) |')
		lines.push('| --- | --- | --- | --- |')
		report.startup.samples.forEach((sample, idx) => {
			lines.push(
				`| Run ${idx + 1} | ${sample.activeMs.toFixed(1)} | ${sample.garbageCollectionMs.toFixed(1)} | ${sample.idleMs.toFixed(1)} |`,
			)
		})
		lines.push('')
		lines.push(
			`**Best active CPU:** ${report.startup.bestActiveMs !== null ? `${report.startup.bestActiveMs.toFixed(1)} ms` : '—'} vs **${report.startup.budgetMs} ms** CI budget (Start+Redact reference: 110 ms local / 186 ms CI).`,
		)
	}
	lines.push('')

	lines.push(
		'## 3. Public SSR, Strict CSP & Anonymous Edge Cache Nonce Rewrite',
	)
	lines.push('')
	lines.push('| Probe | Result |')
	lines.push('| --- | --- |')
	lines.push(
		`| Route | \`${report.publicSsr.route}\` (HTTP ${report.publicSsr.status ?? 'ERR'}) |`,
	)
	lines.push(`| Title | ${escapeCell(report.publicSsr.title)} |`)
	lines.push(
		`| Meta description | ${escapeCell(report.publicSsr.metaDescription)} |`,
	)
	lines.push(`| Canonical URL | ${escapeCell(report.publicSsr.canonicalUrl)} |`)
	lines.push(
		`| \`script-src\` contains \`'unsafe-inline'\` | ${String(report.publicSsr.cspFirstRequest.hasUnsafeInlineInScriptSrc)} (must be \`false\`) |`,
	)
	lines.push(
		`| Request 1 nonce | \`${report.publicSsr.cspFirstRequest.nonce ?? 'missing'}\` (${report.publicSsr.cspFirstRequest.inlineScriptCount} inline scripts, ${report.publicSsr.cspFirstRequest.unmatchedInlineScripts} unmatched) |`,
	)
	lines.push(
		`| Request 2 nonce | \`${report.publicSsr.cspSecondRequest.nonce ?? 'missing'}\` (${report.publicSsr.cspSecondRequest.inlineScriptCount} inline scripts, ${report.publicSsr.cspSecondRequest.unmatchedInlineScripts} unmatched) |`,
	)
	lines.push(
		`| Per-request nonce rotated | ${String(report.publicSsr.nonceRotatedAcrossRequests)} |`,
	)
	lines.push(
		`| Cache headers (req 1 / req 2) | \`${escapeCell(report.publicSsr.firstCacheHeader)}\` / \`${escapeCell(report.publicSsr.secondCacheHeader)}\` |`,
	)
	lines.push(
		`| SSR burst (${report.publicSsr.burstRequests} reqs) | ${report.publicSsr.burstFailures} failures, p50=${report.publicSsr.burstTtfbMedianMs ?? '—'} ms, p95=${report.publicSsr.burstTtfbP95Ms ?? '—'} ms |`,
	)
	lines.push('')

	lines.push('## 4. Retained HTTP Contracts & HEAD Token Protection')
	lines.push('')
	lines.push(
		'| Contract | Method | Path | Expected | Actual | Content-Type | Status |',
	)
	lines.push('| --- | --- | --- | --- | --- | --- | --- |')
	for (const contract of report.httpContracts.results) {
		lines.push(
			`| ${escapeCell(contract.name)} | \`${contract.method}\` | \`${contract.path}\` | ${contract.expectedStatuses.join('/')} | ${contract.actualStatus ?? 'ERR'} | ${escapeCell(contract.contentType)} | **${contract.passed ? 'PASS' : 'FAIL'}** |`,
		)
	}
	lines.push('')

	lines.push('## 5. Authenticated Session, Private SSR & D1 Replica Reads')
	lines.push('')
	if (report.authenticatedSsr.skipped) {
		lines.push('_Authenticated private SSR probes were skipped for this run._')
	} else {
		lines.push(
			`Login status: **${report.authenticatedSsr.loginStatus ?? 'ERR'}** (verified session email: \`${report.authenticatedSsr.sessionEmail ?? 'none'}\`).`,
		)
		lines.push('')
		lines.push(
			'| Route | Status | Cache-Control | `x-kody-round-trips` | `Server-Timing` | Result |',
		)
		lines.push('| --- | --- | --- | --- | --- | --- |')
		for (const route of report.authenticatedSsr.routes) {
			lines.push(
				`| \`${route.path}\` | ${route.status ?? 'ERR'} | ${escapeCell(route.cacheControl)} | ${escapeCell(route.roundTripsHeader)} | ${escapeCell(route.serverTiming)} | **${route.passed ? 'PASS' : 'FAIL'}** |`,
			)
		}
	}
	lines.push('')

	lines.push('## 6. Playwright Headless Browser Verification')
	lines.push('')
	if (report.browser.skipped) {
		lines.push('_Browser verification was skipped (`--skip-browser`)._')
	} else {
		lines.push('| Browser Probe | Status | Evidence |')
		lines.push('| --- | --- | --- |')
		lines.push(
			`| JS-disabled SSR | **${report.browser.jsDisabledSsr.passed ? 'PASS' : 'FAIL'}** | ${report.browser.jsDisabledSsr.textLength} visible chars; title=${escapeCell(report.browser.jsDisabledSsr.title)} |`,
		)
		lines.push(
			`| Hydration & zero console/CSP errors | **${report.browser.hydration.passed ? 'PASS' : 'FAIL'}** | routes=${report.browser.hydration.routesChecked.join(', ') || 'none'}; console=${report.browser.hydration.consoleErrors.length}, page=${report.browser.hydration.pageErrors.length}, csp=${report.browser.hydration.cspViolations.length}, hydration=${report.browser.hydration.hydrationErrors.length} |`,
		)
		lines.push(
			`| Zero loading flashes on SPA nav | **${report.browser.spaNoFlash.skipped ? 'SKIP' : report.browser.spaNoFlash.passed ? 'PASS' : 'FAIL'}** | ${report.browser.spaNoFlash.totalFlashes} flashes / ${report.browser.spaNoFlash.transitionsChecked} transitions |`,
		)
		lines.push(
			`| Back/Forward + scroll restoration | **${report.browser.backForwardScroll.skipped ? 'SKIP' : report.browser.backForwardScroll.passed ? 'PASS' : 'FAIL'}** | before=${report.browser.backForwardScroll.scrollBeforeNav ?? '—'}px, afterBack=${report.browser.backForwardScroll.scrollAfterBack ?? '—'}px |`,
		)
		lines.push(
			`| 4x CPU navigation timing | **${report.browser.cpuNavTiming.skipped ? 'SKIP' : report.browser.cpuNavTiming.passed ? 'PASS' : 'FAIL'}** | 1x median=${report.browser.cpuNavTiming.normalMedianMs ?? '—'} ms; 4x median=${report.browser.cpuNavTiming.slowCpu4xMedianMs ?? '—'} ms (p95=${report.browser.cpuNavTiming.slowCpu4xP95Ms ?? '—'} ms) |`,
		)
		lines.push(
			`| Logout / account-switch isolation | **${report.browser.logoutAccountSwitchIsolation.skipped ? 'SKIP' : report.browser.logoutAccountSwitchIsolation.passed ? 'PASS' : 'FAIL'}** | staleFramesDetected=${String(report.browser.logoutAccountSwitchIsolation.staleFramesDetected)} |`,
		)
		lines.push(
			`| Deploy-skew \`X-Kody-Build\` reload | **${report.browser.deploySkewReload.skipped ? 'SKIP' : report.browser.deploySkewReload.passed ? 'PASS' : 'FAIL'}** | reloadedOnce=${String(report.browser.deploySkewReload.reloadedOnce)} |`,
		)
		lines.push(
			`| Axe WCAG 2.1 AA + keyboard focus | **${report.browser.accessibility.skipped ? 'SKIP' : report.browser.accessibility.passed ? 'PASS' : 'FAIL'}** | ${report.browser.accessibility.routes.map((r) => `${r.path}(axe:${r.axeViolations.length},focus:${r.focusProblems.length},stops:${r.focusStopsChecked})`).join(', ') || 'none'} |`,
		)
	}
	lines.push('')

	const failures = report.checks.filter((check) => check.status === 'FAIL')
	if (failures.length > 0) {
		lines.push('## Failure Diagnostics')
		lines.push('')
		for (const failure of failures) {
			lines.push(`### ${failure.name}`)
			lines.push('')
			lines.push('```text')
			lines.push(failure.detail ?? failure.measured)
			lines.push('```')
			lines.push('')
		}
	}

	return `${lines.join('\n').trimEnd()}\n`
}

export async function writeValidationArtifacts(options: {
	report: ValidationRunReport
	markdownPath: string
	jsonPath: string
}): Promise<void> {
	await mkdir(path.dirname(options.markdownPath), { recursive: true })
	await mkdir(path.dirname(options.jsonPath), { recursive: true })
	await writeFile(
		options.markdownPath,
		renderValidationMarkdown(options.report),
		'utf8',
	)
	await writeFile(
		options.jsonPath,
		`${JSON.stringify(options.report, null, 2)}\n`,
		'utf8',
	)
}
