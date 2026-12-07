import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import {
	assertInactiveWorkerConfig,
	assetManifestDigest,
	buildAngularOptInConfig,
	candidateWorkerName,
	maxVerificationAgeMs,
	reviewedRouterName,
	routerEntrySource,
	validateInactiveWranglerFile,
	validateVerificationProof,
	type AngularVerificationProof,
	type JsonConfig,
} from './angular-opt-in-config.ts'

const release = 'a'.repeat(40)
const personA = '1'.repeat(64)
const personB = '2'.repeat(64)
const assetPaths = ['assets/main-abc.js', 'assets/styles-xyz.css']

const tempDirs: Array<string> = []

afterEach(async () => {
	while (tempDirs.length > 0) {
		await rm(tempDirs.pop()!, { recursive: true, force: true })
	}
})

function sampleProductionConfig(): JsonConfig {
	return {
		name: 'kody-production',
		workers_dev: true,
		preview_urls: true,
		routes: [{ pattern: 'kody.codes/*', custom_domain: true }],
		triggers: { crons: ['*/5 * * * *'] },
		vars: {
			APP_BASE_URL: 'https://kody.codes',
			SENTRY_ENVIRONMENT: 'production',
			APP_COMMIT_SHA: '0'.repeat(40),
			APP_DEPLOY_INFO: '{"old":true}',
		},
		d1_databases: [
			{
				binding: 'APP_DB',
				database_name: 'kody-app-prod',
				database_id: '11111111-2222-3333-4444-555555555555',
				migrations_dir: 'migrations',
			},
		],
		durable_objects: {
			bindings: [
				{
					name: 'MCP',
					class_name: 'McpAgent',
					script_name: 'kody-platform',
				},
			],
		},
		queues: {
			producers: [{ binding: 'JOBS_QUEUE', queue: 'kody-jobs-prod' }],
			consumers: [{ queue: 'kody-jobs-prod' }],
		},
	}
}

function sampleRouterBase(): JsonConfig {
	return {
		name: 'kody-angular-router',
		main: './index.ts',
		compatibility_date: '2026-04-16',
		compatibility_flags: ['nodejs_compat'],
		workers_dev: false,
		preview_urls: false,
	}
}

function sampleProof(
	overrides: Partial<AngularVerificationProof> = {},
): AngularVerificationProof {
	return {
		release,
		candidateName: candidateWorkerName(release),
		routerName: reviewedRouterName(release),
		assetManifestSha256: assetManifestDigest(assetPaths),
		checkedAt: '2026-12-07T12:00:00.000Z',
		checks: {
			health: 'pass',
			publicDocuments: 'pass',
			exactAssets: 'pass',
			anonymousDenial: 'pass',
			invalidPreference: 'pass',
			openRedirectDenied: 'pass',
		},
		...overrides,
	}
}

test('buildAngularOptInConfig produces strictly inactive candidate and router configs', () => {
	const result = buildAngularOptInConfig({
		production: sampleProductionConfig(),
		routerBase: sampleRouterBase(),
		release,
		allowedPersonIds: [personA, personB],
		assetPaths,
	})

	expect(result.candidate.name).toBe(`kody-angular-${release}`)
	expect(result.candidate.workers_dev).toBe(false)
	expect(result.candidate.preview_urls).toBe(false)
	expect(result.candidate.triggers).toBeUndefined()
	expect(result.candidate.routes).toBeUndefined()
	expect((result.candidate.queues as JsonConfig).consumers).toBeUndefined()
	expect((result.candidate.vars as JsonConfig).APP_COMMIT_SHA).toBe(release)
	expect((result.candidate.vars as JsonConfig).APP_DEPLOY_INFO).toBeUndefined()
	expect(
		(result.candidate.d1_databases as Array<JsonConfig>)[0]?.migrations_dir,
	).toBeUndefined()

	expect(result.router.name).toBe(`kody-angular-router-${release}`)
	expect(result.router.workers_dev).toBe(false)
	expect(result.router.preview_urls).toBe(false)
	expect(result.router.triggers).toBeUndefined()
	expect(result.router.services).toEqual([
		{ binding: 'LEGACY', service: 'kody-production' },
		{ binding: 'ANGULAR', service: `kody-angular-${release}` },
	])
	expect(result.router.vars).toEqual({
		APP_BASE_URL: 'https://kody.codes',
		ANGULAR_RELEASE: release,
		ANGULAR_ALLOWED_PERSON_IDS: JSON.stringify([personA, personB]),
		ANGULAR_ASSET_MANIFEST_SHA256: assetManifestDigest(assetPaths),
	})
	expect(result.manifest.activated).toBe(false)
	expect(result.manifest.prefix).toBe(`/__ng/${release}/`)
})

test('buildAngularOptInConfig rejects invalid SHAs, allowlists, unsafe asset paths, and leaked secrets', () => {
	expect(() =>
		buildAngularOptInConfig({
			production: sampleProductionConfig(),
			routerBase: sampleRouterBase(),
			release: 'not-a-sha',
			allowedPersonIds: [personA],
			assetPaths,
		}),
	).toThrow(/release SHA/i)

	for (const badAllowlist of [[], [personA, personA], ['bad-id']]) {
		expect(() =>
			buildAngularOptInConfig({
				production: sampleProductionConfig(),
				routerBase: sampleRouterBase(),
				release,
				allowedPersonIds: badAllowlist,
				assetPaths,
			}),
		).toThrow(/allowlist/i)
	}

	for (const badPaths of [
		[],
		['../escape.js'],
		['assets/a%2fb.js'],
		['assets/ctrl\u0007.js'],
		['_rpc'],
		['_rpc/login'],
		['_serverFn/login'],
		['/leading-slash.js'],
		['assets/dup.js', 'assets/dup.js'],
	]) {
		expect(() =>
			buildAngularOptInConfig({
				production: sampleProductionConfig(),
				routerBase: sampleRouterBase(),
				release,
				allowedPersonIds: [personA],
				assetPaths: badPaths,
			}),
		).toThrow(/asset manifest/i)
	}

	const withSecretVar = sampleProductionConfig()
	;(withSecretVar.vars as JsonConfig).COOKIE_SECRET = 'leaked'
	expect(() =>
		buildAngularOptInConfig({
			production: withSecretVar,
			routerBase: sampleRouterBase(),
			release,
			allowedPersonIds: [personA],
			assetPaths,
		}),
	).toThrow(/Provision COOKIE_SECRET securely/i)
})

test('assertInactiveWorkerConfig and validateInactiveWranglerFile enforce workers_dev, preview_urls, and zero crons', async () => {
	// Repo base wrangler.jsonc must pass validation
	const repoWrangler = await validateInactiveWranglerFile(
		path.resolve('packages/angular-routing-worker/wrangler.jsonc'),
		{ expectedName: 'kody-angular-router' },
	)
	expect(repoWrangler.workers_dev).toBe(false)
	expect(repoWrangler.preview_urls).toBe(false)

	// Explicit empty triggers.crons is accepted
	expect(() =>
		assertInactiveWorkerConfig({
			name: 'kody-angular-router',
			workers_dev: false,
			preview_urls: false,
			triggers: { crons: [] },
		}),
	).not.toThrow()

	// Rejects workers_dev != false, preview_urls != false, non-empty crons, routes, queue consumers
	for (const [label, broken] of [
		[
			'workers_dev',
			{ name: 'kody-angular-router', workers_dev: true, preview_urls: false },
		],
		[
			'preview_urls',
			{ name: 'kody-angular-router', workers_dev: false, preview_urls: true },
		],
		[
			'triggers.crons',
			{
				name: 'kody-angular-router',
				workers_dev: false,
				preview_urls: false,
				triggers: { crons: ['0 * * * *'] },
			},
		],
		[
			'routes',
			{
				name: 'kody-angular-router',
				workers_dev: false,
				preview_urls: false,
				routes: [{ pattern: 'kody.codes/*' }],
			},
		],
		[
			'queues.consumers',
			{
				name: 'kody-angular-router',
				workers_dev: false,
				preview_urls: false,
				queues: { consumers: [{ queue: 'q' }] },
			},
		],
	] as const) {
		expect(() => assertInactiveWorkerConfig(broken)).toThrow(
			new RegExp(label.replace('.', '\\.')),
		)
	}

	const dir = await mkdtemp(path.join(tmpdir(), 'angular-wrangler-check-'))
	tempDirs.push(dir)
	const badFile = path.join(dir, 'wrangler.jsonc')
	await writeFile(
		badFile,
		`{
			// comment allowed in JSONC
			"name": "kody-angular-router",
			"workers_dev": false,
			"preview_urls": false,
			"triggers": { "crons": ["*/15 * * * *"] },
		}`,
	)
	await expect(validateInactiveWranglerFile(badFile)).rejects.toThrow(
		/triggers\.crons/,
	)
})

test('validateVerificationProof enforces strict < 1 hour freshness and exact release pinning', () => {
	expect(maxVerificationAgeMs).toBe(60 * 60 * 1000)
	const proof = sampleProof()
	const checkedAtMs = Date.parse(proof.checkedAt)

	// Fresh (59m 59s old) passes
	const fresh = validateVerificationProof(
		proof,
		{ release, assetManifestSha256: proof.assetManifestSha256 },
		checkedAtMs + maxVerificationAgeMs - 1000,
	)
	expect(fresh.ageMs).toBe(maxVerificationAgeMs - 1000)
	expect(fresh.remainingMs).toBe(1000)

	// Exactly 1 hour old fails (< 1 hour required)
	expect(() =>
		validateVerificationProof(
			proof,
			{ release, assetManifestSha256: proof.assetManifestSha256 },
			checkedAtMs + maxVerificationAgeMs,
		),
	).toThrow(/stale/i)

	// Older than 1 hour fails
	expect(() =>
		validateVerificationProof(
			proof,
			{ release, assetManifestSha256: proof.assetManifestSha256 },
			checkedAtMs + maxVerificationAgeMs + 60_000,
		),
	).toThrow(/stale/i)

	// Future timestamp fails
	expect(() =>
		validateVerificationProof(proof, { release }, checkedAtMs - 1000),
	).toThrow(/future/i)

	// Wrong manifest digest fails
	expect(() =>
		validateVerificationProof(
			proof,
			{ release, assetManifestSha256: 'f'.repeat(64) },
			checkedAtMs + 1000,
		),
	).toThrow(/manifest SHA-256/i)

	// Wrong release fails
	expect(() =>
		validateVerificationProof(
			sampleProof({ release: 'b'.repeat(40) }),
			{ release },
			checkedAtMs + 1000,
		),
	).toThrow(/exact approved Angular release/i)

	// Failed check inside proof fails
	expect(() =>
		validateVerificationProof(
			sampleProof({
				checks: {
					...proof.checks,
					openRedirectDenied: 'fail' as 'pass',
				},
			}),
			{ release },
			checkedAtMs + 1000,
		),
	).toThrow(/openRedirectDenied/i)
})

test('routerEntrySource embeds deterministic sorted manifest and matching digest', () => {
	const entry = routerEntrySource(release, [
		'page-init.js',
		'assets/chunk-b.js',
		'assets/chunk-a.js',
	])
	expect(entry).toContain("import { createRoutingWorker } from './index.ts'")
	expect(entry).toContain(
		assetManifestDigest([
			'assets/chunk-a.js',
			'assets/chunk-b.js',
			'page-init.js',
		]),
	)
})
