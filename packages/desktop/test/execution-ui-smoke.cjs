const assert = require('node:assert/strict')
const { mkdirSync, readFileSync } = require('node:fs')
const { chromium, expect } = require('@playwright/test')
const { resolve } = require('node:path')
const { pathToFileURL } = require('node:url')

// Browser-level component test. Native actions and server functions are fixtures;
// controller and authenticated server mutation tests cover those boundaries.
async function smoke() {
	const root = resolve(__dirname, '../../..')
	mkdirSync(resolve(root, 'artifacts'), { recursive: true })
	const { buildAngularHarness } = await import(
		pathToFileURL(resolve(root, 'e2e/angular-harness.ts')).href
	)
	const bundled = await buildAngularHarness({
		entrySource: `
import { Component, provideZonelessChangeDetection } from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'
import {
	provideTanStackQuery,
	QueryClient,
	withNoQueryHydration,
} from '@tanstack/angular-query'
import {
	DESKTOP_EXECUTION_API,
	KodyDesktopExecutionProviderComponent,
	type DesktopExecutionApi,
} from '#angular/components/desktop-execution.component.ts'
import { KodyDesktopMachinePanelComponent } from '#angular/components/desktop-machine-panel.component.ts'

declare global {
	interface Window {
		fixture: {
			panelOrg?: string | null
			needsOnboarding: boolean
			puts: Array<unknown>
			loads: Array<string>
			daemonActions: Array<string>
			failChain?: boolean
			setup: {
				enabled: boolean
				orgSlug: string
				personalOrg: boolean
				contexts: Array<{ id: string } & Record<string, unknown>>
				chain: { entries: Array<unknown>; strict: boolean }
			}
		}
		refreshFixture: () => Promise<void>
	}
}

const queryClient = new QueryClient({
	defaultOptions: { queries: { retry: false } },
})
window.refreshFixture = () => queryClient.invalidateQueries()

const fixtureApi: DesktopExecutionApi = {
	setExperiment: async () => {},
	loadOnboarding: async () => ({
		payload: { needsOnboarding: window.fixture.needsOnboarding },
	}),
	loadExecutionContextsPage: async (input) => {
		window.fixture.loads.push(input.orgSlug)
		const setup = window.fixture.setup
		return {
			payload: {
				...setup,
				selected:
					setup.contexts.find((context) => context.id === input.contextId) ??
					null,
			} as never,
		}
	},
	runExecutionContextDaemonAction: async (input) => {
		window.fixture.daemonActions.push(input.action)
		return {
			ok: true,
			message: null,
			lines: input.action === 'logs' ? ['runner ready'] : null,
		}
	},
	putDesktopExecutionFirst: async (input) => {
		window.fixture.puts.push(input)
		if (window.fixture.failChain) {
			window.fixture.failChain = false
			throw new Error('Your chain changed. Try again.')
		}
	},
}

@Component({
	selector: 'app-root',
	imports: [
		KodyDesktopExecutionProviderComponent,
		KodyDesktopMachinePanelComponent,
	],
	template: \`
		<kody-desktop-execution-provider
			actorKey="jane"
			username="jane"
			orgSlug="jane"
			pathname="/@jane"
		>
			<kody-desktop-machine-panel [orgSlug]="panelOrg" />
		</kody-desktop-execution-provider>
	\`,
})
class DesktopSmokeFixtureComponent {
	protected readonly panelOrg = window.fixture.panelOrg ?? null
}

bootstrapApplication(DesktopSmokeFixtureComponent, {
	providers: [
		provideZonelessChangeDetection(),
		provideTanStackQuery(() => queryClient, withNoQueryHydration()),
		{ provide: DESKTOP_EXECUTION_API, useValue: fixtureApi },
	],
}).catch((err) => {
	console.error('bootstrapApplication failed:', err)
	throw err
})
`,
	})
	const browser = await chromium.launch({ headless: true })
	try {
		const page = await browser.newPage({
			viewport: { width: 1000, height: 800 },
		})
		const errors = []
		page.on('pageerror', (error) => {
			errors.push(error.message)
			console.error('[pageerror]', error.message)
		})
		page.on('console', (msg) => {
			if (msg.type() === 'error') console.error('[console.error]', msg.text())
		})
		const styles = [
			readFileSync(resolve(root, 'packages/worker/public/styles.css'), 'utf8'),
			readFileSync(
				resolve(root, 'packages/worker/angular/styles/primitives.css'),
				'utf8',
			),
			bundled.css,
		].join('\n')
		async function mount(
			native,
			needsOnboarding = false,
			full = false,
			existing = false,
			teamOrg = null,
			teamHasRegistration = true,
			beforeBoot = null,
		) {
			await page.goto('about:blank')
			await page.setContent('<app-root></app-root>')
			await page.addStyleTag({ content: styles })
			await page.evaluate(
				({
					native,
					needsOnboarding,
					full,
					existing,
					teamOrg,
					teamHasRegistration,
				}) => {
					const state = {
						name: 'my-mac',
						platform: 'darwin',
						supported: true,
						signedIn: true,
						busy: false,
						hasSetup: false,
						commandsEnabled: null,
						contextId: null,
						running: false,
						needsVerification: false,
						blocked: false,
						onboardingSeen: false,
						cliReady: false,
						error: null,
						runner: null,
						autoUpdate: true,
						existingContext: existing
							? { id: 'ec_old', name: 'old-laptop' }
							: null,
					}
					window.fixture = {
						needsOnboarding,
						state,
						puts: [],
						loads: [],
						daemonActions: [],
						logins: 0,
						registers: 0,
						setup: {
							enabled: true,
							orgSlug: 'jane',
							personalOrg: true,
							contexts: [],
							chain: {
								entries: full
									? [
											{ kind: 'context', id: 'ec_one' },
											{ kind: 'context', id: 'ec_two' },
											{ kind: 'context', id: 'ec_three' },
											{ kind: 'context', id: 'ec_four' },
											{ kind: 'context', id: 'ec_five' },
											{ kind: 'context', id: 'ec_six' },
											{ kind: 'context', id: 'ec_seven' },
											{ kind: 'context', id: 'ec_eight' },
											{ kind: 'cloud' },
										]
									: [{ kind: 'cloud' }],
								strict: false,
							},
						},
					}
					if (teamOrg) {
						// Team-page setup is opened from This machine (not the personal
						// first-run auto-wizard), so mark onboarding seen either way.
						state.onboardingSeen = true
						if (teamHasRegistration) {
							Object.assign(state, {
								contextId: 'ec_mac',
								hasSetup: true,
								running: true,
							})
						}
						window.fixture.panelOrg = teamOrg
						Object.assign(window.fixture.setup, {
							orgSlug: teamOrg,
							personalOrg: false,
							chain: {
								entries: teamHasRegistration
									? [{ kind: 'context', id: 'ec_build' }, { kind: 'cloud' }]
									: [{ kind: 'cloud' }],
								strict: false,
							},
						})
					}
					if (native)
						window.kodyDesktop = {
							execution: {
								getState: async () => ({ ...state }),
								commandsStatus: async () => {
									state.commandsEnabled ??= false
									return { ...state }
								},
								enableCommands: async () => {
									state.commandsEnabled = true
									return { ...state }
								},
								disableCommands: async () => {
									state.commandsEnabled = false
									return { ...state }
								},
								signIn: async () => {
									window.fixture.logins++
									state.cliReady = true
									return { ...state }
								},
								connect: async (name) => {
									if (state.existingContext) {
										Object.assign(state, {
											name: state.existingContext.name,
											contextId: state.existingContext.id,
											existingContext: null,
											hasSetup: true,
											running: true,
											runner: {
												mode: 'service',
												label:
													'Runner running: CLI service (launchd), kody 3.17.0',
												canRestart: true,
											},
										})
										return { ...state }
									}
									if (!state.contextId) window.fixture.registers++
									Object.assign(state, {
										name,
										contextId: 'ec_mac',
										hasSetup: true,
										running: true,
									})
									return { ...state }
								},
								restart: async () => {
									window.fixture.restarts = (window.fixture.restarts ?? 0) + 1
									return { ...state }
								},
								enableAutoUpdate: async () => {
									state.autoUpdate = true
									return { ...state }
								},
								disableAutoUpdate: async () => {
									state.autoUpdate = false
									return { ...state }
								},
								start: async () => {
									state.running = true
									return { ...state }
								},
								stop: async () => {
									state.running = false
									return { ...state }
								},
								dismissOnboarding: async () => {
									state.onboardingSeen = true
									return { ...state }
								},
								completeOnboarding: async () => {
									state.onboardingSeen = true
									return { ...state }
								},
								forgetSetup: async () => {
									Object.assign(state, {
										contextId: null,
										hasSetup: false,
										running: false,
										onboardingSeen: true,
										cliReady: false,
									})
									return { ...state }
								},
							},
						}
				},
				{
					native,
					needsOnboarding,
					full,
					existing,
					teamOrg,
					teamHasRegistration,
				},
			)
			if (beforeBoot) await page.evaluate(beforeBoot)
			await page.addScriptTag({ content: bundled.js })
		}
		const stage = (id) =>
			page.getByTestId('desktop-setup-stages').locator(`[data-stage="${id}"]`)
		await mount(false)
		await expect(
			page.getByRole('region', { name: 'This machine' }),
		).toHaveCount(0)
		await mount(true, true)
		await expect(
			page.getByRole('button', { name: 'Set up this machine', exact: true }),
		).toBeVisible()
		await expect(page.getByRole('dialog')).not.toBeVisible()
		await page.evaluate(async () => {
			window.fixture.needsOnboarding = false
			await window.refreshFixture()
		})
		await expect(page.getByRole('dialog')).toBeVisible()
		await page.getByRole('button', { name: 'Not now', exact: true }).click()
		await expect(page.getByRole('dialog')).not.toBeVisible()
		await page.evaluate(() => window.refreshFixture())
		await expect(page.getByRole('dialog')).not.toBeVisible()
		await page
			.getByRole('button', { name: 'Set up this machine', exact: true })
			.click()
		await expect(stage('sign-in')).toHaveAttribute('data-status', 'current')
		await expect(stage('register')).toHaveAttribute('data-status', 'upcoming')
		await expect(stage('runner')).toHaveAttribute('data-status', 'upcoming')
		await expect(stage('attach')).toHaveCount(0)
		for (const colorScheme of ['light', 'dark']) {
			await page.emulateMedia({ colorScheme })
			await page.screenshot({
				path: resolve(
					root,
					`artifacts/desktop-setup-stage-overview-${colorScheme}.png`,
				),
			})
		}
		await page.emulateMedia({ colorScheme: 'light' })
		await page
			.getByRole('button', { name: 'Continue in browser', exact: true })
			.click()
		await expect(page.getByLabel('Machine name')).toHaveValue('my-mac')
		await expect(stage('sign-in')).toHaveAttribute('data-status', 'complete')
		await expect(stage('register')).toHaveAttribute('data-status', 'current')
		await expect(stage('attach')).toHaveCount(0)
		for (const colorScheme of ['light', 'dark']) {
			await page.emulateMedia({ colorScheme })
			await page.screenshot({
				path: resolve(
					root,
					`artifacts/desktop-setup-stage-register-${colorScheme}.png`,
				),
			})
		}
		await page.emulateMedia({ colorScheme: 'light' })
		await page.screenshot({
			path: resolve(root, 'artifacts/desktop-machine-wizard.png'),
		})
		await page
			.getByRole('button', { name: 'Register this device', exact: true })
			.click()
		await expect(
			page.getByRole('heading', { name: 'This machine is ready', exact: true }),
		).toBeVisible()
		for (const colorScheme of ['light', 'dark']) {
			await page.emulateMedia({ colorScheme })
			await page.screenshot({
				path: resolve(
					root,
					`artifacts/desktop-setup-stage-done-${colorScheme}.png`,
				),
			})
		}
		await page.emulateMedia({ colorScheme: 'light' })
		assert.deepEqual(await page.evaluate(() => window.fixture.puts), [
			{ orgSlug: 'jane', username: 'jane', contextId: 'ec_mac' },
		])
		await page.getByRole('button', { name: 'Done', exact: true }).click()
		const machinePanel = page.getByRole('region', { name: 'This machine' })
		await expect(
			machinePanel.getByRole('heading', { name: 'my-mac This machine' }),
		).toBeVisible()
		const hostCommands = machinePanel.getByRole('switch', {
			name: 'Host commands',
		})
		await expect(machinePanel).toContainText(
			'Let packages run commands directly on this Mac.',
		)
		await expect(hostCommands).toHaveAttribute('aria-checked', 'false')
		await hostCommands.click()
		await expect(hostCommands).toHaveAttribute('aria-checked', 'true')
		await hostCommands.click()
		await expect(hostCommands).toHaveAttribute('aria-checked', 'false')
		await machinePanel
			.getByRole('button', { name: 'Pause', exact: true })
			.click()
		await expect(
			machinePanel.getByRole('button', { name: 'Resume', exact: true }),
		).toBeVisible()
		const moreActions = machinePanel.getByRole('button', {
			name: 'More actions for this machine',
		})
		const forgetSetup = page.getByRole('menuitem', {
			name: 'Forget this machine…',
			exact: true,
		})
		const forgetDialog = page.getByRole('dialog', {
			name: 'Forget desktop setup?',
			exact: true,
		})
		await moreActions.click()
		await forgetSetup.click()
		await expect(forgetDialog).toBeVisible()
		await forgetDialog
			.getByRole('button', { name: 'Cancel', exact: true })
			.click()
		await expect(forgetDialog).toHaveCount(0)
		assert.equal(await page.evaluate(() => window.fixture.state.hasSetup), true)
		await moreActions.click()
		await forgetSetup.click()
		await expect(forgetDialog).toBeVisible()
		await forgetDialog
			.getByRole('button', { name: 'Forget desktop setup', exact: true })
			.click()
		await expect(
			page.getByRole('button', { name: 'Set up this machine', exact: true }),
		).toBeVisible()
		await mount(true, false, true)
		await page
			.getByRole('button', { name: 'Continue in browser', exact: true })
			.click()
		await expect(
			page.getByRole('button', { name: 'Register this device', exact: true }),
		).toBeDisabled()
		await page
			.getByLabel('Your chain is full. Replace an entry')
			.selectOption('ec_two')
		await page.evaluate(() => {
			window.fixture.failChain = true
		})
		await page
			.getByRole('button', { name: 'Register this device', exact: true })
			.click()
		await expect(page.getByRole('dialog').getByRole('alert')).toContainText(
			'Your chain changed',
		)
		await page
			.getByLabel('Your chain is full. Replace an entry')
			.selectOption('ec_two')
		// Registration already succeeded; retry only updates the chain.
		await page
			.getByRole('button', { name: 'Enable this machine', exact: true })
			.click()
		await expect(
			page.getByRole('heading', { name: 'This machine is ready', exact: true }),
		).toBeVisible()
		assert.equal(await page.evaluate(() => window.fixture.registers), 1)
		assert.equal(
			await page.evaluate(() => window.fixture.puts[0].replaceContextId),
			'ec_two',
		)
		await mount(true, false, true)
		await page
			.getByRole('button', { name: 'Continue in browser', exact: true })
			.click()
		await page
			.getByLabel('Your chain is full. Replace an entry')
			.selectOption('ec_two')
		await page.getByRole('button', { name: 'Not now', exact: true }).click()
		await page.evaluate(() => {
			window.fixture.setup.chain.entries = [{ kind: 'cloud' }]
		})
		await page
			.getByRole('region')
			.getByRole('button', { name: 'Resume setup', exact: true })
			.click()
		await page
			.getByRole('dialog')
			.getByRole('button', { name: 'Resume setup', exact: true })
			.click()
		await page
			.getByRole('button', { name: 'Register this device', exact: true })
			.click()
		await expect(
			page.getByRole('heading', { name: 'This machine is ready', exact: true }),
		).toBeVisible()
		assert.equal(
			await page.evaluate(() => 'replaceContextId' in window.fixture.puts[0]),
			false,
		)
		// The kody CLI already registered this machine and runs it as a service.
		await mount(true, false, false, true)
		await page
			.getByRole('button', { name: 'Continue in browser', exact: true })
			.click()
		await expect(page.getByRole('dialog')).toContainText(
			'already registered this machine as old-laptop',
		)
		await expect(page.getByLabel('Machine name')).toHaveCount(0)
		for (const colorScheme of ['light', 'dark']) {
			await page.emulateMedia({ colorScheme })
			await page.screenshot({
				path: resolve(
					root,
					`artifacts/desktop-machine-existing-registration-${colorScheme}.png`,
				),
			})
		}
		await page
			.getByRole('dialog')
			.getByRole('button', {
				name: 'Use this machine’s existing registration',
				exact: true,
			})
			.click()
		await expect(
			page.getByRole('heading', { name: 'This machine is ready', exact: true }),
		).toBeVisible()
		assert.equal(await page.evaluate(() => window.fixture.registers), 0)
		assert.equal(
			await page.evaluate(() => window.fixture.puts[0].contextId),
			'ec_old',
		)
		await page.getByRole('button', { name: 'Done', exact: true }).click()
		const servicePanel = page.getByRole('region', { name: 'This machine' })
		const machineStatus = servicePanel.getByTestId('desktop-machine-status')
		await expect(machineStatus).toHaveText('Running · shared with the kody CLI')
		await expect(machineStatus).toHaveAttribute(
			'title',
			/CLI service \(launchd\), kody 3\.17\.0/,
		)
		await expect(
			servicePanel.getByTestId('desktop-machine-runner-note'),
		).toHaveText(
			"Runs as a background service installed by kody daemon install. This app controls it, so there's only one runner per machine.",
		)
		await servicePanel
			.getByRole('button', { name: 'Restart', exact: true })
			.click()
		await expect
			.poll(() => page.evaluate(() => window.fixture.restarts))
			.toBe(1)
		await expect(servicePanel).toContainText('Automatic runner updates are on.')
		// The approved card: routing toggle, update link, and overflow menu appear
		// once Kody reports this machine's registration.
		await page.evaluate(async () => {
			window.fixture.setup.contexts = [
				{
					id: 'ec_old',
					name: 'old-laptop',
					status: 'online',
					paused: null,
					canPause: true,
					canResume: true,
					canControlDaemon: true,
					canReadDaemonLogs: true,
					client: {
						version: '3.17.0',
						outdated: false,
						latestVersion: '3.17.0',
					},
				},
			]
			window.fixture.state.commandsEnabled = true
			await window.refreshFixture()
		})
		const acceptExecutes = servicePanel.getByRole('switch', {
			name: 'Accept new executes',
		})
		await expect(acceptExecutes).toHaveAttribute('aria-checked', 'true')
		await expect(servicePanel).toContainText(
			'Turn off to stop routing work here without stopping the runner.',
		)
		await expect(servicePanel).toContainText('Runner is up to date.')
		const serviceMore = servicePanel.getByRole('button', {
			name: 'More actions for this machine',
		})
		await expect(
			servicePanel.getByRole('switch', { name: 'Host commands' }),
		).toHaveAttribute('aria-checked', 'true')
		await expect(
			servicePanel.getByRole('button', { name: 'Pause', exact: true }),
		).toBeEnabled()
		const settled = (locator) =>
			locator.evaluate((element) =>
				Promise.all(
					element
						.getAnimations({ subtree: true })
						.map((animation) => animation.finished),
				),
			)
		for (const colorScheme of ['light', 'dark']) {
			await page.emulateMedia({ colorScheme })
			await settled(servicePanel)
			await page.screenshot({
				path: resolve(
					root,
					`artifacts/desktop-machine-card-closed-${colorScheme}.png`,
				),
			})
			await serviceMore.click()
			await expect(page.getByRole('menu')).toBeVisible()
			await settled(page.getByRole('menu'))
			await page.screenshot({
				path: resolve(
					root,
					`artifacts/desktop-machine-card-menu-${colorScheme}.png`,
				),
			})
			await page.keyboard.press('Escape')
			await expect(page.getByRole('menu')).toHaveCount(0)
		}
		await page.emulateMedia({ colorScheme: 'light' })
		await serviceMore.click()
		await expect(page.getByRole('menuitem').last()).toBeVisible()
		assert.deepEqual(await page.getByRole('menuitem').allTextContents(), [
			'Show runner log',
			'Update runner now',
			'Manage setup',
			'Forget this machine…',
		])
		await page.getByRole('menuitem', { name: 'Show runner log' }).click()
		await expect(servicePanel.getByTestId('desktop-machine-log')).toHaveText(
			'runner ready',
		)
		await servicePanel.getByRole('button', { name: 'Update now' }).click()
		await acceptExecutes.click()
		await expect
			.poll(() => page.evaluate(() => window.fixture.daemonActions))
			.toEqual(['logs', 'update', 'pause'])
		await expect(
			servicePanel.getByRole('button', { name: 'Pause', exact: true }),
		).toBeVisible()
		// A failed npm lookup leaves latestVersion null: never claim up to date.
		await page.evaluate(async () => {
			const [context] = window.fixture.setup.contexts
			window.fixture.setup.contexts = [
				{ ...context, client: { ...context.client, latestVersion: null } },
			]
			await window.refreshFixture()
		})
		await expect(servicePanel).toContainText("Couldn't check for updates.")
		await expect(servicePanel).not.toContainText('Runner is up to date.')
		await page.evaluate(async () => {
			window.fixture.setup.contexts = []
			await window.refreshFixture()
		})
		const autoUpdates = servicePanel.getByRole('switch', {
			name: 'Automatic updates',
		})
		await autoUpdates.click()
		await expect(autoUpdates).toHaveAttribute('aria-checked', 'false')
		await expect(servicePanel).toContainText(
			'Automatic runner updates are off.',
		)
		// Manage setup on a team org page attaches the personal registration
		// there and leaves this app's personal setup as it is.
		await mount(true, false, false, false, 'acme')
		await page
			.getByRole('button', { name: 'More actions for this machine' })
			.click()
		await page
			.getByRole('menuitem', { name: 'Manage setup', exact: true })
			.click()
		await expect(stage('sign-in')).toHaveAttribute('data-status', 'complete')
		await expect(stage('register')).toHaveAttribute('data-status', 'complete')
		await expect(stage('attach')).toHaveAttribute('data-status', 'current')
		await expect(stage('runner')).toHaveAttribute('data-status', 'upcoming')
		await page
			.getByRole('button', { name: 'Resume setup', exact: true })
			.click()
		await expect(
			page.getByRole('heading', { name: 'Make available to @acme' }),
		).toBeVisible()
		await expect(stage('attach')).toHaveAttribute('data-status', 'current')
		await expect(page.getByLabel('Machine name')).toHaveCount(0)
		await expect(page.getByRole('dialog')).toContainText(
			'keeps its personal setup',
		)
		for (const colorScheme of ['light', 'dark']) {
			await page.emulateMedia({ colorScheme })
			await page.screenshot({
				path: resolve(
					root,
					`artifacts/desktop-setup-stage-attach-${colorScheme}.png`,
				),
			})
			await page.screenshot({
				path: resolve(
					root,
					`artifacts/desktop-machine-attach-org-${colorScheme}.png`,
				),
			})
		}
		await page.emulateMedia({ colorScheme: 'light' })
		await page
			.getByRole('button', { name: 'Make available to @acme', exact: true })
			.click()
		await expect(
			page.getByRole('heading', {
				name: 'This machine is ready in @acme',
				exact: true,
			}),
		).toBeVisible()
		await expect(page.getByRole('dialog')).toContainText(
			'first in your execution chain in @acme',
		)
		assert.deepEqual(
			await page.evaluate(() => ({
				puts: window.fixture.puts,
				setupLoads: window.fixture.loads.filter((org) => org !== 'jane'),
				logins: window.fixture.logins,
				registers: window.fixture.registers,
				state: window.fixture.state.contextId,
			})),
			{
				puts: [
					{
						orgSlug: 'jane',
						username: 'jane',
						contextId: 'ec_mac',
						targetOrgSlug: 'acme',
					},
				],
				setupLoads: ['acme'],
				logins: 0,
				registers: 0,
				state: 'ec_mac',
			},
		)
		// First-time setup from a team page keeps the team destination through
		// personal registration, then attach — success only after @acme.
		await mount(true, false, false, false, 'acme', false)
		await page
			.getByRole('button', { name: 'Set up this machine', exact: true })
			.click()
		await expect(stage('sign-in')).toHaveAttribute('data-status', 'current')
		await expect(stage('attach')).toHaveAttribute('data-status', 'upcoming')
		await page
			.getByRole('button', { name: 'Continue in browser', exact: true })
			.click()
		await expect(stage('sign-in')).toHaveAttribute('data-status', 'complete')
		await expect(stage('register')).toHaveAttribute('data-status', 'current')
		await expect(stage('attach')).toHaveAttribute('data-status', 'upcoming')
		await page
			.getByRole('button', { name: 'Register this device', exact: true })
			.click()
		await expect(
			page.getByRole('heading', { name: 'Make available to @acme' }),
		).toBeVisible()
		await expect(stage('attach')).toHaveAttribute('data-status', 'current')
		await page
			.getByRole('button', { name: 'Make available to @acme', exact: true })
			.click()
		await expect(
			page.getByRole('heading', {
				name: 'This machine is ready in @acme',
				exact: true,
			}),
		).toBeVisible()
		assert.deepEqual(await page.evaluate(() => window.fixture.puts.at(-1)), {
			orgSlug: 'jane',
			username: 'jane',
			contextId: 'ec_mac',
			targetOrgSlug: 'acme',
		})
		assert.equal(await page.evaluate(() => window.fixture.registers), 1)
		// Registered + running but missing from the personal chain must not skip
		// putFirst on resume (failed chain put / dismissed wizard).
		await mount(true, false, false, false, null, true, () => {
			Object.assign(window.fixture.state, {
				contextId: 'ec_mac',
				hasSetup: true,
				running: true,
				cliReady: true,
				onboardingSeen: true,
			})
			window.fixture.setup.chain.entries = [{ kind: 'cloud' }]
			window.fixture.puts = []
			window.fixture.starts = 0
		})
		await page
			.getByRole('button', { name: 'More actions for this machine' })
			.click()
		await page
			.getByRole('menuitem', { name: 'Manage setup', exact: true })
			.click()
		await page
			.getByRole('dialog')
			.getByRole('button', { name: 'Resume setup', exact: true })
			.click()
		await expect(
			page.getByRole('heading', { name: 'Register this device personally' }),
		).toBeVisible()
		await expect(stage('register')).toHaveAttribute('data-status', 'current')
		await expect(stage('attach')).toHaveCount(0)
		await page
			.getByRole('button', { name: 'Enable this machine', exact: true })
			.click()
		await expect(
			page.getByRole('heading', { name: 'This machine is ready', exact: true }),
		).toBeVisible()
		assert.deepEqual(await page.evaluate(() => window.fixture.puts), [
			{ orgSlug: 'jane', username: 'jane', contextId: 'ec_mac' },
		])
		// Registered + in chain but runner down must start before success.
		await mount(true, false, false, false, null, true, () => {
			Object.assign(window.fixture.state, {
				contextId: 'ec_mac',
				hasSetup: true,
				running: false,
				cliReady: true,
				onboardingSeen: true,
			})
			window.fixture.setup.chain.entries = [
				{ kind: 'context', id: 'ec_mac' },
				{ kind: 'cloud' },
			]
			window.fixture.puts = []
			window.fixture.starts = 0
			const execution = window.kodyDesktop.execution
			const start = execution.start
			execution.start = async () => {
				window.fixture.starts++
				return start()
			}
		})
		await page
			.getByRole('button', { name: 'More actions for this machine' })
			.click()
		await page
			.getByRole('menuitem', { name: 'Manage setup', exact: true })
			.click()
		await page
			.getByRole('dialog')
			.getByRole('button', { name: 'Resume setup', exact: true })
			.click()
		await expect(stage('register')).toHaveAttribute('data-status', 'complete')
		await expect(stage('runner')).toHaveAttribute('data-status', 'current')
		await expect(stage('attach')).toHaveCount(0)
		await page
			.getByRole('button', { name: 'Enable this machine', exact: true })
			.click()
		await expect(
			page.getByRole('heading', { name: 'This machine is ready', exact: true }),
		).toBeVisible()
		assert.equal(await page.evaluate(() => window.fixture.starts), 1)
		// Team machine already in chain with runner down: start, then done
		// without forcing another attach step.
		await mount(true, false, false, false, 'acme', true)
		await page.evaluate(() => {
			Object.assign(window.fixture.state, { running: false })
			window.fixture.setup.chain.entries = [
				{ kind: 'context', id: 'ec_mac' },
				{ kind: 'cloud' },
			]
			window.fixture.puts = []
			window.fixture.starts = 0
			const execution = window.kodyDesktop.execution
			const start = execution.start
			execution.start = async () => {
				window.fixture.starts++
				return start()
			}
		})
		await page.evaluate(() => window.refreshFixture())
		await page
			.getByRole('button', { name: 'More actions for this machine' })
			.click()
		await page
			.getByRole('menuitem', { name: 'Manage setup', exact: true })
			.click()
		await page
			.getByRole('dialog')
			.getByRole('button', { name: 'Resume setup', exact: true })
			.click()
		await expect(
			page.getByRole('heading', { name: 'Register this device personally' }),
		).toBeVisible()
		await expect(stage('register')).toHaveAttribute('data-status', 'complete')
		await expect(stage('attach')).toHaveAttribute('data-status', 'complete')
		await expect(stage('runner')).toHaveAttribute('data-status', 'current')
		await page.getByRole('button', { name: 'Continue', exact: true }).click()
		await expect(
			page.getByRole('heading', {
				name: 'This machine is ready in @acme',
				exact: true,
			}),
		).toBeVisible()
		assert.equal(await page.evaluate(() => window.fixture.starts), 1)
		assert.deepEqual(await page.evaluate(() => window.fixture.puts), [])
		assert.deepEqual(errors, [])
		console.log(
			'Desktop UI: browser hidden, onboarding order, skip/reopen, staged setup, chain replacement/retry, pause, forget, existing-registration adoption, service restart, auto-update toggle, team-org attach, team-first enrollment, and resume chain/runner fixes passed.',
		)
	} finally {
		await browser.close()
	}
}
smoke().catch((error) => {
	console.error(error)
	process.exitCode = 1
})
