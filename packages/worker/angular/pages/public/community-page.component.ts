import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute, Router } from '@angular/router'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyInputDirective,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodySelectDirective,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import {
	injectFilteredPageQuery,
	injectPageQuery,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import {
	communityListingCategories,
	communityPackageCategoryCopy,
	parseCommunityListingCategory,
	type CommunityListingCategory,
} from '#universal/community-categories.ts'
import type { PublicCommunityListing } from '#universal/community-public-types.ts'
import {
	buildCommunityIndexHref,
	withInstallOrg,
} from '#universal/community-search.ts'
import { routes } from '#universal/routes.ts'
import {
	injectPublicQueries,
	publicArtAttrs,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/**
 * Public Community catalog (`/community`).
 * Supports search, sort (`best` / `newest`), category chips, signed-in fork
 * workspace picker (`community/loadCommunityInstallOrgs`), and SSR-hydrated
 * filtered queries (`injectFilteredPageQuery`).
 */
@Component({
	selector: 'kody-community-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInputDirective,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodySelectDirective,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-community-page {
			max-width: var(--layout-max-extended, 72rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3rem, 7vw, 5.5rem);
			display: grid;
			gap: clamp(1.75rem, 4vw, 2.75rem);
		}
		.kody-community-head {
			display: grid;
			grid-template-columns: minmax(0, 1fr) clamp(140px, 20vw, 220px);
			gap: clamp(1.5rem, 4vw, 3rem);
			align-items: center;
		}
		.kody-community-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2.1rem, 5vw, 3.2rem);
			line-height: 1.06;
			letter-spacing: -0.028em;
		}
		.kody-community-head em {
			font-style: normal;
			color: var(--color-primary-text);
		}
		.kody-community-sub {
			margin: var(--spacing-sm, 0.75rem) 0 var(--spacing-md, 1rem);
			color: var(--color-text-muted);
			font-size: 1.05rem;
			line-height: 1.55;
			max-width: 38rem;
		}
		.kody-community-art {
			width: 100%;
			height: auto;
			border-radius: var(--radius-card, 1rem);
		}
		.kody-community-search {
			display: flex;
			flex-wrap: wrap;
			gap: var(--spacing-sm, 0.5rem);
			max-width: 36rem;
		}
		.kody-community-search input {
			flex: 1 1 16rem;
		}
		.kody-community-filters {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-md, 1rem);
		}
		.kody-community-chips {
			display: flex;
			flex-wrap: wrap;
			gap: 0.45rem;
		}
		.kody-community-chip {
			display: inline-flex;
			align-items: center;
			gap: 0.35rem;
			padding: 0.38rem 0.8rem;
			border-radius: 999px;
			border: 1px solid var(--color-border);
			background: var(--color-surface);
			color: var(--color-text-muted);
			text-decoration: none;
			font-size: 0.88rem;
			font-weight: 550;
		}
		.kody-community-chip[aria-current='page'],
		.kody-community-chip:hover {
			border-color: var(--color-primary);
			color: var(--color-primary-text);
			background: var(--color-primary-softest);
		}
		.kody-community-grid {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.kody-pkg-card {
			display: grid;
			gap: var(--spacing-sm, 0.65rem);
			padding: var(--spacing-md, 1rem);
			text-decoration: none;
			color: inherit;
			align-content: start;
		}
		.kody-pkg-card-head {
			display: flex;
			align-items: center;
			gap: 0.75rem;
		}
		.kody-pkg-icon {
			width: 2.25rem;
			height: 2.25rem;
			border-radius: 0.5rem;
			object-fit: cover;
			border: 1px solid var(--color-border-subtle);
			background: var(--color-background);
			flex-shrink: 0;
		}
		.kody-pkg-name {
			margin: 0;
			font-weight: 700;
			font-size: 1.02rem;
			color: var(--color-text);
		}
		.kody-pkg-owner {
			margin: 0;
			font-size: 0.82rem;
			color: var(--color-text-muted);
		}
		.kody-pkg-desc {
			margin: 0;
			font-size: 0.92rem;
			color: var(--color-text-muted);
			line-height: 1.48;
		}
		.kody-pkg-tags {
			display: flex;
			flex-wrap: wrap;
			gap: 0.35rem;
		}
		.kody-pkg-meta {
			display: flex;
			flex-wrap: wrap;
			gap: 0.75rem;
			font-size: 0.82rem;
			color: var(--color-text-muted);
		}
		.kody-community-close {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-md, 1rem);
			padding: var(--spacing-lg, 1.5rem);
		}
		@media (max-width: 720px) {
			.kody-community-head {
				grid-template-columns: minmax(0, 1fr);
			}
			.kody-community-art {
				max-width: 11rem;
			}
		}
	`,
	template: `
		@if (communityQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else {
			<section class="kody-community-page" data-testid="community-page">
				<header class="kody-community-head">
					<div>
						<h1>
							Take what others<br />
							built. <em>Make it yours.</em>
						</h1>
						<p class="kody-community-sub">
							Browse packages shared by Kody users. Fork with your agent and
							adapt them to your goals.
						</p>
						<form
							role="search"
							class="kody-community-search"
							(submit)="onSearchSubmit($event)"
						>
							<label for="pkg-q" class="kody-visually-hidden">
								Search public packages
							</label>
							<input
								id="pkg-q"
								kodyInput
								type="search"
								name="q"
								placeholder="Search by name, description, or tags"
								[value]="draftQuery()"
								(input)="draftQuery.set($any($event.target).value)"
							/>
							<kody-button type="submit" variant="primary">Search</kody-button>
						</form>

						@if (isSignedIn) {
							<div
								style="display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem; margin-top: 0.75rem;"
							>
								<kody-button
									type="button"
									variant="secondary"
									size="sm"
									(clicked)="toggleInstallOrgPicker()"
								>
									{{
										installOrgOpen()
											? 'Close workspace picker'
											: 'Choose fork workspace'
									}}
								</kody-button>
								@if (installOrgOpen()) {
									@if (installOrgsQuery.data(); as orgData) {
										@if (orgData.owners.length > 0) {
											<select
												kodySelect
												size="sm"
												aria-label="Fork workspace"
												[value]="installOrg() ?? ''"
												(change)="selectInstallOrg($any($event.target).value)"
											>
												@for (owner of orgData.owners; track owner.slug) {
													<option [value]="owner.personal ? '' : owner.slug">
														{{ owner.displayName || '@' + owner.slug }}
													</option>
												}
											</select>
										} @else {
											<span
												class="kody-description"
												style="font-size: 0.88rem;"
											>
												No other fork workspaces available.
											</span>
										}
									} @else {
										<span class="kody-description" style="font-size: 0.88rem;">
											Loading workspaces…
										</span>
									}
								}
							</div>
						}
					</div>
					<img
						[src]="communityArt.src"
						[attr.srcset]="communityArt.srcSet"
						width="480"
						height="480"
						alt="Kody handing a wrapped package across a counter of neatly sorted parcels"
						class="kody-community-art"
					/>
				</header>

				@if (communityQuery.data(); as loaded) {
					<div class="kody-community-filters">
						<nav aria-label="Package categories" class="kody-community-chips">
							<kody-site-link
								[href]="filterHref({ category: null })"
								[kodyPreload]="filterHref({ category: null })"
								linkClass="kody-community-chip"
								[ariaCurrent]="!category() ? 'page' : undefined"
							>
								All
							</kody-site-link>
							@for (
								cat of visibleCategories(loaded.data.categoryCounts);
								track cat
							) {
								<kody-site-link
									[href]="filterHref({ category: cat })"
									[kodyPreload]="filterHref({ category: cat })"
									linkClass="kody-community-chip"
									[ariaCurrent]="category() === cat ? 'page' : undefined"
								>
									{{ categoryLabel(cat) }}
									<span>({{ loaded.data.categoryCounts[cat] }})</span>
								</kody-site-link>
							}
						</nav>

						<div style="display: inline-flex; gap: 0.4rem;">
							<kody-site-link
								[href]="filterHref({ sort: 'best' })"
								[kodyPreload]="filterHref({ sort: 'best' })"
								linkClass="kody-community-chip"
								[ariaCurrent]="sort() === 'best' ? 'page' : undefined"
							>
								Best match
							</kody-site-link>
							<kody-site-link
								[href]="filterHref({ sort: 'newest' })"
								[kodyPreload]="filterHref({ sort: 'newest' })"
								linkClass="kody-community-chip"
								[ariaCurrent]="sort() === 'newest' ? 'page' : undefined"
							>
								Newest
							</kody-site-link>
						</div>
					</div>

					@if (loaded.data.groups && loaded.data.groups.length > 0) {
						@for (group of loaded.data.groups; track group.category) {
							<section style="display: grid; gap: var(--spacing-md, 1rem);">
								<div
									style="display: flex; align-items: baseline; justify-content: space-between; gap: 1rem;"
								>
									<h2 class="kody-card-title">
										{{ categoryLabel(group.category) }}
									</h2>
									@if (group.total > group.listings.length) {
										<kody-site-link
											[href]="filterHref({ category: group.category })"
											[kodyPreload]="filterHref({ category: group.category })"
										>
											See all {{ group.total }} →
										</kody-site-link>
									}
								</div>
								<div class="kody-community-grid">
									@for (item of group.listings; track item.id) {
										<kody-site-link
											[href]="listingHref(item)"
											[kodyPreload]="listingHref(item)"
											linkClass="kody-surface-card kody-surface-card--interactive kody-pkg-card"
										>
											<div class="kody-pkg-card-head">
												<img
													[src]="item.iconUrl"
													alt=""
													width="36"
													height="36"
													loading="lazy"
													class="kody-pkg-icon"
												/>
												<div style="min-width: 0;">
													<p class="kody-pkg-name">{{ item.name }}</p>
													<p class="kody-pkg-owner">
														&#64;{{ item.ownerUsername }}/{{ item.kodyId }}
													</p>
												</div>
											</div>
											<p class="kody-pkg-desc">{{ item.description }}</p>
											<div class="kody-pkg-tags">
												@if (item.featured) {
													<kody-badge tone="accent">Featured</kody-badge>
												}
												@if (item.viewerInstall) {
													<kody-badge tone="accent">Installed</kody-badge>
												}
												@for (tag of item.tags.slice(0, 3); track tag) {
													<kody-badge tone="neutral">{{ tag }}</kody-badge>
												}
											</div>
											<div class="kody-pkg-meta">
												<span>{{ item.forkCount }} forks</span>
												@if (
													item.averageStars !== null && item.ratingCount > 0
												) {
													<span>
														{{ item.averageStars.toFixed(1) }} ★ ({{
															item.ratingCount
														}})
													</span>
												}
											</div>
										</kody-site-link>
									}
								</div>
							</section>
						}
					} @else if (loaded.data.listings.length > 0) {
						<div class="kody-community-grid">
							@for (item of loaded.data.listings; track item.id) {
								<kody-site-link
									[href]="listingHref(item)"
									[kodyPreload]="listingHref(item)"
									linkClass="kody-surface-card kody-surface-card--interactive kody-pkg-card"
								>
									<div class="kody-pkg-card-head">
										<img
											[src]="item.iconUrl"
											alt=""
											width="36"
											height="36"
											loading="lazy"
											class="kody-pkg-icon"
										/>
										<div style="min-width: 0;">
											<p class="kody-pkg-name">{{ item.name }}</p>
											<p class="kody-pkg-owner">
												&#64;{{ item.ownerUsername }}/{{ item.kodyId }}
											</p>
										</div>
									</div>
									<p class="kody-pkg-desc">{{ item.description }}</p>
									<div class="kody-pkg-tags">
										@if (item.featured) {
											<kody-badge tone="accent">Featured</kody-badge>
										}
										@if (item.viewerInstall) {
											<kody-badge tone="accent">Installed</kody-badge>
										}
										@for (tag of item.tags.slice(0, 3); track tag) {
											<kody-badge tone="neutral">{{ tag }}</kody-badge>
										}
									</div>
									<div class="kody-pkg-meta">
										<span>{{ item.forkCount }} forks</span>
										@if (item.averageStars !== null && item.ratingCount > 0) {
											<span>
												{{ item.averageStars.toFixed(1) }} ★ ({{
													item.ratingCount
												}})
											</span>
										}
									</div>
								</kody-site-link>
							}
						</div>
					} @else {
						<p class="kody-description">
							No public packages match your current filters.
						</p>
					}
				} @else {
					<kody-loading-indicator label="Loading public packages…" />
				}

				<div class="kody-surface-card kody-community-close">
					<p class="kody-description" style="max-width: 40rem;">
						Built something useful? Ask your agent to publish it back. Every
						fork keeps its own history, and ratings come only from people who
						actually ran it.
					</p>
					<kody-button [href]="onboardingHref" variant="secondary">
						Connect your agent
					</kody-button>
				</div>
			</section>
		}
	`,
})
export class CommunityPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly queries = injectPublicQueries()

	private readonly queryParamMap = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly searchQuery = computed(
		() => this.queryParamMap().get('q')?.trim() ?? '',
	)
	protected readonly sort = computed<'best' | 'newest'>(() =>
		this.queryParamMap().get('sort') === 'newest' ? 'newest' : 'best',
	)
	protected readonly category = computed<CommunityListingCategory | null>(() =>
		parseCommunityListingCategory(this.queryParamMap().get('category')),
	)
	protected readonly installOrg = computed(
		() => this.queryParamMap().get('org')?.trim() || null,
	)

	protected readonly draftQuery = signal(this.searchQuery())
	protected readonly installOrgOpen = signal(false)
	protected readonly isSignedIn = safeActorKey() !== null
	protected readonly onboardingHref = routes.onboarding.href()
	protected readonly communityArt = publicArtAttrs('kody-community-packages')

	protected readonly communityQuery = injectFilteredPageQuery(
		() =>
			this.queries.loadCommunity(safeActorKey(), {
				query: this.searchQuery(),
				sort: this.sort(),
				category: this.category(),
				limit: 24,
				installOrg: this.installOrg(),
			}),
		() => ['community', safeActorKey()],
	)

	protected readonly installOrgsQuery = injectPageQuery(() => ({
		...this.queries.loadCommunityInstallOrgs(safeActorKey(), {}),
		enabled: this.isSignedIn && this.installOrgOpen(),
	}))

	constructor() {
		effect(() => {
			this.draftQuery.set(this.searchQuery())
		})

		syncPublicQueryHead({
			headSignal: computed(() => this.communityQuery.data()?.head),
			errorSignal: this.communityQuery.error,
			fallbackKey: 'community',
			fallbackPathname: () => '/community',
		})
	}

	protected onSearchSubmit(event: Event): void {
		event.preventDefault()
		const href = this.filterHref({ query: this.draftQuery().trim() })
		void this.router.navigateByUrl(href)
	}

	protected toggleInstallOrgPicker(): void {
		this.installOrgOpen.update((open) => !open)
	}

	protected selectInstallOrg(org: string): void {
		const href = this.filterHref({ installOrg: org || null })
		void this.router.navigateByUrl(href)
	}

	protected filterHref(overrides: {
		query?: string
		sort?: 'best' | 'newest'
		category?: CommunityListingCategory | null
		installOrg?: string | null
	}): string {
		return buildCommunityIndexHref({
			query:
				overrides.query !== undefined ? overrides.query : this.searchQuery(),
			sort: overrides.sort !== undefined ? overrides.sort : this.sort(),
			category:
				overrides.category !== undefined ? overrides.category : this.category(),
			installOrg:
				overrides.installOrg !== undefined
					? overrides.installOrg
					: this.installOrg(),
		})
	}

	protected visibleCategories(
		counts: Record<CommunityListingCategory, number>,
	): ReadonlyArray<CommunityListingCategory> {
		return communityListingCategories.filter((cat) => (counts[cat] ?? 0) > 0)
	}

	protected categoryLabel(cat: CommunityListingCategory): string {
		return communityPackageCategoryCopy[cat]?.label ?? cat
	}

	protected listingHref(item: PublicCommunityListing): string {
		const base = routes.communityPackage.href({
			username: item.ownerUsername,
			kodyId: item.kodyId,
		})
		return withInstallOrg(base, this.installOrg())
	}
}
