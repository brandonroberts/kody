import '@angular/compiler'
import { createEnvironmentInjector, CSP_NONCE, DOCUMENT } from '@angular/core'
import { QueryClient } from '@tanstack/angular-query'
import { afterEach, expect, test, vi } from 'vitest'
import { DocumentHeadService } from './document-head.service.ts'

class FakeElement {
	readonly tagName: string
	readonly attrs = new Map<string, string>()
	textContent = ''
	parentNode: FakeHead | null = null

	constructor(tagName: string) {
		this.tagName = tagName.toLowerCase()
	}

	setAttribute(name: string, value: string): void {
		this.attrs.set(name, value)
	}

	getAttribute(name: string): string | null {
		return this.attrs.get(name) ?? null
	}

	matches(selector: string): boolean {
		const match = /^([a-z0-9_-]+)(?:\[([a-z0-9_:-]+)(?:="([^"]*)")?\])?$/i.exec(
			selector.trim(),
		)
		if (!match) return false
		const [, tag, attrName, attrVal] = match
		if (this.tagName !== tag!.toLowerCase()) return false
		if (!attrName) return true
		if (!this.attrs.has(attrName)) return false
		if (attrVal !== undefined) return this.attrs.get(attrName) === attrVal
		return true
	}
}

class FakeHead {
	readonly children: Array<FakeElement> = []

	appendChild(el: FakeElement): FakeElement {
		el.parentNode = this
		this.children.push(el)
		return el
	}

	removeChild(el: FakeElement): FakeElement {
		const idx = this.children.indexOf(el)
		if (idx >= 0) this.children.splice(idx, 1)
		el.parentNode = null
		return el
	}

	querySelector(selector: string): FakeElement | null {
		return this.children.find((el) => el.matches(selector)) ?? null
	}

	querySelectorAll(selector: string): Array<FakeElement> {
		return this.children.filter((el) => el.matches(selector))
	}
}

function createFakeDocument() {
	const head = new FakeHead()
	const favicon = new FakeElement('link')
	favicon.setAttribute('rel', 'icon')
	favicon.setAttribute('href', '/favicon.ico')
	head.appendChild(favicon)

	return {
		title: '',
		head,
		createElement(tag: string) {
			return new FakeElement(tag)
		},
		querySelector(selector: string) {
			return head.querySelector(selector)
		},
	}
}

const clients: Array<QueryClient> = []

afterEach(() => {
	for (const c of clients.splice(0)) c.clear()
})

test('DocumentHeadService: sets title, description, robots, canonical, OG/Twitter/article tags, and CSP-nonced JSON-LD, then cleans up stale tags on navigation', () => {
	const fakeDoc = createFakeDocument()
	const injector = createEnvironmentInjector(
		[
			{ provide: DOCUMENT, useValue: fakeDoc },
			{ provide: CSP_NONCE, useValue: 'nonce-abc-123' },
			DocumentHeadService,
		],
		{ get: () => null } as never,
	)
	try {
		const service = injector.get(DocumentHeadService)

		service.applyHead({
			title: 'Launch post | Kody Blog',
			description: 'How Kody runs agents in the cloud.',
			robots: 'index, follow',
			canonicalUrl: 'https://kody.codes/blog/launch',
			og: {
				title: 'Launch post | Kody Blog',
				description: 'How Kody runs agents in the cloud.',
				imageUrl: 'https://kody.codes/blog/launch/og.png?v=3',
			},
			article: {
				publishedTime: '2026-11-01',
				section: 'Engineering',
				author: 'Kody Team',
			},
			links: [
				{
					rel: 'alternate',
					type: 'application/rss+xml',
					href: 'https://kody.codes/blog/rss.xml',
				},
			],
			jsonLd: {
				'@context': 'https://schema.org',
				'@type': 'Article',
				headline: 'Launch <script>safe</script>',
			},
		})

		expect(fakeDoc.title).toBe('Launch post | Kody Blog')
		expect(
			fakeDoc.head
				.querySelector('meta[name="description"]')
				?.getAttribute('content'),
		).toBe('How Kody runs agents in the cloud.')
		expect(
			fakeDoc.head
				.querySelector('meta[name="robots"]')
				?.getAttribute('content'),
		).toBe('index, follow')
		expect(
			fakeDoc.head.querySelector('link[rel="canonical"]')?.getAttribute('href'),
		).toBe('https://kody.codes/blog/launch')
		expect(
			fakeDoc.head
				.querySelector('meta[property="og:type"]')
				?.getAttribute('content'),
		).toBe('article')
		expect(
			fakeDoc.head
				.querySelector('meta[name="twitter:card"]')
				?.getAttribute('content'),
		).toBe('summary_large_image')
		expect(
			fakeDoc.head
				.querySelector('meta[property="article:author"]')
				?.getAttribute('content'),
		).toBe('Kody Team')

		const jsonLdScripts = fakeDoc.head.querySelectorAll(
			'script[data-kody-head="json-ld"]',
		)
		expect(jsonLdScripts).toHaveLength(1)
		expect(jsonLdScripts[0]?.getAttribute('nonce')).toBe('nonce-abc-123')
		expect(jsonLdScripts[0]?.textContent).not.toContain('<script>')
		expect(jsonLdScripts[0]?.textContent).toContain('\\u003cscript>')

		// Navigate to a minimal private route: stale OG/article/canonical/RSS/JSON-LD are cleanly removed, favicon stays.
		service.applyHead({
			title: 'Credentials',
			robots: 'noindex',
		})
		expect(fakeDoc.title).toBe('Credentials')
		expect(
			fakeDoc.head
				.querySelector('meta[name="robots"]')
				?.getAttribute('content'),
		).toBe('noindex')
		expect(fakeDoc.head.querySelector('meta[name="description"]')).toBeNull()
		expect(fakeDoc.head.querySelector('meta[property="og:title"]')).toBeNull()
		expect(
			fakeDoc.head.querySelector('meta[property="article:author"]'),
		).toBeNull()
		expect(fakeDoc.head.querySelector('link[rel="canonical"]')).toBeNull()
		expect(fakeDoc.head.querySelector('link[rel="alternate"]')).toBeNull()
		expect(
			fakeDoc.head.querySelector('script[data-kody-head="json-ld"]'),
		).toBeNull()
		expect(
			fakeDoc.head.querySelector('link[rel="icon"]')?.getAttribute('href'),
		).toBe('/favicon.ico')
	} finally {
		injector.destroy()
	}
})

test('DocumentHeadService: updates head reactively when bound to a QueryClient page query', async () => {
	const fakeDoc = createFakeDocument()
	const client = new QueryClient()
	clients.push(client)
	const injector = createEnvironmentInjector(
		[{ provide: DOCUMENT, useValue: fakeDoc }, DocumentHeadService],
		{ get: () => null } as never,
	)
	try {
		const service = injector.get(DocumentHeadService)
		const key = ['page', 'actor-a', 'package', 'pkg-1'] as const
		client.setQueryData(key, {
			head: { title: 'Initial Package', description: 'v1' },
		})

		const unsubscribe = service.bindPageHeadQuery(client, key)
		expect(fakeDoc.title).toBe('Initial Package')

		client.setQueryData(key, {
			head: { title: 'Renamed Package', description: 'v2' },
		})
		await vi.waitFor(() => expect(fakeDoc.title).toBe('Renamed Package'))
		expect(
			fakeDoc.head
				.querySelector('meta[name="description"]')
				?.getAttribute('content'),
		).toBe('v2')

		unsubscribe()
	} finally {
		injector.destroy()
	}
})
