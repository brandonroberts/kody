import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import {
	candidateWorkerName,
	maxVerificationAgeMs,
	reviewedRouterName,
	type AngularVerificationProof,
} from './angular-opt-in-config.ts'
import {
	generateAngularAssetManifest,
	verifyAngularAssetManifest,
	verifyAngularOptInReleaseGate,
} from './verify-angular-opt-in-manifest.ts'

const release = '9'.repeat(40)
const tempDirs: Array<string> = []

afterEach(async () => {
	while (tempDirs.length > 0) {
		await rm(tempDirs.pop()!, { recursive: true, force: true })
	}
})

async function createTempClientDir() {
	const dir = await mkdtemp(path.join(tmpdir(), 'angular-manifest-test-'))
	tempDirs.push(dir)
	return dir
}

async function writeFixtureFiles(
	root: string,
	files: Record<string, string>,
): Promise<void> {
	for (const [relativePath, content] of Object.entries(files)) {
		const target = path.join(root, relativePath)
		await mkdir(path.dirname(target), { recursive: true })
		await writeFile(target, content, 'utf8')
	}
}

test('generates and verifies SHA-256 manifest from flat dist/client/ while skipping control files and sourcemaps', async () => {
	const clientDir = await createTempClientDir()
	await writeFixtureFiles(clientDir, {
		'.assetsignore': '*.map\n',
		_headers: '/*\n  X-Test: 1\n',
		'assets/main-abc.js': 'console.log("angular")',
		'assets/main-abc.js.map': '{"version":3}',
		'assets/styles-xyz.css': 'body{margin:0}',
		'page-init.js': 'window.__kody=true',
	})

	const manifest = await generateAngularAssetManifest(clientDir, release)
	expect(manifest.release).toBe(release)
	expect(manifest.prefix).toBe(`/__ng/${release}/`)
	expect(manifest.assetPaths).toEqual([
		'assets/main-abc.js',
		'assets/styles-xyz.css',
		'page-init.js',
	])
	expect(manifest.digest).toMatch(/^[a-f0-9]{64}$/)
	expect(Object.keys(manifest.files).sort()).toEqual(manifest.assetPaths)

	const verified = await verifyAngularAssetManifest({
		clientDir,
		manifest,
		expectedDigest: manifest.digest,
	})
	expect(verified.digest).toBe(manifest.digest)
	expect(verified.contentDigest).toBe(manifest.contentDigest)
})

test('supports namespaced dist/client/__ng/<sha>/ and rejects files escaping the namespace', async () => {
	const clientDir = await createTempClientDir()
	await writeFixtureFiles(clientDir, {
		'.assetsignore': '*.map\n',
		[`__ng/${release}/assets/app.js`]: 'export const ok = true',
		[`__ng/${release}/page-init.js`]: 'export {}',
	})

	const manifest = await generateAngularAssetManifest(clientDir, release)
	expect(manifest.assetPaths).toEqual(['assets/app.js', 'page-init.js'])

	// An escaped top-level file outside __ng/ must be rejected
	await writeFixtureFiles(clientDir, {
		'leaked.js': 'console.log("escaped")',
	})
	await expect(
		generateAngularAssetManifest(clientDir, release),
	).rejects.toThrow(/escaped \/__ng\//i)
})

test('rejects symlinks and _rpc spoofing inside dist/client/', async () => {
	const symlinkDir = await createTempClientDir()
	await writeFixtureFiles(symlinkDir, {
		'assets/app.js': 'export const ok = true',
	})
	await symlink('/etc/hosts', path.join(symlinkDir, 'assets/link.js'))
	await expect(
		generateAngularAssetManifest(symlinkDir, release),
	).rejects.toThrow(/symlinks are forbidden/i)

	const rpcSpoofDir = await createTempClientDir()
	await writeFixtureFiles(rpcSpoofDir, {
		'assets/app.js': 'export const ok = true',
		'_rpc/fake.js': 'export const spoof = true',
	})
	await expect(
		generateAngularAssetManifest(rpcSpoofDir, release),
	).rejects.toThrow(/asset manifest/i)
})

test('verifyAngularAssetManifest detects byte tampering, missing files, extra files, and digest drift', async () => {
	const clientDir = await createTempClientDir()
	await writeFixtureFiles(clientDir, {
		'assets/app.js': 'console.log("v1")',
		'assets/styles.css': 'body{}',
	})
	const manifest = await generateAngularAssetManifest(clientDir, release)

	// Expected digest mismatch
	await expect(
		verifyAngularAssetManifest({
			clientDir,
			manifest,
			expectedDigest: '0'.repeat(64),
		}),
	).rejects.toThrow(/ANGULAR_ASSET_MANIFEST_SHA256/)

	// File modified after manifest generation (byte tamper)
	await writeFile(
		path.join(clientDir, 'assets/app.js'),
		'console.log("tampered")',
	)
	await expect(
		verifyAngularAssetManifest({ clientDir, manifest }),
	).rejects.toThrow(/SHA-256 content mismatch/i)

	// Restore file, then add unlisted extra file
	await writeFile(path.join(clientDir, 'assets/app.js'), 'console.log("v1")')
	await writeFile(path.join(clientDir, 'assets/extra.js'), 'extra')
	await expect(
		verifyAngularAssetManifest({ clientDir, manifest }),
	).rejects.toThrow(/extra/i)
})

test('verifyAngularOptInReleaseGate enforces manifest, inactive wrangler.jsonc, and < 1 hour proof freshness', async () => {
	const clientDir = await createTempClientDir()
	await writeFixtureFiles(clientDir, {
		'assets/app.js': 'export const ok = 1',
	})
	const manifest = await generateAngularAssetManifest(clientDir, release)
	const checkedAtMs = Date.parse('2026-12-07T14:00:00.000Z')
	const proof: AngularVerificationProof = {
		release,
		candidateName: candidateWorkerName(release),
		routerName: reviewedRouterName(release),
		assetManifestSha256: manifest.digest,
		checkedAt: new Date(checkedAtMs).toISOString(),
		checks: {
			health: 'pass',
			publicDocuments: 'pass',
			exactAssets: 'pass',
			anonymousDenial: 'pass',
			invalidPreference: 'pass',
			openRedirectDenied: 'pass',
		},
	}

	// Passes with repo wrangler.jsonc and fresh proof (< 1h)
	const passed = await verifyAngularOptInReleaseGate({
		clientDir,
		release,
		manifest,
		routerWranglerPath: path.resolve(
			'packages/angular-routing-worker/wrangler.jsonc',
		),
		proof,
		now: checkedAtMs + 15 * 60 * 1000,
	})
	expect(passed.manifest.digest).toBe(manifest.digest)
	expect(passed.proofFreshness?.ageMs).toBe(15 * 60 * 1000)

	// Rejects stale proof (>= 1h old)
	await expect(
		verifyAngularOptInReleaseGate({
			clientDir,
			release,
			manifest,
			routerWranglerPath: path.resolve(
				'packages/angular-routing-worker/wrangler.jsonc',
			),
			proof,
			now: checkedAtMs + maxVerificationAgeMs,
		}),
	).rejects.toThrow(/stale/i)

	// Rejects wrangler.jsonc with workers_dev: true or crons
	const badWranglerDir = await createTempClientDir()
	const badWranglerPath = path.join(badWranglerDir, 'wrangler.jsonc')
	await writeFile(
		badWranglerPath,
		JSON.stringify({
			name: candidateWorkerName(release),
			workers_dev: true,
			preview_urls: false,
			triggers: { crons: ['0 * * * *'] },
		}),
	)
	await expect(
		verifyAngularOptInReleaseGate({
			clientDir,
			release,
			manifest,
			candidateWranglerPath: badWranglerPath,
			proof,
			now: checkedAtMs + 1000,
		}),
	).rejects.toThrow(/workers_dev.*triggers\.crons/)
})
