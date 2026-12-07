import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, test } from 'vitest'

const directories: Array<string> = []

afterEach(() => {
	for (const directory of directories.splice(0)) {
		rmSync(directory, { recursive: true, force: true })
	}
})

function makeDistFixture(options: {
	clientSources?: Array<string>
	serverSources?: Array<string>
	serverDirName?: 'server' | 'ssr'
	includeAngularCore?: { client?: boolean; server?: boolean }
	emitMaps?: { client?: boolean; server?: boolean }
}) {
	const root = mkdtempSync(join(tmpdir(), 'kody-angular-build-boundary-'))
	directories.push(root)
	const serverDirName = options.serverDirName ?? 'server'
	const includeClientCore = options.includeAngularCore?.client ?? true
	const includeServerCore = options.includeAngularCore?.server ?? true
	const emitClientMap = options.emitMaps?.client ?? true
	const emitServerMap = options.emitMaps?.server ?? true

	const entries = [
		{
			dir: 'client',
			sources: [
				...(includeClientCore
					? ['../../node_modules/@angular/core/fesm2022/core.mjs']
					: []),
				...(options.clientSources ?? []),
			],
			emitMap: emitClientMap,
		},
		{
			dir: serverDirName,
			sources: [
				...(includeServerCore
					? ['../../node_modules/@angular/core/fesm2022/core.mjs']
					: []),
				...(options.serverSources ?? []),
			],
			emitMap: emitServerMap,
		},
	]

	for (const entry of entries) {
		mkdirSync(join(root, entry.dir), { recursive: true })
		if (entry.emitMap) {
			writeFileSync(
				join(root, entry.dir, 'bundle.js.map'),
				JSON.stringify({ sources: entry.sources }),
			)
		}
	}

	return (extraArgs: Array<string> = []) =>
		execFileSync(
			process.execPath,
			[resolve('tools/ci/verify-angular-build.mjs'), root, ...extraArgs],
			{ stdio: 'pipe', encoding: 'utf8' },
		)
}

test('verify-angular-build passes for clean Angular client + server builds (both dist/server and dist/ssr)', () => {
	for (const serverDirName of ['server', 'ssr'] as const) {
		const output = makeDistFixture({ serverDirName })()
		expect(output).toContain('client: 1 @angular/core source entries')
		expect(output).toContain(`${serverDirName}: 1 @angular/core source entries`)
	}
})

test('verify-angular-build emits valid JSON summary with --json', () => {
	const raw = makeDistFixture({ serverDirName: 'ssr' })(['--json'])
	const parsed = JSON.parse(raw) as {
		reports: Array<{ environment: string; angularCoreCount: number }>
	}
	expect(parsed.reports.map((r) => r.environment)).toEqual(['client', 'ssr'])
	expect(parsed.reports.every((r) => r.angularCoreCount === 1)).toBe(true)
})

test('verify-angular-build fails when @angular/core is missing from client or server source maps', () => {
	expect(() =>
		makeDistFixture({ includeAngularCore: { client: false } })(),
	).toThrow('client: expected @angular/core entries')
	expect(() =>
		makeDistFixture({ includeAngularCore: { server: false } })(),
	).toThrow('server: expected @angular/core entries')
})

test('verify-angular-build fails when sourcemaps are missing', () => {
	expect(() => makeDistFixture({ emitMaps: { client: false } })()).toThrow(
		'no .map source maps found',
	)
})

test('verify-angular-build rejects React, Redact, zone.js, Angular JIT compiler, and perf-probe in client or server bundles', () => {
	const forbiddenCases = [
		{
			source: '../../node_modules/react/index.js',
			error: 'upstream React runtime modules',
		},
		{
			source: '../../node_modules/react-dom/client.js',
			error: 'upstream React runtime modules',
		},
		{
			source: '../../node_modules/scheduler/cjs/scheduler.production.js',
			error: 'upstream React runtime modules',
		},
		{
			source: '../../node_modules/@tanstack/redact/index.ts',
			error: '@tanstack/redact runtime modules',
		},
		{
			source: '../../node_modules/zone.js/fesm2015/zone.js',
			error: 'zone.js',
		},
		{
			source: '../../node_modules/@angular/compiler/fesm2022/compiler.mjs',
			error: '@angular/compiler (JIT)',
		},
		{
			source: '../../packages/worker/start/perf-probe.ts',
			error: 'perf-probe.ts',
		},
		{
			source: '../../packages/worker/angular/perf-probe.ts',
			error: 'perf-probe.ts',
		},
	]

	for (const item of forbiddenCases) {
		expect(() => makeDistFixture({ clientSources: [item.source] })()).toThrow(
			item.error,
		)
		expect(() => makeDistFixture({ serverSources: [item.source] })()).toThrow(
			item.error,
		)
	}
})

test('verify-angular-build rejects server-only OAuth/WASM modules and Node builtin stubs in client bundles only', () => {
	const serverOnlySources = [
		'../../node_modules/@resvg/resvg-wasm/index.js',
		'../../node_modules/@cloudflare/workers-oauth-provider/dist/index.js',
		'../../packages/worker/start/server/package-app-oauth-protocol.ts',
		'../../packages/worker/angular/server/package-app-oauth-protocol.ts',
		'../../packages/worker/src/app/package-app-oauth-authorize.ts',
		'../../packages/worker/.generated/oauth-provider.mjs',
		'../../packages/worker/.generated/worker-bundler.mjs',
	]

	for (const source of serverOnlySources) {
		expect(() => makeDistFixture({ clientSources: [source] })()).toThrow(
			'server-only OAuth or WASM',
		)
		expect(() => makeDistFixture({ serverSources: [source] })()).not.toThrow()
	}

	for (const stub of [
		'../../../__vite-browser-external',
		'../../../__vite-browser-external:node:async_hooks',
	]) {
		expect(() => makeDistFixture({ clientSources: [stub] })()).toThrow(
			'Node builtin stubs',
		)
		expect(() => makeDistFixture({ serverSources: [stub] })()).not.toThrow()
	}
})
