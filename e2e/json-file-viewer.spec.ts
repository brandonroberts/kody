import { test, expect } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { buildAngularHarness } from './angular-harness.ts'
import {
	fileViewerKind,
	detectFileMediaType,
} from '../packages/worker/universal/file-viewers.ts'

const styles = [
	readFileSync('packages/worker/public/styles.css', 'utf8'),
	readFileSync('packages/worker/angular/styles/primitives.css', 'utf8'),
].join('\n')

let app: string
let appCss: string
const data = {
	name: 'Launch',
	enabled: true,
	empty: null,
	items: Array.from({ length: 12000 }, (_, index) => ({
		index,
		label: 'Item ' + index,
	})),
	html: '<img src=x onerror=alert(1)>',
}
test.beforeAll(async () => {
	const bundle = await buildAngularHarness({
		entrySource: `
import { Component, provideZonelessChangeDetection } from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'
import { JsonFileViewerComponent } from '#angular/pages/files/viewers/json-file-viewer.component.ts'

@Component({
	selector: 'app-root',
	imports: [JsonFileViewerComponent],
	template: \`
		<kody-json-file-viewer
			src="/asset.json"
			downloadUrl="/asset.json?download"
			[content]="draftContent"
		/>
	\`,
})
class FixtureComponent {
	protected readonly draftContent = new URLSearchParams(location.search).has(
		'draft',
	)
		? ' {"current":true}'
		: undefined
}

void bootstrapApplication(FixtureComponent, {
	providers: [provideZonelessChangeDetection()],
})
`,
	})
	app = bundle.js
	appCss = bundle.css
})
test.beforeEach(async ({ page }) => {
	await page.route('https://json.test/**', (route) => {
		const url = new URL(route.request().url())
		return route.fulfill(
			url.pathname === '/app.js'
				? { contentType: 'application/javascript', body: app }
				: url.pathname === '/asset.json'
					? {
							contentType: 'application/json',
							body: url.searchParams.has('invalid')
								? ' {"broken": <script>alert(1)</script>'
								: JSON.stringify(data, null, 2),
						}
					: {
							contentType: 'text/html',
							body: `<!doctype html><html><head><style>${styles}${appCss}html,body,app-root{height:100%;margin:0}app-root{display:flex}</style></head><body><app-root></app-root><script src="/app.js"></script></body></html>`,
						},
		)
	})
})
test('JSON detection handles extensions and vendor types', () => {
	expect(fileViewerKind('Launch', 'application/vnd.kody.page+json')).toBeNull()
	expect(fileViewerKind('data.json', 'text/plain')).toBe('json')
	expect(fileViewerKind('response', 'application/problem+json')).toBe('json')
	expect(detectFileMediaType('data.JSON', 'application/octet-stream')).toBe(
		'application/json',
	)
})
test('large JSON uses virtual source and batched, keyboard accessible tree rows', async ({
	page,
}) => {
	await page.goto('https://json.test/')
	const tree = page.getByRole('tree', { name: 'JSON tree' })
	await expect(tree).toBeVisible()
	await expect(tree).toContainText('Launch')
	await page.screenshot({ path: '.tmp/json-preview-tree.png' })
	const items = tree
		.getByRole('treeitem')
		.filter({ hasText: /items: \[12000\]/ })
	await items.focus()
	await items.press('ArrowRight')
	await expect(tree.locator('[data-json-path="/items/0"]')).toBeAttached()
	await expect.poll(() => tree.getByRole('treeitem').count()).toBeLessThan(80)
	await items.press('ArrowRight')
	await expect(tree.locator('[data-json-path="/items/0"]')).toBeFocused()
	await page.keyboard.press('ArrowRight')
	await expect(tree.locator('[data-json-path="/items/0/index"]')).toBeAttached()
	await page.keyboard.press('ArrowRight')
	await expect(tree.locator('[data-json-path="/items/0/index"]')).toBeFocused()
	await page.keyboard.press('ArrowLeft')
	await expect(tree.locator('[data-json-path="/items/0"]')).toBeFocused()
	await page.keyboard.press('End')
	await expect(tree.locator('[data-json-path="/html"]')).toBeFocused()
	expect(await page.locator('img').count()).toBe(0)
	await tree
		.getByRole('button', { name: 'Load next 500' })
		.scrollIntoViewIfNeeded()
	await tree.getByRole('button', { name: 'Load next 500' }).click()
	await expect.poll(() => tree.getByRole('treeitem').count()).toBeLessThan(80)
	await page.getByRole('button', { name: 'Raw', exact: true }).click()
	const source = page.getByRole('region', { name: 'JSON source' })
	await expect(source).toContainText('"name"')
	await page.screenshot({ path: '.tmp/json-preview-raw.png' })
	await expect
		.poll(() => source.locator('[data-json-line]').count())
		.toBeLessThan(80)
	const colors = await source
		.locator('code span')
		.evaluateAll((nodes) => [
			...new Set(nodes.map((node) => getComputedStyle(node).color)),
		])
	expect(colors.length).toBeGreaterThan(2)
	await source.evaluate((element) => (element.scrollTop = element.scrollHeight))
	await expect(source).toContainText('onerror=alert(1)')
	await expect
		.poll(() => source.locator('[data-json-line]').count())
		.toBeLessThan(80)
})
test('invalid JSON stays readable in raw mode', async ({ page }) => {
	await page.route('https://json.test/asset.json', (route) =>
		route.fulfill({
			contentType: 'application/json',
			body: '{"broken": <script>alert(1)</script>',
		}),
	)
	await page.goto('https://json.test/')
	await expect(page.getByRole('alert')).toContainText('Invalid JSON')
	await expect(
		page.getByRole('button', { name: 'Tree', exact: true }),
	).toBeDisabled()
	await expect(page.getByRole('region', { name: 'JSON source' })).toContainText(
		'<script>alert(1)</script>',
	)
	expect(await page.locator('script').count()).toBe(1)
})

test('current draft content is previewed without fetching the saved revision', async ({
	page,
}) => {
	const requests: Array<string> = []
	page.on('request', (request) => requests.push(request.url()))
	await page.goto('https://json.test/?draft')
	await expect(page.getByRole('tree')).toContainText('current: true')
	expect(requests.some((url) => url.includes('/asset.json'))).toBe(false)
})
test('very long minified strings remain virtualized and highlighted', async ({
	page,
}) => {
	await page.route('https://json.test/asset.json', (route) =>
		route.fulfill({
			contentType: 'application/json',
			body: JSON.stringify({ long: 'x'.repeat(2000000) }),
		}),
	)
	await page.goto('https://json.test/')
	await page.getByRole('button', { name: 'Raw', exact: true }).click()
	const source = page.getByRole('region', { name: 'JSON source' })
	await expect
		.poll(() => source.locator('[data-json-line]').count())
		.toBeLessThan(80)
	await expect(source).toContainText('"long"')
	expect(
		await source.evaluate((element) => element.scrollHeight),
	).toBeGreaterThan(20000)
})

test('JSON viewer uses the application dark theme', async ({ page }) => {
	await page.emulateMedia({ colorScheme: 'dark' })
	await page.goto('https://json.test/')
	await expect(page.getByRole('tree')).toContainText('Launch')
	await page.screenshot({ path: '.tmp/json-preview-dark.png' })
	await page.getByRole('button', { name: 'Raw', exact: true }).click()
	const source = page.getByRole('region', { name: 'JSON source' })
	await expect(source).toContainText('"name"')
	expect(
		await source
			.locator('code span')
			.evaluateAll((nodes) => [
				...new Set(nodes.map((node) => getComputedStyle(node).color)),
			]),
	).toHaveLength(5)
})
