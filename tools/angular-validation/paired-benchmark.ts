import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import {
	cp,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises'
import { cpus, tmpdir, totalmem } from 'node:os'
import path from 'node:path'
import { parseArgs, promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import getPort from 'get-port'
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright'
import {
	sessionWindowMaxCls,
	type LayoutShiftEntry,
} from '../app-perf/analysis.ts'
import { parseStartupProfileSummary } from '../check-worker-startup-time.ts'
import { parseJsonc } from '../ci/resource-utils.ts'
import { playwrightCookiesFromHeader } from '../control-kody/browse.ts'
import {
	envWithNodeHeapFloor,
	isExecutedDirectly,
	resolveNpmCommand,
} from '../node-runtime.ts'
import { findTwoByteOriginServerModules } from '../origin-vite-startup-build.ts'
import {
	formatExecError,
	parseWranglerDryRunUpload,
	resolveBuiltServerDir,
} from './build-and-startup.ts'
import {
	DEFAULT_COMPANION_USER,
	DEFAULT_PRIMARY_USER,
	loginForSessionCookie,
} from './http-probes.ts'
import type { StartupSample } from './types.ts'

const execFileAsync = promisify(execFile)
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const SLIM_ORIGIN_ENTRY = './src/production-worker.ts'
const DEFAULT_BASELINE_DIR = '/tmp/kody-start-baseline'
const DEFAULT_REPORT_PATH = path.join(
	repoRoot,
	'docs',
	'contributing',
	'performance',
	'angular-vs-start-benchmark.md',
)
const DEFAULT_JSON_PATH = path.join(
	repoRoot,
	'.tmp',
	'paired-benchmark',
	'results.json',
)

export const SSR_BENCHMARK_ROUTES = [
	{ path: '/', auth: false },
	{ path: '/pricing', auth: false },
	{ path: '/docs', auth: false },
	{ path: '/account', auth: true },
	{ path: '/@kody/-/overview', auth: true },
	{ path: '/@kody/-/credentials', auth: true },
] as const

export const HYDRATION_BENCHMARK_ROUTES = [
	{ path: '/', auth: false },
	{ path: '/account', auth: true },
] as const

export type ArmId = 'A' | 'B'

export type ArmConfig = {
	id: ArmId
	label: string
	rootDir: string
	distRoot: string
	gitSha: string
	branch: string
}

export type BootstrapStat = {
	n: number
	median: number | null
	p95: number | null
	min: number | null
	max: number | null
	ciLow: number | null
	ciHigh: number | null
	samples: Array<number>
}

export type BootstrapDelta = {
	deltaMedian: number | null
	pctChange: number | null
	ciLow: number | null
	ciHigh: number | null
}

export type BuildFootprintMetrics = {
	serverDirName: 'server' | 'ssr' | null
	totalUploadMiB: number | null
	gzipUploadMiB: number | null
	serverEntryFile: string | null
	serverEntryRawKb: number | null
	serverEntryGzipKb: number | null
	serverTotalRawKb: number | null
	serverTotalGzipKb: number | null
	serverFileCount: number
	clientJsTotalGzipKb: number | null
	clientJsLargestChunkGzipKb: number | null
	clientJsChunkCount: number
	twoByteServerModulesCount: number
	routeClientJsGzipKb: Record<string, number | null>
	routeClientJsFiles: Record<string, number>
}

export type StartupCpuBenchmark = {
	samples: Array<StartupSample>
	bestOfFirst3Ms: number | null
	bestOfAllMs: number | null
	activeStats: BootstrapStat
}

export type SsrRouteBenchmark = {
	path: string
	auth: boolean
	statuses: Array<number>
	htmlBytesMedian: number | null
	ttfbMs: BootstrapStat
}

export type SpaNavBenchmark = {
	fromToPair: [string, string]
	cpu1xMs: BootstrapStat
	cpu4xMs: BootstrapStat
	transitionsChecked: number
	totalLoadingFlashes: number
}

export type HydrationSample = {
	fcpMs: number | null
	lcpMs: number | null
	cls: number
	tbtMs: number
	timeToHydratedMs: number | null
	cdpScriptDurationMs: number | null
	cdpTaskDurationMs: number | null
	cdpLayoutDurationMs: number | null
	jsGzipKb: number
	jsFileCount: number
}

export type HydrationProfileSummary = {
	route: string
	profile: 'desktop' | 'mobile'
	fcpMs: BootstrapStat
	lcpMs: BootstrapStat
	cls: BootstrapStat
	tbtMs: BootstrapStat
	timeToHydratedMs: BootstrapStat
	cdpScriptDurationMs: BootstrapStat
	cdpTaskDurationMs: BootstrapStat
	jsGzipKb: BootstrapStat
}

export type MemorySoakRun = {
	transitions: number
	filterOperations: number
	baselineHeapMb: number
	midHeapMb: number
	finalHeapMb: number
	heapDeltaMb: number
	baselineDomNodes: number
	midDomNodes: number
	finalDomNodes: number
	domNodeDelta: number
}

export type MemorySoakBenchmark = {
	runs: Array<MemorySoakRun>
	baselineHeapMb: BootstrapStat
	finalHeapMb: BootstrapStat
	heapDeltaMb: BootstrapStat
	baselineDomNodes: BootstrapStat
	finalDomNodes: BootstrapStat
	domNodeDelta: BootstrapStat
}

export type ArmBenchmarkReport = {
	id: ArmId
	label: string
	branch: string
	gitSha: string
	build: BuildFootprintMetrics
	startup: StartupCpuBenchmark
	ssrRoutes: Record<string, SsrRouteBenchmark>
	spaNav: SpaNavBenchmark
	hydration: Record<string, HydrationProfileSummary>
	memorySoak: MemorySoakBenchmark
}

export type PairedBenchmarkReport = {
	timestampIso: string
	nodeVersion: string
	npmVersion: string
	hostCpus: number
	hostMemoryGb: number
	lighthouseAvailable: boolean
	rounds: number
	schedule: Array<ArmId>
	startupRounds: number
	bootstrapIterations: number
	armA: ArmBenchmarkReport
	armB: ArmBenchmarkReport
}

/**
 * Deterministic Mulberry32 PRNG for reproducible bootstrap confidence intervals.
 */
export function createMulberry32(seed: number): () => number {
	let state = seed >>> 0
	return () => {
		state = (state + 0x6d2b79f5) >>> 0
		let t = Math.imul(state ^ (state >>> 15), 1 | state)
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296
	}
}

export function roundTo(value: number, decimals = 2): number {
	const factor = 10 ** decimals
	return Math.round(value * factor) / factor
}

export function computeMedian(values: ReadonlyArray<number>): number | null {
	if (values.length === 0) return null
	const sorted = [...values].sort((a, b) => a - b)
	const mid = Math.floor(sorted.length / 2)
	if (sorted.length % 2 === 1) {
		return sorted[mid]!
	}
	return (sorted[mid - 1]! + sorted[mid]!) / 2
}

export function computeQuantile(
	values: ReadonlyArray<number>,
	quantile: number,
): number | null {
	if (values.length === 0) return null
	const sorted = [...values].sort((a, b) => a - b)
	const pos = (sorted.length - 1) * Math.min(1, Math.max(0, quantile))
	const lo = Math.floor(pos)
	const hi = Math.ceil(pos)
	if (lo === hi) return sorted[lo]!
	const frac = pos - lo
	return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * frac
}

export function computeBootstrapMedianCi(
	values: ReadonlyArray<number>,
	options?: { iterations?: number; alpha?: number; seed?: number },
): BootstrapStat {
	const finite = values.filter((v) => Number.isFinite(v))
	if (finite.length === 0) {
		return {
			n: 0,
			median: null,
			p95: null,
			min: null,
			max: null,
			ciLow: null,
			ciHigh: null,
			samples: [],
		}
	}
	const iterations = options?.iterations ?? 2000
	const alpha = options?.alpha ?? 0.05
	const rng = createMulberry32(options?.seed ?? 0x5eed1234)
	const sorted = [...finite].sort((a, b) => a - b)
	const med = computeMedian(sorted)!
	const p95 = computeQuantile(sorted, 0.95)!

	if (finite.length === 1) {
		const single = roundTo(med, 3)
		return {
			n: 1,
			median: single,
			p95: single,
			min: single,
			max: single,
			ciLow: single,
			ciHigh: single,
			samples: [single],
		}
	}

	const bootMedians: Array<number> = []
	const n = finite.length
	const resample = Array.from({ length: n }, () => 0)
	for (let iter = 0; iter < iterations; iter += 1) {
		for (let i = 0; i < n; i += 1) {
			resample[i] = finite[Math.floor(rng() * n)]!
		}
		bootMedians.push(computeMedian(resample)!)
	}
	const ciLow = computeQuantile(bootMedians, alpha / 2)!
	const ciHigh = computeQuantile(bootMedians, 1 - alpha / 2)!
	return {
		n,
		median: roundTo(med, 3),
		p95: roundTo(p95, 3),
		min: roundTo(sorted[0]!, 3),
		max: roundTo(sorted[sorted.length - 1]!, 3),
		ciLow: roundTo(ciLow, 3),
		ciHigh: roundTo(ciHigh, 3),
		samples: finite.map((v) => roundTo(v, 3)),
	}
}

export function computeBootstrapDeltaCi(
	samplesA: ReadonlyArray<number>,
	samplesB: ReadonlyArray<number>,
	options?: { iterations?: number; alpha?: number; seed?: number },
): BootstrapDelta {
	const a = samplesA.filter((v) => Number.isFinite(v))
	const b = samplesB.filter((v) => Number.isFinite(v))
	if (a.length === 0 || b.length === 0) {
		return { deltaMedian: null, pctChange: null, ciLow: null, ciHigh: null }
	}
	const medA = computeMedian(a)!
	const medB = computeMedian(b)!
	const deltaMedian = medB - medA
	const pctChange = medA !== 0 ? ((medB - medA) / medA) * 100 : null

	const iterations = options?.iterations ?? 2000
	const alpha = options?.alpha ?? 0.05
	const rng = createMulberry32(options?.seed ?? 0x9e3779b9)

	const deltas: Array<number> = []
	const resA = Array.from({ length: a.length }, () => 0)
	const resB = Array.from({ length: b.length }, () => 0)
	for (let iter = 0; iter < iterations; iter += 1) {
		for (let i = 0; i < a.length; i += 1) {
			resA[i] = a[Math.floor(rng() * a.length)]!
		}
		for (let i = 0; i < b.length; i += 1) {
			resB[i] = b[Math.floor(rng() * b.length)]!
		}
		deltas.push(computeMedian(resB)! - computeMedian(resA)!)
	}
	return {
		deltaMedian: roundTo(deltaMedian, 3),
		pctChange: pctChange === null ? null : roundTo(pctChange, 1),
		ciLow: roundTo(computeQuantile(deltas, alpha / 2)!, 3),
		ciHigh: roundTo(computeQuantile(deltas, 1 - alpha / 2)!, 3),
	}
}

/**
 * Counterbalanced ABBA alternating schedule (e.g. 3 rounds -> A, B, B, A, A, B)
 * so neither arm systematically suffers cold-machine or thermal drift bias.
 */
export function buildAlternatingSchedule(rounds: number): Array<ArmId> {
	const schedule: Array<ArmId> = []
	for (let r = 0; r < rounds; r += 1) {
		if (r % 2 === 0) {
			schedule.push('A', 'B')
		} else {
			schedule.push('B', 'A')
		}
	}
	return schedule
}

export function sanitizeBenchmarkText(text: string): string {
	return text
		.replace(/\/home\/[^\s)'"`]+/g, '<workspace>')
		.replace(/\/tmp\/[^\s)'"`]+/g, '<tmp>')
		.replace(
			/http:\/\/(?:localhost|127\.0\.0\.1):\d+/g,
			'http://localhost:<port>',
		)
}

export function formatStat(
	stat: BootstrapStat,
	unit: string,
	decimals = 1,
): string {
	if (stat.median === null) return 'n/a'
	const med = stat.median.toFixed(decimals)
	const suffix = unit ? ` ${unit}` : ''
	if (stat.ciLow === null || stat.ciHigh === null || stat.n < 2) {
		return `${med}${suffix}`
	}
	return `${med}${suffix} [${stat.ciLow.toFixed(decimals)}, ${stat.ciHigh.toFixed(decimals)}]`
}

export function formatDelta(
	delta: BootstrapDelta,
	unit: string,
	decimals = 1,
): string {
	if (delta.deltaMedian === null) return 'n/a'
	const sign = delta.deltaMedian > 0 ? '+' : ''
	const suffix = unit ? ` ${unit}` : ''
	const pct =
		delta.pctChange === null
			? ''
			: ` (${delta.pctChange > 0 ? '+' : ''}${delta.pctChange.toFixed(1)}%)`
	const ci =
		delta.ciLow === null || delta.ciHigh === null
			? ''
			: ` [${delta.ciLow > 0 ? '+' : ''}${delta.ciLow.toFixed(decimals)}, ${delta.ciHigh > 0 ? '+' : ''}${delta.ciHigh.toFixed(decimals)}]`
	return `${sign}${delta.deltaMedian.toFixed(decimals)}${suffix}${pct}${ci}`
}

function formatScalarDelta(
	a: number | null,
	b: number | null,
	unit: string,
	decimals = 2,
): string {
	if (a === null || b === null) return 'n/a'
	const diff = b - a
	const sign = diff > 0 ? '+' : ''
	const suffix = unit ? ` ${unit}` : ''
	const pct =
		a !== 0
			? ` (${((diff / a) * 100 > 0 ? '+' : '') + ((diff / a) * 100).toFixed(1)}%)`
			: ''
	return `${sign}${diff.toFixed(decimals)}${suffix}${pct}`
}

function resolveArmBinary(armRoot: string, binName: string): string {
	const candidate = path.join(armRoot, 'node_modules', '.bin', binName)
	if (existsSync(candidate)) return candidate
	return path.join(repoRoot, 'node_modules', '.bin', binName)
}

function resolveChromiumExecutablePath(
	defaultPath: string,
): string | undefined {
	if (existsSync(defaultPath)) return defaultPath
	const searchDirs = [
		process.env.PLAYWRIGHT_BROWSERS_PATH,
		'/opt/ms-playwright',
	].filter((dir): dir is string => Boolean(dir && existsSync(dir)))
	for (const baseDir of searchDirs) {
		const entries = readdirSync(baseDir, { withFileTypes: true })
			.filter(
				(entry) => entry.isDirectory() && entry.name.startsWith('chromium-'),
			)
			.map((entry) => entry.name)
			.sort()
			.reverse()
		for (const entry of entries) {
			for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
				const candidate = path.join(baseDir, entry, rel)
				if (existsSync(candidate)) return candidate
			}
		}
	}
	return undefined
}

async function walkFiles(dir: string): Promise<Array<string>> {
	if (!existsSync(dir)) return []
	const out: Array<string> = []
	const entries = await readdir(dir, { withFileTypes: true })
	for (const entry of entries) {
		const full = path.join(dir, entry.name)
		if (entry.isDirectory()) {
			out.push(...(await walkFiles(full)))
		} else {
			out.push(full)
		}
	}
	return out
}

async function buildArmSlimOrigin(
	arm: ArmConfig,
	log: (msg: string) => void,
): Promise<void> {
	const workerDir = path.join(arm.rootDir, 'packages', 'worker')
	const tempWrangler = path.join(
		workerDir,
		'wrangler-paired-benchmark.generated.json',
	)
	const committedConfig = parseJsonc<Record<string, unknown>>(
		await readFile(path.join(workerDir, 'wrangler.jsonc'), 'utf8'),
	)
	await writeFile(
		tempWrangler,
		`${JSON.stringify({ ...committedConfig, main: SLIM_ORIGIN_ENTRY })}\n`,
	)
	log(
		`[${arm.id}:${arm.label}] Building slim production-worker.ts origin bundle...`,
	)
	try {
		await execFileAsync(resolveArmBinary(arm.rootDir, 'vite'), ['build'], {
			cwd: arm.rootDir,
			env: {
				...envWithNodeHeapFloor(process.env),
				KODY_WRANGLER_CONFIG: tempWrangler,
				KODY_APP_COMMIT_SHA: arm.gitSha,
			},
			maxBuffer: 64 * 1024 * 1024,
		})
	} finally {
		await rm(tempWrangler, { force: true })
		await rm(path.join(arm.rootDir, '.wrangler', 'deploy', 'config.json'), {
			force: true,
		})
	}
}

async function measureBuildFootprint(
	arm: ArmConfig,
	log: (msg: string) => void,
): Promise<BuildFootprintMetrics> {
	await rm(path.join(arm.rootDir, '.wrangler', 'deploy', 'config.json'), {
		force: true,
	})
	const serverInfo = resolveBuiltServerDir(arm.distRoot)
	if (!serverInfo || !existsSync(serverInfo.wranglerConfigPath)) {
		throw new Error(
			`[${arm.id}] Built server wrangler.json missing under ${arm.distRoot}`,
		)
	}

	// 1. Wrangler deploy --dry-run
	const dryRunOutDir = await mkdtemp(
		path.join(tmpdir(), `kody-bench-dry-${arm.id}-`),
	)
	let totalUploadMiB: number | null = null
	let gzipUploadMiB: number | null = null
	log(`[${arm.id}] Measuring wrangler deploy --dry-run upload size...`)
	try {
		const { stdout, stderr } = await execFileAsync(
			resolveArmBinary(arm.rootDir, 'wrangler'),
			[
				'deploy',
				'--dry-run',
				'--outdir',
				dryRunOutDir,
				'--config',
				path.basename(serverInfo.wranglerConfigPath),
			],
			{
				cwd: serverInfo.dirPath,
				env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
				maxBuffer: 64 * 1024 * 1024,
			},
		)
		const parsed = parseWranglerDryRunUpload(`${stdout}\n${stderr}`)
		if (parsed) {
			totalUploadMiB = parsed.totalUploadMiB
			gzipUploadMiB = parsed.gzipUploadMiB
		}
	} finally {
		await rm(dryRunOutDir, { recursive: true, force: true })
	}

	// 2. Server entry & total server JS sizes
	const builtWrangler = JSON.parse(
		await readFile(serverInfo.wranglerConfigPath, 'utf8'),
	) as { main?: string }
	const serverEntryFile = builtWrangler.main ?? 'index.js'
	const serverEntryPath = path.join(serverInfo.dirPath, serverEntryFile)
	let serverEntryRawKb: number | null = null
	let serverEntryGzipKb: number | null = null
	if (existsSync(serverEntryPath)) {
		const buf = await readFile(serverEntryPath)
		serverEntryRawKb = roundTo(buf.byteLength / 1024, 1)
		serverEntryGzipKb = roundTo(
			gzipSync(buf, { level: 9 }).byteLength / 1024,
			1,
		)
	}

	const serverJsFiles = (await walkFiles(serverInfo.dirPath)).filter(
		(file) => file.endsWith('.js') || file.endsWith('.mjs'),
	)
	let serverTotalRawBytes = 0
	let serverTotalGzipBytes = 0
	const twoByteCandidates: Array<{ name: string; source: string }> = []
	for (const file of serverJsFiles) {
		const buf = await readFile(file)
		serverTotalRawBytes += buf.byteLength
		serverTotalGzipBytes += gzipSync(buf, { level: 9 }).byteLength
		twoByteCandidates.push({
			name: path.basename(file),
			source: buf.toString('utf8'),
		})
	}
	const twoByteServerModules = findTwoByteOriginServerModules(twoByteCandidates)

	// 3. Client JS total build gzip
	const clientDir = path.join(arm.distRoot, 'client')
	const clientJsFiles = (await walkFiles(clientDir)).filter(
		(file) => file.endsWith('.js') || file.endsWith('.mjs'),
	)
	let clientTotalGzipBytes = 0
	let clientLargestGzipBytes = 0
	for (const file of clientJsFiles) {
		const buf = await readFile(file)
		const gz = gzipSync(buf, { level: 9 }).byteLength
		clientTotalGzipBytes += gz
		if (gz > clientLargestGzipBytes) clientLargestGzipBytes = gz
	}

	return {
		serverDirName: serverInfo.dirName,
		totalUploadMiB,
		gzipUploadMiB,
		serverEntryFile,
		serverEntryRawKb,
		serverEntryGzipKb,
		serverTotalRawKb: roundTo(serverTotalRawBytes / 1024, 1),
		serverTotalGzipKb: roundTo(serverTotalGzipBytes / 1024, 1),
		serverFileCount: serverJsFiles.length,
		clientJsTotalGzipKb:
			clientJsFiles.length > 0 ? roundTo(clientTotalGzipBytes / 1024, 1) : null,
		clientJsLargestChunkGzipKb:
			clientJsFiles.length > 0
				? roundTo(clientLargestGzipBytes / 1024, 1)
				: null,
		clientJsChunkCount: clientJsFiles.length,
		twoByteServerModulesCount: twoByteServerModules.length,
		routeClientJsGzipKb: {},
		routeClientJsFiles: {},
	}
}

async function runSingleStartupSample(
	arm: ArmConfig,
	profileDir: string,
	sampleIndex: number,
): Promise<StartupSample> {
	const serverInfo = resolveBuiltServerDir(arm.distRoot)
	if (!serverInfo || !existsSync(serverInfo.wranglerConfigPath)) {
		throw new Error(
			`[${arm.id}] Missing built wrangler.json under ${arm.distRoot}`,
		)
	}
	await rm(path.join(arm.rootDir, '.wrangler', 'deploy', 'config.json'), {
		force: true,
	})
	const outfile = path.join(profileDir, `${arm.id}-${sampleIndex}.cpuprofile`)
	let lastErr: unknown = null
	for (let attempt = 0; attempt < 3; attempt += 1) {
		try {
			const { stdout, stderr } = await execFileAsync(
				resolveArmBinary(arm.rootDir, 'wrangler'),
				[
					'check',
					'startup',
					'--outfile',
					outfile,
					'--config',
					path.basename(serverInfo.wranglerConfigPath),
				],
				{
					cwd: serverInfo.dirPath,
					env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
					maxBuffer: 64 * 1024 * 1024,
				},
			)
			const summary = parseStartupProfileSummary(`${stdout}\n${stderr}`)
			if (!summary) {
				throw new Error(
					`[${arm.id}] Could not parse wrangler check startup output:\n${stdout}\n${stderr}`,
				)
			}
			return summary
		} catch (error) {
			lastErr = error
			const msg = formatExecError(error)
			if (!/startup profiling timed out/i.test(msg) || attempt === 2) {
				throw error
			}
		}
	}
	throw lastErr ?? new Error(`[${arm.id}] Startup check produced no sample`)
}

async function measureAlternatingStartupCpu(
	armA: ArmConfig,
	armB: ArmConfig,
	rounds: number,
	bootstrapIterations: number,
	log: (msg: string) => void,
): Promise<{ A: StartupCpuBenchmark; B: StartupCpuBenchmark }> {
	const profileDir = await mkdtemp(path.join(tmpdir(), 'kody-bench-startup-'))
	const samples: Record<ArmId, Array<StartupSample>> = { A: [], B: [] }
	const schedule = buildAlternatingSchedule(rounds)
	try {
		for (let i = 0; i < schedule.length; i += 1) {
			const armId = schedule[i]!
			const arm = armId === 'A' ? armA : armB
			const armSampleNum = samples[armId].length + 1
			log(
				`[startup ${i + 1}/${schedule.length}] ${arm.id} (${arm.label}) sample ${armSampleNum}/${rounds}...`,
			)
			const sample = await runSingleStartupSample(arm, profileDir, i)
			samples[armId].push(sample)
		}
	} finally {
		await rm(profileDir, { recursive: true, force: true })
	}

	const summarize = (list: Array<StartupSample>): StartupCpuBenchmark => {
		const actives = list.map((s) => s.activeMs)
		const first3 = actives.slice(0, 3)
		return {
			samples: list,
			bestOfFirst3Ms:
				first3.length > 0 ? roundTo(Math.min(...first3), 1) : null,
			bestOfAllMs: actives.length > 0 ? roundTo(Math.min(...actives), 1) : null,
			activeStats: computeBootstrapMedianCi(actives, {
				iterations: bootstrapIterations,
				seed: 0x1001,
			}),
		}
	}

	return { A: summarize(samples.A), B: summarize(samples.B) }
}

async function prepareIdenticalSeededD1(
	masterPersistDir: string,
	log: (msg: string) => void,
): Promise<void> {
	await rm(masterPersistDir, { recursive: true, force: true })
	await mkdir(masterPersistDir, { recursive: true })
	const env = { ...process.env, WRANGLER_PERSIST_TO: masterPersistDir }

	log(`Migrating shared master D1 at ${masterPersistDir}...`)
	await execFileAsync(resolveNpmCommand(), ['run', 'migrate:local'], {
		cwd: repoRoot,
		env,
		maxBuffer: 32 * 1024 * 1024,
	})

	log('Seeding shared master D1 with primary + companion users...')
	await execFileAsync(
		process.execPath,
		[
			path.join(repoRoot, 'tools', 'seed-test-data.ts'),
			'--local',
			'--persist-to',
			masterPersistDir,
			'--email',
			DEFAULT_PRIMARY_USER.email,
			'--username',
			DEFAULT_PRIMARY_USER.username,
			'--password',
			DEFAULT_PRIMARY_USER.password,
			'--admin',
			'--member-email',
			DEFAULT_COMPANION_USER.email,
		],
		{
			cwd: repoRoot,
			env,
			maxBuffer: 32 * 1024 * 1024,
		},
	)
}

type ManagedServer = {
	origin: string
	stop: () => Promise<void>
	logs: () => string
}

async function startArmWorkerd(options: {
	arm: ArmConfig
	persistTo: string
	timeoutMs?: number
	log: (msg: string) => void
}): Promise<ManagedServer> {
	const serverInfo = resolveBuiltServerDir(options.arm.distRoot)
	if (!serverInfo || !existsSync(serverInfo.wranglerConfigPath)) {
		throw new Error(
			`[${options.arm.id}] Missing built wrangler.json under ${options.arm.distRoot}`,
		)
	}
	await rm(
		path.join(options.arm.rootDir, '.wrangler', 'deploy', 'config.json'),
		{ force: true },
	)
	const targetDevVars = path.join(serverInfo.dirPath, '.dev.vars')
	if (!existsSync(targetDevVars)) {
		const fallbackCandidates = [
			path.join(options.arm.rootDir, 'packages', 'worker', '.env'),
			path.join(repoRoot, 'packages', 'worker', '.env'),
			path.join(repoRoot, 'dist', 'ssr', '.dev.vars'),
			path.join(repoRoot, 'dist', 'server', '.dev.vars'),
		]
		const source = fallbackCandidates.find((p) => existsSync(p))
		if (source) {
			await cp(source, targetDevVars)
		}
	}
	const port = await getPort()
	const origin = `http://localhost:${port}`
	const timeoutMs = options.timeoutMs ?? 45_000
	options.log(`[${options.arm.id}] Booting workerd at ${origin}...`)

	let output = ''
	const child: ChildProcess = spawn(
		resolveArmBinary(options.arm.rootDir, 'wrangler'),
		[
			'dev',
			'--config',
			path.basename(serverInfo.wranglerConfigPath),
			'--local',
			'--ip',
			'localhost',
			'--port',
			String(port),
			'--persist-to',
			path.resolve(options.persistTo),
			'--inspector-port',
			'0',
			'--var',
			'WRANGLER_IS_LOCAL_DEV:true',
			'--var',
			'SENTRY_ENVIRONMENT:test',
			'--var',
			`APP_BASE_URL:${origin}`,
			'--var',
			`APP_COMMIT_SHA:${options.arm.gitSha}`,
		],
		{
			cwd: serverInfo.dirPath,
			env: {
				...process.env,
				WRANGLER_SEND_METRICS: 'false',
				CLOUDFLARE_ENV: 'production',
			},
			stdio: ['ignore', 'pipe', 'pipe'],
		},
	)

	child.stdout?.on('data', (chunk: Buffer) => {
		output += chunk.toString('utf8')
		if (output.length > 64_000) output = output.slice(-32_000)
	})
	child.stderr?.on('data', (chunk: Buffer) => {
		output += chunk.toString('utf8')
		if (output.length > 64_000) output = output.slice(-32_000)
	})

	let exited: { code: number | null; signal: NodeJS.Signals | null } | null =
		null
	child.once('exit', (code, signal) => {
		exited = { code, signal }
	})

	const stop = async () => {
		if (exited) return
		child.kill('SIGTERM')
		await new Promise<void>((resolve) => {
			const timer = setTimeout(() => {
				if (!exited) child.kill('SIGKILL')
				resolve()
			}, 5_000)
			child.once('exit', () => {
				clearTimeout(timer)
				resolve()
			})
		})
	}

	const getExited = () => exited
	const deadline = Date.now() + timeoutMs
	while (Date.now() < deadline) {
		const exitInfo = getExited()
		if (exitInfo) {
			throw new Error(
				`[${options.arm.id}] workerd exited early (code=${exitInfo.code}, signal=${exitInfo.signal}). Logs:\n${output.slice(-2000)}`,
			)
		}
		try {
			const res = await fetch(`${origin}/health`, {
				signal: AbortSignal.timeout(2_000),
			})
			if (res.status === 200) {
				return { origin, stop, logs: () => output }
			}
		} catch {
			// Still booting
		}
		await new Promise((resolve) => setTimeout(resolve, 350))
	}

	await stop()
	throw new Error(
		`[${options.arm.id}] Timed out waiting ${timeoutMs}ms for workerd at ${origin}/health. Logs:\n${output.slice(-2000)}`,
	)
}

async function waitForAppHydrated(page: Page, timeoutMs = 25_000) {
	await page.waitForFunction(
		() => {
			if (document.documentElement.getAttribute('data-hydrated') === 'true') {
				return true
			}
			const root = document.querySelector('app-root, kody-root, [ng-version]')
			return Boolean(root && root.getAttribute('ng-version'))
		},
		{ timeout: timeoutMs },
	)
}

async function measureWarmSsrTtfbBlock(options: {
	origin: string
	authCookie: string
	warmupCount: number
	measureCount: number
}): Promise<
	Record<
		string,
		{ statuses: Array<number>; htmlBytes: Array<number>; ttfbMs: Array<number> }
	>
> {
	const results: Record<
		string,
		{ statuses: Array<number>; htmlBytes: Array<number>; ttfbMs: Array<number> }
	> = {}
	for (const route of SSR_BENCHMARK_ROUTES) {
		const headers: Record<string, string> = route.auth
			? { cookie: options.authCookie }
			: {}
		const url = `${options.origin}${route.path}`
		for (let w = 0; w < options.warmupCount; w += 1) {
			const res = await fetch(url, { headers, redirect: 'manual' })
			await res.arrayBuffer()
		}
		const statuses: Array<number> = []
		const htmlBytes: Array<number> = []
		const ttfbMs: Array<number> = []
		for (let i = 0; i < options.measureCount; i += 1) {
			const started = performance.now()
			const res = await fetch(url, { headers, redirect: 'manual' })
			const ttfb = performance.now() - started
			const buf = await res.arrayBuffer()
			statuses.push(res.status)
			htmlBytes.push(buf.byteLength)
			ttfbMs.push(roundTo(ttfb, 2))
		}
		results[route.path] = { statuses, htmlBytes, ttfbMs }
	}
	return results
}

function getCdpMetric(
	metrics: Array<{ name: string; value: number }>,
	name: string,
): number | null {
	const found = metrics.find((m) => m.name === name)
	return found ? found.value : null
}

async function measureHydrationAndVitals(options: {
	browser: Browser
	origin: string
	routePath: string
	authCookie: string | null
	profile: 'desktop' | 'mobile'
}): Promise<HydrationSample> {
	const isMobile = options.profile === 'mobile'
	const context: BrowserContext = await options.browser.newContext({
		viewport: isMobile
			? { width: 390, height: 844 }
			: { width: 1280, height: 800 },
		isMobile,
		hasTouch: isMobile,
	})
	try {
		if (options.authCookie) {
			await context.addCookies(
				playwrightCookiesFromHeader(options.authCookie, options.origin),
			)
		}
		const page = await context.newPage()
		const cdp: CDPSession = await context.newCDPSession(page)
		await cdp.send('Performance.enable')
		if (isMobile) {
			await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
		}

		// Track every JS asset response loaded during cold boot
		const jsSizesByUrl = new Map<string, number>()
		const pendingBodyReads: Array<Promise<void>> = []
		page.on('response', (response) => {
			if (response.status() !== 200) return
			const url = response.url()
			const ct = (response.headers()['content-type'] ?? '').toLowerCase()
			let isJs =
				ct.includes('javascript') ||
				ct.includes('ecmascript') ||
				/\.(?:m?js)(?:\?|$)/i.test(url)
			if (!isJs) return
			if (jsSizesByUrl.has(url)) return
			const p = response
				.body()
				.then((body) => {
					const gz = gzipSync(body, { level: 9 }).byteLength
					jsSizesByUrl.set(url, gz)
				})
				.catch(() => {})
			pendingBodyReads.push(p)
		})

		await page.addInitScript(() => {
			const w = window as unknown as {
				__benchPerf?: {
					fcpMs: number | null
					lcpMs: number | null
					hydratedAtMs: number | null
					layoutShifts: Array<LayoutShiftEntry>
					longTasks: Array<{ startTime: number; duration: number }>
				}
			}
			const state = {
				fcpMs: null as number | null,
				lcpMs: null as number | null,
				hydratedAtMs: null as number | null,
				layoutShifts: [] as Array<LayoutShiftEntry>,
				longTasks: [] as Array<{ startTime: number; duration: number }>,
			}
			w.__benchPerf = state

			const recordHydrated = () => {
				if (state.hydratedAtMs !== null) return
				if (
					document.documentElement?.getAttribute('data-hydrated') === 'true'
				) {
					state.hydratedAtMs = performance.now()
				}
			}
			const mo = new MutationObserver(() => {
				recordHydrated()
				if (state.hydratedAtMs !== null) mo.disconnect()
			})
			mo.observe(document.documentElement, {
				attributes: true,
				attributeFilter: ['data-hydrated'],
			})
			recordHydrated()

			try {
				new PerformanceObserver((list) => {
					for (const entry of list.getEntries()) {
						if (entry.name === 'first-contentful-paint') {
							state.fcpMs = entry.startTime
						}
					}
				}).observe({ type: 'paint', buffered: true })
			} catch {}

			try {
				new PerformanceObserver((list) => {
					for (const entry of list.getEntries()) {
						state.lcpMs = entry.startTime
					}
				}).observe({ type: 'largest-contentful-paint', buffered: true })
			} catch {}

			try {
				new PerformanceObserver((list) => {
					for (const entry of list.getEntries()) {
						const shift = entry as PerformanceEntry & {
							value: number
							hadRecentInput: boolean
						}
						state.layoutShifts.push({
							value: shift.value,
							startTime: shift.startTime,
							hadRecentInput: shift.hadRecentInput,
						})
					}
				}).observe({ type: 'layout-shift', buffered: true })
			} catch {}

			try {
				new PerformanceObserver((list) => {
					for (const entry of list.getEntries()) {
						state.longTasks.push({
							startTime: entry.startTime,
							duration: entry.duration,
						})
					}
				}).observe({ type: 'longtask', buffered: true })
			} catch {}
		})

		const beforeMetrics = (await cdp.send('Performance.getMetrics')).metrics
		const scriptBefore = getCdpMetric(beforeMetrics, 'ScriptDuration') ?? 0
		const taskBefore = getCdpMetric(beforeMetrics, 'TaskDuration') ?? 0
		const layoutBefore = getCdpMetric(beforeMetrics, 'LayoutDuration') ?? 0

		await page.goto(`${options.origin}${options.routePath}`, {
			waitUntil: 'domcontentloaded',
			timeout: 30_000,
		})
		await waitForAppHydrated(page, 25_000)
		await page.waitForLoadState('networkidle').catch(() => {})
		await page.waitForTimeout(400)
		await Promise.all(pendingBodyReads)

		const afterMetrics = (await cdp.send('Performance.getMetrics')).metrics
		const scriptAfter =
			getCdpMetric(afterMetrics, 'ScriptDuration') ?? scriptBefore
		const taskAfter = getCdpMetric(afterMetrics, 'TaskDuration') ?? taskBefore
		const layoutAfter =
			getCdpMetric(afterMetrics, 'LayoutDuration') ?? layoutBefore

		const perf = await page.evaluate(() => {
			const w = window as unknown as {
				__benchPerf?: {
					fcpMs: number | null
					lcpMs: number | null
					hydratedAtMs: number | null
					layoutShifts: Array<LayoutShiftEntry>
					longTasks: Array<{ startTime: number; duration: number }>
				}
			}
			const data = w.__benchPerf
			const paintEntries = performance.getEntriesByType('paint')
			const fcpFallback =
				paintEntries.find((e) => e.name === 'first-contentful-paint')
					?.startTime ?? null
			return {
				fcpMs: data?.fcpMs ?? fcpFallback,
				lcpMs: data?.lcpMs ?? null,
				hydratedAtMs: data?.hydratedAtMs ?? null,
				layoutShifts: data?.layoutShifts ?? [],
				longTasks: data?.longTasks ?? [],
			}
		})

		const fcpStart = perf.fcpMs ?? 0
		const tbtMs = perf.longTasks
			.filter((lt) => lt.startTime + lt.duration >= fcpStart)
			.reduce((sum, lt) => sum + Math.max(0, lt.duration - 50), 0)
		const cls = sessionWindowMaxCls(perf.layoutShifts)

		let totalJsGzipBytes = 0
		for (const sz of jsSizesByUrl.values()) {
			totalJsGzipBytes += sz
		}

		return {
			fcpMs: perf.fcpMs === null ? null : roundTo(perf.fcpMs, 1),
			lcpMs: perf.lcpMs === null ? null : roundTo(perf.lcpMs, 1),
			cls: roundTo(cls, 4),
			tbtMs: roundTo(tbtMs, 1),
			timeToHydratedMs:
				perf.hydratedAtMs === null ? null : roundTo(perf.hydratedAtMs, 1),
			cdpScriptDurationMs: roundTo(
				Math.max(0, (scriptAfter - scriptBefore) * 1000),
				1,
			),
			cdpTaskDurationMs: roundTo(
				Math.max(0, (taskAfter - taskBefore) * 1000),
				1,
			),
			cdpLayoutDurationMs: roundTo(
				Math.max(0, (layoutAfter - layoutBefore) * 1000),
				1,
			),
			jsGzipKb: roundTo(totalJsGzipBytes / 1024, 1),
			jsFileCount: jsSizesByUrl.size,
		}
	} finally {
		await context.close()
	}
}

async function installLoadingFlashObserver(page: Page) {
	await page.evaluate(() => {
		const w = window as unknown as {
			__kodyFlashCount?: number
			__kodyFlashObserver?: MutationObserver
			__kodyFlashRaf?: number
			__kodyFlashStop?: () => void
		}
		w.__kodyFlashObserver?.disconnect()
		if (w.__kodyFlashRaf) cancelAnimationFrame(w.__kodyFlashRaf)
		w.__kodyFlashCount = 0
		const hasRouteLoadingIndicator = () => {
			const nodes = document.querySelectorAll(
				'[data-testid="loading-indicator"], [data-loading-flash="true"], [aria-busy="true"][data-route-loading="true"]',
			)
			for (const node of nodes) {
				if (node.closest('kody-page-section')) continue
				return true
			}
			return false
		}
		const observer = new MutationObserver(() => {
			if (hasRouteLoadingIndicator()) {
				w.__kodyFlashCount = (w.__kodyFlashCount ?? 0) + 1
			}
		})
		observer.observe(document.body, {
			childList: true,
			subtree: true,
			attributes: true,
		})
		w.__kodyFlashObserver = observer
		let stopped = false
		const checkPaintedFrame = () => {
			if (stopped) return
			const main = document.querySelector('main')
			const emptyMain = Boolean(main && main.textContent?.trim().length === 0)
			if (hasRouteLoadingIndicator() || emptyMain) {
				w.__kodyFlashCount = (w.__kodyFlashCount ?? 0) + 1
			}
		}
		const tick = () => {
			if (stopped) return
			setTimeout(checkPaintedFrame, 0)
			w.__kodyFlashRaf = requestAnimationFrame(tick)
		}
		w.__kodyFlashStop = () => {
			stopped = true
		}
		w.__kodyFlashRaf = requestAnimationFrame(tick)
	})
}

async function readAndStopLoadingFlashObserver(page: Page): Promise<number> {
	return page
		.evaluate(() => {
			const w = window as unknown as {
				__kodyFlashCount?: number
				__kodyFlashObserver?: MutationObserver
				__kodyFlashRaf?: number
				__kodyFlashStop?: () => void
			}
			w.__kodyFlashStop?.()
			w.__kodyFlashObserver?.disconnect()
			if (w.__kodyFlashRaf) cancelAnimationFrame(w.__kodyFlashRaf)
			return w.__kodyFlashCount ?? 0
		})
		.catch(() => 0)
}

async function findClickableSpaLink(page: Page, targetPath: string) {
	const exact = page
		.locator(`a[href="${targetPath}"], a[href$="${targetPath}"]`)
		.filter({ visible: true })
		.first()
	if ((await exact.count()) > 0) return exact
	const prefix = page
		.locator(`a[href^="${targetPath}?"], a[href*="${targetPath}?"]`)
		.filter({ visible: true })
		.first()
	if ((await prefix.count()) > 0) return prefix
	return null
}

async function measureSpaTransition(
	page: Page,
	toPath: string,
): Promise<{ durationMs: number; loadingFlashes: number } | null> {
	const link = await findClickableSpaLink(page, toPath)
	if (!link) return null

	await installLoadingFlashObserver(page)
	const started = performance.now()
	await link.click()
	await page.waitForURL(
		(url) => url.pathname === toPath || url.pathname.startsWith(`${toPath}/`),
		{ timeout: 20_000 },
	)
	await page.waitForLoadState('networkidle').catch(() => {})
	const durationMs = roundTo(performance.now() - started, 1)
	const loadingFlashes = await readAndStopLoadingFlashObserver(page)
	return { durationMs, loadingFlashes }
}

async function measureSpaNavBlock(options: {
	browser: Browser
	origin: string
	authCookie: string
	transitionsPerTier: number
}): Promise<{
	cpu1xMs: Array<number>
	cpu4xMs: Array<number>
	transitionsChecked: number
	totalLoadingFlashes: number
}> {
	const startRoute = '/@kody/-/overview'
	const secondRoute = '/@kody/-/credentials'
	const context = await options.browser.newContext({
		viewport: { width: 1280, height: 800 },
	})
	try {
		await context.addCookies(
			playwrightCookiesFromHeader(options.authCookie, options.origin),
		)
		const page = await context.newPage()
		await page.goto(`${options.origin}${startRoute}`, {
			waitUntil: 'domcontentloaded',
			timeout: 30_000,
		})
		await waitForAppHydrated(page, 25_000)
		await page.waitForLoadState('networkidle').catch(() => {})

		// Warm up one round trip so lazy route chunks are cached before timing
		const w1 = await measureSpaTransition(page, secondRoute)
		const w2 = w1 ? await measureSpaTransition(page, startRoute) : null
		let transitionsChecked = (w1 ? 1 : 0) + (w2 ? 1 : 0)
		let totalLoadingFlashes =
			(w1?.loadingFlashes ?? 0) + (w2?.loadingFlashes ?? 0)

		const cpu1xMs: Array<number> = []
		const cpu4xMs: Array<number> = []
		let current = startRoute

		for (let i = 0; i < options.transitionsPerTier; i += 1) {
			const next = current === startRoute ? secondRoute : startRoute
			const sample = await measureSpaTransition(page, next)
			if (!sample) break
			cpu1xMs.push(sample.durationMs)
			transitionsChecked += 1
			totalLoadingFlashes += sample.loadingFlashes
			current = next
		}

		const cdp = await context.newCDPSession(page)
		try {
			await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
			for (let i = 0; i < options.transitionsPerTier; i += 1) {
				const next = current === startRoute ? secondRoute : startRoute
				const sample = await measureSpaTransition(page, next)
				if (!sample) break
				cpu4xMs.push(sample.durationMs)
				transitionsChecked += 1
				totalLoadingFlashes += sample.loadingFlashes
				current = next
			}
		} finally {
			await cdp
				.send('Emulation.setCPUThrottlingRate', { rate: 1 })
				.catch(() => {})
		}

		return {
			cpu1xMs,
			cpu4xMs,
			transitionsChecked,
			totalLoadingFlashes,
		}
	} finally {
		await context.close()
	}
}

async function readPostGcHeapAndDom(
	cdp: CDPSession,
	page: Page,
): Promise<{ heapMb: number; domNodes: number }> {
	await cdp.send('HeapProfiler.collectGarbage')
	await page.waitForTimeout(80)
	await cdp.send('HeapProfiler.collectGarbage')
	await page.waitForTimeout(80)
	const { metrics } = await cdp.send('Performance.getMetrics')
	const heapBytes = getCdpMetric(metrics, 'JSHeapUsedSize') ?? 0
	const domNodes = await page.evaluate(
		() => document.querySelectorAll('*').length,
	)
	return {
		heapMb: roundTo(heapBytes / (1024 * 1024), 2),
		domNodes,
	}
}

async function runMemorySoakProbe(options: {
	browser: Browser
	origin: string
	authCookie: string
	transitions: number
}): Promise<MemorySoakRun> {
	const startRoute = '/@kody/-/overview'
	const secondRoute = '/@kody/-/credentials'
	// Ensure even number of transitions so we start and end on the exact same route
	const totalTransitions = Math.max(4, Math.ceil(options.transitions / 2) * 2)
	const midPoint = Math.floor(totalTransitions / 2 / 2) * 2

	const context = await options.browser.newContext({
		viewport: { width: 1280, height: 800 },
	})
	try {
		await context.addCookies(
			playwrightCookiesFromHeader(options.authCookie, options.origin),
		)
		const page = await context.newPage()
		const cdp = await context.newCDPSession(page)
		await cdp.send('Performance.enable')
		await cdp.send('HeapProfiler.enable')

		await page.goto(`${options.origin}${startRoute}`, {
			waitUntil: 'domcontentloaded',
			timeout: 30_000,
		})
		await waitForAppHydrated(page, 25_000)
		await page.waitForLoadState('networkidle').catch(() => {})

		// Warm up one round trip so lazy modules & JIT caches are initialized
		const warm1 = await findClickableSpaLink(page, secondRoute)
		if (warm1) {
			await warm1.click()
			await page.waitForURL((u) => u.pathname.startsWith(secondRoute), {
				timeout: 15_000,
			})
			await page.waitForLoadState('networkidle').catch(() => {})
		}
		const warm2 = await findClickableSpaLink(page, startRoute)
		if (warm2) {
			await warm2.click()
			await page.waitForURL((u) => u.pathname.startsWith(startRoute), {
				timeout: 15_000,
			})
			await page.waitForLoadState('networkidle').catch(() => {})
		}

		const baseline = await readPostGcHeapAndDom(cdp, page)
		let mid = baseline
		let current = startRoute
		let filterOperations = 0

		for (let i = 1; i <= totalTransitions; i += 1) {
			const next = current === startRoute ? secondRoute : startRoute
			const link = await findClickableSpaLink(page, next)
			if (!link) break
			await link.click()
			await page.waitForURL((u) => u.pathname.startsWith(next), {
				timeout: 15_000,
			})
			await page.waitForLoadState('networkidle').catch(() => {})
			current = next

			// Exercise interactive search/filter DOM churn when a filter input is present
			const filterInput = page
				.locator(
					'input[type="search"], input[placeholder*="Filter" i], input[placeholder*="Search" i]',
				)
				.filter({ visible: true })
				.first()
			if ((await filterInput.count()) > 0) {
				await filterInput.fill('kody').catch(() => {})
				await page.waitForTimeout(30)
				await filterInput.fill('').catch(() => {})
				await page.waitForTimeout(30)
				filterOperations += 1
			}

			if (i === midPoint && current === startRoute) {
				mid = await readPostGcHeapAndDom(cdp, page)
			}
		}

		const finalSnap = await readPostGcHeapAndDom(cdp, page)
		return {
			transitions: totalTransitions,
			filterOperations,
			baselineHeapMb: baseline.heapMb,
			midHeapMb: mid.heapMb,
			finalHeapMb: finalSnap.heapMb,
			heapDeltaMb: roundTo(finalSnap.heapMb - baseline.heapMb, 2),
			baselineDomNodes: baseline.domNodes,
			midDomNodes: mid.domNodes,
			finalDomNodes: finalSnap.domNodes,
			domNodeDelta: finalSnap.domNodes - baseline.domNodes,
		}
	} finally {
		await context.close()
	}
}

export function renderPairedBenchmarkMarkdown(
	report: PairedBenchmarkReport,
): string {
	const a = report.armA
	const b = report.armB
	const bootOpts = { iterations: report.bootstrapIterations }

	const startupDelta = computeBootstrapDeltaCi(
		a.startup.activeStats.samples,
		b.startup.activeStats.samples,
		{ ...bootOpts, seed: 0x2001 },
	)
	const spa1xDelta = computeBootstrapDeltaCi(
		a.spaNav.cpu1xMs.samples,
		b.spaNav.cpu1xMs.samples,
		{ ...bootOpts, seed: 0x2002 },
	)
	const spa4xDelta = computeBootstrapDeltaCi(
		a.spaNav.cpu4xMs.samples,
		b.spaNav.cpu4xMs.samples,
		{ ...bootOpts, seed: 0x2003 },
	)
	const soakHeapDelta = computeBootstrapDeltaCi(
		a.memorySoak.heapDeltaMb.samples,
		b.memorySoak.heapDeltaMb.samples,
		{ ...bootOpts, seed: 0x2004 },
	)

	const lines: Array<string> = [
		'# Paired A/B Benchmark: Frozen `main` (TanStack Start + Redact) vs `feat/angular-port` (Angular v22 + AnalogJS 3.0)',
		'',
		`Generated by \`tools/angular-validation/paired-benchmark.ts\` on **${report.timestampIso}**.`,
		'',
		'## Test Environment & Exact Commits',
		'',
		'| Parameter | Value |',
		'| --- | --- |',
		`| Arm A (Baseline) | **${a.label}** — branch \`${a.branch}\` @ \`${a.gitSha}\` |`,
		`| Arm B (Candidate) | **${b.label}** — branch \`${b.branch}\` @ \`${b.gitSha}\` |`,
		`| Runtime | Node \`${report.nodeVersion}\` / npm \`${report.npmVersion}\` |`,
		`| Host | ${report.hostCpus} vCPU, ${report.hostMemoryGb} GB RAM (local \`workerd\`, 1 server active at a time) |`,
		`| Database | Identical local D1 SQLite snapshot copied cleanly before each arm |`,
		`| Run Order | Counterbalanced alternating schedule: \`${report.schedule.join(' -> ')}\` (${report.rounds} rounds/arm) |`,
		`| Confidence Intervals | 95% bootstrap percentile CIs (${report.bootstrapIterations} resamples, deterministic seed) |`,
		`| Performance Metrics | ${report.lighthouseAvailable ? 'Lighthouse + Chromium Performance API / CDP' : 'Chromium Performance API + CDP (`Performance.getMetrics`, `paint`, `largest-contentful-paint`, `layout-shift`, `longtask`); `lighthouse` CLI not installed in VM'} |`,
		'',
		'## Executive Summary',
		'',
		'| Dimension | Arm A: Start + Redact (`' +
			a.gitSha.slice(0, 7) +
			'`) | Arm B: Angular v22 (`' +
			b.gitSha.slice(0, 7) +
			'`) | Delta (B − A) & 95% CI |',
		'| --- | --- | --- | --- |',
		`| Worker \`Total Upload\` | ${a.build.totalUploadMiB?.toFixed(2) ?? 'n/a'} MiB | ${b.build.totalUploadMiB?.toFixed(2) ?? 'n/a'} MiB | ${formatScalarDelta(a.build.totalUploadMiB, b.build.totalUploadMiB, 'MiB', 2)} |`,
		`| Worker gzip upload | ${a.build.gzipUploadMiB?.toFixed(2) ?? 'n/a'} MiB | ${b.build.gzipUploadMiB?.toFixed(2) ?? 'n/a'} MiB | ${formatScalarDelta(a.build.gzipUploadMiB, b.build.gzipUploadMiB, 'MiB', 2)} |`,
		`| Client JS cold load (\`/\`, gzip) | ${a.build.routeClientJsGzipKb['/']?.toFixed(1) ?? 'n/a'} KB | ${b.build.routeClientJsGzipKb['/']?.toFixed(1) ?? 'n/a'} KB | ${formatScalarDelta(a.build.routeClientJsGzipKb['/'] ?? null, b.build.routeClientJsGzipKb['/'] ?? null, 'KB', 1)} |`,
		`| Client JS cold load (\`/account\`, gzip) | ${a.build.routeClientJsGzipKb['/account']?.toFixed(1) ?? 'n/a'} KB | ${b.build.routeClientJsGzipKb['/account']?.toFixed(1) ?? 'n/a'} KB | ${formatScalarDelta(a.build.routeClientJsGzipKb['/account'] ?? null, b.build.routeClientJsGzipKb['/account'] ?? null, 'KB', 1)} |`,
		`| Origin startup CPU (best of 3) | ${a.startup.bestOfFirst3Ms?.toFixed(1) ?? 'n/a'} ms | ${b.startup.bestOfFirst3Ms?.toFixed(1) ?? 'n/a'} ms | ${formatScalarDelta(a.startup.bestOfFirst3Ms, b.startup.bestOfFirst3Ms, 'ms', 1)} |`,
		`| Origin startup CPU (median, n=${a.startup.samples.length}) | ${formatStat(a.startup.activeStats, 'ms', 1)} | ${formatStat(b.startup.activeStats, 'ms', 1)} | ${formatDelta(startupDelta, 'ms', 1)} |`,
		`| Nested SPA nav (1× CPU) | ${formatStat(a.spaNav.cpu1xMs, 'ms', 1)} | ${formatStat(b.spaNav.cpu1xMs, 'ms', 1)} | ${formatDelta(spa1xDelta, 'ms', 1)} |`,
		`| Nested SPA nav (4× CPU) | ${formatStat(a.spaNav.cpu4xMs, 'ms', 1)} | ${formatStat(b.spaNav.cpu4xMs, 'ms', 1)} | ${formatDelta(spa4xDelta, 'ms', 1)} |`,
		`| Loading flashes per nav | ${a.spaNav.totalLoadingFlashes} / ${a.spaNav.transitionsChecked} transitions | ${b.spaNav.totalLoadingFlashes} / ${b.spaNav.transitionsChecked} transitions | Target: 0 on both |`,
		`| Post-soak post-GC heap delta | ${formatStat(a.memorySoak.heapDeltaMb, 'MB', 2)} | ${formatStat(b.memorySoak.heapDeltaMb, 'MB', 2)} | ${formatDelta(soakHeapDelta, 'MB', 2)} |`,
		'',
		'## 1. Build Output & Worker Footprint',
		'',
		'| Metric | Arm A: Start + Redact | Arm B: Angular v22 | Delta (B − A) |',
		'| --- | --- | --- | --- |',
		`| Server output directory | \`dist/${a.build.serverDirName ?? 'unknown'}\` | \`dist/${b.build.serverDirName ?? 'unknown'}\` | — |`,
		`| Worker \`Total Upload\` (64 MiB limit) | ${a.build.totalUploadMiB?.toFixed(2) ?? 'n/a'} MiB | ${b.build.totalUploadMiB?.toFixed(2) ?? 'n/a'} MiB | ${formatScalarDelta(a.build.totalUploadMiB, b.build.totalUploadMiB, 'MiB', 2)} |`,
		`| Worker gzip upload | ${a.build.gzipUploadMiB?.toFixed(2) ?? 'n/a'} MiB | ${b.build.gzipUploadMiB?.toFixed(2) ?? 'n/a'} MiB | ${formatScalarDelta(a.build.gzipUploadMiB, b.build.gzipUploadMiB, 'MiB', 2)} |`,
		`| Server entry (\`${a.build.serverEntryFile ?? 'index.js'}\` / \`${b.build.serverEntryFile ?? 'index.js'}\`) raw | ${a.build.serverEntryRawKb?.toFixed(1) ?? 'n/a'} KB | ${b.build.serverEntryRawKb?.toFixed(1) ?? 'n/a'} KB | ${formatScalarDelta(a.build.serverEntryRawKb, b.build.serverEntryRawKb, 'KB', 1)} |`,
		`| Server entry gzip | ${a.build.serverEntryGzipKb?.toFixed(1) ?? 'n/a'} KB | ${b.build.serverEntryGzipKb?.toFixed(1) ?? 'n/a'} KB | ${formatScalarDelta(a.build.serverEntryGzipKb, b.build.serverEntryGzipKb, 'KB', 1)} |`,
		`| Total server JS raw (${a.build.serverFileCount} vs ${b.build.serverFileCount} files) | ${a.build.serverTotalRawKb?.toFixed(1) ?? 'n/a'} KB | ${b.build.serverTotalRawKb?.toFixed(1) ?? 'n/a'} KB | ${formatScalarDelta(a.build.serverTotalRawKb, b.build.serverTotalRawKb, 'KB', 1)} |`,
		`| Total server JS gzip | ${a.build.serverTotalGzipKb?.toFixed(1) ?? 'n/a'} KB | ${b.build.serverTotalGzipKb?.toFixed(1) ?? 'n/a'} KB | ${formatScalarDelta(a.build.serverTotalGzipKb, b.build.serverTotalGzipKb, 'KB', 1)} |`,
		`| Client JS total build gzip (${a.build.clientJsChunkCount} vs ${b.build.clientJsChunkCount} chunks) | ${a.build.clientJsTotalGzipKb?.toFixed(1) ?? 'n/a'} KB | ${b.build.clientJsTotalGzipKb?.toFixed(1) ?? 'n/a'} KB | ${formatScalarDelta(a.build.clientJsTotalGzipKb, b.build.clientJsTotalGzipKb, 'KB', 1)} |`,
		`| Client JS largest chunk gzip | ${a.build.clientJsLargestChunkGzipKb?.toFixed(1) ?? 'n/a'} KB | ${b.build.clientJsLargestChunkGzipKb?.toFixed(1) ?? 'n/a'} KB | ${formatScalarDelta(a.build.clientJsLargestChunkGzipKb, b.build.clientJsLargestChunkGzipKb, 'KB', 1)} |`,
		`| Client JS loaded on \`/\` (cold, gzip) | ${a.build.routeClientJsGzipKb['/']?.toFixed(1) ?? 'n/a'} KB (${a.build.routeClientJsFiles['/'] ?? 0} files) | ${b.build.routeClientJsGzipKb['/']?.toFixed(1) ?? 'n/a'} KB (${b.build.routeClientJsFiles['/'] ?? 0} files) | ${formatScalarDelta(a.build.routeClientJsGzipKb['/'] ?? null, b.build.routeClientJsGzipKb['/'] ?? null, 'KB', 1)} |`,
		`| Client JS loaded on \`/account\` (cold, gzip) | ${a.build.routeClientJsGzipKb['/account']?.toFixed(1) ?? 'n/a'} KB (${a.build.routeClientJsFiles['/account'] ?? 0} files) | ${b.build.routeClientJsGzipKb['/account']?.toFixed(1) ?? 'n/a'} KB (${b.build.routeClientJsFiles['/account'] ?? 0} files) | ${formatScalarDelta(a.build.routeClientJsGzipKb['/account'] ?? null, b.build.routeClientJsGzipKb['/account'] ?? null, 'KB', 1)} |`,
		`| Two-byte (non-ASCII) SSR modules | ${a.build.twoByteServerModulesCount} | ${b.build.twoByteServerModulesCount} | ${b.build.twoByteServerModulesCount - a.build.twoByteServerModulesCount} |`,
		'',
		'## 2. Origin Startup Active CPU (`wrangler check startup`)',
		'',
		'| Metric | Arm A: Start + Redact | Arm B: Angular v22 | Delta (B − A) & 95% CI |',
		'| --- | --- | --- | --- |',
		`| Best of first 3 samples (CI gate <= 280 ms) | ${a.startup.bestOfFirst3Ms?.toFixed(1) ?? 'n/a'} ms | ${b.startup.bestOfFirst3Ms?.toFixed(1) ?? 'n/a'} ms | ${formatScalarDelta(a.startup.bestOfFirst3Ms, b.startup.bestOfFirst3Ms, 'ms', 1)} |`,
		`| Best of all ${a.startup.samples.length} samples | ${a.startup.bestOfAllMs?.toFixed(1) ?? 'n/a'} ms | ${b.startup.bestOfAllMs?.toFixed(1) ?? 'n/a'} ms | ${formatScalarDelta(a.startup.bestOfAllMs, b.startup.bestOfAllMs, 'ms', 1)} |`,
		`| Median active CPU [95% CI] | ${formatStat(a.startup.activeStats, 'ms', 1)} | ${formatStat(b.startup.activeStats, 'ms', 1)} | ${formatDelta(startupDelta, 'ms', 1)} |`,
		`| All active CPU samples (ms) | \`${a.startup.samples.map((s) => s.activeMs.toFixed(1)).join(' / ')}\` | \`${b.startup.samples.map((s) => s.activeMs.toFixed(1)).join(' / ')}\` | — |`,
		`| All GC samples (ms) | \`${a.startup.samples.map((s) => s.garbageCollectionMs.toFixed(1)).join(' / ')}\` | \`${b.startup.samples.map((s) => s.garbageCollectionMs.toFixed(1)).join(' / ')}\` | — |`,
		'',
		'## 3. Warm SSR TTFB (Identical Seeded D1, Alternating A/B Rounds)',
		'',
		'| Route | Auth | Arm A Median TTFB [95% CI] | Arm B Median TTFB [95% CI] | Delta (B − A) & 95% CI | HTML Bytes (A vs B) |',
		'| --- | --- | --- | --- | --- | --- |',
	]

	for (const route of SSR_BENCHMARK_ROUTES) {
		const ra = a.ssrRoutes[route.path]
		const rb = b.ssrRoutes[route.path]
		if (!ra || !rb) continue
		const delta = computeBootstrapDeltaCi(
			ra.ttfbMs.samples,
			rb.ttfbMs.samples,
			{ ...bootOpts, seed: 0x3000 + route.path.length },
		)
		const statusNoteA = ra.statuses.every((s) => s === 200)
			? ''
			: ` (HTTP ${[...new Set(ra.statuses)].join(',')})`
		const statusNoteB = rb.statuses.every((s) => s === 200)
			? ''
			: ` (HTTP ${[...new Set(rb.statuses)].join(',')})`
		lines.push(
			`| \`${route.path}\` | ${route.auth ? 'session' : 'anon'} | ${formatStat(ra.ttfbMs, 'ms', 1)}${statusNoteA} | ${formatStat(rb.ttfbMs, 'ms', 1)}${statusNoteB} | ${formatDelta(delta, 'ms', 1)} | ${ra.htmlBytesMedian ?? 'n/a'} B vs ${rb.htmlBytesMedian ?? 'n/a'} B |`,
		)
	}

	lines.push(
		'',
		'## 4. Nested SPA Navigation Latency (1× & 4× CPU) & Loading Flashes',
		'',
		`Measured across alternating clicks between \`${a.spaNav.fromToPair[0]}\` and \`${a.spaNav.fromToPair[1]}\` (real visible sidebar links, warmed route chunks, \`networkidle\` settle).`,
		'',
		'| Metric | Arm A: Start + Redact | Arm B: Angular v22 | Delta (B − A) & 95% CI |',
		'| --- | --- | --- | --- |',
		`| 1× CPU median [95% CI] (n=${a.spaNav.cpu1xMs.n}) | ${formatStat(a.spaNav.cpu1xMs, 'ms', 1)} | ${formatStat(b.spaNav.cpu1xMs, 'ms', 1)} | ${formatDelta(spa1xDelta, 'ms', 1)} |`,
		`| 1× CPU p95 | ${a.spaNav.cpu1xMs.p95?.toFixed(1) ?? 'n/a'} ms | ${b.spaNav.cpu1xMs.p95?.toFixed(1) ?? 'n/a'} ms | ${formatScalarDelta(a.spaNav.cpu1xMs.p95, b.spaNav.cpu1xMs.p95, 'ms', 1)} |`,
		`| 4× CPU median [95% CI] (n=${a.spaNav.cpu4xMs.n}) | ${formatStat(a.spaNav.cpu4xMs, 'ms', 1)} | ${formatStat(b.spaNav.cpu4xMs, 'ms', 1)} | ${formatDelta(spa4xDelta, 'ms', 1)} |`,
		`| 4× CPU p95 | ${a.spaNav.cpu4xMs.p95?.toFixed(1) ?? 'n/a'} ms | ${b.spaNav.cpu4xMs.p95?.toFixed(1) ?? 'n/a'} ms | ${formatScalarDelta(a.spaNav.cpu4xMs.p95, b.spaNav.cpu4xMs.p95, 'ms', 1)} |`,
		`| Loading flashes across transitions | **${a.spaNav.totalLoadingFlashes}** / ${a.spaNav.transitionsChecked} | **${b.spaNav.totalLoadingFlashes}** / ${b.spaNav.transitionsChecked} | Target: 0 on both |`,
		'',
		'## 5. Client Hydration Main-Thread Time & Chromium Web Vitals',
		'',
		'Measured in fresh cold-cache Chromium contexts on **Desktop (1280×800, 1× CPU)** and **Mobile (390×844, 4× CPU throttling)**. CDP `ScriptDuration` and `TaskDuration` capture main-thread JS execution and total main-thread CPU time through hydration + `networkidle`.',
		'',
		'| Route & Profile | Metric | Arm A: Start + Redact | Arm B: Angular v22 | Delta (B − A) & 95% CI |',
		'| --- | --- | --- | --- | --- |',
	)

	const profileKeys = [
		'/:desktop',
		'/:mobile',
		'/account:desktop',
		'/account:mobile',
	]
	for (const key of profileKeys) {
		const ha = a.hydration[key]
		const hb = b.hydration[key]
		if (!ha || !hb) continue
		const label = `\`${ha.route}\` (${ha.profile})`
		const metricRows: Array<{
			name: string
			statA: BootstrapStat
			statB: BootstrapStat
			unit: string
			decimals: number
		}> = [
			{
				name: 'Time to `data-hydrated`',
				statA: ha.timeToHydratedMs,
				statB: hb.timeToHydratedMs,
				unit: 'ms',
				decimals: 1,
			},
			{
				name: 'CDP `ScriptDuration`',
				statA: ha.cdpScriptDurationMs,
				statB: hb.cdpScriptDurationMs,
				unit: 'ms',
				decimals: 1,
			},
			{
				name: 'CDP `TaskDuration`',
				statA: ha.cdpTaskDurationMs,
				statB: hb.cdpTaskDurationMs,
				unit: 'ms',
				decimals: 1,
			},
			{
				name: 'FCP',
				statA: ha.fcpMs,
				statB: hb.fcpMs,
				unit: 'ms',
				decimals: 1,
			},
			{
				name: 'LCP',
				statA: ha.lcpMs,
				statB: hb.lcpMs,
				unit: 'ms',
				decimals: 1,
			},
			{
				name: 'CLS (session-window max)',
				statA: ha.cls,
				statB: hb.cls,
				unit: '',
				decimals: 4,
			},
			{
				name: 'TBT (long tasks > 50 ms)',
				statA: ha.tbtMs,
				statB: hb.tbtMs,
				unit: 'ms',
				decimals: 1,
			},
		]
		for (const row of metricRows) {
			const delta = computeBootstrapDeltaCi(
				row.statA.samples,
				row.statB.samples,
				{ ...bootOpts, seed: 0x4000 + key.length + row.name.length },
			)
			lines.push(
				`| ${label} | ${row.name} | ${formatStat(row.statA, row.unit, row.decimals)} | ${formatStat(row.statB, row.unit, row.decimals)} | ${formatDelta(delta, row.unit, row.decimals)} |`,
			)
		}
	}

	const soakDomDelta = computeBootstrapDeltaCi(
		a.memorySoak.domNodeDelta.samples,
		b.memorySoak.domNodeDelta.samples,
		{ ...bootOpts, seed: 0x5001 },
	)

	lines.push(
		'',
		'## 6. Memory Soak Probe (Repeated Nav + Filter Burst, Post-GC)',
		'',
		`Each soak run performs 2 warmup transitions followed by **${a.memorySoak.runs[0]?.transitions ?? 20} alternating SPA navigations** (\`/@kody/-/overview\` <-> \`/@kody/-/credentials\`) plus interactive filter input churn where present, forcing CDP \`HeapProfiler.collectGarbage\` twice before measuring baseline, midpoint, and final snapshots on the same \`/@kody/-/overview\` route.`,
		'',
		'| Metric | Arm A: Start + Redact | Arm B: Angular v22 | Delta (B − A) & 95% CI |',
		'| --- | --- | --- | --- |',
		`| Baseline post-GC JS heap | ${formatStat(a.memorySoak.baselineHeapMb, 'MB', 2)} | ${formatStat(b.memorySoak.baselineHeapMb, 'MB', 2)} | ${formatScalarDelta(a.memorySoak.baselineHeapMb.median, b.memorySoak.baselineHeapMb.median, 'MB', 2)} |`,
		`| Post-soak post-GC JS heap | ${formatStat(a.memorySoak.finalHeapMb, 'MB', 2)} | ${formatStat(b.memorySoak.finalHeapMb, 'MB', 2)} | ${formatScalarDelta(a.memorySoak.finalHeapMb.median, b.memorySoak.finalHeapMb.median, 'MB', 2)} |`,
		`| Retained JS heap delta (final − baseline) | ${formatStat(a.memorySoak.heapDeltaMb, 'MB', 2)} | ${formatStat(b.memorySoak.heapDeltaMb, 'MB', 2)} | ${formatDelta(soakHeapDelta, 'MB', 2)} |`,
		`| Baseline DOM nodes | ${formatStat(a.memorySoak.baselineDomNodes, 'nodes', 0)} | ${formatStat(b.memorySoak.baselineDomNodes, 'nodes', 0)} | ${formatScalarDelta(a.memorySoak.baselineDomNodes.median, b.memorySoak.baselineDomNodes.median, 'nodes', 0)} |`,
		`| Post-soak DOM nodes | ${formatStat(a.memorySoak.finalDomNodes, 'nodes', 0)} | ${formatStat(b.memorySoak.finalDomNodes, 'nodes', 0)} | ${formatScalarDelta(a.memorySoak.finalDomNodes.median, b.memorySoak.finalDomNodes.median, 'nodes', 0)} |`,
		`| Retained DOM node delta (final − baseline) | ${formatStat(a.memorySoak.domNodeDelta, 'nodes', 0)} | ${formatStat(b.memorySoak.domNodeDelta, 'nodes', 0)} | ${formatDelta(soakDomDelta, 'nodes', 0)} |`,
		'',
		'### Per-Run Soak Trajectories (Baseline -> Midpoint -> Final)',
		'',
		'| Arm | Run | Filter Ops | Heap Trajectory (MB) | Heap Delta | DOM Nodes Trajectory | DOM Delta |',
		'| --- | --- | --- | --- | --- | --- | --- |',
	)

	for (const arm of [a, b]) {
		arm.memorySoak.runs.forEach((run, idx) => {
			lines.push(
				`| ${arm.id} (${arm.label}) | ${idx + 1} | ${run.filterOperations} | ${run.baselineHeapMb.toFixed(2)} -> ${run.midHeapMb.toFixed(2)} -> ${run.finalHeapMb.toFixed(2)} | ${run.heapDeltaMb >= 0 ? '+' : ''}${run.heapDeltaMb.toFixed(2)} MB | ${run.baselineDomNodes} -> ${run.midDomNodes} -> ${run.finalDomNodes} | ${run.domNodeDelta >= 0 ? '+' : ''}${run.domNodeDelta} |`,
			)
		})
	}

	lines.push(
		'',
		'## 7. Methodology, Caveats & Reproducibility',
		'',
		'- **Apples-to-apples origin builds:** Both arms build the slim `./src/production-worker.ts` production origin entry via `vite build` with `KODY_WRANGLER_CONFIG` and run on local `wrangler dev` (`workerd`) with `CLOUDFLARE_ENV=production` and `WRANGLER_IS_LOCAL_DEV=true`.',
		'- **Zero cross-talk:** Only one `workerd` process runs at any instant on this 2-vCPU VM, and each arm receives a fresh copy of the exact same migrated and seeded local D1 SQLite database snapshot (`kody@example.com` + `jane@example.com`).',
		'- **Drift control:** Both `wrangler check startup` and live SSR/browser blocks execute in counterbalanced ABBA alternating order (`' +
			report.schedule.join(' -> ') +
			'`).',
		'- **Local D1 vs Cloudflare edge latency:** Local SQLite D1 responds in ~1–3 ms per query vs higher remote D1 RTT in production; absolute SSR TTFB reflects local CPU + serialization + SSR render cost, while D1 sequential depth differences are tracked separately by `npm run app-perf -- budget`.',
		'- **Browser performance instrumentation:** `lighthouse` CLI is not installed in this VM; FCP, LCP, CLS (spec session-window max), TBT (long tasks > 50 ms after FCP), `data-hydrated` wall time, and CDP `ScriptDuration`/`TaskDuration` are measured directly via Chromium PerformanceObservers and CDP in both Desktop (1280×800, 1× CPU) and Mobile (390×844, 4× CPU) profiles.',
		`- **Re-run command:** \`node tools/angular-validation/paired-benchmark.ts --baseline-dir /tmp/kody-start-baseline --rounds ${report.rounds} --startup-rounds ${report.startupRounds}\` (see script flags for \`--skip-build-a\`, \`--skip-build-b\`, \`--report\`, \`--json\`).`,
		'',
	)

	return sanitizeBenchmarkText(lines.join('\n'))
}

async function resolveGitMetadata(dir: string): Promise<{
	sha: string
	branch: string
}> {
	try {
		const { stdout: sha } = await execFileAsync('git', ['rev-parse', 'HEAD'], {
			cwd: dir,
		})
		const { stdout: branch } = await execFileAsync(
			'git',
			['rev-parse', '--abbrev-ref', 'HEAD'],
			{ cwd: dir },
		)
		return { sha: sha.trim(), branch: branch.trim() }
	} catch {
		return { sha: 'unknown', branch: 'unknown' }
	}
}

async function resolveNpmVersion(): Promise<string> {
	try {
		const { stdout } = await execFileAsync(resolveNpmCommand(), ['--version'], {
			cwd: repoRoot,
		})
		return stdout.trim()
	} catch {
		return 'unknown'
	}
}

export async function runPairedBenchmark(options: {
	baselineDir: string
	baselineSha: string
	baselineBranch: string
	candidateDir: string
	candidateSha: string
	candidateBranch: string
	rounds: number
	startupRounds: number
	ssrSamplesPerBlock: number
	spaTransitionsPerBlock: number
	soakTransitions: number
	bootstrapIterations: number
	skipBuildA: boolean
	skipBuildB: boolean
	reportPath: string
	jsonPath: string
	log?: (msg: string) => void
}): Promise<PairedBenchmarkReport> {
	const log = options.log ?? console.log
	const armA: ArmConfig = {
		id: 'A',
		label: 'TanStack Start + Redact',
		rootDir: path.resolve(options.baselineDir),
		distRoot: path.join(path.resolve(options.baselineDir), 'dist'),
		gitSha: options.baselineSha,
		branch: options.baselineBranch,
	}
	const armB: ArmConfig = {
		id: 'B',
		label: 'Angular v22 + AnalogJS 3.0',
		rootDir: path.resolve(options.candidateDir),
		distRoot: path.join(path.resolve(options.candidateDir), 'dist'),
		gitSha: options.candidateSha,
		branch: options.candidateBranch,
	}

	if (!options.skipBuildA) {
		await buildArmSlimOrigin(armA, log)
	}
	if (!options.skipBuildB) {
		await buildArmSlimOrigin(armB, log)
	}

	// 1. Build footprint metrics
	const buildA = await measureBuildFootprint(armA, log)
	const buildB = await measureBuildFootprint(armB, log)

	// 2. Alternating startup CPU
	const startup = await measureAlternatingStartupCpu(
		armA,
		armB,
		options.startupRounds,
		options.bootstrapIterations,
		log,
	)

	// 3. Prepare identical master seeded D1
	const benchTmpDir = await mkdtemp(path.join(tmpdir(), 'kody-paired-bench-'))
	const masterD1Dir = path.join(benchTmpDir, 'd1-master')
	await prepareIdenticalSeededD1(masterD1Dir, log)

	// Accumulators for live alternating rounds
	type ArmLiveAcc = {
		ssr: Record<
			string,
			{
				statuses: Array<number>
				htmlBytes: Array<number>
				ttfbMs: Array<number>
			}
		>
		spa1x: Array<number>
		spa4x: Array<number>
		spaTransitions: number
		spaFlashes: number
		hydration: Record<string, Array<HydrationSample>>
		soakRuns: Array<MemorySoakRun>
	}
	const makeAcc = (): ArmLiveAcc => ({
		ssr: Object.fromEntries(
			SSR_BENCHMARK_ROUTES.map((r) => [
				r.path,
				{ statuses: [], htmlBytes: [], ttfbMs: [] },
			]),
		),
		spa1x: [],
		spa4x: [],
		spaTransitions: 0,
		spaFlashes: 0,
		hydration: {
			'/:desktop': [],
			'/:mobile': [],
			'/account:desktop': [],
			'/account:mobile': [],
		},
		soakRuns: [],
	})
	const acc: Record<ArmId, ArmLiveAcc> = { A: makeAcc(), B: makeAcc() }

	const schedule = buildAlternatingSchedule(options.rounds)
	const { chromium } = await import('playwright')
	const executablePath = resolveChromiumExecutablePath(
		chromium.executablePath(),
	)
	const browser = await chromium.launch({
		headless: true,
		...(executablePath ? { executablePath } : {}),
	})

	try {
		for (let blockIdx = 0; blockIdx < schedule.length; blockIdx += 1) {
			const armId = schedule[blockIdx]!
			const arm = armId === 'A' ? armA : armB
			const armAcc = acc[armId]
			const blockD1Dir = path.join(benchTmpDir, `d1-block-${blockIdx}-${armId}`)
			await cp(masterD1Dir, blockD1Dir, { recursive: true })

			log(
				`\n=== Block ${blockIdx + 1}/${schedule.length}: Arm ${arm.id} (${arm.label}) ===`,
			)
			const server = await startArmWorkerd({
				arm,
				persistTo: blockD1Dir,
				log,
			})
			try {
				const login = await loginForSessionCookie({
					origin: server.origin,
					email: DEFAULT_PRIMARY_USER.email,
					password: DEFAULT_PRIMARY_USER.password,
				})
				if (!login.cookieHeader) {
					throw new Error(
						`[${arm.id}] Failed to authenticate test user (status=${login.status}): ${login.bodyText.slice(0, 300)}`,
					)
				}

				// 3a. Warm SSR TTFB
				log(`[${arm.id}] Measuring warm SSR TTFB across 6 routes...`)
				const ssrBlock = await measureWarmSsrTtfbBlock({
					origin: server.origin,
					authCookie: login.cookieHeader,
					warmupCount: 2,
					measureCount: options.ssrSamplesPerBlock,
				})
				for (const route of SSR_BENCHMARK_ROUTES) {
					const target = armAcc.ssr[route.path]!
					const src = ssrBlock[route.path]!
					target.statuses.push(...src.statuses)
					target.htmlBytes.push(...src.htmlBytes)
					target.ttfbMs.push(...src.ttfbMs)
				}

				// 3b. Client Hydration & Web Vitals (Desktop + Mobile) + Cold Route JS gzip
				for (const route of HYDRATION_BENCHMARK_ROUTES) {
					for (const profile of ['desktop', 'mobile'] as const) {
						log(
							`[${arm.id}] Measuring hydration + vitals for ${route.path} (${profile})...`,
						)
						const sample = await measureHydrationAndVitals({
							browser,
							origin: server.origin,
							routePath: route.path,
							authCookie: route.auth ? login.cookieHeader : null,
							profile,
						})
						armAcc.hydration[`${route.path}:${profile}`]!.push(sample)
					}
				}

				// 3c. Nested SPA nav (1x & 4x CPU) + Loading Flashes
				log(
					`[${arm.id}] Measuring nested SPA nav (1x & 4x CPU) + loading flashes...`,
				)
				const spaBlock = await measureSpaNavBlock({
					browser,
					origin: server.origin,
					authCookie: login.cookieHeader,
					transitionsPerTier: options.spaTransitionsPerBlock,
				})
				armAcc.spa1x.push(...spaBlock.cpu1xMs)
				armAcc.spa4x.push(...spaBlock.cpu4xMs)
				armAcc.spaTransitions += spaBlock.transitionsChecked
				armAcc.spaFlashes += spaBlock.totalLoadingFlashes

				// 3d. Memory Soak Probe
				log(
					`[${arm.id}] Running memory soak probe (${options.soakTransitions} navs + GC)...`,
				)
				const soakRun = await runMemorySoakProbe({
					browser,
					origin: server.origin,
					authCookie: login.cookieHeader,
					transitions: options.soakTransitions,
				})
				armAcc.soakRuns.push(soakRun)
			} finally {
				await server.stop()
				await rm(blockD1Dir, { recursive: true, force: true })
			}
		}
	} finally {
		await browser.close()
		await rm(benchTmpDir, { recursive: true, force: true })
	}

	const buildArmReport = (
		arm: ArmConfig,
		build: BuildFootprintMetrics,
		startupReport: StartupCpuBenchmark,
		armAcc: ArmLiveAcc,
	): ArmBenchmarkReport => {
		const boot = { iterations: options.bootstrapIterations }
		const ssrRoutes: Record<string, SsrRouteBenchmark> = {}
		for (const route of SSR_BENCHMARK_ROUTES) {
			const data = armAcc.ssr[route.path]!
			ssrRoutes[route.path] = {
				path: route.path,
				auth: route.auth,
				statuses: data.statuses,
				htmlBytesMedian:
					data.htmlBytes.length > 0
						? Math.round(computeMedian(data.htmlBytes)!)
						: null,
				ttfbMs: computeBootstrapMedianCi(data.ttfbMs, {
					...boot,
					seed: 0x6000 + route.path.length,
				}),
			}
		}

		const hydration: Record<string, HydrationProfileSummary> = {}
		for (const route of HYDRATION_BENCHMARK_ROUTES) {
			for (const profile of ['desktop', 'mobile'] as const) {
				const key = `${route.path}:${profile}`
				const list = armAcc.hydration[key]!
				hydration[key] = {
					route: route.path,
					profile,
					fcpMs: computeBootstrapMedianCi(
						list.map((s) => s.fcpMs).filter((v): v is number => v !== null),
						{ ...boot, seed: 0x7001 },
					),
					lcpMs: computeBootstrapMedianCi(
						list.map((s) => s.lcpMs).filter((v): v is number => v !== null),
						{ ...boot, seed: 0x7002 },
					),
					cls: computeBootstrapMedianCi(
						list.map((s) => s.cls),
						{ ...boot, seed: 0x7003 },
					),
					tbtMs: computeBootstrapMedianCi(
						list.map((s) => s.tbtMs),
						{ ...boot, seed: 0x7004 },
					),
					timeToHydratedMs: computeBootstrapMedianCi(
						list
							.map((s) => s.timeToHydratedMs)
							.filter((v): v is number => v !== null),
						{ ...boot, seed: 0x7005 },
					),
					cdpScriptDurationMs: computeBootstrapMedianCi(
						list
							.map((s) => s.cdpScriptDurationMs)
							.filter((v): v is number => v !== null),
						{ ...boot, seed: 0x7006 },
					),
					cdpTaskDurationMs: computeBootstrapMedianCi(
						list
							.map((s) => s.cdpTaskDurationMs)
							.filter((v): v is number => v !== null),
						{ ...boot, seed: 0x7007 },
					),
					jsGzipKb: computeBootstrapMedianCi(
						list.map((s) => s.jsGzipKb),
						{ ...boot, seed: 0x7008 },
					),
				}
			}
			// Populate cold desktop route client JS gzip in build footprint
			const desktopSamples = armAcc.hydration[`${route.path}:desktop`] ?? []
			build.routeClientJsGzipKb[route.path] = computeMedian(
				desktopSamples.map((s) => s.jsGzipKb),
			)
			build.routeClientJsFiles[route.path] =
				desktopSamples.length > 0
					? Math.round(computeMedian(desktopSamples.map((s) => s.jsFileCount))!)
					: 0
		}

		const memorySoak: MemorySoakBenchmark = {
			runs: armAcc.soakRuns,
			baselineHeapMb: computeBootstrapMedianCi(
				armAcc.soakRuns.map((r) => r.baselineHeapMb),
				{ ...boot, seed: 0x8001 },
			),
			finalHeapMb: computeBootstrapMedianCi(
				armAcc.soakRuns.map((r) => r.finalHeapMb),
				{ ...boot, seed: 0x8002 },
			),
			heapDeltaMb: computeBootstrapMedianCi(
				armAcc.soakRuns.map((r) => r.heapDeltaMb),
				{ ...boot, seed: 0x8003 },
			),
			baselineDomNodes: computeBootstrapMedianCi(
				armAcc.soakRuns.map((r) => r.baselineDomNodes),
				{ ...boot, seed: 0x8004 },
			),
			finalDomNodes: computeBootstrapMedianCi(
				armAcc.soakRuns.map((r) => r.finalDomNodes),
				{ ...boot, seed: 0x8005 },
			),
			domNodeDelta: computeBootstrapMedianCi(
				armAcc.soakRuns.map((r) => r.domNodeDelta),
				{ ...boot, seed: 0x8006 },
			),
		}

		return {
			id: arm.id,
			label: arm.label,
			branch: arm.branch,
			gitSha: arm.gitSha,
			build,
			startup: startupReport,
			ssrRoutes,
			spaNav: {
				fromToPair: ['/@kody/-/overview', '/@kody/-/credentials'],
				cpu1xMs: computeBootstrapMedianCi(armAcc.spa1x, {
					...boot,
					seed: 0x9001,
				}),
				cpu4xMs: computeBootstrapMedianCi(armAcc.spa4x, {
					...boot,
					seed: 0x9002,
				}),
				transitionsChecked: armAcc.spaTransitions,
				totalLoadingFlashes: armAcc.spaFlashes,
			},
			hydration,
			memorySoak,
		}
	}

	const npmVersion = await resolveNpmVersion()
	const report: PairedBenchmarkReport = {
		timestampIso: new Date().toISOString(),
		nodeVersion: process.version,
		npmVersion,
		hostCpus: cpus().length,
		hostMemoryGb: roundTo(totalmem() / 1024 ** 3, 1),
		lighthouseAvailable: false,
		rounds: options.rounds,
		schedule,
		startupRounds: options.startupRounds,
		bootstrapIterations: options.bootstrapIterations,
		armA: buildArmReport(armA, buildA, startup.A, acc.A),
		armB: buildArmReport(armB, buildB, startup.B, acc.B),
	}

	const markdown = renderPairedBenchmarkMarkdown(report)
	await mkdir(path.dirname(options.reportPath), { recursive: true })
	await writeFile(options.reportPath, markdown)
	await mkdir(path.dirname(options.jsonPath), { recursive: true })
	await writeFile(options.jsonPath, `${JSON.stringify(report, null, 2)}\n`)

	const reportStat = await stat(options.reportPath)
	log(
		`\nWrote paired A/B benchmark report (${reportStat.size} bytes) to ${options.reportPath}`,
	)
	return report
}

async function main() {
	const { values } = parseArgs({
		options: {
			'baseline-dir': { type: 'string', default: DEFAULT_BASELINE_DIR },
			'baseline-sha': { type: 'string' },
			'baseline-branch': { type: 'string', default: 'main' },
			'candidate-dir': { type: 'string', default: repoRoot },
			'candidate-sha': { type: 'string' },
			'candidate-branch': { type: 'string' },
			rounds: { type: 'string', default: '5' },
			'startup-rounds': { type: 'string', default: '5' },
			'ssr-samples': { type: 'string', default: '5' },
			'spa-transitions': { type: 'string', default: '4' },
			'soak-transitions': { type: 'string', default: '20' },
			'bootstrap-iterations': { type: 'string', default: '2000' },
			'skip-build-a': { type: 'boolean', default: false },
			'skip-build-b': { type: 'boolean', default: false },
			'skip-builds': { type: 'boolean', default: false },
			report: { type: 'string', default: DEFAULT_REPORT_PATH },
			json: { type: 'string', default: DEFAULT_JSON_PATH },
		},
	})

	const candidateMeta = await resolveGitMetadata(values['candidate-dir'])
	const baselineMeta = await resolveGitMetadata(values['baseline-dir'])
	let baselineSha = values['baseline-sha'] ?? baselineMeta.sha
	if (baselineSha === 'unknown') {
		try {
			const { stdout } = await execFileAsync('git', ['rev-parse', 'main'], {
				cwd: repoRoot,
			})
			baselineSha = stdout.trim()
		} catch {
			baselineSha = '486417a'
		}
	}

	await runPairedBenchmark({
		baselineDir: values['baseline-dir'],
		baselineSha,
		baselineBranch: values['baseline-branch'],
		candidateDir: values['candidate-dir'],
		candidateSha: values['candidate-sha'] ?? candidateMeta.sha,
		candidateBranch: values['candidate-branch'] ?? candidateMeta.branch,
		rounds: Number.parseInt(values.rounds, 10),
		startupRounds: Number.parseInt(values['startup-rounds'], 10),
		ssrSamplesPerBlock: Number.parseInt(values['ssr-samples'], 10),
		spaTransitionsPerBlock: Number.parseInt(values['spa-transitions'], 10),
		soakTransitions: Number.parseInt(values['soak-transitions'], 10),
		bootstrapIterations: Number.parseInt(values['bootstrap-iterations'], 10),
		skipBuildA: values['skip-builds'] || values['skip-build-a'],
		skipBuildB: values['skip-builds'] || values['skip-build-b'],
		reportPath: path.resolve(values.report),
		jsonPath: path.resolve(values.json),
	})
}

if (isExecutedDirectly(import.meta.url)) {
	await main()
}
