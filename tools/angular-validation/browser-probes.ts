import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import type { Browser, BrowserContext, Page } from 'playwright'
import {
	describeFocusProblems,
	findAxeViolations,
	sweepFocus,
} from '../../e2e/ui-verify/checks.ts'
import { playwrightCookiesFromHeader } from '../control-kody/browse.ts'
import { formatExecError } from './build-and-startup.ts'
import {
	computePercentile,
	DEFAULT_COMPANION_USER,
	DEFAULT_PRIMARY_USER,
	loginForSessionCookie,
} from './http-probes.ts'
import type {
	AccessibilityRouteResult,
	BrowserVerificationReport,
	CpuNavSample,
	ValidationPhase,
} from './types.ts'

const HYDRATION_ERROR_PATTERN =
	/hydrat|NG05\d{2}|server.rendered HTML|did not match|extra attributes from the server/i

const DEPLOY_SKEW_MISMATCH_SHA = '000000000000000000000000000000000000dead'

function resolveChromiumExecutablePath(
	defaultPath: string,
): string | undefined {
	if (existsSync(defaultPath)) return defaultPath
	const searchDirs = [
		process.env.PLAYWRIGHT_BROWSERS_PATH,
		'/opt/ms-playwright',
	].filter((dir): dir is string => Boolean(dir && existsSync(dir)))
	for (const baseDir of searchDirs) {
		const entries = readdirSync(baseDir, { withFileTypes: true })
			.filter(
				(entry) => entry.isDirectory() && entry.name.startsWith('chromium-'),
			)
			.map((entry) => entry.name)
			.sort()
			.reverse()
		for (const entry of entries) {
			for (const rel of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
				const candidate = path.join(baseDir, entry, rel)
				if (existsSync(candidate)) return candidate
			}
		}
	}
	return undefined
}

async function waitForAngularHydration(page: Page, timeoutMs = 15_000) {
	await page.waitForFunction(
		() => {
			if (document.documentElement.getAttribute('data-hydrated') === 'true') {
				return true
			}
			const root = document.querySelector('app-root, kody-root, [ng-version]')
			return Boolean(root && root.getAttribute('ng-version'))
		},
		{ timeout: timeoutMs },
	)
}

async function attachErrorListeners(
	page: Page,
	buckets: {
		consoleErrors: Array<string>
		pageErrors: Array<string>
		cspViolations: Array<string>
		hydrationErrors: Array<string>
	},
) {
	page.on('console', (msg) => {
		const text = msg.text()
		if (msg.type() === 'error') {
			buckets.consoleErrors.push(text)
			if (/content security policy|csp/i.test(text)) {
				buckets.cspViolations.push(text)
			}
		}
		if (
			(msg.type() === 'error' || msg.type() === 'warning') &&
			HYDRATION_ERROR_PATTERN.test(text)
		) {
			buckets.hydrationErrors.push(text)
		}
	})
	page.on('pageerror', (err) => {
		buckets.pageErrors.push(err.message)
		if (HYDRATION_ERROR_PATTERN.test(err.message)) {
			buckets.hydrationErrors.push(err.message)
		}
	})
	await page.addInitScript(() => {
		const state = window as unknown as { __kodyCspViolations?: Array<string> }
		state.__kodyCspViolations = []
		document.addEventListener('securitypolicyviolation', (event) => {
			state.__kodyCspViolations?.push(
				`${event.violatedDirective}: ${event.blockedURI || event.sample || 'inline'}`,
			)
		})
	})
}

async function collectDomCspViolations(page: Page): Promise<Array<string>> {
	return page
		.evaluate(() => {
			const state = window as unknown as {
				__kodyCspViolations?: Array<string>
			}
			return state.__kodyCspViolations ?? []
		})
		.catch(() => [])
}

async function installLoadingFlashObserver(page: Page) {
	await page.evaluate(() => {
		const w = window as unknown as {
			__kodyFlashCount?: number
			__kodyFlashObserver?: MutationObserver
			__kodyFlashRaf?: number
		}
		w.__kodyFlashObserver?.disconnect()
		if (w.__kodyFlashRaf) cancelAnimationFrame(w.__kodyFlashRaf)
		w.__kodyFlashCount = 0
		const hasRouteLoadingIndicator = () => {
			const nodes = document.querySelectorAll(
				'[data-testid="loading-indicator"], [data-loading-flash="true"], [aria-busy="true"][data-route-loading="true"]',
			)
			for (const node of nodes) {
				// Intentional progressive streaming sections (kody-page-section)
				// render sized placeholders below the fold without blocking route nav.
				if (node.closest('kody-page-section')) continue
				return true
			}
			return false
		}
		const checkMutations = () => {
			if (hasRouteLoadingIndicator()) {
				w.__kodyFlashCount = (w.__kodyFlashCount ?? 0) + 1
			}
		}
		const observer = new MutationObserver(checkMutations)
		observer.observe(document.body, {
			childList: true,
			subtree: true,
			attributes: true,
		})
		w.__kodyFlashObserver = observer
		let stopped = false
		const checkPaintedFrame = () => {
			if (stopped) return
			const main = document.querySelector('main')
			const emptyMain = Boolean(main && main.textContent?.trim().length === 0)
			if (hasRouteLoadingIndicator() || emptyMain) {
				w.__kodyFlashCount = (w.__kodyFlashCount ?? 0) + 1
			}
		}
		const tick = () => {
			if (stopped) return
			// Check after all rAF callbacks (including Angular zoneless change
			// detection) have flushed for the current frame so we measure what
			// the browser actually paints rather than pre-flush rAF ordering.
			setTimeout(checkPaintedFrame, 0)
			w.__kodyFlashRaf = requestAnimationFrame(tick)
		}
		;(w as unknown as { __kodyFlashStop?: () => void }).__kodyFlashStop =
			() => {
				stopped = true
			}
		w.__kodyFlashRaf = requestAnimationFrame(tick)
	})
}

async function readAndStopLoadingFlashObserver(page: Page): Promise<number> {
	return page
		.evaluate(() => {
			const w = window as unknown as {
				__kodyFlashCount?: number
				__kodyFlashObserver?: MutationObserver
				__kodyFlashRaf?: number
				__kodyFlashStop?: () => void
			}
			w.__kodyFlashStop?.()
			w.__kodyFlashObserver?.disconnect()
			if (w.__kodyFlashRaf) cancelAnimationFrame(w.__kodyFlashRaf)
			return w.__kodyFlashCount ?? 0
		})
		.catch(() => 0)
}

async function findClickableSpaLink(page: Page, targetPath: string) {
	const exact = page
		.locator(`a[href="${targetPath}"], a[href$="${targetPath}"]`)
		.filter({ visible: true })
		.first()
	if ((await exact.count()) > 0) return exact
	const prefixLink = page
		.locator(`a[href^="${targetPath}?"], a[href*="${targetPath}?"]`)
		.filter({ visible: true })
		.first()
	if ((await prefixLink.count()) > 0) return prefixLink
	return null
}

async function measureSpaTransition(
	page: Page,
	fromPath: string,
	toPath: string,
): Promise<CpuNavSample | null> {
	const link = await findClickableSpaLink(page, toPath)
	if (!link) return null

	await installLoadingFlashObserver(page)
	const started = performance.now()
	await link.click()
	await page.waitForURL(
		(url) => url.pathname === toPath || url.pathname.startsWith(`${toPath}/`),
		{ timeout: 15_000 },
	)
	await page.waitForLoadState('networkidle').catch(() => {})
	const durationMs = Number((performance.now() - started).toFixed(1))
	const loadingFlashes = await readAndStopLoadingFlashObserver(page)
	return { from: fromPath, to: toPath, durationMs, loadingFlashes }
}

async function createAuthContext(
	browser: Browser,
	origin: string,
	cookieHeader: string,
): Promise<BrowserContext> {
	const context = await browser.newContext({
		viewport: { width: 1280, height: 800 },
	})
	await context.addCookies(playwrightCookiesFromHeader(cookieHeader, origin))
	return context
}

export async function runBrowserVerification(options: {
	origin: string
	phase: ValidationPhase
	authCookie: string | null
	spaRoutes: ReadonlyArray<string>
	a11yRoutes: ReadonlyArray<string>
	cpuSamples?: number
	log?: (message: string) => void
}): Promise<BrowserVerificationReport> {
	const log = options.log ?? console.log
	const cpuSamples = options.cpuSamples ?? 5
	const report: BrowserVerificationReport = {
		skipped: false,
		passed: false,
		jsDisabledSsr: { passed: false, title: null, textLength: 0 },
		hydration: {
			passed: false,
			routesChecked: [],
			consoleErrors: [],
			pageErrors: [],
			cspViolations: [],
			hydrationErrors: [],
		},
		spaNoFlash: {
			skipped: options.phase === 'wave1',
			passed: options.phase === 'wave1',
			transitionsChecked: 0,
			totalFlashes: 0,
			...(options.phase === 'mvp'
				? { detail: 'SPA no-flash probe did not complete' }
				: {}),
		},
		backForwardScroll: {
			skipped: options.phase === 'wave1',
			passed: options.phase === 'wave1',
			scrollBeforeNav: null,
			scrollAfterBack: null,
			...(options.phase === 'mvp'
				? { detail: 'Back/Forward scroll probe did not complete' }
				: {}),
		},
		cpuNavTiming: {
			skipped: options.phase === 'wave1',
			passed: options.phase === 'wave1',
			normalMedianMs: null,
			slowCpu4xMedianMs: null,
			slowCpu4xP95Ms: null,
			samplesNormal: [],
			samples4x: [],
			...(options.phase === 'mvp'
				? { detail: '4x CPU timing probe did not complete' }
				: {}),
		},
		logoutAccountSwitchIsolation: {
			skipped: options.phase === 'wave1',
			passed: options.phase === 'wave1',
			staleFramesDetected: false,
			...(options.phase === 'mvp'
				? {
						detail:
							'Logout/account-switch isolation probe did not run (missing auth session)',
					}
				: {}),
		},
		deploySkewReload: {
			skipped: options.phase === 'wave1',
			passed: options.phase === 'wave1',
			reloadedOnce: false,
			...(options.phase === 'mvp'
				? {
						detail:
							'Deploy-skew X-Kody-Build probe did not run (missing auth session)',
					}
				: {}),
		},
		accessibility: {
			skipped: false,
			passed: false,
			routes: [],
		},
	}

	const { chromium } = await import('playwright')
	const executablePath = resolveChromiumExecutablePath(
		chromium.executablePath(),
	)
	const browser = await chromium.launch({
		headless: true,
		...(executablePath ? { executablePath } : {}),
	})

	try {
		// 1. JS-disabled public SSR check
		log('Playwright: verifying JS-disabled SSR on `/`...')
		const noJsCtx = await browser.newContext({ javaScriptEnabled: false })
		try {
			const noJsPage = await noJsCtx.newPage()
			await noJsPage.goto(`${options.origin}/`, {
				waitUntil: 'domcontentloaded',
			})
			const title = (await noJsPage.title()).trim() || null
			const textLength = await noJsPage.evaluate(
				() => (document.body.innerText ?? '').trim().length,
			)
			report.jsDisabledSsr = {
				passed: Boolean(title) && textLength >= 20,
				title,
				textLength,
				detail:
					!title || textLength < 20
						? `JS-disabled SSR rendered insufficient content (title=${title}, textLength=${textLength})`
						: undefined,
			}
		} finally {
			await noJsCtx.close()
		}

		// 2. Hydration + zero console/page/CSP errors + axe + keyboard focus
		log('Playwright: verifying hydration, CSP, axe & keyboard focus...')
		const mainCtx = options.authCookie
			? await createAuthContext(browser, options.origin, options.authCookie)
			: await browser.newContext({ viewport: { width: 1280, height: 800 } })
		try {
			const page = await mainCtx.newPage()
			await attachErrorListeners(page, report.hydration)

			for (const routePath of options.a11yRoutes) {
				const res = await page.goto(`${options.origin}${routePath}`, {
					waitUntil: 'domcontentloaded',
				})
				if (!res || res.status() >= 400) {
					// If /dev/ui is not ported yet in wave1, skip only optional routes
					if (routePath === '/dev/ui' && options.phase === 'wave1') {
						continue
					}
					report.hydration.pageErrors.push(
						`Route ${routePath} returned HTTP ${res?.status() ?? 'ERR'}`,
					)
					continue
				}
				await waitForAngularHydration(page).catch((err) => {
					report.hydration.hydrationErrors.push(
						`${routePath}: ${formatExecError(err)}`,
					)
				})
				await page.waitForLoadState('networkidle').catch(() => {})
				report.hydration.routesChecked.push(routePath)

				const domCsp = await collectDomCspViolations(page)
				report.hydration.cspViolations.push(...domCsp)

				// Axe + Keyboard focus walk
				const axeViolations = await findAxeViolations(page)
				const focusSweep = await sweepFocus(page, { maxStops: 80 })
				const focusProblems = describeFocusProblems(focusSweep)
				const a11yRouteResult: AccessibilityRouteResult = {
					path: routePath,
					axeViolations,
					focusProblems,
					focusStopsChecked: focusSweep.stops.length,
					passed: axeViolations.length === 0 && focusProblems.length === 0,
				}
				report.accessibility.routes.push(a11yRouteResult)
			}

			report.hydration.passed =
				report.hydration.routesChecked.length > 0 &&
				report.hydration.consoleErrors.length === 0 &&
				report.hydration.pageErrors.length === 0 &&
				report.hydration.cspViolations.length === 0 &&
				report.hydration.hydrationErrors.length === 0

			report.accessibility.passed =
				report.accessibility.routes.length > 0 &&
				report.accessibility.routes.every((r) => r.passed)

			// 3. MVP SPA navigation: zero flashes, Back/Forward + scroll, 1x vs 4x CPU timing
			if (options.phase === 'mvp' && options.spaRoutes.length >= 2) {
				log(
					'Playwright: measuring SPA no-flash transitions, Back/Forward scroll, and 1x vs 4x CPU timing...',
				)
				const startRoute = options.spaRoutes[0]!
				const secondRoute = options.spaRoutes[1]!

				await page.goto(`${options.origin}${startRoute}`, {
					waitUntil: 'domcontentloaded',
				})
				await waitForAngularHydration(page)

				// Back/Forward + scroll restoration
				await page.evaluate(() => window.scrollTo(0, 320))
				const scrollBefore = await page.evaluate(() =>
					Math.round(window.scrollY),
				)
				const firstNav = await measureSpaTransition(
					page,
					startRoute,
					secondRoute,
				)
				if (firstNav) {
					report.spaNoFlash.transitionsChecked += 1
					report.spaNoFlash.totalFlashes += firstNav.loadingFlashes
					await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {})
					await page.waitForTimeout(300)
					const backPath = new URL(page.url()).pathname
					const scrollAfterBack = await page.evaluate(() =>
						Math.round(window.scrollY),
					)
					await page
						.goForward({ waitUntil: 'domcontentloaded' })
						.catch(() => {})
					await page.waitForTimeout(200)
					const forwardPath = new URL(page.url()).pathname

					const backOk = backPath === startRoute
					const forwardOk = forwardPath === secondRoute
					const scrollOk =
						scrollBefore === 0 || Math.abs(scrollAfterBack - scrollBefore) <= 80
					report.backForwardScroll = {
						skipped: false,
						passed: backOk && forwardOk && scrollOk,
						scrollBeforeNav: scrollBefore,
						scrollAfterBack,
						detail:
							backOk && forwardOk && scrollOk
								? undefined
								: `backPath=${backPath} (expected ${startRoute}), forwardPath=${forwardPath} (expected ${secondRoute}), scrollBefore=${scrollBefore}, scrollAfterBack=${scrollAfterBack}`,
					}
				} else {
					report.backForwardScroll = {
						skipped: false,
						passed: false,
						scrollBeforeNav: scrollBefore,
						scrollAfterBack: null,
						detail: `No visible SPA link found from ${startRoute} to ${secondRoute}`,
					}
				}

				// 1x CPU samples
				await page.goto(`${options.origin}${startRoute}`, {
					waitUntil: 'domcontentloaded',
				})
				await waitForAngularHydration(page)
				let current = startRoute
				for (let i = 0; i < cpuSamples; i += 1) {
					const next = current === startRoute ? secondRoute : startRoute
					const sample = await measureSpaTransition(page, current, next)
					if (!sample) break
					report.cpuNavTiming.samplesNormal.push(sample)
					report.spaNoFlash.transitionsChecked += 1
					report.spaNoFlash.totalFlashes += sample.loadingFlashes
					current = next
				}

				// 4x CPU slowdown samples via CDP
				const cdp = await mainCtx.newCDPSession(page)
				try {
					await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
					for (let i = 0; i < cpuSamples; i += 1) {
						const next = current === startRoute ? secondRoute : startRoute
						const sample = await measureSpaTransition(page, current, next)
						if (!sample) break
						report.cpuNavTiming.samples4x.push(sample)
						report.spaNoFlash.transitionsChecked += 1
						report.spaNoFlash.totalFlashes += sample.loadingFlashes
						current = next
					}
				} finally {
					await cdp
						.send('Emulation.setCPUThrottlingRate', { rate: 1 })
						.catch(() => {})
				}

				const normalMedian = computePercentile(
					report.cpuNavTiming.samplesNormal.map((s) => s.durationMs),
					50,
				)
				const slowMedian = computePercentile(
					report.cpuNavTiming.samples4x.map((s) => s.durationMs),
					50,
				)
				const slowP95 = computePercentile(
					report.cpuNavTiming.samples4x.map((s) => s.durationMs),
					95,
				)
				report.cpuNavTiming.normalMedianMs = normalMedian
				report.cpuNavTiming.slowCpu4xMedianMs = slowMedian
				report.cpuNavTiming.slowCpu4xP95Ms = slowP95
				report.cpuNavTiming.passed =
					report.cpuNavTiming.samples4x.length > 0 &&
					slowMedian !== null &&
					slowMedian <= 456
				report.cpuNavTiming.detail = report.cpuNavTiming.passed
					? undefined
					: report.cpuNavTiming.samples4x.length === 0
						? 'No 4x CPU SPA transitions could be measured'
						: `4x CPU median ${slowMedian} ms exceeded Redact 456 ms baseline`

				report.spaNoFlash.passed =
					report.spaNoFlash.transitionsChecked > 0 &&
					report.spaNoFlash.totalFlashes === 0
				report.spaNoFlash.detail = report.spaNoFlash.passed
					? undefined
					: `${report.spaNoFlash.totalFlashes} loading flashes detected across ${report.spaNoFlash.transitionsChecked} transitions`
			}
		} finally {
			await mainCtx.close()
		}

		// 4. Logout / Account-Switch Cache Isolation (MVP)
		if (options.phase === 'mvp' && options.authCookie) {
			log('Playwright: verifying logout / account-switch cache isolation...')
			const isoCtx = await createAuthContext(
				browser,
				options.origin,
				options.authCookie,
			)
			try {
				const pageA = await isoCtx.newPage()
				await pageA.goto(`${options.origin}/account`, {
					waitUntil: 'domcontentloaded',
				})
				await waitForAngularHydration(pageA)

				// Switch session in second tab to User B
				const loginB = await loginForSessionCookie({
					origin: options.origin,
					email: DEFAULT_COMPANION_USER.email,
					password: DEFAULT_COMPANION_USER.password,
				})
				if (!loginB.cookieHeader) {
					report.logoutAccountSwitchIsolation = {
						skipped: false,
						passed: false,
						staleFramesDetected: false,
						detail: `Companion user login failed (HTTP ${loginB.status})`,
					}
				} else {
					await isoCtx.clearCookies()
					await isoCtx.addCookies(
						playwrightCookiesFromHeader(loginB.cookieHeader, options.origin),
					)

					// Install stale-actor watcher before navigating / focusing
					await pageA.addInitScript((oldUser: string) => {
						const check = () => {
							const body = document.body?.innerText ?? ''
							if (body.includes(oldUser)) {
								sessionStorage.setItem('kody-stale-actor-seen', 'true')
							}
						}
						new MutationObserver(check).observe(document, {
							childList: true,
							subtree: true,
						})
					}, DEFAULT_PRIMARY_USER.email)

					await pageA.evaluate(() => {
						sessionStorage.removeItem('kody-stale-actor-seen')
						window.dispatchEvent(new FocusEvent('focus'))
						document.dispatchEvent(new Event('visibilitychange'))
					})
					await pageA.waitForTimeout(800)
					await pageA.goto(`${options.origin}/account`, {
						waitUntil: 'domcontentloaded',
					})
					await waitForAngularHydration(pageA)
					await pageA
						.locator('[data-testid="loading-indicator"]')
						.waitFor({ state: 'hidden', timeout: 8_000 })
						.catch(() => {})
					await pageA.waitForLoadState('networkidle').catch(() => {})

					const staleSeen = await pageA.evaluate(
						() => sessionStorage.getItem('kody-stale-actor-seen') === 'true',
					)
					const snapshotText = await pageA.evaluate(() => {
						const fieldValues = Array.from(
							document.querySelectorAll('input, textarea'),
						)
							.map((el) => (el as HTMLInputElement).value ?? '')
							.join(' ')
						return `${document.body.innerText}\n${fieldValues}`
					})
					const showsUserB =
						snapshotText.includes(DEFAULT_COMPANION_USER.username) ||
						snapshotText.includes(DEFAULT_COMPANION_USER.email)
					const showsUserA = snapshotText.includes(DEFAULT_PRIMARY_USER.email)

					report.logoutAccountSwitchIsolation = {
						skipped: false,
						passed: !staleSeen && !showsUserA && showsUserB,
						staleFramesDetected: staleSeen || showsUserA,
						detail:
							!staleSeen && !showsUserA && showsUserB
								? undefined
								: `staleSeen=${staleSeen}, showsUserA=${showsUserA}, showsUserB=${showsUserB}`,
					}
				}
			} finally {
				await isoCtx.close()
			}
		}

		// 5. Deploy-Skew X-Kody-Build One-Shot Hard Reload (MVP)
		if (options.phase === 'mvp' && options.authCookie) {
			log('Playwright: verifying deploy-skew X-Kody-Build hard reload...')
			const skewCtx = await createAuthContext(
				browser,
				options.origin,
				options.authCookie,
			)
			try {
				const page = await skewCtx.newPage()
				const skewStartRoute = `/@${DEFAULT_PRIMARY_USER.username}/-/overview`
				await page.goto(`${options.origin}${skewStartRoute}`, {
					waitUntil: 'domcontentloaded',
				})
				await waitForAngularHydration(page)
				await page.waitForLoadState('networkidle').catch(() => {})

				await page.evaluate(() => {
					document.documentElement.dataset.skewMarker = 'before'
				})

				let injectedOnce = false
				let reloads = 0
				page.on('framenavigated', (frame) => {
					if (frame === page.mainFrame()) reloads += 1
				})

				await page.route('**/{_rpc,_serverFn}/**', async (route) => {
					const response = await route.fetch()
					const headers = { ...response.headers() }
					if (!injectedOnce) {
						injectedOnce = true
						headers['x-kody-build'] = DEPLOY_SKEW_MISMATCH_SHA
					}
					await route.fulfill({ response, headers })
				})

				// Click an uncached route backed by `createKodyPageResolver` so the RPC
				// runs while `isNavigationLoadArmed()` is true, triggering the one-shot
				// hard reload on `X-Kody-Build` mismatch.
				const navTargets = [
					`/@${DEFAULT_PRIMARY_USER.username}/-/repositories`,
					`/@${DEFAULT_PRIMARY_USER.username}/-/credentials`,
					...options.spaRoutes,
				]
				let clicked = false
				for (const target of navTargets) {
					const link = await findClickableSpaLink(page, target)
					if (link) {
						await link.click().catch(() => {})
						clicked = true
						break
					}
				}
				if (!clicked) {
					await page.evaluate(() => {
						window.dispatchEvent(new FocusEvent('focus'))
					})
				}

				await page
					.waitForFunction(
						() => document.documentElement.dataset.skewMarker !== 'before',
						{ timeout: 10_000 },
					)
					.catch(() => {})
				await page.waitForTimeout(1_000)

				const markerAfter = await page.evaluate(
					() => document.documentElement.dataset.skewMarker ?? null,
				)
				const reloadedOnce =
					injectedOnce &&
					markerAfter !== 'before' &&
					reloads >= 1 &&
					reloads <= 2
				report.deploySkewReload = {
					skipped: false,
					passed: reloadedOnce,
					reloadedOnce,
					detail: reloadedOnce
						? undefined
						: `injectedOnce=${injectedOnce}, clicked=${clicked}, markerAfter=${markerAfter}, reloads=${reloads}`,
				}
			} finally {
				await skewCtx.close()
			}
		}

		report.passed =
			report.jsDisabledSsr.passed &&
			report.hydration.passed &&
			(report.spaNoFlash.skipped || report.spaNoFlash.passed) &&
			(report.backForwardScroll.skipped || report.backForwardScroll.passed) &&
			(report.cpuNavTiming.skipped || report.cpuNavTiming.passed) &&
			(report.logoutAccountSwitchIsolation.skipped ||
				report.logoutAccountSwitchIsolation.passed) &&
			(report.deploySkewReload.skipped || report.deploySkewReload.passed) &&
			(report.accessibility.skipped || report.accessibility.passed)
	} catch (error) {
		report.passed = false
		report.error = formatExecError(error)
	} finally {
		await browser.close()
	}

	return report
}
