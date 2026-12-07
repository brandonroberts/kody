import { officeViewers } from './tools/vite-office-viewers.ts'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import angular from '@analogjs/vite-plugin-angular'
import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig, type Plugin } from 'vite'
import {
	collectLocalOriginDevVars,
	localGeneratedConfigBasename,
	writeLocalOriginDevConfig,
} from './tools/local-origin-dev-config.ts'
import { writeLocalAuxiliaryDevConfig } from './tools/local-auxiliary-dev-config.ts'
import { writeLocalSiblingDevConfig } from './tools/local-sibling-dev-config.ts'
import { resolveLocalD1PersistPath } from './tools/local-d1-persist.ts'
import { ensureGuideCatalogModules } from './tools/build-guide-catalog-modules.ts'
import { ensureWorkerBundlerModules } from './tools/build-worker-bundler-modules.ts'
import { inlineCssText } from './tools/vite-inline-css-text.ts'
import { markdownAsText } from './tools/vite-markdown-as-text.ts'
import { harfbuzzWorker } from './tools/vite-harfbuzz-worker.ts'
import { workerWholeGraphReload } from './tools/vite-worker-whole-graph-reload.ts'

const root = path.dirname(fileURLToPath(import.meta.url))
// `@cloudflare/vite-plugin` reads `CLOUDFLARE_ENV` itself (not this
// file's `envName`) to pick `env.production` / `env.test` bindings. Local
// `npm run dev` does not set the variable, so without this default the
// plugin loads the top-level wrangler config (no D1/DO/KV) and origin
// `/health` fails with Missing APP_DB.
const envName = process.env.CLOUDFLARE_ENV?.trim() || 'production'
if (!process.env.CLOUDFLARE_ENV?.trim()) {
	process.env.CLOUDFLARE_ENV = envName
}
const persistPath = resolveLocalD1PersistPath()
const wranglerConfigPath =
	process.env.KODY_WRANGLER_CONFIG ?? 'packages/worker/wrangler.jsonc'
const isOriginDeployBuild = Boolean(process.env.KODY_WRANGLER_CONFIG)

function alias(prefix: string, target: string) {
	return {
		find: new RegExp(`^${prefix}/`),
		replacement: `${target}/`,
	}
}

// The static asset handler redirects literal @ in an asset path to %40.
function clientChunkFileName({ name }: { name: string }) {
	return name.includes('@')
		? `assets/${name.replace(/[^A-Za-z0-9._-]/g, '_')}-[hash].js`
		: 'assets/[name]-[hash].js'
}

const CLIENT_MANIFEST_VIRTUAL_ID = 'virtual:kody-angular-client-manifest'
const CLIENT_MANIFEST_RESOLVED_ID = `\0${CLIENT_MANIFEST_VIRTUAL_ID}`

type ClientManifestData = {
	dev: boolean
	scripts: Array<string>
	styles: Array<string>
	preloads: Array<string>
}

/**
 * Builds the Angular client bundle before the Cloudflare Worker SSR bundle
 * and exposes the hashed entry script, CSS stylesheets, and flattened static
 * modulepreload closure via `virtual:kody-angular-client-manifest`.
 *
 * Avoids emitting `dist/client/index.html` so `env.ASSETS.fetch(GET /)` never
 * shadows dynamic SSR document rendering.
 */
const CLIENT_MANIFEST_CACHE_FILE = path.resolve(
	root,
	'node_modules/.tmp/kody-angular-client-manifest.json',
)

function kodyAngularClientManifestPlugin(command: 'serve' | 'build'): Plugin {
	let manifest: ClientManifestData =
		command === 'serve'
			? {
					dev: true,
					scripts: ['/@vite/client', '/packages/worker/angular/main.ts'],
					styles: ['/packages/worker/angular/styles/primitives.css'],
					preloads: [],
				}
			: {
					dev: false,
					scripts: [],
					styles: [],
					preloads: [],
				}

	type BundleItem = {
		type: string
		fileName: string
		isEntry?: boolean
		imports?: ReadonlyArray<string>
		viteMetadata?: { importedCss?: Set<string> }
	}

	function populateFromItems(items: ReadonlyArray<BundleItem>) {
		const byName = new Map<string, BundleItem>()
		for (const item of items) {
			byName.set(item.fileName, item)
		}
		const scripts: Array<string> = []
		const preloadSet = new Set<string>()
		const styleSet = new Set<string>()

		for (const item of items) {
			if (item.type === 'asset' && item.fileName.endsWith('.css')) {
				styleSet.add(`/${item.fileName}`)
			}
			if (item.type !== 'chunk' || !item.isEntry) continue
			scripts.push(`/${item.fileName}`)

			const visited = new Set<string>([item.fileName])
			const queue: Array<string> = [item.fileName]
			while (queue.length > 0) {
				const currentName = queue.shift()!
				const current = byName.get(currentName)
				if (!current || current.type !== 'chunk') continue
				for (const css of current.viteMetadata?.importedCss ?? []) {
					styleSet.add(`/${css}`)
				}
				for (const imported of current.imports ?? []) {
					if (visited.has(imported)) continue
					visited.add(imported)
					preloadSet.add(`/${imported}`)
					queue.push(imported)
				}
			}
		}

		if (scripts.length > 0) {
			manifest = {
				dev: false,
				scripts,
				styles: Array.from(styleSet),
				preloads: Array.from(preloadSet),
			}
			fs.mkdirSync(path.dirname(CLIENT_MANIFEST_CACHE_FILE), {
				recursive: true,
			})
			fs.writeFileSync(CLIENT_MANIFEST_CACHE_FILE, JSON.stringify(manifest))
		}
	}

	return {
		name: 'kody:angular-client-manifest',
		buildApp: {
			order: 'pre',
			async handler(builder) {
				const clientEnv = builder.environments.client
				if (clientEnv && !clientEnv.isBuilt) {
					fs.rmSync(CLIENT_MANIFEST_CACHE_FILE, { force: true })
					const built = await builder.build(clientEnv)
					const outputs = Array.isArray(built) ? built : [built]
					const items: Array<BundleItem> = []
					for (const out of outputs) {
						if (out && typeof out === 'object' && 'output' in out) {
							const list = (out as { output?: ReadonlyArray<BundleItem> })
								.output
							if (Array.isArray(list)) items.push(...list)
						}
					}
					populateFromItems(items)
				}
			},
		},
		generateBundle(_options, bundle) {
			if (this.environment.name !== 'client') return
			populateFromItems(Object.values(bundle) as ReadonlyArray<BundleItem>)
		},
		resolveId(id) {
			if (id === CLIENT_MANIFEST_VIRTUAL_ID) {
				return CLIENT_MANIFEST_RESOLVED_ID
			}
			return undefined
		},
		load(id) {
			if (id === CLIENT_MANIFEST_RESOLVED_ID) {
				if (
					command === 'build' &&
					manifest.scripts.length === 0 &&
					fs.existsSync(CLIENT_MANIFEST_CACHE_FILE)
				) {
					manifest = JSON.parse(
						fs.readFileSync(CLIENT_MANIFEST_CACHE_FILE, 'utf8'),
					) as ClientManifestData
				}
				if (command === 'build' && manifest.scripts.length === 0) {
					this.error(
						'kody:angular-client-manifest: client build did not populate entry scripts before SSR build',
					)
				}
				return `export default ${JSON.stringify(manifest)};`
			}
			return undefined
		},
	}
}

/**
 * Restrict Angular's `ngtsc` and build-optimizer transform hooks so Rolldown
 * never crosses the Rust->JS bridge (or allocates transform caches) for Kody's
 * 1,500+ non-Angular backend worker modules or multi-MB generated JS bundles.
 */
function scopeAngularPlugins(plugins: Array<Plugin>): Array<Plugin> {
	return plugins.map((plugin) => {
		if (
			plugin.name === '@analogjs/vite-plugin-angular' &&
			plugin.transform &&
			typeof plugin.transform === 'object'
		) {
			const originalConfig = plugin.config
			return {
				...plugin,
				async config(userConfig, env) {
					const resolved =
						typeof originalConfig === 'function'
							? await originalConfig.call(this, userConfig, env)
							: originalConfig &&
								  typeof originalConfig === 'object' &&
								  'handler' in originalConfig
								? await originalConfig.handler.call(this, userConfig, env)
								: undefined
					const rolldownPlugins = (
						resolved as {
							optimizeDeps?: {
								rolldownOptions?: { plugins?: Array<unknown> }
							}
						} | null
					)?.optimizeDeps?.rolldownOptions?.plugins
					if (rolldownPlugins && rolldownPlugins.length > 0) {
						return {
							...resolved,
							environments: {
								...(
									resolved as {
										environments?: Record<string, unknown>
									}
								)?.environments,
								ssr: {
									optimizeDeps: {
										rolldownOptions: {
											plugins: rolldownPlugins,
										},
									},
								},
							},
						}
					}
					return resolved
				},
				transform: {
					...plugin.transform,
					filter: {
						id: {
							include: [/\/packages\/worker\/angular\/.*\.ts(?:\?|$)/],
							exclude: [
								/node_modules/,
								'type=script',
								'@ng/component',
								/\/packages\/worker\/angular\/(?:server\.ts|http-entry\.ts|perf-probe\.ts|server\/|http-routes\/)/,
							],
						},
					},
				},
			}
		}
		if (
			plugin.name === '@analogjs/vite-plugin-angular-optimizer' &&
			plugin.transform &&
			typeof plugin.transform === 'object'
		) {
			return {
				...plugin,
				// Cloudflare's dev workerd runner executes SSR modules in `serve`
				// mode; keep the Angular linker active for `fesm20*` packages so
				// partial-Ivy libraries never fall back to JIT compilation.
				apply: undefined,
				transform: {
					...plugin.transform,
					filter: {
						id: /fesm20.*\.[cm]?js(?:\?|$)/,
					},
				},
			}
		}
		return plugin
	})
}

export default defineConfig(async ({ command }) => {
	await ensureWorkerBundlerModules()
	await ensureGuideCatalogModules()

	const auxiliaryWorkers: Array<{
		configPath: string
		devOnly: true
	}> = []
	let serveWranglerConfigPath = wranglerConfigPath

	if (command === 'serve' && !isOriginDeployBuild) {
		const generatedBasename = localGeneratedConfigBasename(process.env)
		serveWranglerConfigPath = await writeLocalOriginDevConfig({
			originConfigPath: wranglerConfigPath,
			envName,
			vars: collectLocalOriginDevVars(process.env, process.env.PORT),
			generatedBasename,
			dropAlwaysRemoteBindings: ['artifacts'],
		})
		if (process.env.KODY_E2E_WEB_SERVER === '1') {
			const { unstable_getVarsForDev } = await import('wrangler')
			const expected = collectLocalOriginDevVars(process.env, process.env.PORT)
			const resolved = unstable_getVarsForDev(
				serveWranglerConfigPath,
				undefined,
				expected,
				envName,
				true,
			)
			if (
				!expected.STRIPE_SECRET_KEY?.startsWith('sk_test_e2e_') ||
				resolved.STRIPE_SECRET_KEY?.value !== expected.STRIPE_SECRET_KEY ||
				resolved.STRIPE_API_BASE_URL?.value !== expected.STRIPE_API_BASE_URL
			) {
				throw new Error(
					'E2E Stripe configuration was overridden by local environment files. Remove the Stripe overrides before running isolated billing tests.',
				)
			}
		}
		const jobsDevConfigPath = await writeLocalAuxiliaryDevConfig({
			configPath: 'packages/jobs-worker/wrangler.jsonc',
			envName,
			mainWorkerDevName: `kody-${envName}`,
			generatedBasename,
		})
		const highlightDevConfigPath = await writeLocalAuxiliaryDevConfig({
			configPath: 'packages/highlight-worker/wrangler.jsonc',
			envName,
			mainWorkerDevName: `kody-${envName}`,
			generatedBasename,
		})
		auxiliaryWorkers.push(
			{
				configPath: jobsDevConfigPath,
				devOnly: true,
			},
			{
				configPath: highlightDevConfigPath,
				devOnly: true,
			},
		)
		if (envName !== 'test') {
			const runtimeDevConfigPath = await writeLocalSiblingDevConfig({
				configPath: 'packages/runtime-worker/wrangler.jsonc',
				envName,
				mainWorkerDevName: `kody-${envName}`,
				port: process.env.PORT,
				generatedBasename,
			})
			const platformDevConfigPath = await writeLocalSiblingDevConfig({
				configPath: 'packages/platform-worker/wrangler.jsonc',
				envName,
				mainWorkerDevName: `kody-${envName}`,
				port: process.env.PORT,
				generatedBasename,
				dropAlwaysRemoteBindings: ['ai', 'artifacts'],
			})
			auxiliaryWorkers.push(
				{ configPath: runtimeDevConfigPath, devOnly: true },
				{ configPath: platformDevConfigPath, devOnly: true },
			)
		}
	}

	// Full commit SHA baked into the client for deploy-skew recovery (KODY-DP).
	// Validate each candidate so an invalid override cannot blank a valid
	// fallback. Require a full 40-char object id so it matches X-Kody-Build.
	const bakedAppCommitSha =
		[
			process.env.KODY_APP_COMMIT_SHA,
			process.env.APP_COMMIT_SHA,
			process.env.DEPLOY_COMMIT_SHA,
			process.env.GITHUB_SHA,
		]
			.map((value) => value?.trim().toLowerCase() ?? '')
			.find((value) => /^[a-f0-9]{40}$/.test(value)) ?? ''

	const outDirRoot = process.env.KODY_VITE_OUTDIR ?? 'dist'

	return {
		base: '/',
		publicDir: 'packages/worker/public',
		// `@analogjs/vite-plugin-angular` defaults `config.oxc` to `false`, which
		// disables Vite's TS transform for auxiliary/backend workers in dev mode
		// since `scopeAngularPlugins` restricts ngtsc to Angular client/page files.
		// Keep oxc enabled everywhere except the ngtsc-owned Angular tree.
		oxc: {
			exclude: [
				/\/packages\/worker\/angular\/(?!server\.ts|http-entry\.ts|perf-probe\.ts|server\/|http-routes\/).*\.ts(?:\?|$)/,
			],
		},
		define: {
			__KODY_APP_COMMIT_SHA__: JSON.stringify(bakedAppCommitSha),
		},
		environments: {
			client: {
				build: {
					outDir: path.join(outDirRoot, 'client'),
					rolldownOptions: {
						input: {
							main: path.resolve(root, 'packages/worker/angular/main.ts'),
						},
						output: {
							chunkFileNames: clientChunkFileName,
							entryFileNames: clientChunkFileName,
						},
					},
				},
				// The late-injected Buffer polyfill is missed by the initial dependency scan.
				// Prebundle it so first use cannot reload a page with an unfinished form.
				optimizeDeps: { include: ['buffer'] },
			},
			ssr: {
				// Keep server mappings under Cloudflare's aggregate upload limit.
				build: {
					outDir: path.join(outDirRoot, 'server'),
					rolldownOptions: {
						output: {
							sourcemapExcludeSources: true,
							// workerd keeps every module's source text on the isolate
							// heap and V8 doubles any source holding a character above
							// U+00FF. Escaping them (and dropping whitespace) took the
							// idle isolate from 95 MB to 56 MB of the 128 MB limit.
							minify: {
								compress: false,
								mangle: false,
								codegen: { asciiOnly: true },
							},
						},
					},
				},
				optimizeDeps: { noDiscovery: true, include: [] },
			},
		},
		build: {
			sourcemap: true,
			outDir: outDirRoot,
		},
		plugins: [
			officeViewers(),
			harfbuzzWorker(),
			markdownAsText(),
			inlineCssText(),
			kodyAngularClientManifestPlugin(command),
			...scopeAngularPlugins(
				angular({
					tsconfig: path.resolve(root, 'packages/worker/tsconfig-angular.json'),
					jit: false,
					liveReload: command === 'serve',
				}),
			),
			cloudflare({
				configPath: serveWranglerConfigPath,
				viteEnvironment: { name: 'ssr' },
				persistState: { path: persistPath },
				inspectorPort: (() => {
					if (process.env.KODY_E2E_WEB_SERVER === '1') return false
					if (process.env.KODY_VITE_INSPECTOR_PORT === 'false') return false
					const raw = process.env.KODY_VITE_INSPECTOR_PORT?.trim()
					if (!raw) return undefined
					if (!/^\d+$/.test(raw)) return undefined
					const port = Number.parseInt(raw, 10)
					return Number.isFinite(port) ? port : undefined
				})(),
				remoteBindings: false,
				auxiliaryWorkers,
			}),
			workerWholeGraphReload(),
		],
		resolve: {
			alias: [
				alias('#angular', path.resolve(root, 'packages/worker/angular')),
				alias('#app', path.resolve(root, 'packages/worker/src/app')),
				alias('#client', path.resolve(root, 'packages/worker/client')),
				alias('#universal', path.resolve(root, 'packages/worker/universal')),
				alias('#worker', path.resolve(root, 'packages/worker/src')),
				alias('#mcp', path.resolve(root, 'packages/worker/src/mcp')),
			],
		},
	}
})
