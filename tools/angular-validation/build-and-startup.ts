import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { parseStartupProfileSummary } from '../check-worker-startup-time.ts'
import { parseJsonc } from '../ci/resource-utils.ts'
import { envWithNodeHeapFloor, resolveLocalBinary } from '../node-runtime.ts'
import { findTwoByteOriginServerModules } from '../origin-vite-startup-build.ts'
import type {
	BuildVerificationReport,
	StartupReport,
	StartupSample,
} from './types.ts'

const execFileAsync = promisify(execFile)
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))
const workerDir = path.join(repoRoot, 'packages', 'worker')
const slimOriginEntry = './src/production-worker.ts'
const slimOriginTempConfig = path.join(
	workerDir,
	'wrangler-angular-validation.generated.json',
)

export const CLOUDFLARE_UPLOAD_CEILING_MIB = 64
export const ORIGIN_STARTUP_CPU_BUDGET_MS = 280

function toMiB(value: number, unit: string): number {
	const normalized = unit.toLowerCase()
	if (normalized === 'mib' || normalized === 'mb') return value
	if (normalized === 'kib' || normalized === 'kb') return value / 1024
	if (normalized === 'b' || normalized === 'bytes') return value / (1024 * 1024)
	return value
}

/**
 * Parses Wrangler's `Total Upload: 49152.12 KiB / gzip: 13000.45 KiB` output line
 * into exact MiB values.
 */
export function parseWranglerDryRunUpload(output: string): {
	totalUploadMiB: number
	gzipUploadMiB: number | null
} | null {
	const totalMatch =
		/Total Upload:\s*([\d,.]+)\s*(MiB|KiB|MB|KB|B)\b(?:\s*\/\s*gzip:\s*([\d,.]+)\s*(MiB|KiB|MB|KB|B)\b)?/i.exec(
			output,
		)
	if (!totalMatch?.[1] || !totalMatch[2]) return null
	const totalRaw = Number(totalMatch[1].replaceAll(',', ''))
	if (!Number.isFinite(totalRaw)) return null
	const totalUploadMiB = Number(toMiB(totalRaw, totalMatch[2]).toFixed(2))
	let gzipUploadMiB: number | null = null
	if (totalMatch[3] && totalMatch[4]) {
		const gzipRaw = Number(totalMatch[3].replaceAll(',', ''))
		if (Number.isFinite(gzipRaw)) {
			gzipUploadMiB = Number(toMiB(gzipRaw, totalMatch[4]).toFixed(2))
		}
	}
	return { totalUploadMiB, gzipUploadMiB }
}

export function resolveBuiltServerDir(distRoot = path.join(repoRoot, 'dist')): {
	dirName: 'server' | 'ssr'
	dirPath: string
	wranglerConfigPath: string
} | null {
	for (const candidate of ['server', 'ssr'] as const) {
		const dirPath = path.join(distRoot, candidate)
		const wranglerConfigPath = path.join(dirPath, 'wrangler.json')
		if (existsSync(wranglerConfigPath)) {
			return { dirName: candidate, dirPath, wranglerConfigPath }
		}
	}
	for (const candidate of ['server', 'ssr'] as const) {
		const dirPath = path.join(distRoot, candidate)
		if (existsSync(dirPath)) {
			return {
				dirName: candidate,
				dirPath,
				wranglerConfigPath: path.join(dirPath, 'wrangler.json'),
			}
		}
	}
	return null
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

async function measureClientJsBundle(clientDir: string): Promise<{
	totalGzipKb: number | null
	largestChunkGzipKb: number | null
	chunkCount: number
}> {
	const files = (await walkFiles(clientDir)).filter(
		(file) => file.endsWith('.js') || file.endsWith('.mjs'),
	)
	if (files.length === 0) {
		return { totalGzipKb: null, largestChunkGzipKb: null, chunkCount: 0 }
	}
	let totalBytes = 0
	let largestBytes = 0
	for (const file of files) {
		const buf = await readFile(file)
		const gz = gzipSync(buf, { level: 9 }).byteLength
		totalBytes += gz
		if (gz > largestBytes) largestBytes = gz
	}
	return {
		totalGzipKb: Number((totalBytes / 1024).toFixed(1)),
		largestChunkGzipKb: Number((largestBytes / 1024).toFixed(1)),
		chunkCount: files.length,
	}
}

async function detectTwoByteServerModules(
	serverDir: string,
): Promise<Array<string>> {
	const files = (await walkFiles(serverDir)).filter(
		(file) => file.endsWith('.js') || file.endsWith('.mjs'),
	)
	const modules = await Promise.all(
		files.map(async (file) => ({
			name: path.basename(file),
			source: await readFile(file, 'utf8'),
		})),
	)
	return findTwoByteOriginServerModules(modules)
}

export async function runBuildAndDryRunCheck(options: {
	skipBuild?: boolean
	distRoot?: string
	log?: (message: string) => void
}): Promise<BuildVerificationReport> {
	const distRoot = options.distRoot ?? path.join(repoRoot, 'dist')
	const log = options.log ?? console.log
	const report: BuildVerificationReport = {
		viteBuildMs: 0,
		viteBuildPassed: true,
		serverDirName: null,
		boundaryCheckPassed: false,
		boundaryEnvironments: [],
		dryRunPassed: false,
		totalUploadMiB: null,
		gzipUploadMiB: null,
		uploadBudgetMiB: CLOUDFLARE_UPLOAD_CEILING_MIB,
		clientJsTotalGzipKb: null,
		clientLargestChunkGzipKb: null,
		clientChunkCount: 0,
		twoByteServerModules: [],
	}

	if (!options.skipBuild) {
		log('Running `vite build` (slim production-worker.ts origin entry)...')
		const started = performance.now()
		const committedConfig = parseJsonc<Record<string, unknown>>(
			await readFile(path.join(workerDir, 'wrangler.jsonc'), 'utf8'),
		)
		await writeFile(
			slimOriginTempConfig,
			`${JSON.stringify({ ...committedConfig, main: slimOriginEntry })}\n`,
		)
		const validationCommitSha =
			process.env.KODY_APP_COMMIT_SHA?.trim() ||
			'1111111111111111111111111111111111111111'
		try {
			await execFileAsync(resolveLocalBinary('vite'), ['build'], {
				cwd: repoRoot,
				env: {
					...envWithNodeHeapFloor(process.env),
					KODY_WRANGLER_CONFIG: slimOriginTempConfig,
					KODY_APP_COMMIT_SHA: validationCommitSha,
				},
				maxBuffer: 32 * 1024 * 1024,
			})
			report.viteBuildMs = Math.round(performance.now() - started)
			report.viteBuildPassed = true
		} catch (error) {
			report.viteBuildMs = Math.round(performance.now() - started)
			report.viteBuildPassed = false
			report.viteBuildError = formatExecError(error)
			return report
		} finally {
			await rm(slimOriginTempConfig, { force: true })
		}
	}

	// Remove Vite's deploy redirect file so subsequent `wrangler deploy --dry-run`
	// and `wrangler check startup` inside dist/<server> do not conflict.
	await rm(path.join(repoRoot, '.wrangler', 'deploy', 'config.json'), {
		force: true,
	})

	const serverInfo = resolveBuiltServerDir(distRoot)
	report.serverDirName = serverInfo?.dirName ?? null

	// 1. Bundle boundary check (`tools/ci/verify-angular-build.mjs`)
	log('Running `tools/ci/verify-angular-build.mjs --json`...')
	try {
		const { stdout } = await execFileAsync(
			process.execPath,
			[
				path.join(repoRoot, 'tools', 'ci', 'verify-angular-build.mjs'),
				distRoot,
				'--json',
			],
			{ cwd: repoRoot, maxBuffer: 16 * 1024 * 1024 },
		)
		const parsed = JSON.parse(stdout) as {
			reports: Array<{
				environment: string
				mapCount: number
				totalSources: number
				angularCoreCount: number
			}>
		}
		report.boundaryCheckPassed = true
		report.boundaryEnvironments = parsed.reports.map((env) => ({
			environment: env.environment,
			mapCount: env.mapCount,
			totalSources: env.totalSources,
			angularCoreCount: env.angularCoreCount,
		}))
	} catch (error) {
		report.boundaryCheckPassed = false
		report.boundaryCheckError = formatExecError(error)
	}

	// 2. Measure client JS gzip & check for two-byte server chunks
	const clientBundle = await measureClientJsBundle(
		path.join(distRoot, 'client'),
	)
	report.clientJsTotalGzipKb = clientBundle.totalGzipKb
	report.clientLargestChunkGzipKb = clientBundle.largestChunkGzipKb
	report.clientChunkCount = clientBundle.chunkCount

	if (serverInfo) {
		report.twoByteServerModules = await detectTwoByteServerModules(
			serverInfo.dirPath,
		)
	}

	// 3. `wrangler deploy --dry-run`
	if (!serverInfo || !existsSync(serverInfo.wranglerConfigPath)) {
		report.dryRunPassed = false
		report.dryRunError = `Built Wrangler config not found under ${distRoot}/server or ${distRoot}/ssr.`
		return report
	}

	const dryRunOutDir = await mkdtemp(path.join(tmpdir(), 'kody-ng-dry-run-'))
	log('Running `wrangler deploy --dry-run`...')
	try {
		const { stdout, stderr } = await execFileAsync(
			resolveLocalBinary('wrangler'),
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
		const combined = `${stdout}\n${stderr}`
		const parsed = parseWranglerDryRunUpload(combined)
		if (!parsed) {
			report.dryRunPassed = false
			report.dryRunError = `Could not parse Total Upload from wrangler deploy --dry-run output:\n${combined.slice(-1500)}`
		} else {
			report.totalUploadMiB = parsed.totalUploadMiB
			report.gzipUploadMiB = parsed.gzipUploadMiB
			report.dryRunPassed =
				parsed.totalUploadMiB < CLOUDFLARE_UPLOAD_CEILING_MIB
			if (!report.dryRunPassed) {
				report.dryRunError = `Total Upload ${parsed.totalUploadMiB} MiB exceeds Cloudflare's ${CLOUDFLARE_UPLOAD_CEILING_MIB} MiB ceiling.`
			}
		}
	} catch (error) {
		report.dryRunPassed = false
		report.dryRunError = formatExecError(error)
	} finally {
		await rm(dryRunOutDir, { recursive: true, force: true })
	}

	return report
}

export async function runStartupCpuCheck(options: {
	distRoot?: string
	runs?: number
	budgetMs?: number
	log?: (message: string) => void
}): Promise<StartupReport> {
	const distRoot = options.distRoot ?? path.join(repoRoot, 'dist')
	const runs = options.runs ?? 3
	const budgetMs = options.budgetMs ?? ORIGIN_STARTUP_CPU_BUDGET_MS
	const log = options.log ?? console.log

	const serverInfo = resolveBuiltServerDir(distRoot)
	if (!serverInfo || !existsSync(serverInfo.wranglerConfigPath)) {
		return {
			skipped: false,
			passed: false,
			budgetMs,
			bestActiveMs: null,
			samples: [],
			error: `Cannot profile startup: built wrangler.json missing under ${distRoot}.`,
		}
	}

	// Ensure no conflicting root deploy redirect remains.
	await rm(path.join(repoRoot, '.wrangler', 'deploy', 'config.json'), {
		force: true,
	})

	const profileDir = await mkdtemp(path.join(tmpdir(), 'kody-ng-startup-'))
	const samples: Array<StartupSample> = []
	try {
		for (let i = 0; i < runs; i += 1) {
			log(`Running \`wrangler check startup\` (sample ${i + 1}/${runs})...`)
			const outfile = path.join(profileDir, `origin-${i}.cpuprofile`)
			let summary: StartupSample | null = null
			let lastErr: unknown = null
			for (let attempt = 0; attempt < 3; attempt += 1) {
				try {
					const { stdout, stderr } = await execFileAsync(
						resolveLocalBinary('wrangler'),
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
					summary = parseStartupProfileSummary(`${stdout}\n${stderr}`)
					if (!summary) {
						throw new Error(
							`Could not parse wrangler check startup output:\n${stdout}\n${stderr}`,
						)
					}
					break
				} catch (error) {
					lastErr = error
					const msg = formatExecError(error)
					if (!/startup profiling timed out/i.test(msg) || attempt === 2) {
						throw error
					}
				}
			}
			if (!summary) {
				throw lastErr ?? new Error('Startup profile produced no summary.')
			}
			samples.push(summary)
		}

		const bestActiveMs = Number(
			Math.min(...samples.map((sample) => sample.activeMs)).toFixed(1),
		)
		const passed = bestActiveMs <= budgetMs
		return {
			skipped: false,
			passed,
			budgetMs,
			bestActiveMs,
			samples,
			...(passed
				? {}
				: {
						error: `Origin startup active CPU ${bestActiveMs} ms exceeds ${budgetMs} ms CI budget.`,
					}),
		}
	} catch (error) {
		return {
			skipped: false,
			passed: false,
			budgetMs,
			bestActiveMs:
				samples.length > 0
					? Number(Math.min(...samples.map((s) => s.activeMs)).toFixed(1))
					: null,
			samples,
			error: formatExecError(error),
		}
	} finally {
		await rm(profileDir, { recursive: true, force: true })
	}
}

export function formatExecError(error: unknown): string {
	if (!error || typeof error !== 'object') return String(error)
	const err = error as {
		message?: string
		stdout?: string | Buffer
		stderr?: string | Buffer
	}
	const parts = [
		err.message ?? '',
		typeof err.stderr === 'string'
			? err.stderr
			: Buffer.isBuffer(err.stderr)
				? err.stderr.toString('utf8')
				: '',
		typeof err.stdout === 'string'
			? err.stdout
			: Buffer.isBuffer(err.stdout)
				? err.stdout.toString('utf8')
				: '',
	]
		.map((part) => part.trim())
		.filter((part) => part.length > 0)
	return parts.join('\n').slice(0, 4000)
}
