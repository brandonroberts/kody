import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute, Router } from '@angular/router'
import {
	buildSafeMarkdownTree,
	KodyLoadingIndicatorComponent,
	KodyMarkdownViewComponent,
	KodyNotFoundPageComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
	publicAsset,
	type SafeMarkdownRenderNode,
} from '#angular/components/index.ts'
import {
	injectPageQuery,
	injectShellQuery,
	isRouteNotFoundError,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import {
	docHref,
	docsIntroSlug,
	findDocsNavSection,
	resolveLegacyDocSlug,
} from '#universal/docs-nav.ts'
import { routes } from '#universal/routes.ts'
import {
	DocsShellComponent,
	formatLastVerified,
} from './docs-shell.component.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

type HeadingAnchor = {
	id: string
	text: string
	level: number
}

function stripLeadingH1(body: string): string {
	return body.replace(/^# [^\n]*\n+/, '')
}

function collectNodeText(nodes: ReadonlyArray<SafeMarkdownRenderNode>): string {
	let text = ''
	for (const node of nodes) {
		if (node.kind === 'text') text += node.text
		else if (node.kind === 'inlineCode') text += node.code
		else if ('children' in node && Array.isArray(node.children)) {
			text += collectNodeText(node.children)
		}
	}
	return text.trim()
}

function extractHeadingAnchors(markdown: string): ReadonlyArray<HeadingAnchor> {
	const tree = buildSafeMarkdownTree(markdown, {
		headingOffset: 0,
		linkPolicy: 'first-party',
		headingIds: true,
	})
	const anchors: Array<HeadingAnchor> = []
	for (const node of tree) {
		if (node.kind === 'heading' && node.id && node.level <= 3) {
			const text = collectNodeText(node.children)
			if (text) {
				anchors.push({ id: node.id, text, level: node.level })
			}
		}
	}
	return anchors
}

/**
 * Handles `/docs` (defaults to `docsIntroSlug`) and `/docs/:slug`.
 * Renders safe first-party AST markdown via `kody-markdown-view` with heading
 * anchor links, code copy buttons, sidebar navigation, and `.md` agent link.
 */
@Component({
	selector: 'kody-doc-detail-page',
	imports: [
		DocsShellComponent,
		KodyLoadingIndicatorComponent,
		KodyMarkdownViewComponent,
		KodyNotFoundPageComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-doc-article {
			max-width: var(--article-measure, 43rem);
			min-width: 0;
			padding: clamp(2rem, 5vw, 3.25rem) 0 clamp(3rem, 7vw, 5rem);
		}
		.kody-doc-head {
			display: grid;
			gap: var(--spacing-sm, 0.5rem);
			margin-bottom: var(--spacing-xl, 2rem);
		}
		.kody-doc-eyebrow {
			margin: 0;
			font-size: 0.8rem;
			font-weight: 650;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-primary-text);
		}
		.kody-doc-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			font-weight: 760;
			letter-spacing: -0.028em;
			line-height: 1.08;
		}
		.kody-doc-meta {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 0.88rem;
		}
		.kody-doc-toc {
			margin: 0 0 var(--spacing-xl, 2rem);
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border-subtle);
			border-radius: var(--radius-md, 0.65rem);
			background: var(--color-surface);
		}
		.kody-doc-toc-title {
			margin: 0 0 var(--spacing-xs, 0.4rem);
			font-size: 0.76rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-text-muted);
		}
		.kody-doc-toc ul {
			margin: 0;
			padding: 0;
			list-style: none;
			display: grid;
			gap: 0.25rem;
		}
		.kody-doc-toc a {
			color: var(--color-primary-text);
			text-decoration: none;
			font-size: 0.9rem;
		}
		.kody-doc-toc a:hover {
			text-decoration: underline;
		}
		.kody-doc-toc-sub {
			padding-left: 1rem;
		}
		.kody-doc-image {
			display: block;
			width: 100%;
			height: auto;
			margin: 0 0 var(--spacing-xl, 2rem);
			border-radius: var(--radius-card, 1rem);
			border: 1px solid var(--color-border);
		}
		.kody-doc-foot {
			margin-top: clamp(2rem, 5vw, 3rem);
			padding-top: var(--spacing-lg, 1.5rem);
			border-top: 1px solid var(--color-border);
			color: var(--color-text-muted);
			font-size: 0.94rem;
		}
	`,
	template: `
		@if (isNotFound()) {
			<kody-not-found-page />
		} @else if (docQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else if (docQuery.data(); as loaded) {
			<kody-docs-shell [current]="loaded.doc.slug" [isAdmin]="isAdmin()">
				<article class="kody-doc-article" data-testid="doc-detail-page">
					<header class="kody-doc-head">
						<p class="kody-doc-eyebrow">
							@if (loaded.doc.category === 'provider') {
								<kody-site-link
									[href]="docsConnectHref"
									[kodyPreload]="docsConnectHref"
								>
									Connect a provider
								</kody-site-link>
							} @else {
								{{ sectionLabel(loaded.doc.slug) }}
							}
						</p>
						<h1 data-docs-heading="" tabindex="-1">{{ loaded.doc.title }}</h1>
						<p class="kody-doc-meta">{{ describeDoc(loaded.doc) }}</p>
					</header>

					@if (loaded.doc.image && loaded.doc.imageAlt) {
						<img
							[src]="asset(loaded.doc.image)"
							[alt]="loaded.doc.imageAlt"
							width="1024"
							height="1024"
							loading="eager"
							decoding="async"
							class="kody-doc-image"
						/>
					}

					@if (headings().length > 1) {
						<nav aria-label="On this page" class="kody-doc-toc">
							<p class="kody-doc-toc-title">On this page</p>
							<ul>
								@for (heading of headings(); track heading.id) {
									<li [class.kody-doc-toc-sub]="heading.level > 2">
										<a [href]="'#' + heading.id">{{ heading.text }}</a>
									</li>
								}
							</ul>
						</nav>
					}

					<kody-markdown-view
						[markdown]="docBody()"
						[headingOffset]="0"
						linkRel="noopener noreferrer"
						linkPolicy="first-party"
						[copyCodeBlocks]="true"
						[headingIds]="true"
						[fences]="loaded.doc.bodyFences ?? []"
					/>

					<footer class="kody-doc-foot">
						<p style="margin: 0;">
							Working with an agent? This page is also plain markdown at
							<kody-site-link
								[href]="docMarkdownHref(loaded.doc.slug)"
								[reloadDocument]="true"
							>
								/docs/{{ loaded.doc.slug }}.md
							</kody-site-link>
							, or load it over MCP with
							<code
								>search(&#123; entity: 'guide:{{ loaded.doc.id }}' &#125;)</code
							>.
						</p>
					</footer>
				</article>
			</kody-docs-shell>
		} @else {
			<kody-docs-shell [current]="resolvedSlug()" [isAdmin]="isAdmin()">
				<div style="padding: 3rem 0;">
					<kody-loading-indicator label="Loading documentation…" />
				</div>
			</kody-docs-shell>
		}
	`,
})
export class DocDetailPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly queries = injectPublicQueries()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly resolvedSlug = computed(
		() => this.paramMap().get('slug')?.trim() || docsIntroSlug,
	)

	private readonly shellQuery = injectShellQuery(() => ({
		actorKey: safeActorKey(),
		search: '',
		orgSlug: null,
	}))

	protected readonly isAdmin = computed(() =>
		Boolean(this.shellQuery.data()?.session?.roles?.includes('admin')),
	)

	protected readonly docQuery = injectPageQuery(() =>
		this.queries.loadDoc(safeActorKey(), {
			slug: this.resolvedSlug(),
			search: '',
		}),
	)

	protected readonly isNotFound = computed(() =>
		isRouteNotFoundError(this.docQuery.error()),
	)

	protected readonly docBody = computed(() => {
		const doc = this.docQuery.data()?.doc
		return doc ? stripLeadingH1(doc.body) : ''
	})

	protected readonly headings = computed(() =>
		extractHeadingAnchors(this.docBody()),
	)

	protected readonly docsConnectHref = routes.docsConnect.href()

	constructor() {
		effect(() => {
			const slug = this.resolvedSlug()
			const alias = resolveLegacyDocSlug(slug)
			if (alias.slug !== slug) {
				void this.router.navigate([docHref(alias.slug)], {
					replaceUrl: true,
					fragment: alias.fragment || undefined,
				})
			}
		})

		syncPublicQueryHead({
			headSignal: computed(() => this.docQuery.data()?.head),
			errorSignal: this.docQuery.error,
			fallbackKey: 'docDetail',
			fallbackPathname: () => docHref(this.resolvedSlug()),
		})
	}

	protected asset(path: string): string {
		return publicAsset(path)
	}

	protected sectionLabel(slug: string): string {
		return findDocsNavSection(slug)?.label ?? 'Docs'
	}

	protected describeDoc(doc: {
		lastVerified?: string | null
		provider?: string | null
		audience?: string | null
	}): string {
		if (doc.lastVerified) {
			return `Verified against the ${doc.provider ?? 'provider'} console, ${formatLastVerified(doc.lastVerified)}`
		}
		if (doc.audience === 'agents') {
			return 'Agent playbook: written for the agent connected to your account; you can read along'
		}
		return 'Official Kody doc'
	}

	protected docMarkdownHref(slug: string): string {
		return routes.docDetailMarkdown.href({ slug })
	}
}
