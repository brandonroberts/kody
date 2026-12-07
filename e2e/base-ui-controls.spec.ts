import { expect, test } from '@playwright/test'
import { buildAngularHarness, readAngularAppStyles } from './angular-harness.ts'

const styles = readAngularAppStyles()

test('preview tooltips keep keyboard focus and alert dialogs require explicit dismissal', async ({
	page,
}) => {
	const bundle = await buildAngularHarness({
		entrySource: `
import { Component, provideZonelessChangeDetection, signal } from '@angular/core'
import { bootstrapApplication } from '@angular/platform-browser'
import { KodyCopyTextButtonComponent } from '#angular/components/copy-text-button.component.ts'
import { KodyDialogComponent } from '#angular/components/dialog.component.ts'

@Component({
	selector: 'app-root',
	imports: [KodyCopyTextButtonComponent, KodyDialogComponent],
	template: \`
		<kody-copy-text-button
			[iconOnly]="true"
			title=""
			value="source"
			ariaLabel="Copy index.ts"
			[tooltip]="{ id: 'copy-source-tooltip', text: 'Copy source' }"
		/>
		<button type="button" (click)="open.set(true)">Delete package</button>
		<kody-dialog
			[open]="open()"
			ariaLabel="Delete example"
			role="alertdialog"
			(closed)="open.set(false)"
		>
			<button type="button" (click)="open.set(false)">Cancel</button>
		</kody-dialog>
	\`,
})
class FixtureComponent {
	protected readonly open = signal(false)
}

void bootstrapApplication(FixtureComponent, {
	providers: [provideZonelessChangeDetection()],
})
`,
	})
	await page.route('https://overlays.test/**', (route) =>
		route.fulfill(
			new URL(route.request().url()).pathname === '/app.js'
				? { contentType: 'text/javascript', body: bundle.js }
				: {
						contentType: 'text/html',
						body: `<!doctype html><head><style>${styles}${bundle.css}</style></head><body><app-root></app-root><script src="/app.js"></script></body>`,
					},
		),
	)
	await page.goto('https://overlays.test/')
	const copy = page.getByRole('button', { name: 'Copy index.ts' })
	await page.keyboard.press('Tab')
	await expect(copy).toBeFocused()
	const tooltip = page.getByText('Copy source', { exact: true })
	await expect(tooltip).toBeVisible()
	await expect(copy).toHaveAccessibleDescription('Copy source')
	await copy.press('Escape')
	await expect(tooltip).toBeHidden()
	await expect(copy).toBeFocused()
	await page.mouse.move(400, 400)
	await copy.hover()
	await expect(tooltip).toBeVisible()

	const trigger = page.getByRole('button', { name: 'Delete package' })
	await trigger.click()
	const dialog = page.getByRole('alertdialog', { name: 'Delete example' })
	await expect(dialog).toBeVisible()
	await page.mouse.click(5, 5)
	await expect(dialog).toBeVisible()
	await dialog.getByRole('button', { name: 'Cancel' }).press('Escape')
	await expect(dialog).toBeHidden()
	await expect(trigger).toBeFocused()
})
