import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'
import type {
	BlockNode,
	InlineNode,
	TableCellNode,
	TableNode,
} from '@tanstack/markdown'
import { isBlogImagePath } from '#universal/blog-images.ts'
import {
	plainHighlightedCode,
	type HighlightedCode,
} from '#universal/highlighted-code.ts'
import {
	nextMarkdownHeadingId,
	parseKodyMarkdown,
} from '#universal/markdown.ts'
import {
	decodeMarkdownText,
	firstPartyAlertKind,
	firstPartyAlertLabel,
	markdownInlineText,
	markdownSectionAnchor,
	stripFirstPartyAlertMarker,
} from '#universal/markdown-first-party.ts'
import {
	joinPackageReadmeImageHref,
	resolvePackageReadmeImagePath,
} from '#universal/package-readme-images.ts'
import { KodyCheckboxComponent } from './choice-controls.component.ts'
import { KodyCopyCodeBlockComponent } from './copy-code-block.component.ts'
import { KodyIconComponent } from './icon.component.ts'
import { publicAsset } from './public-assets.ts'
import { KodySiteLinkComponent } from './site-link.component.ts'
import { KodySyntaxHighlightComponent } from './syntax-highlight.component.ts'

type MarkdownNode = BlockNode | InlineNode

export type RenderMarkdownOptions = {
	headingOffset?: number
	linkRel?: string
	linkPolicy?: 'untrusted' | 'first-party'
	copyCodeBlocks?: boolean
	fences?: ReadonlyArray<HighlightedCode>
	headingIds?: boolean
	imageBaseHref?: string
	imageFromDirectory?: string
	blogImages?: boolean
}

type ResolvedRenderOptions = {
	headingOffset: number
	linkRel: string
	linkPolicy: 'untrusted' | 'first-party'
	copyCodeBlocks: boolean
	fences: ReadonlyArray<HighlightedCode>
	headingIds: boolean
	imageBaseHref: string
	imageFromDirectory: string
	blogImages: boolean
	fenceCursor: { index: number }
	headingSlugCounts: Map<string, number>
}

export type SafeMarkdownTableCell = {
	tag: 'th' | 'td'
	align: 'left' | 'center' | 'right' | null
	children: ReadonlyArray<SafeMarkdownRenderNode>
}

export type SafeMarkdownListItem = {
	checked: boolean | undefined
	children: ReadonlyArray<SafeMarkdownRenderNode>
}

export type SafeMarkdownRenderNode =
	| { kind: 'text'; text: string }
	| { kind: 'break' }
	| { kind: 'hr' }
	| { kind: 'inlineCode'; code: string }
	| { kind: 'strong'; children: ReadonlyArray<SafeMarkdownRenderNode> }
	| { kind: 'em'; children: ReadonlyArray<SafeMarkdownRenderNode> }
	| { kind: 'del'; children: ReadonlyArray<SafeMarkdownRenderNode> }
	| { kind: 'span'; children: ReadonlyArray<SafeMarkdownRenderNode> }
	| { kind: 'sectionAnchor'; id: string }
	| { kind: 'paragraph'; children: ReadonlyArray<SafeMarkdownRenderNode> }
	| {
			kind: 'heading'
			level: 2 | 3 | 4 | 5 | 6
			id: string | null
			ariaLabel: string | null
			children: ReadonlyArray<SafeMarkdownRenderNode>
	  }
	| { kind: 'blockquote'; children: ReadonlyArray<SafeMarkdownRenderNode> }
	| {
			kind: 'callout'
			alertKind: string
			label: string
			danger: boolean
			children: ReadonlyArray<SafeMarkdownRenderNode>
	  }
	| {
			kind: 'details'
			summary: string
			children: ReadonlyArray<SafeMarkdownRenderNode>
	  }
	| {
			kind: 'code'
			code: string
			lang: string | null | undefined
			highlighted: HighlightedCode
			copy: boolean
	  }
	| {
			kind: 'list'
			ordered: boolean
			start: number | null
			items: ReadonlyArray<SafeMarkdownListItem>
	  }
	| {
			kind: 'table'
			compactLast: boolean
			header: ReadonlyArray<SafeMarkdownTableCell>
			rows: ReadonlyArray<ReadonlyArray<SafeMarkdownTableCell>>
	  }
	| {
			kind: 'link'
			href: string
			external: boolean
			fragment: boolean
			rel: string
			children: ReadonlyArray<SafeMarkdownRenderNode>
	  }
	| {
			kind: 'image'
			src: string
			alt: string
			lazy: boolean
	  }
	| { kind: 'footnoteRef'; id: string; number: number }
	| {
			kind: 'footnotes'
			items: ReadonlyArray<{
				id: string
				children: ReadonlyArray<SafeMarkdownRenderNode>
			}>
	  }

const allowedLinkProtocols = new Set(['http:', 'https:', 'mailto:'])
const compactLastColumnMaxChars = 40

/**
 * True when the URL's path could reach a hosted package surface (`/@...` or
 * `/packages/...`). Decodes percent-encoding iteratively and fails closed.
 */
export function hasUserScopePath(url: URL): boolean {
	let pathname = url.pathname
	for (let pass = 0; ; pass++) {
		let decoded: string
		try {
			decoded = decodeURIComponent(pathname)
		} catch {
			return true
		}
		if (decoded === pathname) break
		if (pass >= 4) return true
		pathname = decoded
	}
	const normalized = pathname.replace(/^\/+/, '')
	return (
		normalized.startsWith('@') ||
		normalized === 'packages' ||
		normalized.startsWith('packages/')
	)
}

function getSafeMarkdownLinkHref(href: string): string | null {
	let url: URL
	try {
		url = new URL(href)
	} catch {
		return null
	}
	if (!allowedLinkProtocols.has(url.protocol)) return null
	if (hasUserScopePath(url)) return null
	return url.href
}

function resolveMarkdownLink(
	href: string,
	options: ResolvedRenderOptions,
): { href: string; external: boolean; fragment: boolean } | null {
	if (/^#[^\s#]+$/.test(href)) {
		return { href, external: false, fragment: true }
	}
	if (options.linkPolicy === 'first-party' && href.startsWith('/')) {
		let url: URL
		try {
			url = new URL(href, 'https://kody.local')
		} catch {
			return null
		}
		if (hasUserScopePath(url)) return null
		return {
			href: `${url.pathname}${url.search}${url.hash}`,
			external: false,
			fragment: false,
		}
	}
	const safeHref = getSafeMarkdownLinkHref(href)
	if (!safeHref) return null
	return { href: safeHref, external: true, fragment: false }
}

function isHtmlCommentOnly(raw: unknown): boolean {
	if (typeof raw !== 'string') return false
	const stripped = raw.replace(/<!--[\s\S]*?-->/g, '')
	return stripped.trim() === '' && stripped !== raw
}

function resolveMarkdownImageSrc(
	href: string,
	options: ResolvedRenderOptions,
): string | null {
	if (!options.imageBaseHref) return null
	const relativePath = resolvePackageReadmeImagePath(
		href,
		options.imageFromDirectory,
	)
	if (!relativePath) return null
	return joinPackageReadmeImageHref(options.imageBaseHref, relativePath)
}

function tableLastColumnIsCompact(table: TableNode): boolean {
	const lastCells = [
		table.header.at(-1),
		...table.rows.map((row) => row.at(-1)),
	]
	return lastCells.every((cell) => {
		const text = cell ? markdownInlineText(cell.children).trim() : ''
		return text.length > 0 && text.length <= compactLastColumnMaxChars
	})
}

function takeFence(
	options: ResolvedRenderOptions,
	code: string,
	lang: string | null | undefined,
): HighlightedCode {
	const next = options.fences[options.fenceCursor.index]
	options.fenceCursor.index += 1
	if (next && next.code === code) return next
	return plainHighlightedCode(code, lang)
}

function buildLinkNode(
	href: string,
	children: ReadonlyArray<SafeMarkdownRenderNode>,
	options: ResolvedRenderOptions,
): SafeMarkdownRenderNode {
	const resolved = resolveMarkdownLink(href, options)
	if (!resolved) return { kind: 'span', children }
	return {
		kind: 'link',
		href: resolved.href,
		external: resolved.external,
		fragment: resolved.fragment,
		rel: options.linkRel,
		children,
	}
}

function mapTableCell(
	cell: TableCellNode,
	tag: 'th' | 'td',
	align: TableNode['align'][number],
	options: ResolvedRenderOptions,
): SafeMarkdownTableCell {
	return {
		tag,
		align: align ?? null,
		children: mapTokens(cell.children, options),
	}
}

function mapToken(
	token: MarkdownNode,
	options: ResolvedRenderOptions,
): SafeMarkdownRenderNode | null {
	if (
		token.type === 'component' &&
		token.name === 'kody-details' &&
		options.linkPolicy === 'first-party'
	) {
		return {
			kind: 'details',
			summary: String(token.attributes['summary'] ?? ''),
			children: mapTokens(token.children, options),
		}
	}

	switch (token.type) {
		case 'heading': {
			const level = Math.min(
				Math.max(token.depth + options.headingOffset, 2),
				6,
			) as 2 | 3 | 4 | 5 | 6
			const children = mapTokens(token.children, options)
			if (!options.headingIds) {
				return { kind: 'heading', level, id: null, ariaLabel: null, children }
			}
			const headingId = nextMarkdownHeadingId(
				options.headingSlugCounts,
				markdownInlineText(token.children),
			)
			const ariaLabel =
				markdownInlineText(token.children).replace(/\s+/g, ' ').trim() ||
				headingId
			return { kind: 'heading', level, id: headingId, ariaLabel, children }
		}
		case 'paragraph':
			return { kind: 'paragraph', children: mapTokens(token.children, options) }
		case 'blockquote': {
			if (options.linkPolicy === 'first-party') {
				const alertKind = firstPartyAlertKind(token)
				if (alertKind) {
					return {
						kind: 'callout',
						alertKind: alertKind.toLowerCase(),
						label: firstPartyAlertLabel(alertKind),
						danger: alertKind === 'WARNING' || alertKind === 'IMPORTANT',
						children: mapTokens(
							stripFirstPartyAlertMarker(token.children),
							options,
						),
					}
				}
			}
			return {
				kind: 'blockquote',
				children: mapTokens(token.children, options),
			}
		}
		case 'thematicBreak':
			return { kind: 'hr' }
		case 'code': {
			const highlighted = takeFence(options, token.value, token.lang)
			return {
				kind: 'code',
				code: token.value,
				lang: token.lang,
				highlighted,
				copy: options.copyCodeBlocks,
			}
		}
		case 'list': {
			const items: Array<SafeMarkdownListItem> = token.items.map((item) => ({
				checked: item.checked,
				children: item.children
					.map((child) =>
						child.type === 'paragraph' && !token.loose
							? ({
									kind: 'span',
									children: mapTokens(child.children, options),
								} satisfies SafeMarkdownRenderNode)
							: mapToken(child, options),
					)
					.filter((n): n is SafeMarkdownRenderNode => n !== null),
			}))
			const start =
				token.ordered && typeof token.start === 'number' && token.start !== 1
					? token.start
					: null
			return { kind: 'list', ordered: token.ordered, start, items }
		}
		case 'table':
			return {
				kind: 'table',
				compactLast: tableLastColumnIsCompact(token),
				header: token.header.map((cell, index) =>
					mapTableCell(cell, 'th', token.align[index], options),
				),
				rows: token.rows.map((row) =>
					row.map((cell, cellIndex) =>
						mapTableCell(cell, 'td', token.align[cellIndex], options),
					),
				),
			}
		case 'footnoteReference':
			return { kind: 'footnoteRef', id: token.id, number: token.number }
		case 'footnotes':
			return {
				kind: 'footnotes',
				items: token.items.map((item) => ({
					id: item.id,
					children: mapTokens(item.children, options),
				})),
			}
		case 'strong':
			return { kind: 'strong', children: mapTokens(token.children, options) }
		case 'emphasis':
			return { kind: 'em', children: mapTokens(token.children, options) }
		case 'strike':
			return { kind: 'del', children: mapTokens(token.children, options) }
		case 'inlineCode':
			return { kind: 'inlineCode', code: token.value }
		case 'break':
			return { kind: 'break' }
		case 'link':
			return buildLinkNode(
				token.href,
				mapTokens(token.children, options),
				options,
			)
		case 'image': {
			if (options.blogImages && isBlogImagePath(token.src)) {
				return {
					kind: 'image',
					src: publicAsset(token.src),
					alt: token.alt,
					lazy: true,
				}
			}
			const imageSrc = resolveMarkdownImageSrc(token.src, options)
			if (imageSrc) {
				return {
					kind: 'image',
					src: publicAsset(imageSrc),
					alt: token.alt,
					lazy: false,
				}
			}
			return buildLinkNode(
				token.src,
				[{ kind: 'text', text: token.alt || token.src }],
				options,
			)
		}
		case 'html':
		case 'inlineHtml': {
			const anchor =
				token.type === 'html' &&
				options.linkPolicy === 'first-party' &&
				markdownSectionAnchor(token.value)
			if (anchor) return { kind: 'sectionAnchor', id: anchor }
			if (isHtmlCommentOnly(token.value)) return null
			// Raw HTML stays escaped literal text via Angular interpolation — NEVER innerHTML.
			return { kind: 'text', text: token.value }
		}
		case 'text':
			return { kind: 'text', text: decodeMarkdownText(token.value) }
		default:
			return null
	}
}

function mapTokens(
	tokens: ReadonlyArray<MarkdownNode> | undefined,
	options: ResolvedRenderOptions,
): Array<SafeMarkdownRenderNode> {
	if (!tokens) return []
	const out: Array<SafeMarkdownRenderNode> = []
	for (const token of tokens) {
		const mapped = mapToken(token, options)
		if (mapped) out.push(mapped)
	}
	return out
}

export function buildSafeMarkdownTree(
	markdown: string,
	options?: RenderMarkdownOptions,
): ReadonlyArray<SafeMarkdownRenderNode> {
	const resolved: ResolvedRenderOptions = {
		headingOffset: options?.headingOffset ?? 2,
		linkRel: options?.linkRel ?? 'noopener noreferrer nofollow ugc',
		linkPolicy: options?.linkPolicy ?? 'untrusted',
		copyCodeBlocks: options?.copyCodeBlocks ?? false,
		fences: options?.fences ?? [],
		headingIds: options?.headingIds ?? false,
		imageBaseHref: options?.imageBaseHref ?? '',
		imageFromDirectory: options?.imageFromDirectory ?? '',
		blogImages: options?.blogImages ?? false,
		fenceCursor: { index: 0 },
		headingSlugCounts: new Map(),
	}
	const parsed = parseKodyMarkdown(
		markdown,
		resolved.linkPolicy === 'first-party',
	)
	return mapTokens(parsed.children, resolved)
}

/**
 * Recursive renderer for `SafeMarkdownRenderNode[]`.
 * Strictly zero `[innerHTML]` — all text & raw HTML goes through Angular interpolation.
 */
@Component({
	selector: 'kody-markdown-nodes',
	imports: [
		KodyCheckboxComponent,
		KodyCopyCodeBlockComponent,
		KodyIconComponent,
		KodySiteLinkComponent,
		KodySyntaxHighlightComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		@for (node of nodes(); track $index) {
			@switch (node.kind) {
				@case ('text') {
					{{ node.text }}
				}
				@case ('break') {
					<br />
				}
				@case ('hr') {
					<hr />
				}
				@case ('inlineCode') {
					<code>{{ node.code }}</code>
				}
				@case ('strong') {
					<strong><kody-markdown-nodes [nodes]="node.children" /></strong>
				}
				@case ('em') {
					<em><kody-markdown-nodes [nodes]="node.children" /></em>
				}
				@case ('del') {
					<del><kody-markdown-nodes [nodes]="node.children" /></del>
				}
				@case ('span') {
					<span><kody-markdown-nodes [nodes]="node.children" /></span>
				}
				@case ('sectionAnchor') {
					<span [id]="node.id" aria-hidden="true"></span>
				}
				@case ('paragraph') {
					<p><kody-markdown-nodes [nodes]="node.children" /></p>
				}
				@case ('heading') {
					@switch (node.level) {
						@case (2) {
							<h2 [attr.id]="node.id" [attr.aria-label]="node.ariaLabel">
								@if (node.id; as hid) {
									<a
										[href]="'#' + hid"
										data-heading-permalink=""
										aria-hidden="true"
										tabindex="-1"
									>
										<span data-heading-anchor=""
											><kody-icon name="link" size="1rem"
										/></span>
									</a>
									<span data-heading-text=""
										><kody-markdown-nodes [nodes]="node.children"
									/></span>
								} @else {
									<kody-markdown-nodes [nodes]="node.children" />
								}
							</h2>
						}
						@case (3) {
							<h3 [attr.id]="node.id" [attr.aria-label]="node.ariaLabel">
								@if (node.id; as hid) {
									<a
										[href]="'#' + hid"
										data-heading-permalink=""
										aria-hidden="true"
										tabindex="-1"
									>
										<span data-heading-anchor=""
											><kody-icon name="link" size="1rem"
										/></span>
									</a>
									<span data-heading-text=""
										><kody-markdown-nodes [nodes]="node.children"
									/></span>
								} @else {
									<kody-markdown-nodes [nodes]="node.children" />
								}
							</h3>
						}
						@case (4) {
							<h4 [attr.id]="node.id" [attr.aria-label]="node.ariaLabel">
								@if (node.id; as hid) {
									<a
										[href]="'#' + hid"
										data-heading-permalink=""
										aria-hidden="true"
										tabindex="-1"
									>
										<span data-heading-anchor=""
											><kody-icon name="link" size="1rem"
										/></span>
									</a>
									<span data-heading-text=""
										><kody-markdown-nodes [nodes]="node.children"
									/></span>
								} @else {
									<kody-markdown-nodes [nodes]="node.children" />
								}
							</h4>
						}
						@case (5) {
							<h5 [attr.id]="node.id" [attr.aria-label]="node.ariaLabel">
								@if (node.id; as hid) {
									<a
										[href]="'#' + hid"
										data-heading-permalink=""
										aria-hidden="true"
										tabindex="-1"
									>
										<span data-heading-anchor=""
											><kody-icon name="link" size="1rem"
										/></span>
									</a>
									<span data-heading-text=""
										><kody-markdown-nodes [nodes]="node.children"
									/></span>
								} @else {
									<kody-markdown-nodes [nodes]="node.children" />
								}
							</h5>
						}
						@case (6) {
							<h6 [attr.id]="node.id" [attr.aria-label]="node.ariaLabel">
								@if (node.id; as hid) {
									<a
										[href]="'#' + hid"
										data-heading-permalink=""
										aria-hidden="true"
										tabindex="-1"
									>
										<span data-heading-anchor=""
											><kody-icon name="link" size="1rem"
										/></span>
									</a>
									<span data-heading-text=""
										><kody-markdown-nodes [nodes]="node.children"
									/></span>
								} @else {
									<kody-markdown-nodes [nodes]="node.children" />
								}
							</h6>
						}
					}
				}
				@case ('blockquote') {
					<blockquote>
						<kody-markdown-nodes [nodes]="node.children" />
					</blockquote>
				}
				@case ('callout') {
					<aside
						[attr.data-doc-callout]="node.alertKind"
						class="kody-accent-callout kody-doc-callout"
						[class.kody-accent-callout--danger]="node.danger"
					>
						<strong>{{ node.label }}</strong>
						<kody-markdown-nodes [nodes]="node.children" />
					</aside>
				}
				@case ('details') {
					<details
						data-doc-disclosure=""
						class="kody-native-disclosure kody-doc-disclosure"
					>
						<summary>{{ node.summary }}</summary>
						<div><kody-markdown-nodes [nodes]="node.children" /></div>
					</details>
				}
				@case ('code') {
					@if (node.copy) {
						<kody-copy-code-block
							[code]="node.code"
							[lang]="node.lang"
							[highlighted]="node.highlighted"
						/>
					} @else {
						<kody-syntax-highlight [highlighted]="node.highlighted" />
					}
				}
				@case ('list') {
					@if (node.ordered) {
						<ol [attr.start]="node.start">
							@for (item of node.items; track $index) {
								<li>
									@if (item.checked !== undefined) {
										<kody-checkbox [disabled]="true" [checked]="item.checked" />
									}
									<kody-markdown-nodes [nodes]="item.children" />
								</li>
							}
						</ol>
					} @else {
						<ul>
							@for (item of node.items; track $index) {
								<li>
									@if (item.checked !== undefined) {
										<kody-checkbox [disabled]="true" [checked]="item.checked" />
									}
									<kody-markdown-nodes [nodes]="item.children" />
								</li>
							}
						</ul>
					}
				}
				@case ('table') {
					<div
						data-markdown-table=""
						[attr.data-markdown-table-compact-last]="
							node.compactLast ? '' : null
						"
					>
						<table>
							<thead>
								<tr>
									@for (cell of node.header; track $index) {
										<th [style.text-align]="cell.align">
											<kody-markdown-nodes [nodes]="cell.children" />
										</th>
									}
								</tr>
							</thead>
							<tbody>
								@for (row of node.rows; track $index) {
									<tr>
										@for (cell of row; track $index) {
											<td [style.text-align]="cell.align">
												<kody-markdown-nodes [nodes]="cell.children" />
											</td>
										}
									</tr>
								}
							</tbody>
						</table>
					</div>
				}
				@case ('link') {
					@if (node.fragment) {
						<a [href]="node.href"
							><kody-markdown-nodes [nodes]="node.children"
						/></a>
					} @else if (!node.external) {
						<kody-site-link [href]="node.href">
							<kody-markdown-nodes [nodes]="node.children" />
						</kody-site-link>
					} @else {
						<a [href]="node.href" target="_blank" [attr.rel]="node.rel">
							<kody-markdown-nodes [nodes]="node.children" />
						</a>
					}
				}
				@case ('image') {
					<img
						[src]="node.src"
						[alt]="node.alt"
						[attr.loading]="node.lazy ? 'lazy' : null"
						[attr.decoding]="node.lazy ? 'async' : null"
					/>
				}
				@case ('footnoteRef') {
					<sup
						><a [href]="'#markdown-footnote-' + node.id">{{
							node.number
						}}</a></sup
					>
				}
				@case ('footnotes') {
					<section aria-label="Footnotes">
						<ol>
							@for (item of node.items; track item.id) {
								<li [id]="'markdown-footnote-' + item.id">
									<kody-markdown-nodes [nodes]="item.children" />
								</li>
							}
						</ol>
					</section>
				}
			}
		}
	`,
})
export class KodyMarkdownNodesComponent {
	readonly nodes = input.required<ReadonlyArray<SafeMarkdownRenderNode>>()
}

/**
 * Safe markdown renderer for untrusted READMEs and first-party docs/blog posts.
 * Reuses `#universal/markdown.ts` AST parser with recursive Angular `@switch`
 * rendering — ZERO `[innerHTML]`, preserving Kody's full untrusted XSS safety model.
 */
@Component({
	selector: 'kody-markdown-view',
	imports: [KodyMarkdownNodesComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[class.kody-prose]': 'prose()',
		style: 'display: block; min-width: 0;',
	},
	template: `<kody-markdown-nodes [nodes]="tree()" />`,
})
export class KodyMarkdownViewComponent {
	readonly markdown = input.required<string>()
	readonly prose = input<boolean>(true)
	readonly headingOffset = input<number>(2)
	readonly linkRel = input<string>('noopener noreferrer nofollow ugc')
	readonly linkPolicy = input<'untrusted' | 'first-party'>('untrusted')
	readonly copyCodeBlocks = input<boolean>(false)
	readonly fences = input<ReadonlyArray<HighlightedCode>>([])
	readonly headingIds = input<boolean>(false)
	readonly imageBaseHref = input<string>('')
	readonly imageFromDirectory = input<string>('')
	readonly blogImages = input<boolean>(false)

	protected readonly tree = computed(() =>
		buildSafeMarkdownTree(this.markdown(), {
			headingOffset: this.headingOffset(),
			linkRel: this.linkRel(),
			linkPolicy: this.linkPolicy(),
			copyCodeBlocks: this.copyCodeBlocks(),
			fences: this.fences(),
			headingIds: this.headingIds(),
			imageBaseHref: this.imageBaseHref(),
			imageFromDirectory: this.imageFromDirectory(),
			blogImages: this.blogImages(),
		}),
	)
}
