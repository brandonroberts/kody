import '@angular/compiler'
import { expect, test } from 'vitest'
import { matchesComboboxOption } from './combobox.component.ts'
import {
	buildSafeMarkdownTree,
	hasUserScopePath,
} from './markdown-view.component.ts'
import { publicAsset } from './public-assets.ts'
import { isServerOnlyHref } from './site-link.component.ts'

test('buildSafeMarkdownTree escapes raw HTML as literal text node, never markup', () => {
	const tree = buildSafeMarkdownTree('Hello <script>alert(1)</script> world')
	const serialized = JSON.stringify(tree)
	expect(serialized).toContain('<script>')
	expect(serialized).not.toContain('"kind":"html"')
})

test('buildSafeMarkdownTree strips HTML comments so agent notes never leak', () => {
	const tree = buildSafeMarkdownTree(
		'<!-- internal note -->\n\nVisible paragraph',
	)
	const serialized = JSON.stringify(tree)
	expect(serialized).not.toContain('internal note')
	expect(serialized).toContain('Visible paragraph')
})

test('buildSafeMarkdownTree blocks javascript: links and user-scope /@ or /packages paths', () => {
	const tree = buildSafeMarkdownTree(
		'[bad](javascript:alert(1)) [scope](https://kody.codes/@alice/pkg) [encoded](https://kody.codes/%40bob/pkg) [app](https://kody.codes/packages/foo) [ok](https://example.com/docs)',
	)
	const serialized = JSON.stringify(tree)
	expect(serialized).not.toContain('javascript:alert(1)')
	expect(serialized).not.toContain('https://kody.codes/@alice/pkg')
	expect(serialized).not.toContain('https://kody.codes/%40bob/pkg')
	expect(serialized).not.toContain('https://kody.codes/packages/foo')
	expect(serialized).toContain('"href":"https://example.com/docs"')
})

test('buildSafeMarkdownTree renders remote images as safe links, never <img> tags, under untrusted policy', () => {
	const tree = buildSafeMarkdownTree('![logo](https://evil.example/a.png)')
	const serialized = JSON.stringify(tree)
	expect(serialized).not.toContain('"kind":"image"')
	expect(serialized).toContain('"kind":"link"')
})

test('buildSafeMarkdownTree allows first-party callouts and root-relative links only under first-party policy', () => {
	const untrusted = buildSafeMarkdownTree('> [!TIP]\n> Read [docs](/docs)')
	expect(JSON.stringify(untrusted)).not.toContain('"kind":"callout"')
	expect(JSON.stringify(untrusted)).not.toContain('"href":"/docs"')

	const firstParty = buildSafeMarkdownTree('> [!TIP]\n> Read [docs](/docs)', {
		linkPolicy: 'first-party',
	})
	expect(JSON.stringify(firstParty)).toContain('"kind":"callout"')
	expect(JSON.stringify(firstParty)).toContain('"href":"/docs"')
})

test('hasUserScopePath fails closed on nested percent-encoding', () => {
	expect(hasUserScopePath(new URL('https://kody.codes/@user'))).toBe(true)
	expect(hasUserScopePath(new URL('https://kody.codes/%2540user'))).toBe(true)
	expect(hasUserScopePath(new URL('https://kody.codes/packages/a'))).toBe(true)
	expect(hasUserScopePath(new URL('https://kody.codes/docs'))).toBe(false)
})

test('isServerOnlyHref routes SPA pages through RouterLink and server-only routes via reload', () => {
	expect(isServerOnlyHref('/docs')).toBe(false)
	expect(isServerOnlyHref('/@org/-/overview')).toBe(false)
	expect(isServerOnlyHref('/account/settings')).toBe(false)

	expect(isServerOnlyHref('https://github.com/kody-hq/kody')).toBe(true)
	expect(isServerOnlyHref('/oauth/authorize?client_id=1')).toBe(true)
	expect(isServerOnlyHref('/blog/rss.xml')).toBe(true)
	expect(isServerOnlyHref('/docs.md')).toBe(true)
	expect(isServerOnlyHref('/account/export.json')).toBe(true)
	expect(isServerOnlyHref('/health')).toBe(true)
	expect(isServerOnlyHref('/@alice/my-pkg/raw/index.ts')).toBe(true)
})

test('matchesComboboxOption prefix-matches labels, word boundaries, and keywords case-insensitively', () => {
	const option = {
		id: 'gh',
		label: 'GitHub Enterprise',
		keywords: ['ghe', 'source'],
	}
	expect(matchesComboboxOption(option, 'git')).toBe(true)
	expect(matchesComboboxOption(option, 'ent')).toBe(true)
	expect(matchesComboboxOption(option, 'GHE')).toBe(true)
	expect(matchesComboboxOption(option, 'gitlab')).toBe(false)
})

test('publicAsset keeps application paths untouched and prefixes static assets', () => {
	expect(publicAsset('/docs')).toBe('/docs')
	expect(publicAsset('/images/kody-404-disappointed.png')).toContain(
		'images/kody-404-disappointed.png',
	)
})
