#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const forbiddenCommonRules = [
	{
		id: 'react-runtime',
		label: 'upstream React runtime modules (react, react-dom, scheduler)',
		pattern: /\/node_modules\/(?:react|react-dom|scheduler)\//,
	},
	{
		id: 'tanstack-redact',
		label: '@tanstack/redact runtime modules',
		pattern: /\/@tanstack\/redact\//,
	},
	{
		id: 'zone-js',
		label: 'zone.js (Angular build must stay zoneless)',
		pattern: /(?:^|\/)zone\.js(?:\/|$)/,
	},
	{
		id: 'angular-jit-compiler',
		label: '@angular/compiler (JIT) or @angular/compiler-cli modules',
		pattern: /\/@angular\/compiler(?:-cli)?\//,
	},
	{
		id: 'perf-probe',
		label: 'dev-only binding perf probe (perf-probe.ts)',
		pattern: /(?:^|\/)packages\/worker\/(?:start|angular)\/perf-probe\.ts$/,
	},
	{
		id: 'retired-website-runtime',
		label: 'retired website rendering runtime',
		pattern:
			/(?:^|\/)packages\/worker\/(?:src\/app\/(?:ssr-render|ssr-document)\.tsx|client\/(?:client-router|app-root|app)\.tsx)$/,
	},
]

const forbiddenClientOnlyRules = [
	{
		id: 'server-only-oauth-or-wasm',
		label: 'server-only OAuth or WASM rasterization/bundler modules',
		pattern:
			/\/@resvg\/resvg-wasm\/|\/esbuild-wasm\/|\/@cloudflare\/workers-oauth-provider\/|(?:^|\/)packages\/worker\/(?:(?:start|angular)\/server\/package-app-oauth-protocol|src\/app\/package-app-oauth-authorize)\.ts$|(?:^|\/)packages\/worker\/\.generated\/(?:oauth-provider|worker-bundler)\.mjs$/,
	},
	{
		id: 'node-builtin-stubs',
		label:
			'Node builtin stubs (__vite-browser-external; server-only module leaked into client)',
		pattern: /(?:^|\/)__vite-browser-external(?::|$)/,
	},
]

export function collectSourceMapSources(directory) {
	const result = new Set()
	let mapCount = 0
	function walk(dir) {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			const file = join(dir, entry.name)
			if (entry.isDirectory()) {
				walk(file)
			} else if (entry.name.endsWith('.map')) {
				mapCount += 1
				const parsed = JSON.parse(readFileSync(file, 'utf8'))
				for (const source of parsed.sources ?? []) {
					if (typeof source === 'string') {
						result.add(source.replaceAll('\\', '/'))
					}
				}
			}
		}
	}
	walk(directory)
	return { sources: [...result], mapCount }
}

export function resolveServerEnvironments(root) {
	const candidates = ['server', 'ssr'].filter((name) =>
		existsSync(join(root, name)),
	)
	if (candidates.length === 0) {
		throw new Error(
			`Expected a server build directory under ${root} (checked "server" and "ssr").`,
		)
	}
	return candidates
}

export function verifyEnvironmentSources(environment, directory) {
	if (!existsSync(directory)) {
		throw new Error(`${environment}: build directory missing at ${directory}`)
	}
	const { sources: modules, mapCount } = collectSourceMapSources(directory)
	if (mapCount === 0) {
		throw new Error(
			`${environment}: no .map source maps found under ${directory}; build must emit sourcemaps for boundary verification.`,
		)
	}

	const angularCore = modules.filter((source) =>
		/\/@angular\/core\//.test(source),
	)
	const violations = []

	if (angularCore.length === 0) {
		violations.push({
			rule: 'angular-core-present',
			message: `${environment}: expected @angular/core entries in source maps, found 0`,
			matches: [],
		})
	}

	const rules =
		environment === 'client'
			? [...forbiddenCommonRules, ...forbiddenClientOnlyRules]
			: forbiddenCommonRules

	for (const rule of rules) {
		const matches = modules.filter((source) => rule.pattern.test(source))
		if (matches.length > 0) {
			violations.push({
				rule: rule.id,
				message: `${environment}: forbidden ${rule.label} leaked into build: ${JSON.stringify(matches.slice(0, 10))}${matches.length > 10 ? ` (+${matches.length - 10} more)` : ''}`,
				matches,
			})
		}
	}

	return {
		environment,
		directory,
		mapCount,
		totalSources: modules.length,
		angularCoreCount: angularCore.length,
		violations,
	}
}

export function verifyAngularBuild(rootDir = 'dist') {
	const root = resolve(rootDir)
	const serverEnvs = resolveServerEnvironments(root)
	const environments = ['client', ...serverEnvs]
	const reports = environments.map((env) =>
		verifyEnvironmentSources(env, join(root, env)),
	)
	const allViolations = reports.flatMap((report) => report.violations)
	if (allViolations.length > 0) {
		throw new Error(allViolations.map((v) => v.message).join('\n'))
	}
	return { root, reports }
}

const isDirectExecution =
	process.argv[1] &&
	pathToFileURL(resolve(process.argv[1])).href === import.meta.url

if (isDirectExecution) {
	const args = process.argv.slice(2)
	const jsonMode = args.includes('--json')
	const positional = args.filter((arg) => !arg.startsWith('--'))
	const root = positional[0] ?? 'dist'
	const result = verifyAngularBuild(root)
	if (jsonMode) {
		console.log(JSON.stringify(result, null, 2))
	} else {
		for (const report of result.reports) {
			console.log(
				`${report.environment}: ${report.angularCoreCount} @angular/core source entries (${report.mapCount} maps, ${report.totalSources} unique sources), zero forbidden React/Redact/zone.js/JIT/server-only leaks`,
			)
		}
	}
}
