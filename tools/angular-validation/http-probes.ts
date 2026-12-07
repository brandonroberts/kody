import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import getPort from 'get-port'
import { resolveLocalD1PersistPath } from '../local-d1-persist.ts'
import { resolveLocalBinary, resolveNpmCommand } from '../node-runtime.ts'
import { formatExecError } from './build-and-startup.ts'
import type {
	AuthenticatedRouteProbe,
	AuthenticatedSsrReport,
	CspInspection,
	HttpContractProbeResult,
	HttpContractsReport,
	PublicSsrAndCacheReport,
} from './types.ts'

const execFileAsync = promisify(execFile)
const repoRoot = fileURLToPath(new URL('../..', import.meta.url))

export const DEFAULT_PRIMARY_USER = {
	email: 'kody@example.com',
	username: 'kody',
	password: 'ilikecode',
} as const

export const DEFAULT_COMPANION_USER = {
	email: 'jane@example.com',
	username: 'jane',
	password: 'ilikecode',
} as const

export function computePercentile(
	values: ReadonlyArray<number>,
	percentile: number,
): number | null {
	if (values.length === 0) return null
	const sorted = [...values].sort((a, b) => a - b)
	const idx = Math.min(
		sorted.length - 1,
		Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1),
	)
	return Number(sorted[idx]!.toFixed(1))
}

function readHtmlAttr(tag: string, attrName: string): string | null {
	const doubleQuoted = new RegExp(`\\b${attrName}\\s*=\\s*"([^"]*)"`, 'i').exec(
		tag,
	)
	if (doubleQuoted?.[1] !== undefined) return doubleQuoted[1]
	const singleQuoted = new RegExp(`\\b${attrName}\\s*=\\s*'([^']*)'`, 'i').exec(
		tag,
	)
	if (singleQuoted?.[1] !== undefined) return singleQuoted[1]
	return null
}

export function extractHtmlHeadMetadata(html: string): {
	title: string | null
	metaDescription: string | null
	canonicalUrl: string | null
	hasVisibleBodyText: boolean
} {
	const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)
	const title = titleMatch?.[1]?.replace(/\s+/g, ' ').trim() || null

	let metaDescription: string | null = null
	const metaTags = html.match(/<meta\b[^>]*>/gi) ?? []
	for (const tag of metaTags) {
		if (readHtmlAttr(tag, 'name')?.toLowerCase() === 'description') {
			const content = readHtmlAttr(tag, 'content')?.trim()
			if (content) {
				metaDescription = content
				break
			}
		}
	}

	let canonicalUrl: string | null = null
	const linkTags = html.match(/<link\b[^>]*>/gi) ?? []
	for (const tag of linkTags) {
		if (readHtmlAttr(tag, 'rel')?.toLowerCase() === 'canonical') {
			const href = readHtmlAttr(tag, 'href')?.trim()
			if (href) {
				canonicalUrl = href
				break
			}
		}
	}

	const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html)
	const bodyRaw = bodyMatch?.[1] ?? html
	const strippedBody = bodyRaw
		.replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
		.replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
		.replace(/<[^>]+>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()

	return {
		title,
		metaDescription,
		canonicalUrl,
		hasVisibleBodyText: strippedBody.length >= 20,
	}
}

export function inspectCspAndScripts(
	cspHeader: string | null,
	html: string,
): CspInspection {
	if (!cspHeader) {
		return {
			present: false,
			rawHeader: null,
			scriptSrc: null,
			hasSelfInScriptSrc: false,
			hasUnsafeInlineInScriptSrc: false,
			nonce: null,
			inlineScriptCount: 0,
			unmatchedInlineScripts: 0,
		}
	}

	const directives = cspHeader
		.split(';')
		.map((part) => part.trim())
		.filter((part) => part.length > 0)
	const scriptSrcDirective =
		directives.find((d) => /^script-src(?:\s|$)/i.test(d)) ?? null
	const hasSelfInScriptSrc = scriptSrcDirective
		? /(?:^|\s)'self'(?:\s|$)/i.test(scriptSrcDirective)
		: false
	const hasUnsafeInlineInScriptSrc = scriptSrcDirective
		? /(?:^|\s)'unsafe-inline'(?:\s|$)/i.test(scriptSrcDirective)
		: false
	const nonceMatch = scriptSrcDirective
		? /'nonce-([^']+)'/i.exec(scriptSrcDirective)
		: null
	const nonce = nonceMatch?.[1] ?? null

	let inlineScriptCount = 0
	let unmatchedInlineScripts = 0
	const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi
	for (const match of html.matchAll(scriptRegex)) {
		const attrs = match[1] ?? ''
		const body = (match[2] ?? '').trim()
		// Ignore external scripts (<script src="...">) and non-executable data/JSON-LD scripts
		if (/\bsrc\s*=/i.test(attrs)) continue
		const scriptType = (readHtmlAttr(attrs, 'type') ?? '').trim().toLowerCase()
		if (
			scriptType === 'application/json' ||
			scriptType === 'application/ld+json' ||
			scriptType === 'importmap'
		) {
			continue
		}
		if (body.length === 0) continue
		inlineScriptCount += 1
		const scriptNonce = readHtmlAttr(attrs, 'nonce')
		if (!nonce || scriptNonce !== nonce) {
			unmatchedInlineScripts += 1
		}
	}

	return {
		present: true,
		rawHeader: cspHeader,
		scriptSrc: scriptSrcDirective,
		hasSelfInScriptSrc,
		hasUnsafeInlineInScriptSrc,
		nonce,
		inlineScriptCount,
		unmatchedInlineScripts,
	}
}

export function parseRoundTripDepth(header: string | null): number | null {
	if (!header) return null
	const match = /\bdepth=(\d+)\b/i.exec(header)
	if (!match?.[1]) return null
	const depth = Number.parseInt(match[1], 10)
	return Number.isFinite(depth) ? depth : null
}

export async function migrateAndSeedLocalD1(options: {
	persistTo?: string
	log?: (message: string) => void
}): Promise<void> {
	const log = options.log ?? console.log
	const persistTo = options.persistTo ?? resolveLocalD1PersistPath()
	const env = { ...process.env, WRANGLER_PERSIST_TO: persistTo }

	log(`Migrating local D1 (persist-to: ${persistTo})...`)
	await execFileAsync(resolveNpmCommand(), ['run', 'migrate:local'], {
		cwd: repoRoot,
		env,
		maxBuffer: 16 * 1024 * 1024,
	})

	log('Seeding local D1 with primary and companion test accounts...')
	await execFileAsync(
		process.execPath,
		[
			path.join(repoRoot, 'tools', 'seed-test-data.ts'),
			'--local',
			'--persist-to',
			persistTo,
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
			maxBuffer: 16 * 1024 * 1024,
		},
	)
}

export type ManagedWorkerdServer = {
	origin: string
	stop: () => Promise<void>
	logs: () => string
}

export async function startBuiltWorkerdServer(options: {
	wranglerConfigPath: string
	persistTo?: string
	port?: number
	timeoutMs?: number
	log?: (message: string) => void
}): Promise<ManagedWorkerdServer> {
	const log = options.log ?? console.log
	const port = options.port ?? (await getPort())
	const persistTo = path.resolve(
		options.persistTo ?? resolveLocalD1PersistPath(),
	)
	const timeoutMs = options.timeoutMs ?? 45_000

	if (!existsSync(options.wranglerConfigPath)) {
		throw new Error(
			`Cannot boot workerd: Wrangler config missing at ${options.wranglerConfigPath}`,
		)
	}

	const cwd = path.dirname(options.wranglerConfigPath)
	const configFile = path.basename(options.wranglerConfigPath)
	const origin = `http://localhost:${port}`
	log(
		`Booting local workerd at ${origin} from ${options.wranglerConfigPath}...`,
	)

	let output = ''
	const child: ChildProcess = spawn(
		resolveLocalBinary('wrangler'),
		[
			'dev',
			'--config',
			configFile,
			'--local',
			'--ip',
			'localhost',
			'--port',
			String(port),
			'--persist-to',
			persistTo,
			'--inspector-port',
			'0',
			'--var',
			'WRANGLER_IS_LOCAL_DEV:true',
			'--var',
			'SENTRY_ENVIRONMENT:test',
			'--var',
			`APP_BASE_URL:${origin}`,
			'--var',
			`APP_COMMIT_SHA:${process.env.KODY_APP_COMMIT_SHA?.trim() || '1111111111111111111111111111111111111111'}`,
		],
		{
			cwd,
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
				`Local workerd exited before becoming ready (code=${exitInfo.code}, signal=${exitInfo.signal}). Logs:\n${output.slice(-2000)}`,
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
		await new Promise((resolve) => setTimeout(resolve, 400))
	}

	await stop()
	throw new Error(
		`Timed out waiting ${timeoutMs} ms for workerd at ${origin}/health. Logs:\n${output.slice(-2000)}`,
	)
}

export async function probePublicSsrAndCache(options: {
	origin: string
	route?: string
	burstCount?: number
}): Promise<PublicSsrAndCacheReport> {
	const route = options.route ?? '/'
	const burstCount = options.burstCount ?? 20
	const url = `${options.origin}${route}`

	try {
		const res1 = await fetch(url, { redirect: 'follow' })
		const html1 = await res1.text()
		const csp1 = inspectCspAndScripts(
			res1.headers.get('content-security-policy'),
			html1,
		)
		const meta = extractHtmlHeadMetadata(html1)

		const res2 = await fetch(url, { redirect: 'follow' })
		const html2 = await res2.text()
		const csp2 = inspectCspAndScripts(
			res2.headers.get('content-security-policy'),
			html2,
		)

		const nonceRotatedAcrossRequests = Boolean(
			csp1.nonce && csp2.nonce && csp1.nonce !== csp2.nonce,
		)
		const secondRequestNonceMatchesAllScripts =
			Boolean(csp2.nonce) && csp2.unmatchedInlineScripts === 0

		// Stability / latency burst
		const ttfbSamples: Array<number> = []
		let burstFailures = 0
		for (let i = 0; i < burstCount; i += 1) {
			const started = performance.now()
			try {
				const r = await fetch(url, { redirect: 'follow' })
				await r.arrayBuffer()
				ttfbSamples.push(performance.now() - started)
				if (r.status !== 200) burstFailures += 1
			} catch {
				burstFailures += 1
			}
		}

		const errors: Array<string> = []
		if (res1.status !== 200) errors.push(`GET ${route} returned ${res1.status}`)
		if (!meta.title) errors.push('Missing <title> in SSR HTML')
		if (!meta.metaDescription)
			errors.push('Missing <meta name="description"> in SSR HTML')
		if (!meta.canonicalUrl)
			errors.push('Missing <link rel="canonical"> in SSR HTML')
		if (!meta.hasVisibleBodyText)
			errors.push('SSR HTML body has insufficient visible text')
		if (!csp1.present) errors.push('Missing Content-Security-Policy header')
		if (!csp1.hasSelfInScriptSrc) errors.push("CSP script-src missing 'self'")
		if (csp1.hasUnsafeInlineInScriptSrc)
			errors.push("CSP script-src must NOT include 'unsafe-inline'")
		if (!csp1.nonce) errors.push('CSP script-src missing per-request nonce')
		if (csp1.unmatchedInlineScripts > 0)
			errors.push(
				`${csp1.unmatchedInlineScripts} inline <script> tags missing matching CSP nonce on request 1`,
			)
		if (!nonceRotatedAcrossRequests)
			errors.push(
				`Per-request CSP nonce did not rotate across two anonymous requests (req1=${csp1.nonce}, req2=${csp2.nonce})`,
			)
		if (!secondRequestNonceMatchesAllScripts)
			errors.push(
				`${csp2.unmatchedInlineScripts} inline <script> tags did not match rotated CSP nonce on request 2 (edge-cache nonce rewrite failure)`,
			)
		if (burstFailures > 0)
			errors.push(`${burstFailures}/${burstCount} SSR burst requests failed`)

		return {
			passed: errors.length === 0,
			error: errors.length > 0 ? errors.join('; ') : undefined,
			route,
			status: res1.status,
			htmlBytes: Buffer.byteLength(html1, 'utf8'),
			title: meta.title,
			metaDescription: meta.metaDescription,
			canonicalUrl: meta.canonicalUrl,
			hasVisibleBodyText: meta.hasVisibleBodyText,
			cspFirstRequest: csp1,
			cspSecondRequest: csp2,
			nonceRotatedAcrossRequests,
			secondRequestNonceMatchesAllScripts,
			firstCacheHeader:
				res1.headers.get('x-kody-cache') ?? res1.headers.get('cache-control'),
			secondCacheHeader:
				res2.headers.get('x-kody-cache') ?? res2.headers.get('cache-control'),
			burstRequests: burstCount,
			burstFailures,
			burstTtfbMedianMs: computePercentile(ttfbSamples, 50),
			burstTtfbP95Ms: computePercentile(ttfbSamples, 95),
		}
	} catch (error) {
		const emptyCsp = inspectCspAndScripts(null, '')
		return {
			passed: false,
			error: formatExecError(error),
			route,
			status: null,
			htmlBytes: 0,
			title: null,
			metaDescription: null,
			canonicalUrl: null,
			hasVisibleBodyText: false,
			cspFirstRequest: emptyCsp,
			cspSecondRequest: emptyCsp,
			nonceRotatedAcrossRequests: false,
			secondRequestNonceMatchesAllScripts: false,
			firstCacheHeader: null,
			secondCacheHeader: null,
			burstRequests: 0,
			burstFailures: 1,
			burstTtfbMedianMs: null,
			burstTtfbP95Ms: null,
		}
	}
}

export async function loginForSessionCookie(options: {
	origin: string
	email: string
	password: string
}): Promise<{
	status: number
	cookieHeader: string | null
	bodyText: string
}> {
	const response = await fetch(`${options.origin}/auth`, {
		method: 'POST',
		headers: {
			'content-type': 'application/json',
			origin: options.origin,
		},
		body: JSON.stringify({
			email: options.email,
			password: options.password,
			mode: 'login',
		}),
		redirect: 'manual',
	})
	const bodyText = await response.text()
	const setCookies = response.headers.getSetCookie?.() ?? []
	const cookiePairs = setCookies
		.map((raw) => raw.split(';')[0]?.trim() ?? '')
		.filter((pair) => pair.includes('='))
	return {
		status: response.status,
		cookieHeader: cookiePairs.length > 0 ? cookiePairs.join('; ') : null,
		bodyText,
	}
}

export async function probeRetainedHttpContracts(options: {
	origin: string
	authCookie?: string | null
}): Promise<HttpContractsReport> {
	const specs: Array<{
		name: string
		method: 'GET' | 'HEAD' | 'POST'
		path: string
		expectedStatuses: ReadonlyArray<number>
		headers?: Record<string, string>
		validateBody?: (body: string, contentType: string | null) => string | null
	}> = [
		{
			name: 'Health endpoint',
			method: 'GET',
			path: '/health',
			expectedStatuses: [200],
		},
		{
			name: 'Health HEAD support',
			method: 'HEAD',
			path: '/health',
			expectedStatuses: [200],
		},
		{
			name: 'robots.txt',
			method: 'GET',
			path: '/robots.txt',
			expectedStatuses: [200],
			validateBody: (body) =>
				/user-agent/i.test(body) ? null : 'Missing User-agent directive',
		},
		{
			name: 'robots.txt HEAD support',
			method: 'HEAD',
			path: '/robots.txt',
			expectedStatuses: [200],
		},
		{
			name: 'sitemap.xml',
			method: 'GET',
			path: '/sitemap.xml',
			expectedStatuses: [200],
			validateBody: (body) =>
				/<urlset\b|<sitemapindex\b/i.test(body) ? null : 'Invalid XML sitemap',
		},
		{
			name: 'llms.txt',
			method: 'GET',
			path: '/llms.txt',
			expectedStatuses: [200],
			validateBody: (body) =>
				body.trim().length > 20 ? null : 'Empty /llms.txt body',
		},
		{
			name: 'auth.md',
			method: 'GET',
			path: '/auth.md',
			expectedStatuses: [200],
			validateBody: (body) =>
				body.trim().length > 20 ? null : 'Empty /auth.md body',
		},
		{
			name: 'MCP server card discovery',
			method: 'GET',
			path: '/.well-known/mcp/server-card.json',
			expectedStatuses: [200],
			validateBody: (body) => {
				try {
					JSON.parse(body)
					return null
				} catch {
					return 'Invalid JSON body'
				}
			},
		},
		{
			name: 'Session endpoint (anonymous)',
			method: 'GET',
			path: '/session',
			expectedStatuses: [200, 401],
		},
		{
			name: 'Account packages JSON (unauthenticated rejected)',
			method: 'GET',
			path: '/account/packages.json',
			expectedStatuses: [401],
		},
		{
			name: 'HEAD token protection (/oauth/authorize)',
			method: 'HEAD',
			path: '/oauth/authorize?client_id=test&redirect_uri=https://example.com&response_type=code',
			expectedStatuses: [405],
		},
	]

	if (options.authCookie) {
		specs.push({
			name: 'Account packages JSON (authenticated)',
			method: 'GET',
			path: '/account/packages.json',
			expectedStatuses: [200],
			headers: { cookie: options.authCookie },
			validateBody: (body) => {
				try {
					JSON.parse(body)
					return null
				} catch {
					return 'Invalid JSON body'
				}
			},
		})
	}

	const results: Array<HttpContractProbeResult> = []
	for (const spec of specs) {
		try {
			const response = await fetch(`${options.origin}${spec.path}`, {
				method: spec.method,
				headers: spec.headers,
				redirect: 'manual',
			})
			const contentType = response.headers.get('content-type')
			const body = spec.method === 'HEAD' ? '' : await response.text()
			const statusOk = spec.expectedStatuses.includes(response.status)
			const bodyError =
				statusOk && spec.validateBody
					? spec.validateBody(body, contentType)
					: null
			results.push({
				name: spec.name,
				method: spec.method,
				path: spec.path,
				expectedStatuses: spec.expectedStatuses,
				actualStatus: response.status,
				contentType,
				passed: statusOk && bodyError === null,
				detail: !statusOk
					? `Expected HTTP ${spec.expectedStatuses.join('/')} but received ${response.status}`
					: (bodyError ?? undefined),
			})
		} catch (error) {
			results.push({
				name: spec.name,
				method: spec.method,
				path: spec.path,
				expectedStatuses: spec.expectedStatuses,
				actualStatus: null,
				contentType: null,
				passed: false,
				detail: formatExecError(error),
			})
		}
	}

	return {
		passed: results.every((r) => r.passed),
		results,
	}
}

export async function probeAuthenticatedPrivateSsr(options: {
	origin: string
	cookieHeader: string | null
	loginStatus: number | null
	routes: ReadonlyArray<string>
	expectedUsername: string
}): Promise<AuthenticatedSsrReport> {
	if (!options.cookieHeader) {
		return {
			skipped: false,
			passed: false,
			loginStatus: options.loginStatus,
			sessionEmail: null,
			error: `Login failed (status=${options.loginStatus ?? 'ERR'}); no session cookie returned.`,
			routes: [],
		}
	}

	let sessionEmail: string | null = null
	try {
		const sessionRes = await fetch(`${options.origin}/session`, {
			headers: { cookie: options.cookieHeader },
		})
		if (sessionRes.ok) {
			const json = (await sessionRes.json()) as {
				email?: string
				user?: { email?: string }
				session?: { email?: string } | null
			}
			sessionEmail =
				json.session?.email ?? json.email ?? json.user?.email ?? null
		}
	} catch {
		// Recorded below if missing
	}

	const routeResults: Array<AuthenticatedRouteProbe> = []
	for (const routePath of options.routes) {
		try {
			const res = await fetch(`${options.origin}${routePath}`, {
				headers: { cookie: options.cookieHeader },
				redirect: 'manual',
			})
			const html = await res.text()
			const cacheControl = res.headers.get('cache-control')
			const serverTiming = res.headers.get('server-timing')
			const roundTripsHeader = res.headers.get('x-kody-round-trips')
			const roundTripDepth = parseRoundTripDepth(roundTripsHeader)
			const meta = extractHtmlHeadMetadata(html)

			const issues: Array<string> = []
			if (res.status !== 200) {
				issues.push(
					`Expected 200 for authenticated SSR, got ${res.status}${res.headers.get('location') ? ` -> ${res.headers.get('location')}` : ''}`,
				)
			}
			if (!cacheControl || !/private|no-store/i.test(cacheControl)) {
				issues.push(
					`Private SSR missing private/no-store Cache-Control (got ${cacheControl ?? 'none'})`,
				)
			}
			if (!serverTiming) {
				issues.push('Missing Server-Timing header on private SSR response')
			}
			if (!meta.hasVisibleBodyText) {
				issues.push('Private SSR HTML missing visible content')
			}
			const hasExpectedContent =
				meta.hasVisibleBodyText &&
				(html.includes(options.expectedUsername) || meta.title !== null)

			routeResults.push({
				path: routePath,
				status: res.status,
				passed: issues.length === 0,
				cacheControl,
				serverTiming,
				roundTripsHeader,
				roundTripDepth,
				hasExpectedContent,
				detail: issues.length > 0 ? issues.join('; ') : undefined,
			})
		} catch (error) {
			routeResults.push({
				path: routePath,
				status: null,
				passed: false,
				cacheControl: null,
				serverTiming: null,
				roundTripsHeader: null,
				roundTripDepth: null,
				hasExpectedContent: false,
				detail: formatExecError(error),
			})
		}
	}

	const allRoutesPassed =
		routeResults.length > 0 && routeResults.every((r) => r.passed)
	const passed = Boolean(sessionEmail) && allRoutesPassed
	return {
		skipped: false,
		passed,
		loginStatus: options.loginStatus,
		sessionEmail,
		error: !sessionEmail
			? 'GET /session did not return signed-in user email'
			: allRoutesPassed
				? undefined
				: routeResults
						.filter((r) => !r.passed)
						.map((r) => `${r.path}: ${r.detail ?? r.status}`)
						.join(' | '),
		routes: routeResults,
	}
}
