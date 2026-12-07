import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { buildAngularHarness, readAngularAppStyles } from './angular-harness.ts'

const appStyles = readAngularAppStyles()

let script: string
let scriptCss: string
const root = '11111111-1111-4111-8111-111111111111',
	child = '22222222-2222-4222-8222-222222222222'

test.beforeAll(async () => {
	const bundle = await buildAngularHarness({
		entrySource: `
import { Component, provideZonelessChangeDetection } from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'
import { provideRouter } from '@angular/router'
import {
	PUBLIC_FILE_SHARE_API,
	PublicFileShellComponent,
	type PublicFileShareApi,
} from '#angular/pages/files/shared-files-page.component.ts'

const params = new URLSearchParams(location.search)
const rootId = '${root}'
const childId = '${child}'
const files = [
	{
		id: rootId,
		name: 'Launch',
		parentId: null,
		mediaType: 'application/vnd.kody.directory',
		revisionId: null,
		sizeBytes: 0,
		updatedAt: '2026-11-05T12:00:00Z',
	},
	{
		id: childId,
		name: 'Brief.md',
		parentId: rootId,
		mediaType: 'text/markdown',
		revisionId: null,
		sizeBytes: 24,
		updatedAt: '2026-11-05T12:00:00Z',
	},
]
const file = params.has('folder') ? files[0]! : files[1]!
const scope = { orgSlug: 'team', rootId, token: 'a'.repeat(64) }

let failed = false
const shareApi: PublicFileShareApi = {
	readWebsiteSessionInfo: async () =>
		location.search.includes('signedin') ? { username: 'viewer' } : null,
	preparePublicFileCopy: async () => ({
		ticket: 'ticket',
		count: 3,
		name: 'Brief.md',
		destination: 'viewer',
		fileId: 'copy',
	}),
	copyPublicFileStep: async (input) => {
		await new Promise((r) => setTimeout(r, 20))
		if (input.index === 1 && !failed) {
			failed = true
			throw new Error('Connection interrupted. Try again.')
		}
		return { ok: true }
	},
}

@Component({
	selector: 'app-root',
	imports: [PublicFileShellComponent],
	template: \`
		<kody-public-file-shell
			[scope]="scope"
			[file]="file"
			[files]="files"
			[openUse]="openUse"
		>
			<article style="padding: 32px">
				<h1>Launch brief</h1>
				<p>Shared source material.</p>
			</article>
		</kody-public-file-shell>
	\`,
})
class FixtureComponent {
	protected readonly scope = scope
	protected readonly file = file
	protected readonly files = files
	protected readonly openUse = params.has('use')
}

void bootstrapApplication(FixtureComponent, {
	providers: [
		provideZonelessChangeDetection(),
		provideRouter([]),
		{ provide: PUBLIC_FILE_SHARE_API, useValue: shareApi },
	],
})
`,
		stubs: [
			{
				filter: /^virtual:kody-office-viewers$/,
				code: 'export default {};',
			},
		],
	})
	script = bundle.js
	scriptCss = bundle.css
})
test.beforeEach(async ({ page }) => {
	await page.route('https://sharing.test/**', (route) =>
		route.fulfill(
			new URL(route.request().url()).pathname === '/app.js'
				? { contentType: 'application/javascript', body: script }
				: {
						contentType: 'text/html',
						body: `<!doctype html><html lang="en"><head><base href="/"><title>Shared Launch</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>${appStyles}${scriptCss}:root{--color-text:#17191d;--color-text-muted:#555b66;--color-background:#fff;--color-surface:#f7f8fa;--color-border:#d9dce1;--color-border-subtle:#eceef1;--color-primary:#126835;--color-on-primary:#fff;--color-primary-hover:#0e5229;--color-primary-text:#126835;--color-primary-softest:#e4f2e9;--color-danger:#b42318}body{margin:0;font-family:Arial,sans-serif}button{font:inherit}</style></head><body><app-root></app-root><script src="/app.js"></script></body></html>`,
					},
		),
	)
})
test('visitors can read and download before signing in, and sign-in returns to the selected copy flow', async ({
	page,
}) => {
	await page.goto('https://sharing.test/')
	await expect(
		page.getByRole('heading', { name: 'Launch brief' }),
	).toBeVisible()
	await expect(
		page.getByRole('navigation', { name: 'Shared file path' }),
	).toContainText('Brief.md')
	await expect(
		page.getByRole('link', { name: 'Download', exact: true }),
	).toHaveAttribute(
		'href',
		new RegExp(`/shared-file-assets/.+/${child}\\?download=true$`),
	)
	await page.getByRole('button', { name: 'Use in Kody', exact: true }).click()
	const signIn = page.getByRole('link', { name: 'Sign in to save a copy' })
	const href = await signIn.getAttribute('href')
	expect(
		new URL(href!, 'https://sharing.test').searchParams.get('redirectTo'),
	).toContain(`item=${child}&use=true`)
	await page.getByRole('button', { name: 'Close use in Kody' }).press('Escape')
	await expect(page.getByRole('dialog')).toHaveCount(0)
	await expect(
		page.getByRole('button', { name: 'Use in Kody', exact: true }),
	).toBeFocused()
})
test('copy failures retain progress and retry the remaining items', async ({
	page,
}) => {
	await page.goto('https://sharing.test/?signedin&use')
	await page
		.getByRole('button', { name: 'Save a copy in Kody', exact: true })
		.click()
	const alert = page.getByRole('alert')
	await expect(alert).toContainText('1 item saved.')
	await expect(alert).toContainText('Connection interrupted. Try again.')
	await page.getByRole('button', { name: 'Retry remaining items' }).click()
	await expect(page.getByRole('status')).toContainText('Saved 3 items')
	await expect(
		page.getByRole('link', { name: 'Open copy in Kody' }),
	).toHaveAttribute('href', '/@viewer/-/files?file=copy')
})
test('folder navigation and mobile visitor actions remain accessible', async ({
	page,
}) => {
	await page.setViewportSize({ width: 390, height: 780 })
	await page.goto('https://sharing.test/?folder')
	await expect(
		page.getByRole('heading', { name: 'Launch', exact: true }),
	).toBeVisible()
	await expect(
		page.getByRole('heading', { name: 'Launch brief', exact: true }),
	).toHaveCount(0)
	await expect(
		page.getByRole('link', { name: 'Download', exact: true }),
	).toHaveCount(0)
	const childLink = page.getByRole('link', { name: 'Brief.md' })
	await expect(childLink).toBeVisible()
	await expect(childLink).toHaveAttribute('href', new RegExp(`item=${child}`))
	await page.getByRole('button', { name: 'Use in Kody', exact: true }).click()
	await expect(
		page.getByRole('link', { name: 'Sign in to save a copy' }),
	).toBeVisible()
	const box = await page.getByRole('dialog').boundingBox()
	expect(box!.x).toBeGreaterThanOrEqual(0)
	expect(box!.x + box!.width).toBeLessThanOrEqual(390)
	const audit = await new AxeBuilder({ page }).analyze()
	expect(
		audit.violations.filter(
			(v) => v.impact === 'critical' || v.impact === 'serious',
		),
	).toEqual([])
})
