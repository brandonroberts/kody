import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	signal,
} from '@angular/core'
import {
	KodyIconComponent,
	KodyInputDirective,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'
import {
	docHref,
	docsCurrentPageLabel,
	findDocsNavNeighbors,
	resolveDocsNavSection,
	visibleDocsNav,
	type DocsNavSection,
} from '#universal/docs-nav.ts'
import { routes } from '#universal/routes.ts'

export function formatLastVerified(lastVerified: string): string {
	const [year, month] = lastVerified.split('-')
	const monthIndex = Number(month) - 1
	const monthNames = [
		'January',
		'February',
		'March',
		'April',
		'May',
		'June',
		'July',
		'August',
		'September',
		'October',
		'November',
		'December',
	]
	const name = monthNames[monthIndex]
	if (!name || !year) return lastVerified
	return `${name} ${year}`
}

/**
 * Two-column Docs layout shell: sticky sidebar with instant search/filter,
 * responsive `<details>` menu on mobile, projected article column, and
 * optional Previous/Next reading-order pager.
 */
@Component({
	selector: 'kody-docs-shell',
	imports: [
		KodyIconComponent,
		KodyInputDirective,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-docs-layout {
			display: grid;
			grid-template-columns: 16rem minmax(0, 1fr);
			column-gap: clamp(1.5rem, 4vw, 3rem);
			align-items: start;
			max-width: var(--layout-max-extended, 72rem);
			margin-inline: auto;
			padding-inline: var(--page-gutter, 1.5rem);
		}
		.kody-docs-sidebar {
			position: sticky;
			top: 4.5rem;
			max-height: calc(100vh - 5.5rem);
			overflow-y: auto;
			padding-block: clamp(2rem, 5vw, 3rem) var(--spacing-xl, 2rem);
			padding-right: var(--spacing-md, 1rem);
			border-right: 1px solid var(--color-border);
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.kody-docs-search {
			padding-bottom: var(--spacing-xs, 0.25rem);
		}
		.kody-docs-nav {
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
			font-size: 0.92rem;
		}
		.kody-docs-nav-section h2 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-size: 0.74rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-text-muted);
		}
		.kody-docs-nav-section ul {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: 0.15rem;
		}
		.kody-docs-nav-link {
			display: block;
			padding: 0.35rem 0.6rem;
			margin-left: -0.6rem;
			border-radius: 0.45rem;
			color: var(--color-text-muted);
			text-decoration: none;
			line-height: 1.35;
			font-weight: 600;
		}
		.kody-docs-nav-link:hover,
		.kody-docs-nav-link[aria-current='page'] {
			color: var(--color-primary-text);
			background: var(--color-primary-softest);
		}
		.kody-docs-mobile-menu {
			display: none;
			margin-top: var(--spacing-lg, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
		}
		.kody-docs-mobile-menu > summary {
			display: flex;
			align-items: center;
			gap: var(--spacing-sm, 0.5rem);
			min-height: 44px;
			padding: var(--spacing-sm, 0.5rem) var(--spacing-md, 1rem);
			cursor: pointer;
			font-weight: 650;
			list-style: none;
		}
		.kody-docs-mobile-body {
			padding: var(--spacing-md, 1rem);
			border-top: 1px solid var(--color-border);
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.kody-docs-main {
			min-width: 0;
		}
		.kody-docs-pager {
			display: flex;
			flex-wrap: wrap;
			justify-content: space-between;
			gap: var(--spacing-md, 1rem);
			margin-top: clamp(2rem, 5vw, 3rem);
		}
		.kody-docs-pager-link {
			display: grid;
			gap: 0.2rem;
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			text-decoration: none;
			color: var(--color-text);
		}
		.kody-docs-pager-link:hover {
			border-color: var(--color-primary);
		}
		.kody-docs-pager-link--next {
			margin-inline-start: auto;
			text-align: right;
		}
		.kody-docs-pager-label {
			font-size: 0.76rem;
			letter-spacing: 0.06em;
			text-transform: uppercase;
			color: var(--color-text-muted);
		}
		.kody-docs-pager-title {
			font-weight: 650;
			color: var(--color-primary-text);
		}
		@media (max-width: 900px) {
			.kody-docs-layout {
				display: block;
			}
			.kody-docs-sidebar {
				display: none;
			}
			.kody-docs-mobile-menu {
				display: block;
			}
		}
	`,
	template: `
		<div data-docs-shell="" class="kody-docs-layout">
			<aside data-docs-nav="" class="kody-docs-sidebar">
				<div class="kody-docs-search">
					<label for="docs-sidebar-filter" class="kody-visually-hidden">
						Filter docs
					</label>
					<input
						id="docs-sidebar-filter"
						kodyInput
						size="sm"
						type="search"
						placeholder="Filter docs…"
						[value]="filterText()"
						(input)="filterText.set($any($event.target).value)"
					/>
				</div>
				<nav aria-label="Docs" class="kody-docs-nav">
					@for (section of filteredSections(); track section.id) {
						<section class="kody-docs-nav-section">
							<h2>
								@if (section.id === 'providers') {
									<kody-site-link
										[href]="docsConnectHref"
										[kodyPreload]="docsConnectHref"
										[ariaCurrent]="current() === 'connect' ? 'page' : undefined"
									>
										{{ section.label }}
									</kody-site-link>
								} @else {
									{{ section.label }}
								}
							</h2>
							<ul>
								@for (item of section.items; track item.slug) {
									<li>
										<kody-site-link
											[href]="docUrl(item.slug)"
											[kodyPreload]="docUrl(item.slug)"
											linkClass="kody-docs-nav-link"
											[ariaCurrent]="
												item.slug === current() ? 'page' : undefined
											"
										>
											{{ item.label }}
										</kody-site-link>
									</li>
								}
							</ul>
						</section>
					} @empty {
						<p class="kody-description" style="font-size: 0.88rem;">
							No docs match “{{ filterText() }}”.
						</p>
					}
				</nav>
			</aside>

			<details class="kody-docs-mobile-menu">
				<summary>
					<kody-icon name="menu" size="16" />
					<span>Docs</span>
					<span style="color: var(--color-text-muted); font-weight: 500;">
						{{ currentPageLabel() }}
					</span>
				</summary>
				<div class="kody-docs-mobile-body">
					<input
						kodyInput
						size="sm"
						type="search"
						aria-label="Filter docs"
						placeholder="Filter docs…"
						[value]="filterText()"
						(input)="filterText.set($any($event.target).value)"
					/>
					<nav aria-label="Docs mobile" class="kody-docs-nav">
						@for (section of filteredSections(); track section.id) {
							<section class="kody-docs-nav-section">
								<h2>{{ section.label }}</h2>
								<ul>
									@for (item of section.items; track item.slug) {
										<li>
											<kody-site-link
												[href]="docUrl(item.slug)"
												[kodyPreload]="docUrl(item.slug)"
												linkClass="kody-docs-nav-link"
												[ariaCurrent]="
													item.slug === current() ? 'page' : undefined
												"
											>
												{{ item.label }}
											</kody-site-link>
										</li>
									}
								</ul>
							</section>
						}
					</nav>
				</div>
			</details>

			<div class="kody-docs-main">
				<ng-content />

				@if (showPager() && (neighbors().prev || neighbors().next)) {
					<nav aria-label="Docs order" class="kody-docs-pager">
						@if (neighbors().prev; as prev) {
							<kody-site-link
								[href]="docUrl(prev.slug)"
								[kodyPreload]="docUrl(prev.slug)"
								linkClass="kody-docs-pager-link"
							>
								<span class="kody-docs-pager-label">Previous</span>
								<strong class="kody-docs-pager-title">{{ prev.label }}</strong>
							</kody-site-link>
						}
						@if (neighbors().next; as next) {
							<kody-site-link
								[href]="docUrl(next.slug)"
								[kodyPreload]="docUrl(next.slug)"
								linkClass="kody-docs-pager-link kody-docs-pager-link--next"
							>
								<span class="kody-docs-pager-label">Next</span>
								<strong class="kody-docs-pager-title">{{ next.label }}</strong>
							</kody-site-link>
						}
					</nav>
				}
			</div>
		</div>
	`,
})
export class DocsShellComponent {
	readonly current = input.required<string>()
	readonly isAdmin = input<boolean>(false)
	readonly showPager = input<boolean>(true)

	protected readonly filterText = signal('')
	protected readonly docsConnectHref = routes.docsConnect.href()

	protected readonly currentPageLabel = computed(() =>
		docsCurrentPageLabel(this.current()),
	)

	protected readonly currentSection = computed(() =>
		resolveDocsNavSection(this.current()),
	)

	protected readonly filteredSections = computed<ReadonlyArray<DocsNavSection>>(
		() => {
			const nav = visibleDocsNav(this.isAdmin())
			const query = this.filterText().trim().toLowerCase()
			if (!query) return nav
			return nav
				.map((section) => ({
					...section,
					items: section.items.filter(
						(item) =>
							item.label.toLowerCase().includes(query) ||
							item.slug.toLowerCase().includes(query) ||
							section.label.toLowerCase().includes(query),
					),
				}))
				.filter((section) => section.items.length > 0)
		},
	)

	protected readonly neighbors = computed(() =>
		findDocsNavNeighbors(this.current(), { includeAdmin: this.isAdmin() }),
	)

	protected docUrl(slug: string): string {
		return docHref(slug)
	}
}
