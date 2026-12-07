#!/usr/bin/env node
import { execFile } from 'node:child_process'
import { availableParallelism, totalmem } from 'node:os'
import path from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { isExecutedDirectly, resolveNpmCommand } from '../node-runtime.ts'
import {
	ORIGIN_STARTUP_CPU_BUDGET_MS,
	resolveBuiltServerDir,
	runBuildAndDryRunCheck,
	runStartupCpuCheck,
} from './build-and-startup.ts'
import { runBrowserVerification } from './browser-probes.ts'
import {
	DEFAULT_PRIMARY_USER,
	loginForSessionCookie,
	migrateAndSeedLocalD1,
	probeAuthenticatedPrivateSsr,
	probePublicSsrAndCache,
	probeRetainedHttpContracts,
	startBuiltWorkerdServer,
	type ManagedWorkerdServer,
} from './http-probes.ts'
import { buildCheckSummaries, writeValidationArtifacts } from './report.ts'
import type {
	AuthenticatedSsrReport,
	BrowserVerificationReport,
	StartupReport,
	ValidationPhase,
	ValidationRunReport,
} from './types.ts'

const execFileAsync = promisify(execFile)
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

const DEFAULT_REPORT_PATH = path.join(
	repoRoot,
	'docs',
	'contributing',
	'performance',
	'angular-port-validation.md',
)
const DEFAULT_JSON_PATH = path.join(
	repoRoot,
	'.tmp',
	'angular-validation',
	'results.json',
)

const usage = `Usage: node tools/angular-validation/run-mvp-validation.ts [options]

Options:
  --phase <wave1|mvp>   Validation scope (default: mvp)
  --skip-build          Reuse existing dist/ instead of running vite build
  --skip-startup        Skip wrangler check startup CPU profiling
  --skip-seed           Skip local D1 migrate & seed
  --skip-browser        Skip Playwright browser verification
  --origin <url>        Probe an already-running local origin instead of spawning workerd
  --persist-to <path>   Custom Wrangler local persistence directory
  --startup-runs <n>    Number of wrangler check startup samples (default: 3)
  --cpu-samples <n>     Number of 1x and 4x CPU nav samples (default: 5)
  --report <path>       Markdown report output path (default: docs/contributing/performance/angular-port-validation.md)
  --json-out <path>     Machine-readable JSON output path (default: .tmp/angular-validation/results.json)
  --help                Show this help`

async function readGitMeta(): Promise<{ sha: string; branch: string }> {
	try {
		const [{ stdout: sha }, { stdout: branch }] = await Promise.all([
			execFileAsync('git', ['rev-parse', '--short', 'HEAD'], { cwd: repoRoot }),
			execFileAsync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
				cwd: repoRoot,
			}),
		])
		return { sha: sha.trim(), branch: branch.trim() }
	} catch {
		return { sha: 'unknown', branch: 'unknown' }
	}
}

async function readNpmVersion(): Promise<string> {
	try {
		const { stdout } = await execFileAsync(resolveNpmCommand(), ['-v'], {
			cwd: repoRoot,
		})
		return stdout.trim()
	} catch {
		return 'unknown'
	}
}

function emptySkippedBrowserReport(): BrowserVerificationReport {
	return {
		skipped: true,
		passed: true,
		jsDisabledSsr: { passed: true, title: null, textLength: 0 },
		hydration: {
			passed: true,
			routesChecked: [],
			consoleErrors: [],
			pageErrors: [],
			cspViolations: [],
			hydrationErrors: [],
		},
		spaNoFlash: {
			skipped: true,
			passed: true,
			transitionsChecked: 0,
			totalFlashes: 0,
		},
		backForwardScroll: {
			skipped: true,
			passed: true,
			scrollBeforeNav: null,
			scrollAfterBack: null,
		},
		cpuNavTiming: {
			skipped: true,
			passed: true,
			normalMedianMs: null,
			slowCpu4xMedianMs: null,
			slowCpu4xP95Ms: null,
			samplesNormal: [],
			samples4x: [],
		},
		logoutAccountSwitchIsolation: {
			skipped: true,
			passed: true,
			staleFramesDetected: false,
		},
		deploySkewReload: {
			skipped: true,
			passed: true,
			reloadedOnce: false,
		},
		accessibility: {
			skipped: true,
			passed: true,
			routes: [],
		},
	}
}

export async function runMvpValidation(
	argv: ReadonlyArray<string> = process.argv.slice(2),
): Promise<ValidationRunReport> {
	const { values } = parseArgs({
		args: [...argv],
		options: {
			phase: { type: 'string', default: 'mvp' },
			'skip-build': { type: 'boolean', default: false },
			'skip-startup': { type: 'boolean', default: false },
			'skip-seed': { type: 'boolean', default: false },
			'skip-browser': { type: 'boolean', default: false },
			origin: { type: 'string' },
			'persist-to': { type: 'string' },
			'startup-runs': { type: 'string', default: '3' },
			'cpu-samples': { type: 'string', default: '5' },
			report: { type: 'string', default: DEFAULT_REPORT_PATH },
			'json-out': { type: 'string', default: DEFAULT_JSON_PATH },
			help: { type: 'boolean', default: false },
		},
	})

	if (values.help) {
		console.log(usage)
		process.exit(0)
	}

	const phase: ValidationPhase = values.phase === 'wave1' ? 'wave1' : 'mvp'
	const startupRuns = Math.max(
		1,
		Number.parseInt(values['startup-runs'] ?? '3', 10) || 3,
	)
	const cpuSamples = Math.max(
		1,
		Number.parseInt(values['cpu-samples'] ?? '5', 10) || 5,
	)
	const reportPath = path.resolve(values.report ?? DEFAULT_REPORT_PATH)
	const jsonPath = path.resolve(values['json-out'] ?? DEFAULT_JSON_PATH)

	const [{ sha, branch }, npmVersion] = await Promise.all([
		readGitMeta(),
		readNpmVersion(),
	])

	console.log(
		`=== Kody Angular Validation (phase=${phase}, branch=${branch}@${sha}) ===`,
	)

	// Step 1: Build + bundle boundary + wrangler deploy --dry-run
	const build = await runBuildAndDryRunCheck({
		skipBuild: values['skip-build'],
	})

	// Step 2: Startup CPU check
	let startup: StartupReport
	if (values['skip-startup']) {
		startup = {
			skipped: true,
			passed: true,
			budgetMs: ORIGIN_STARTUP_CPU_BUDGET_MS,
			bestActiveMs: null,
			samples: [],
		}
	} else if (!build.viteBuildPassed) {
		startup = {
			skipped: false,
			passed: false,
			budgetMs: ORIGIN_STARTUP_CPU_BUDGET_MS,
			bestActiveMs: null,
			samples: [],
			error: 'Skipped startup check because vite build failed.',
		}
	} else {
		startup = await runStartupCpuCheck({
			runs: startupRuns,
			budgetMs: ORIGIN_STARTUP_CPU_BUDGET_MS,
		})
	}

	// Step 3: Migrate & seed local D1 + boot local workerd (unless --origin provided)
	let managedServer: ManagedWorkerdServer | null = null
	let origin = values.origin?.replace(/\/$/, '') ?? ''
	let serverBootError: string | null = null

	try {
		if (!values['skip-seed'] && !values.origin) {
			await migrateAndSeedLocalD1({
				persistTo: values['persist-to'],
			})
		}

		if (!origin) {
			const serverDir = resolveBuiltServerDir()
			if (!serverDir) {
				throw new Error(
					'Built server directory (dist/server or dist/ssr) not found; cannot boot workerd.',
				)
			}
			managedServer = await startBuiltWorkerdServer({
				wranglerConfigPath: serverDir.wranglerConfigPath,
				persistTo: values['persist-to'],
			})
			origin = managedServer.origin
		}
	} catch (error) {
		serverBootError = error instanceof Error ? error.message : String(error)
		console.error(`Failed to prepare local workerd: ${serverBootError}`)
	}

	// Step 4: Live HTTP & Browser probes
	let publicSsr = await (origin && !serverBootError
		? probePublicSsrAndCache({ origin, route: '/', burstCount: 20 })
		: Promise.resolve({
				passed: false,
				error: serverBootError ?? 'No live origin available',
				route: '/',
				status: null,
				htmlBytes: 0,
				title: null,
				metaDescription: null,
				canonicalUrl: null,
				hasVisibleBodyText: false,
				cspFirstRequest: {
					present: false,
					rawHeader: null,
					scriptSrc: null,
					hasSelfInScriptSrc: false,
					hasUnsafeInlineInScriptSrc: false,
					nonce: null,
					inlineScriptCount: 0,
					unmatchedInlineScripts: 0,
				},
				cspSecondRequest: {
					present: false,
					rawHeader: null,
					scriptSrc: null,
					hasSelfInScriptSrc: false,
					hasUnsafeInlineInScriptSrc: false,
					nonce: null,
					inlineScriptCount: 0,
					unmatchedInlineScripts: 0,
				},
				nonceRotatedAcrossRequests: false,
				secondRequestNonceMatchesAllScripts: false,
				firstCacheHeader: null,
				secondCacheHeader: null,
				burstRequests: 0,
				burstFailures: 1,
				burstTtfbMedianMs: null,
				burstTtfbP95Ms: null,
			}))

	let authCookie: string | null = null
	let loginStatus: number | null = null
	if (origin && !serverBootError) {
		try {
			const login = await loginForSessionCookie({
				origin,
				email: DEFAULT_PRIMARY_USER.email,
				password: DEFAULT_PRIMARY_USER.password,
			})
			loginStatus = login.status
			authCookie = login.cookieHeader
		} catch {
			loginStatus = null
			authCookie = null
		}
	}

	const httpContracts =
		origin && !serverBootError
			? await probeRetainedHttpContracts({ origin, authCookie })
			: {
					passed: false,
					results: [
						{
							name: 'workerd boot',
							method: 'GET' as const,
							path: '/health',
							expectedStatuses: [200],
							actualStatus: null,
							contentType: null,
							passed: false,
							detail: serverBootError ?? 'No live origin available',
						},
					],
				}

	let authenticatedSsr: AuthenticatedSsrReport
	if (!origin || serverBootError) {
		authenticatedSsr = {
			skipped: phase === 'wave1',
			passed: phase === 'wave1',
			loginStatus,
			sessionEmail: null,
			error: serverBootError ?? 'No live origin available',
			routes: [],
		}
	} else if (phase === 'wave1') {
		authenticatedSsr = {
			skipped: true,
			passed: true,
			loginStatus,
			sessionEmail: null,
			routes: [],
		}
	} else {
		authenticatedSsr = await probeAuthenticatedPrivateSsr({
			origin,
			cookieHeader: authCookie,
			loginStatus,
			expectedUsername: DEFAULT_PRIMARY_USER.username,
			routes: [
				'/account',
				`/@${DEFAULT_PRIMARY_USER.username}/-/overview`,
				`/@${DEFAULT_PRIMARY_USER.username}/-/credentials`,
			],
		})
	}

	let browser: BrowserVerificationReport
	if (values['skip-browser']) {
		browser = emptySkippedBrowserReport()
	} else if (!origin || serverBootError) {
		browser = {
			...emptySkippedBrowserReport(),
			skipped: false,
			passed: false,
			error: serverBootError ?? 'No live origin available',
		}
	} else {
		const a11yRoutes =
			phase === 'wave1'
				? ['/', '/dev/ui']
				: [
						'/',
						'/pricing',
						'/dev/ui',
						'/account',
						`/@${DEFAULT_PRIMARY_USER.username}/-/overview`,
						`/@${DEFAULT_PRIMARY_USER.username}/-/credentials`,
					]
		const spaRoutes =
			phase === 'wave1'
				? ['/']
				: [
						`/@${DEFAULT_PRIMARY_USER.username}/-/overview`,
						`/@${DEFAULT_PRIMARY_USER.username}/-/credentials`,
					]
		browser = await runBrowserVerification({
			origin,
			phase,
			authCookie,
			spaRoutes,
			a11yRoutes,
			cpuSamples,
		})
	}

	if (managedServer) {
		await managedServer.stop()
	}

	const baseReport = {
		timestampIso: new Date().toISOString(),
		phase,
		gitSha: sha,
		gitBranch: branch,
		nodeVersion: process.version,
		npmVersion,
		hostCpus: availableParallelism(),
		hostMemoryGb: Number((totalmem() / (1024 * 1024 * 1024)).toFixed(1)),
		origin: origin || 'unavailable',
		build,
		startup,
		publicSsr,
		httpContracts,
		authenticatedSsr,
		browser,
	}

	const { checks, overallPassed } = buildCheckSummaries(baseReport)
	const fullReport: ValidationRunReport = {
		...baseReport,
		checks,
		overallPassed,
	}

	await writeValidationArtifacts({
		report: fullReport,
		markdownPath: reportPath,
		jsonPath,
	})

	console.log('\n=== Validation Summary ===')
	for (const check of checks) {
		console.log(`[${check.status}] ${check.name} -> ${check.measured}`)
		if (check.status === 'FAIL' && check.detail) {
			console.log(`       ${check.detail.slice(0, 300)}`)
		}
	}
	console.log(`\nReport written to: ${reportPath}`)
	console.log(`JSON written to:   ${jsonPath}`)

	if (!overallPassed) {
		process.exitCode = 1
	}
	return fullReport
}

if (isExecutedDirectly(import.meta.url)) {
	await runMvpValidation()
}
