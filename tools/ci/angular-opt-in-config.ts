import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { isExecutedDirectly } from '../node-runtime.ts'
import { parseJsonc } from './resource-utils.ts'

export const maxVerificationAgeMs = 60 * 60 * 1000
export const angularControlPrefix = '/__ng/'
export const legacyWorkerName = 'kody-production'
export const routerBaseName = 'kody-angular-router'
export const activationRoutePattern = 'kody.codes/*'

export type JsonConfig = Record<string, unknown>

export type AngularVerificationProofChecks = {
	health: 'pass'
	publicDocuments: 'pass'
	exactAssets: 'pass'
	anonymousDenial: 'pass'
	invalidPreference: 'pass'
	openRedirectDenied: 'pass'
}

export type AngularVerificationProof = {
	release: string
	candidateName: string
	routerName: string
	assetManifestSha256: string
	checkedAt: string
	checks: AngularVerificationProofChecks
}

export type AngularOptInConfigInput = {
	production: JsonConfig
	routerBase: JsonConfig
	release: string
	allowedPersonIds: ReadonlyArray<string>
	assetPaths: ReadonlyArray<string>
}

export type AngularOptInManifest = {
	release: string
	prefix: string
	candidateName: string
	routerName: string
	legacyName: string
	origin: string
	activationRoute: string
	activated: false
	allowedPersonIds: Array<string>
	assetPaths: Array<string>
	assetManifestSha256: string
	secretProvisioning: string
}

export type AngularOptInConfigResult = {
	candidate: JsonConfig
	router: JsonConfig
	manifest: AngularOptInManifest
}

function record(value: unknown, label: string): JsonConfig {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new Error(`${label} must be an object`)
	return value as JsonConfig
}

function entries(value: unknown, label: string): Array<JsonConfig> {
	if (value === undefined) return []
	if (!Array.isArray(value)) throw new Error(`${label} must be an array`)
	return value.map((entry) => record(entry, label))
}

function required(value: unknown, label: string): string {
	if (typeof value !== 'string' || !value.trim())
		throw new Error(`${label} must be resolved`)
	if (/preview|pr-\d+|unconfigured|placeholder|<|>/i.test(value))
		throw new Error(`${label} must reference production`)
	return value
}

function hasControlOrSpaceChar(value: string) {
	for (const character of value) {
		const code = character.charCodeAt(0)
		if (code <= 32 || code === 127) return true
	}
	return false
}

export function assertReleaseSha(release: string): string {
	if (!/^[a-f0-9]{40}$/.test(release))
		throw new Error('A full 40-character lowercase hex release SHA is required')
	return release
}

export function candidateWorkerName(release: string): string {
	return `kody-angular-${assertReleaseSha(release)}`
}

export function reviewedRouterName(
	release: string,
	declared?: unknown,
): string {
	const expected = `kody-angular-router-${assertReleaseSha(release)}`
	if (declared === undefined || declared === expected) return expected
	throw new Error('Router name must pin the exact reviewed release')
}

export function angularReleaseBase(release: string): string {
	return `${angularControlPrefix}${assertReleaseSha(release)}/`
}

export function assertValidAllowedPersonIds(
	ids: ReadonlyArray<string>,
): Array<string> {
	if (
		!Array.isArray(ids) ||
		ids.length === 0 ||
		new Set(ids).size !== ids.length ||
		ids.some((id) => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))
	) {
		throw new Error(
			'Allowlist must be a non-empty deduplicated array of 64-character hex stable_user_id hashes',
		)
	}
	return [...ids]
}

export function isValidAssetRelativePath(assetPath: string): boolean {
	if (typeof assetPath !== 'string' || !assetPath || assetPath.startsWith('/'))
		return false
	if (/[%\\?#]/.test(assetPath) || hasControlOrSpaceChar(assetPath))
		return false
	if (
		assetPath
			.split('/')
			.some((segment) => !segment || segment === '.' || segment === '..')
	)
		return false
	if (
		assetPath === '_rpc' ||
		assetPath.startsWith('_rpc/') ||
		assetPath === '_serverFn' ||
		assetPath.startsWith('_serverFn/')
	)
		return false
	return true
}

export function assertValidAssetPaths(
	assetPaths: ReadonlyArray<string>,
): Array<string> {
	if (
		!Array.isArray(assetPaths) ||
		assetPaths.length === 0 ||
		new Set(assetPaths).size !== assetPaths.length ||
		assetPaths.some((assetPath) => !isValidAssetRelativePath(assetPath))
	) {
		throw new Error(
			'Asset manifest must contain non-empty, unique, safe release-relative asset paths',
		)
	}
	return [...assetPaths].sort()
}

export function assetManifestDigest(assetPaths: ReadonlyArray<string>): string {
	const sorted = assertValidAssetPaths(assetPaths)
	return createHash('sha256').update(JSON.stringify(sorted)).digest('hex')
}

export function routerEntrySource(
	release: string,
	assetPaths: ReadonlyArray<string>,
): string {
	const sha = assertReleaseSha(release)
	const sorted = assertValidAssetPaths(assetPaths)
	const manifest = {
		release: sha,
		assetPaths: sorted,
		digest: assetManifestDigest(sorted),
	}
	return `import { createRoutingWorker } from './index.ts'\nexport default createRoutingWorker(${JSON.stringify(manifest)})\n`
}

/**
 * Enforce that a canary candidate or routing worker Wrangler configuration is
 * strictly inactive: `workers_dev: false`, `preview_urls: false`, zero
 * `triggers.crons`, and no routes, custom domains, migrations, or queue
 * consumers.
 */
export function assertInactiveWorkerConfig(
	config: JsonConfig,
	options?: { expectedName?: string },
): void {
	const invalid: Array<string> = []
	if (options?.expectedName && config.name !== options.expectedName)
		invalid.push('name')
	if (config.workers_dev !== false) invalid.push('workers_dev')
	if (config.preview_urls !== false) invalid.push('preview_urls')

	if (config.triggers !== undefined) {
		if (
			!config.triggers ||
			typeof config.triggers !== 'object' ||
			Array.isArray(config.triggers)
		) {
			invalid.push('triggers')
		} else {
			const triggerEntries = Object.entries(config.triggers as JsonConfig)
			for (const [key, value] of triggerEntries) {
				if (key === 'crons') {
					if (!Array.isArray(value) || value.length > 0)
						invalid.push('triggers.crons')
				} else {
					invalid.push(`triggers.${key}`)
				}
			}
		}
	}

	for (const key of [
		'env',
		'routes',
		'route',
		'custom_domains',
		'migrations',
		'email',
		'unsafe',
		'dispatch_namespaces',
		'tail_consumers',
		'streaming_tail_consumers',
	]) {
		const value = config[key]
		if (value === undefined) continue
		if (Array.isArray(value) && value.length === 0) continue
		if (
			value &&
			typeof value === 'object' &&
			!Array.isArray(value) &&
			Object.keys(value).length === 0
		)
			continue
		invalid.push(key)
	}

	const queues = config.queues as JsonConfig | undefined
	if (
		queues &&
		queues.consumers !== undefined &&
		(!Array.isArray(queues.consumers) || queues.consumers.length > 0)
	) {
		invalid.push('queues.consumers')
	}

	const durable = config.durable_objects as
		| { bindings?: Array<JsonConfig> }
		| undefined
	for (const binding of durable?.bindings ?? []) {
		if (
			typeof binding.script_name !== 'string' ||
			!binding.script_name ||
			(options?.expectedName && binding.script_name === options.expectedName)
		) {
			invalid.push('durable_objects.bindings.script_name')
		}
	}

	for (const workflow of (config.workflows ?? []) as Array<JsonConfig>) {
		if (
			typeof workflow.script_name !== 'string' ||
			!workflow.script_name ||
			(options?.expectedName && workflow.script_name === options.expectedName)
		) {
			invalid.push('workflows.script_name')
		}
	}

	if (invalid.length > 0) {
		throw new Error(
			`Inactive worker config rejected fields: ${[...new Set(invalid)].join(', ')}`,
		)
	}
}

export async function validateInactiveWranglerFile(
	filePath: string,
	options?: { expectedName?: string },
): Promise<JsonConfig> {
	const raw = await readFile(filePath, 'utf8')
	const parsed = record(parseJsonc<unknown>(raw), filePath)
	assertInactiveWorkerConfig(parsed, options)
	return parsed
}

const requiredProofChecks: ReadonlyArray<keyof AngularVerificationProofChecks> =
	[
		'health',
		'publicDocuments',
		'exactAssets',
		'anonymousDenial',
		'invalidPreference',
		'openRedirectDenied',
	]

/**
 * Enforce that pre-activation verification proof matches the exact target
 * release + manifest digest and is strictly fresher than 1 hour
 * (`maxVerificationAgeMs = 60 * 60 * 1000`).
 */
export function validateVerificationProof(
	proof: AngularVerificationProof,
	expected: { release: string; assetManifestSha256?: string },
	now = Date.now(),
): { ageMs: number; remainingMs: number } {
	const release = assertReleaseSha(expected.release)
	if (
		proof.release !== release ||
		proof.candidateName !== candidateWorkerName(release) ||
		proof.routerName !== reviewedRouterName(release)
	) {
		throw new Error(
			'Verification proof must pin the exact approved Angular release, candidate, and router',
		)
	}
	if (!/^[a-f0-9]{64}$/.test(proof.assetManifestSha256)) {
		throw new Error(
			'Verification proof must include a 64-character hex asset manifest SHA-256',
		)
	}
	if (
		expected.assetManifestSha256 &&
		proof.assetManifestSha256 !== expected.assetManifestSha256
	) {
		throw new Error(
			'Verification proof asset manifest SHA-256 does not match the release manifest',
		)
	}
	const checkedAtMs = Date.parse(proof.checkedAt)
	if (!Number.isFinite(checkedAtMs)) {
		throw new Error(
			'Verification proof checkedAt must be a valid ISO timestamp',
		)
	}
	const ageMs = now - checkedAtMs
	if (ageMs < 0) {
		throw new Error('Verification proof checkedAt cannot be in the future')
	}
	if (ageMs >= maxVerificationAgeMs) {
		throw new Error(
			`Verification proof is stale (${Math.round(ageMs / 1000)}s old); must be less than ${maxVerificationAgeMs / 1000}s old before activation`,
		)
	}
	const checks = record(proof.checks, 'proof.checks')
	for (const key of requiredProofChecks) {
		if (checks[key] !== 'pass') {
			throw new Error(`Verification proof check "${key}" must equal "pass"`)
		}
	}
	return { ageMs, remainingMs: maxVerificationAgeMs - ageMs }
}

/** Pure config transform. It never ensures resources, runs migrations, or deploys. */
export function buildAngularOptInConfig(
	input: AngularOptInConfigInput,
): AngularOptInConfigResult {
	const release = assertReleaseSha(input.release)
	const allowedPersonIds = assertValidAllowedPersonIds(input.allowedPersonIds)
	const assetPaths = assertValidAssetPaths(input.assetPaths)
	const digest = assetManifestDigest(assetPaths)

	const production = structuredClone(input.production)
	const selected =
		production.env === undefined
			? production
			: {
					...production,
					...record(record(production.env, 'env').production, 'env.production'),
				}
	delete selected.env

	const legacyName = required(selected.name, 'production worker name')
	if (legacyName !== legacyWorkerName)
		throw new Error(`The legacy worker must be ${legacyWorkerName}`)

	const vars = record(selected.vars, 'production vars')
	if (vars.APP_BASE_URL !== 'https://kody.codes')
		throw new Error('Production APP_BASE_URL must be https://kody.codes')
	if (vars.SENTRY_ENVIRONMENT !== 'production')
		throw new Error('Only an existing production config is accepted')

	for (const key of Object.keys(vars)) {
		if (/SECRET|PRIVATE_KEY|TOKEN|PASSWORD/.test(key) && vars[key])
			throw new Error(`Provision ${key} securely, not through generated vars`)
	}

	for (const [section, field] of [
		['d1_databases', 'database_id'],
		['kv_namespaces', 'id'],
		['r2_buckets', 'bucket_name'],
		['vectorize', 'index_name'],
		['services', 'service'],
		['analytics_engine_datasets', 'dataset'],
	] as const) {
		for (const entry of entries(selected[section], section)) {
			required(entry[field], `${section}.${field}`)
			delete entry.migrations_dir
			delete entry.migrations_table
			delete entry.preview_database_id
			delete entry.preview_id
			delete entry.preview_bucket_name
		}
	}

	const databases = entries(selected.d1_databases, 'd1_databases')
	const appDb = databases.find((entry) => entry.binding === 'APP_DB')
	if (!appDb) throw new Error('Resolved production APP_DB is required')

	for (const binding of entries(
		record(selected.durable_objects ?? {}, 'durable_objects').bindings,
		'durable_objects.bindings',
	)) {
		binding.script_name = required(
			binding.script_name,
			'durable object script_name',
		)
	}
	for (const workflow of entries(selected.workflows, 'workflows')) {
		workflow.script_name = required(
			workflow.script_name,
			'workflow script_name',
		)
	}

	const queues = record(selected.queues ?? {}, 'queues')
	for (const producer of entries(queues.producers, 'queues.producers'))
		required(producer.queue, 'queue producer')
	selected.queues = { producers: queues.producers ?? [] }

	for (const key of [
		'routes',
		'route',
		'custom_domains',
		'triggers',
		'migrations',
		'email',
		'dispatch_namespaces',
		'tail_consumers',
		'streaming_tail_consumers',
		'unsafe',
	])
		delete selected[key]

	const candidateName = candidateWorkerName(release)
	selected.name = candidateName
	selected.vars = { ...vars, APP_COMMIT_SHA: release }
	delete (selected.vars as JsonConfig).APP_DEPLOY_INFO
	selected.workers_dev = false
	selected.preview_urls = false
	assertInactiveWorkerConfig(selected, { expectedName: candidateName })

	const router = structuredClone(input.routerBase)
	if (
		router.name === legacyName ||
		router.name === candidateName ||
		router.name !== routerBaseName
	) {
		throw new Error(
			`The router worker must be ${routerBaseName} and must not replace either origin worker`,
		)
	}
	for (const key of [
		'env',
		'routes',
		'route',
		'custom_domains',
		'triggers',
		'migrations',
		'queues',
		'email',
		'durable_objects',
		'workflows',
		'dispatch_namespaces',
		'tail_consumers',
		'streaming_tail_consumers',
		'unsafe',
	])
		delete router[key]

	const routerName = reviewedRouterName(release)
	router.name = routerName
	router.workers_dev = false
	router.preview_urls = false
	router.services = [
		{ binding: 'LEGACY', service: legacyName },
		{ binding: 'ANGULAR', service: candidateName },
	]
	router.d1_databases = [
		{
			binding: 'APP_DB',
			database_name: appDb.database_name,
			database_id: appDb.database_id,
		},
	]
	router.main = './angular-entry.generated.ts'
	router.vars = {
		APP_BASE_URL: vars.APP_BASE_URL,
		ANGULAR_RELEASE: release,
		ANGULAR_ALLOWED_PERSON_IDS: JSON.stringify(allowedPersonIds),
		ANGULAR_ASSET_MANIFEST_SHA256: digest,
	}
	assertInactiveWorkerConfig(router, { expectedName: routerName })

	return {
		candidate: selected,
		router,
		manifest: {
			release,
			prefix: angularReleaseBase(release),
			candidateName,
			routerName,
			legacyName,
			origin: String(vars.APP_BASE_URL),
			activationRoute: activationRoutePattern,
			activated: false,
			allowedPersonIds,
			assetPaths,
			assetManifestSha256: digest,
			secretProvisioning:
				'Supply the existing production secrets from their trusted source. Cloudflare cannot return secret values. Candidate COOKIE_SECRET and encryption keys must match production. Router COOKIE_SECRET must match production, ANGULAR_ROLLOUT_SECRET must be distinct and at least 32 characters. Do not rotate live secrets.',
		},
	}
}

if (isExecutedDirectly(import.meta.url)) {
	const [mode, ...rest] = process.argv.slice(2)
	if (mode === 'validate-wrangler') {
		const [wranglerPath, expectedName] = rest
		if (!wranglerPath) {
			throw new Error(
				'Usage: angular-opt-in-config.ts validate-wrangler <wrangler.jsonc> [expected-name]',
			)
		}
		await validateInactiveWranglerFile(
			wranglerPath,
			expectedName ? { expectedName } : undefined,
		)
		console.log(`Validated inactive Wrangler config: ${wranglerPath}`)
	} else if (mode === 'validate-proof') {
		const [proofPath, release, expectedDigest] = rest
		if (!proofPath || !release) {
			throw new Error(
				'Usage: angular-opt-in-config.ts validate-proof <proof.json> <release-sha> [manifest-sha256]',
			)
		}
		const proof = JSON.parse(
			await readFile(proofPath, 'utf8'),
		) as AngularVerificationProof
		const freshness = validateVerificationProof(proof, {
			release,
			assetManifestSha256: expectedDigest,
		})
		console.log(
			`Verified fresh proof (${Math.round(freshness.ageMs / 1000)}s old, ${Math.round(freshness.remainingMs / 1000)}s remaining)`,
		)
	} else if (mode === 'build') {
		const [
			productionPath,
			routerPath,
			release,
			peoplePath,
			assetsPath,
			outputPath,
		] = rest
		if (
			!productionPath ||
			!routerPath ||
			!release ||
			!peoplePath ||
			!assetsPath ||
			!outputPath
		) {
			throw new Error(
				'Usage: angular-opt-in-config.ts build <production.json> <router.jsonc> <release-sha> <approved-person-ids.json> <asset-paths.json> <output.json>',
			)
		}
		const result = buildAngularOptInConfig({
			production: parseJsonc<JsonConfig>(
				await readFile(productionPath, 'utf8'),
			),
			routerBase: parseJsonc<JsonConfig>(await readFile(routerPath, 'utf8')),
			release,
			allowedPersonIds: JSON.parse(
				await readFile(peoplePath, 'utf8'),
			) as Array<string>,
			assetPaths: JSON.parse(
				await readFile(assetsPath, 'utf8'),
			) as Array<string>,
		})
		await writeFile(outputPath, `${JSON.stringify(result, null, '\t')}\n`, {
			mode: 0o600,
		})
	} else {
		throw new Error(
			'Usage: angular-opt-in-config.ts <build|validate-wrangler|validate-proof> ...',
		)
	}
}
