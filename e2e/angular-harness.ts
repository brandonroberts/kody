import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import angular from '@analogjs/vite-plugin-angular'
import { build, type Plugin } from 'vite'

const repoRoot = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	'..',
)
const harnessDir = path.join(repoRoot, '.tmp/angular-e2e-harness')

function inlineCssImports(filePath: string): string {
	const dir = path.dirname(filePath)
	const raw = readFileSync(filePath, 'utf8')
	return raw.replace(
		/@import\s+['"]([^'"]+)['"]\s*;/g,
		(_match, specifier: string) =>
			inlineCssImports(path.resolve(dir, specifier)),
	)
}

/**
 * Return `public/styles.css` + `angular/styles/primitives.css` with all local
 * `@import` directives inlined for standalone Playwright component fixtures.
 */
export function readAngularAppStyles(): string {
	return [
		readFileSync(
			path.join(repoRoot, 'packages/worker/public/styles.css'),
			'utf8',
		),
		inlineCssImports(
			path.join(repoRoot, 'packages/worker/angular/styles/primitives.css'),
		),
	].join('\n')
}

export type AngularHarnessOptions = {
	/** Standalone Angular TypeScript entry source calling `bootstrapApplication(...)`. */
	entrySource: string
	/** Optional virtual module stubs keyed by exact specifier or RegExp source. */
	stubs?: Array<{ filter: RegExp; code: string }>
}

export type AngularHarnessBundle = {
	js: string
	css: string
	moduleIds: Array<string>
}

/**
 * Compile a standalone Angular v22 fixture component in memory using Vite +
 * `@analogjs/vite-plugin-angular` so component-level Playwright E2E specs
 * exercise real Angular components, styles, and `@angular/aria`/`@angular/cdk`
 * behavior in Chromium.
 */
export async function buildAngularHarness(
	options: AngularHarnessOptions,
): Promise<AngularHarnessBundle> {
	mkdirSync(harnessDir, { recursive: true })
	const hash = createHash('sha256')
		.update(options.entrySource)
		.digest('hex')
		.slice(0, 16)
	const entryFile = path.join(harnessDir, `fixture-${hash}.ts`)
	writeFileSync(entryFile, options.entrySource, 'utf8')

	const tsconfigFile = path.join(harnessDir, `tsconfig-${hash}.json`)
	writeFileSync(
		tsconfigFile,
		JSON.stringify(
			{
				extends: '../../packages/worker/tsconfig-angular.json',
				compilerOptions: {
					paths: {
						'#angular/*': ['../../packages/worker/angular/*'],
						'#app/*': ['../../packages/worker/src/app/*'],
						'#client/*': ['../../packages/worker/client/*'],
						'#universal/*': ['../../packages/worker/universal/*'],
						'#worker/*': ['../../packages/worker/src/*'],
						'#mcp/*': ['../../packages/worker/src/mcp/*'],
					},
				},
				include: [
					`./fixture-${hash}.ts`,
					'../../packages/worker/virtual-modules.d.ts',
					'../../packages/worker/client/types/kody-app-commit-sha.d.ts',
					'../../packages/worker/angular/zod-jitless.ts',
					'../../packages/worker/angular/components/**/*.ts',
					'../../packages/worker/angular/core/**/*.ts',
					'../../packages/worker/angular/commands/**/*.ts',
					'../../packages/worker/angular/pages/**/*.ts',
					'../../packages/worker/angular/routes/**/*.ts',
				],
				exclude: [
					'../../packages/worker/angular/server.ts',
					'../../packages/worker/angular/http-entry.ts',
					'../../packages/worker/angular/server/**/*.ts',
					'../../packages/worker/angular/http-routes/**/*.ts',
					'../../packages/worker/angular/**/*.test.ts',
					'../../packages/worker/angular/**/*.spec.ts',
				],
			},
			null,
			2,
		),
		'utf8',
	)

	const stubPlugin: Plugin | null =
		options.stubs && options.stubs.length > 0
			? {
					name: 'kody:e2e-angular-harness-stubs',
					enforce: 'pre',
					resolveId(source) {
						for (let i = 0; i < options.stubs!.length; i++) {
							if (options.stubs![i]!.filter.test(source)) {
								return `\0kody-stub:${i}:${source}`
							}
						}
						return null
					},
					load(id) {
						if (!id.startsWith('\0kody-stub:')) return null
						const idx = Number(id.slice('\0kody-stub:'.length).split(':')[0])
						return options.stubs![idx]?.code ?? null
					},
				}
			: null

	const angularPlugins = angular({
		tsconfig: tsconfigFile,
		jit: false,
	})

	const result = await build({
		configFile: false,
		root: repoRoot,
		logLevel: 'silent',
		resolve: {
			alias: [
				{
					find: /^#angular\//,
					replacement: `${path.join(repoRoot, 'packages/worker/angular')}/`,
				},
				{
					find: /^#universal\//,
					replacement: `${path.join(repoRoot, 'packages/worker/universal')}/`,
				},
				{
					find: /^#client\//,
					replacement: `${path.join(repoRoot, 'packages/worker/client')}/`,
				},
				{
					find: /^#app\//,
					replacement: `${path.join(repoRoot, 'packages/worker/src/app')}/`,
				},
				{
					find: /^#worker\//,
					replacement: `${path.join(repoRoot, 'packages/worker/src')}/`,
				},
				{
					find: /^#mcp\//,
					replacement: `${path.join(repoRoot, 'packages/worker/src/mcp')}/`,
				},
			],
		},
		define: {
			'process.env.NODE_ENV': '"production"',
		},
		plugins: [...(stubPlugin ? [stubPlugin] : []), ...angularPlugins],
		build: {
			write: false,
			minify: false,
			sourcemap: false,
			cssCodeSplit: false,
			rollupOptions: {
				input: entryFile,
				output: {
					format: 'iife',
					codeSplitting: false,
					entryFileNames: 'app.js',
				},
			},
		},
	})

	const outputs = Array.isArray(result) ? result : [result]
	let js = ''
	const cssParts: Array<string> = []
	const moduleIds = new Set<string>()
	for (const out of outputs) {
		if (!out || typeof out !== 'object' || !('output' in out)) continue
		for (const item of out.output) {
			if (item.type === 'chunk') {
				for (const moduleId of item.moduleIds) {
					moduleIds.add(moduleId)
				}
				if (item.isEntry) {
					js = item.code
				}
			} else if (
				item.type === 'asset' &&
				item.fileName.endsWith('.css') &&
				typeof item.source === 'string'
			) {
				cssParts.push(item.source)
			}
		}
	}
	if (!js) {
		throw new Error('buildAngularHarness did not emit an entry JS bundle')
	}
	return { js, css: cssParts.join('\n'), moduleIds: [...moduleIds] }
}
