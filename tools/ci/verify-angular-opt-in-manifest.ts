import { createHash } from 'node:crypto'
import { lstat, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isExecutedDirectly } from '../node-runtime.ts'
import {
	angularReleaseBase,
	assertReleaseSha,
	assertValidAssetPaths,
	assetManifestDigest,
	validateInactiveWranglerFile,
	validateVerificationProof,
	type AngularVerificationProof,
} from './angular-opt-in-config.ts'

const cloudflareRootControlFiles = new Set([
	'.assetsignore',
	'_headers',
	'_redirects',
])

export type GeneratedAngularAssetManifest = {
	release: string
	prefix: string
	assetPaths: Array<string>
	digest: string
	files: Record<string, string>
	contentDigest: string
}

export type GenerateManifestOptions = {
	includeSourceMaps?: boolean
}

export type VerifyManifestInput = {
	clientDir: string
	manifest: GeneratedAngularAssetManifest
	expectedDigest?: string
	includeSourceMaps?: boolean
}

export type VerifyReleaseGateInput = {
	clientDir: string
	release: string
	manifest?: GeneratedAngularAssetManifest
	expectedDigest?: string
	routerWranglerPath?: string
	candidateWranglerPath?: string
	proof?: AngularVerificationProof
	now?: number
	includeSourceMaps?: boolean
}

async function pathExistsAsDirectory(dirPath: string): Promise<boolean> {
	try {
		return (await stat(dirPath)).isDirectory()
	} catch (error) {
		if (
			error &&
			typeof error === 'object' &&
			'code' in error &&
			error.code === 'ENOENT'
		) {
			return false
		}
		throw error
	}
}

async function walkFiles(
	rootDir: string,
	currentDir: string,
	options: { includeSourceMaps: boolean; skipRootControlFiles: boolean },
	collected: Array<{ relativePath: string; absolutePath: string }>,
): Promise<void> {
	const entries = await readdir(currentDir, { withFileTypes: true })
	entries.sort((left, right) => left.name.localeCompare(right.name))
	for (const entry of entries) {
		const absolutePath = path.join(currentDir, entry.name)
		const fileStat = await lstat(absolutePath)
		if (fileStat.isSymbolicLink()) {
			throw new Error(
				`Symlinks are forbidden in Angular client assets: ${path.relative(rootDir, absolutePath)}`,
			)
		}
		if (fileStat.isDirectory()) {
			await walkFiles(rootDir, absolutePath, options, collected)
			continue
		}
		if (!fileStat.isFile()) continue
		const relativePath = path
			.relative(rootDir, absolutePath)
			.split(path.sep)
			.join('/')
		if (
			options.skipRootControlFiles &&
			!relativePath.includes('/') &&
			cloudflareRootControlFiles.has(relativePath)
		) {
			continue
		}
		if (!options.includeSourceMaps && relativePath.endsWith('.map')) {
			continue
		}
		collected.push({ relativePath, absolutePath })
	}
}

async function resolveAssetScanRoot(
	clientDir: string,
	release: string,
): Promise<{ scanRoot: string; namespaced: boolean }> {
	const resolvedClient = path.resolve(clientDir)
	if (!(await pathExistsAsDirectory(resolvedClient))) {
		throw new Error(`Client build directory not found: ${resolvedClient}`)
	}
	const namespacedRoot = path.join(resolvedClient, '__ng', release)
	if (await pathExistsAsDirectory(namespacedRoot)) {
		const topLevel = await readdir(resolvedClient)
		const escaped = topLevel.filter(
			(entry) => entry !== '__ng' && !cloudflareRootControlFiles.has(entry),
		)
		if (escaped.length > 0) {
			throw new Error(
				`Namespaced release assets escaped /__ng/: ${escaped.sort().join(', ')}`,
			)
		}
		const ngEntries = await readdir(path.join(resolvedClient, '__ng'))
		const unexpectedReleases = ngEntries.filter((entry) => entry !== release)
		if (unexpectedReleases.length > 0) {
			throw new Error(
				`Unexpected directories under __ng/: ${unexpectedReleases.sort().join(', ')}`,
			)
		}
		return { scanRoot: namespacedRoot, namespaced: true }
	}
	return { scanRoot: resolvedClient, namespaced: false }
}

function computeContentDigest(files: Record<string, string>): string {
	const entries = Object.entries(files).sort(([left], [right]) =>
		left.localeCompare(right),
	)
	return createHash('sha256').update(JSON.stringify(entries)).digest('hex')
}

/**
 * Scan `dist/client/` (either flat or release-namespaced under
 * `dist/client/__ng/<sha>/`) and produce a deterministic SHA-256 asset manifest
 * compatible with `packages/angular-routing-worker/index.ts`.
 */
export async function generateAngularAssetManifest(
	clientDir: string,
	release: string,
	options?: GenerateManifestOptions,
): Promise<GeneratedAngularAssetManifest> {
	const sha = assertReleaseSha(release)
	const { scanRoot, namespaced } = await resolveAssetScanRoot(clientDir, sha)
	const collected: Array<{ relativePath: string; absolutePath: string }> = []
	await walkFiles(
		scanRoot,
		scanRoot,
		{
			includeSourceMaps: options?.includeSourceMaps === true,
			skipRootControlFiles: !namespaced,
		},
		collected,
	)
	const rawPaths = collected.map((entry) => entry.relativePath)
	const assetPaths = assertValidAssetPaths(rawPaths)
	const absoluteByPath = new Map(
		collected.map((entry) => [entry.relativePath, entry.absolutePath] as const),
	)
	const files: Record<string, string> = {}
	for (const relativePath of assetPaths) {
		const bytes = await readFile(absoluteByPath.get(relativePath)!)
		files[relativePath] = createHash('sha256').update(bytes).digest('hex')
	}
	return {
		release: sha,
		prefix: angularReleaseBase(sha),
		assetPaths,
		digest: assetManifestDigest(assetPaths),
		files,
		contentDigest: computeContentDigest(files),
	}
}

/**
 * Verify a previously generated manifest against the live `dist/client/` files
 * on disk, rejecting missing files, extra/unlisted files, digest mismatches,
 * and byte-level content tampering.
 */
export async function verifyAngularAssetManifest(
	input: VerifyManifestInput,
): Promise<GeneratedAngularAssetManifest> {
	const sha = assertReleaseSha(input.manifest.release)
	const expectedPrefix = angularReleaseBase(sha)
	if (input.manifest.prefix !== expectedPrefix) {
		throw new Error(
			`Manifest prefix "${input.manifest.prefix}" does not match expected "${expectedPrefix}"`,
		)
	}
	const declaredPaths = assertValidAssetPaths(input.manifest.assetPaths)
	const declaredDigest = assetManifestDigest(declaredPaths)
	if (input.manifest.digest !== declaredDigest) {
		throw new Error(
			'Declared manifest digest does not match its own assetPaths list',
		)
	}
	if (input.expectedDigest && input.expectedDigest !== declaredDigest) {
		throw new Error(
			'Manifest digest does not match expected ANGULAR_ASSET_MANIFEST_SHA256',
		)
	}

	const actual = await generateAngularAssetManifest(input.clientDir, sha, {
		includeSourceMaps: input.includeSourceMaps,
	})
	if (actual.digest !== input.manifest.digest) {
		const actualSet = new Set(actual.assetPaths)
		const declaredSet = new Set(declaredPaths)
		const missing = declaredPaths.filter((p) => !actualSet.has(p))
		const extra = actual.assetPaths.filter((p) => !declaredSet.has(p))
		throw new Error(
			`Client asset manifest mismatch (missing: ${JSON.stringify(missing)}, extra: ${JSON.stringify(extra)})`,
		)
	}
	for (const assetPath of actual.assetPaths) {
		const expectedFileHash = input.manifest.files[assetPath]
		if (!expectedFileHash) {
			throw new Error(`Manifest missing SHA-256 content hash for ${assetPath}`)
		}
		if (expectedFileHash !== actual.files[assetPath]) {
			throw new Error(
				`SHA-256 content mismatch for client asset "${assetPath}" (file modified after manifest generation)`,
			)
		}
	}
	if (input.manifest.contentDigest !== actual.contentDigest) {
		throw new Error('Manifest contentDigest mismatch')
	}
	return actual
}

/**
 * Complete pre-activation verification gate:
 * 1. Generates or verifies the SHA-256 asset manifest from `dist/client/`.
 * 2. Validates inactive `wrangler.jsonc` files (`workers_dev: false`,
 *    `preview_urls: false`, zero `triggers.crons`).
 * 3. Enforces `< 1 hour` verification proof freshness when a proof is supplied.
 */
export async function verifyAngularOptInReleaseGate(
	input: VerifyReleaseGateInput,
): Promise<{
	manifest: GeneratedAngularAssetManifest
	proofFreshness: { ageMs: number; remainingMs: number } | null
}> {
	const sha = assertReleaseSha(input.release)
	const manifest = input.manifest
		? await verifyAngularAssetManifest({
				clientDir: input.clientDir,
				manifest: input.manifest,
				expectedDigest: input.expectedDigest,
				includeSourceMaps: input.includeSourceMaps,
			})
		: await generateAngularAssetManifest(input.clientDir, sha, {
				includeSourceMaps: input.includeSourceMaps,
			})

	if (manifest.release !== sha) {
		throw new Error(
			`Manifest release "${manifest.release}" does not match expected release "${sha}"`,
		)
	}
	if (input.expectedDigest && manifest.digest !== input.expectedDigest) {
		throw new Error(
			'Generated asset manifest digest does not match expected ANGULAR_ASSET_MANIFEST_SHA256',
		)
	}
	if (input.routerWranglerPath) {
		await validateInactiveWranglerFile(input.routerWranglerPath)
	}
	if (input.candidateWranglerPath) {
		await validateInactiveWranglerFile(input.candidateWranglerPath)
	}
	const proofFreshness = input.proof
		? validateVerificationProof(
				input.proof,
				{ release: sha, assetManifestSha256: manifest.digest },
				input.now,
			)
		: null

	return { manifest, proofFreshness }
}

function readFlag(args: ReadonlyArray<string>, flag: string): string | null {
	const index = args.indexOf(flag)
	if (index === -1) return null
	return args[index + 1] ?? null
}

if (isExecutedDirectly(import.meta.url)) {
	const [mode, ...rest] = process.argv.slice(2)
	if (mode === 'generate') {
		const [clientDir, release, outputPath] = rest
		if (!clientDir || !release) {
			throw new Error(
				'Usage: verify-angular-opt-in-manifest.ts generate <dist/client> <release-sha> [output.json]',
			)
		}
		const manifest = await generateAngularAssetManifest(clientDir, release)
		const serialized = `${JSON.stringify(manifest, null, '\t')}\n`
		if (outputPath) {
			await writeFile(outputPath, serialized, { mode: 0o600 })
		} else {
			process.stdout.write(serialized)
		}
	} else if (mode === 'verify') {
		const [clientDir, manifestPath, ...flags] = rest
		if (!clientDir || !manifestPath) {
			throw new Error(
				'Usage: verify-angular-opt-in-manifest.ts verify <dist/client> <manifest.json> [--wrangler <path>] [--candidate-wrangler <path>] [--proof <path>]',
			)
		}
		const manifest = JSON.parse(
			await readFile(manifestPath, 'utf8'),
		) as GeneratedAngularAssetManifest
		const routerWranglerPath = readFlag(flags, '--wrangler') ?? undefined
		const candidateWranglerPath =
			readFlag(flags, '--candidate-wrangler') ?? undefined
		const proofPath = readFlag(flags, '--proof')
		const proof = proofPath
			? (JSON.parse(
					await readFile(proofPath, 'utf8'),
				) as AngularVerificationProof)
			: undefined
		const result = await verifyAngularOptInReleaseGate({
			clientDir,
			release: manifest.release,
			manifest,
			routerWranglerPath,
			candidateWranglerPath,
			proof,
		})
		console.log(
			`Verified ${result.manifest.assetPaths.length} Angular canary client assets (digest ${result.manifest.digest})`,
		)
	} else {
		throw new Error(
			'Usage: verify-angular-opt-in-manifest.ts <generate|verify> ...',
		)
	}
}
