import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { buildAngularHarness } from './angular-harness.ts'

let script: string
const css = readFileSync('packages/worker/public/styles.css', 'utf8')
	.split('\n.kody-loading {')
	.at(-1)!
test.beforeAll(async () => {
	const result = await buildAngularHarness({
		entrySource: `
import { Component, provideZonelessChangeDetection } from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'
import { KodyLoadingIndicatorComponent } from '#angular/components/loading-indicator.component.ts'

@Component({
	selector: 'app-root',
	imports: [KodyLoadingIndicatorComponent],
	template: \`<kody-loading-indicator label="Loading files" />\`,
})
class FixtureComponent {}

void bootstrapApplication(FixtureComponent, {
	providers: [provideZonelessChangeDetection()],
})
`,
	})
	script = result.js
})
test('branded loader is centered, accessible, and respects reduced motion', async ({
	page,
}) => {
	await page.route('https://loader.test/**', (route) =>
		route.fulfill(
			new URL(route.request().url()).pathname === '/app.js'
				? { contentType: 'application/javascript', body: script }
				: {
						contentType: 'text/html',
						body: `<html><head><style>body{margin:0}app-root{display:flex;height:100vh}.kody-loading {${css}</style></head><body><app-root></app-root><script src="/app.js"></script></body></html>`,
					},
		),
	)
	await page.goto('https://loader.test/')
	const loader = page.getByRole('status', {
		name: 'Loading files',
		exact: true,
	})
	await expect(loader).toBeVisible()
	await expect(loader).toHaveText('')
	const mark = page.locator('svg'),
		bounds = (await mark.boundingBox())!,
		viewport = page.viewportSize()!
	expect(
		Math.abs(bounds.x + bounds.width / 2 - viewport.width / 2),
	).toBeLessThan(1)
	expect(
		Math.abs(bounds.y + bounds.height / 2 - viewport.height / 2),
	).toBeLessThan(1)
	await expect(mark.locator('path').first()).toHaveCSS(
		'animation-name',
		'kody-loading-trace',
	)
	await page.emulateMedia({ reducedMotion: 'reduce' })
	await expect(mark.locator('path').first()).toHaveCSS('animation-name', 'none')
	await page.screenshot({ path: '/tmp/kody-loader.png' })
})
