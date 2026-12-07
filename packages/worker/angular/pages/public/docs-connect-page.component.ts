import {
	ChangeDetectionStrategy,
	Component,
	computed,
	signal,
} from '@angular/core'
import {
	KodyInputDirective,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import {
	injectPageQuery,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import { docHref } from '#universal/docs-nav.ts'
import {
	DocsShellComponent,
	formatLastVerified,
} from './docs-shell.component.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/**
 * Provider connection guides index (`/docs/connect`).
 * Backed by `docs/loadDocsConnect` RPC with instant client search/filter.
 */
@Component({
	selector: 'kody-docs-connect-page',
	imports: [
		DocsShellComponent,
		KodyInputDirective,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-connect-page {
			display: grid;
			gap: clamp(1.5rem, 4vw, 2.5rem);
			max-width: var(--article-measure, 43rem);
			padding: clamp(2rem, 5vw, 3.25rem) 0 clamp(3rem, 7vw, 5rem);
		}
		.kody-connect-head {
			display: grid;
			gap: var(--spacing-sm, 0.5rem);
		}
		.kody-connect-eyebrow {
			margin: 0;
			font-size: 0.8rem;
			font-weight: 650;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-primary-text);
		}
		.kody-connect-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2.1rem, 5vw, 3rem);
			line-height: 1.08;
		}
		.kody-connect-head p {
			margin: 0;
			color: var(--color-text-muted);
			line-height: 1.55;
		}
		.kody-connect-group-title {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-size: 1rem;
			font-weight: 720;
			letter-spacing: 0.04em;
			text-transform: uppercase;
			color: var(--color-text-muted);
		}
		.kody-connect-list {
			list-style: none;
			margin: 0;
			padding: 0;
		}
		.kody-connect-list li + li {
			border-top: 1px solid var(--color-border);
		}
		.kody-connect-link {
			display: grid;
			gap: 0.25rem;
			padding: var(--spacing-md, 1rem) 0;
			text-decoration: none;
			color: inherit;
		}
		.kody-connect-link strong {
			font-size: 1.08rem;
			font-weight: 700;
			color: var(--color-primary-text);
		}
		.kody-connect-meta {
			font-size: 0.82rem;
			color: var(--color-text-muted);
		}
		.kody-connect-summary {
			color: var(--color-text-muted);
			font-size: 0.95rem;
			line-height: 1.5;
		}
	`,
	template: `
		<kody-docs-shell
			current="connect"
			[isAdmin]="isAdmin()"
			[showPager]="false"
		>
			@if (connectQuery.error(); as err) {
				<kody-route-error-page [error]="err" />
			} @else {
				<section class="kody-connect-page" data-testid="docs-connect-page">
					<header class="kody-connect-head">
						<p class="kody-connect-eyebrow">Docs</p>
						<h1 data-docs-heading="" tabindex="-1">Connect a provider</h1>
						<p>
							How to connect Discord, GitHub, Google, Notion, Origin,
							Salesforce, Slack, or Spotify to Kody. Each walkthrough is
							verified against the real console. Append <code>.md</code> to hand
							it to your agent.
						</p>
						<p>
							Provider not listed? Follow
							<kody-site-link
								[href]="docUrl('integration-bootstrap')"
								[kodyPreload]="docUrl('integration-bootstrap')"
							>
								Integration bootstrap
							</kody-site-link>
							and
							<kody-site-link
								[href]="docUrl('oauth')"
								[kodyPreload]="docUrl('oauth')"
							>
								OAuth (bring your own app)
							</kody-site-link>
							, or store a key with
							<kody-site-link
								[href]="docUrl('secret-backed-integration')"
								[kodyPreload]="docUrl('secret-backed-integration')"
							>
								Secret-backed integrations
							</kody-site-link>
							.
						</p>
					</header>

					<div>
						<label for="connect-provider-filter" class="kody-visually-hidden">
							Filter provider guides
						</label>
						<input
							id="connect-provider-filter"
							kodyInput
							type="search"
							placeholder="Filter provider guides…"
							[value]="query()"
							(input)="query.set($any($event.target).value)"
						/>
					</div>

					@if (connectQuery.data(); as loaded) {
						<section>
							<h2 class="kody-connect-group-title">Providers</h2>
							<ul class="kody-connect-list">
								@for (guide of filteredGuides(); track guide.slug) {
									<li>
										<kody-site-link
											[href]="docUrl(guide.slug)"
											[kodyPreload]="docUrl(guide.slug)"
											linkClass="kody-connect-link"
										>
											<strong>{{ guide.title }}</strong>
											@if (guide.lastVerified) {
												<span class="kody-connect-meta">
													Verified {{ formatVerified(guide.lastVerified) }}
												</span>
											}
											<span class="kody-connect-summary">
												{{ guide.summary }}
											</span>
										</kody-site-link>
									</li>
								} @empty {
									<li class="kody-description" style="padding: 1rem 0;">
										No provider guides match “{{ query() }}”.
									</li>
								}
							</ul>
						</section>

						<section>
							<h2 class="kody-connect-group-title">Related</h2>
							<ul class="kody-connect-list">
								<li>
									<kody-site-link
										[href]="docUrl('local-mcp-tunnels')"
										[kodyPreload]="docUrl('local-mcp-tunnels')"
										linkClass="kody-connect-link"
									>
										<strong>Connect a home MCP server</strong>
										<span class="kody-connect-summary">
											Run a local MCP process (vault, CLI, or home devices) and
											connect it to Kody.
										</span>
									</kody-site-link>
								</li>
								<li>
									<kody-site-link
										[href]="docUrl('locked-mcp-server')"
										[kodyPreload]="docUrl('locked-mcp-server')"
										linkClass="kody-connect-link"
									>
										<strong>Lock an MCP server to a package</strong>
										<span class="kody-connect-summary">
											Keep a connected server's tools off execute and other
											packages.
										</span>
									</kody-site-link>
								</li>
							</ul>
						</section>
					} @else {
						<kody-loading-indicator label="Loading provider guides…" />
					}
				</section>
			}
		</kody-docs-shell>
	`,
})
export class DocsConnectPageComponent {
	private readonly queries = injectPublicQueries()

	protected readonly connectQuery = injectPageQuery(() =>
		this.queries.loadDocsConnect(safeActorKey(), undefined),
	)

	protected readonly query = signal('')

	protected readonly isAdmin = computed(
		() => this.connectQuery.data()?.isAdmin === true,
	)

	protected readonly filteredGuides = computed(() => {
		const guides = this.connectQuery.data()?.data.guides ?? []
		const q = this.query().trim().toLowerCase()
		if (!q) return guides
		return guides.filter(
			(g) =>
				g.title.toLowerCase().includes(q) ||
				g.summary.toLowerCase().includes(q) ||
				g.slug.toLowerCase().includes(q),
		)
	})

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.connectQuery.data()?.head),
			errorSignal: this.connectQuery.error,
			fallbackKey: 'docsConnect',
			fallbackPathname: () => '/docs/connect',
		})
	}

	protected docUrl(slug: string): string {
		return docHref(slug)
	}

	protected formatVerified(lastVerified: string): string {
		return formatLastVerified(lastVerified)
	}
}
