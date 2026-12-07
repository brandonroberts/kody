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
	KodyNotFoundPageComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import {
	injectFilteredPageQuery,
	isRouteNotFoundError,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import type { PublicProfilePackageItem } from '#universal/community-public-types.ts'
import { orgOverviewPath } from '#universal/org-pages.ts'
import { routes } from '#universal/routes.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/**
 * Public user / organization profile page (`/@:username`).
 * Backed by `profiles/loadProfile` with repository search, org-home link,
 * and safe 404 handling for private or missing profiles.
 */
@Component({
	selector: 'kody-profile-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInputDirective,
		KodyLoadingIndicatorComponent,
		KodyNotFoundPageComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-profile-page {
			max-width: var(--layout-max-extended, 72rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
		}
		.kody-profile-layout {
			display: grid;
			grid-template-columns: 18rem minmax(0, 1fr);
			gap: clamp(1.75rem, 4vw, 3rem);
			align-items: start;
		}
		.kody-profile-identity {
			display: grid;
			gap: var(--spacing-md, 1rem);
			padding: var(--spacing-lg, 1.5rem);
		}
		.kody-profile-avatar {
			width: 5.5rem;
			height: 5.5rem;
			border-radius: 999px;
			object-fit: cover;
			border: 1px solid var(--color-border);
			background: var(--color-primary-soft);
			display: inline-flex;
			align-items: center;
			justify-content: center;
			font-family: var(--font-display);
			font-size: 1.8rem;
			font-weight: 700;
			color: var(--color-primary-text);
		}
		.kody-profile-name {
			margin: 0;
			font-family: var(--font-display);
			font-size: 1.55rem;
			line-height: 1.15;
		}
		.kody-profile-handle {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 0.95rem;
		}
		.kody-profile-main {
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
			min-width: 0;
		}
		.kody-profile-search {
			display: flex;
			flex-wrap: wrap;
			gap: var(--spacing-sm, 0.5rem);
		}
		.kody-profile-search input {
			flex: 1 1 16rem;
		}
		.kody-profile-repos {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.kody-profile-repo-card {
			display: grid;
			gap: 0.45rem;
			padding: var(--spacing-md, 1rem) var(--spacing-lg, 1.25rem);
			text-decoration: none;
			color: inherit;
		}
		.kody-profile-repo-title {
			margin: 0;
			font-size: 1.08rem;
			font-weight: 700;
			color: var(--color-primary-text);
		}
		@media (max-width: 820px) {
			.kody-profile-layout {
				grid-template-columns: minmax(0, 1fr);
			}
		}
	`,
	template: `
		@if (isNotFound()) {
			<kody-not-found-page />
		} @else if (profileQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else if (profileQuery.data(); as loaded) {
			@if (loaded.data; as profileData) {
				<section class="kody-profile-page" data-testid="profile-page">
					<div class="kody-profile-layout">
						<aside class="kody-surface-card kody-profile-identity">
							@if (profileData.profile.avatarUrl) {
								<img
									[src]="profileData.profile.avatarUrl"
									[alt]="profileData.profile.displayName"
									width="88"
									height="88"
									class="kody-profile-avatar"
								/>
							} @else {
								<span class="kody-profile-avatar" aria-hidden="true">
									{{
										initial(
											profileData.profile.displayName ||
												profileData.profile.username
										)
									}}
								</span>
							}
							<div>
								<h1 class="kody-profile-name">
									{{
										profileData.profile.displayName ||
											'@' + profileData.profile.username
									}}
								</h1>
								<p class="kody-profile-handle">
									&#64;{{ profileData.profile.username }}
								</p>
							</div>
							@if (profileData.profile.bio) {
								<p class="kody-description">{{ profileData.profile.bio }}</p>
							}
							<div style="display: flex; flex-wrap: wrap; gap: 0.5rem;">
								<kody-badge tone="neutral">
									{{ profileData.profile.publicPackageCount }} public packages
								</kody-badge>
								@if (profileData.profile.listingCount > 0) {
									<kody-badge tone="accent">
										{{ profileData.profile.listingCount }} published
									</kody-badge>
								}
							</div>
							@if (loaded.orgHome; as orgHome) {
								<kody-button
									[href]="orgHomeHref(orgHome.slug)"
									variant="primary"
								>
									Open workspace
								</kody-button>
							}
						</aside>

						<div class="kody-profile-main">
							<h2 class="kody-card-title" style="font-size: 1.4rem;">
								Repositories
							</h2>
							<form
								role="search"
								class="kody-profile-search"
								(submit)="onSearchSubmit($event)"
							>
								<label for="profile-repo-q" class="kody-visually-hidden">
									Search repositories
								</label>
								<input
									id="profile-repo-q"
									kodyInput
									type="search"
									name="q"
									placeholder="Search repositories…"
									[value]="draftQuery()"
									(input)="draftQuery.set($any($event.target).value)"
								/>
								<kody-button type="submit" variant="primary">
									Search
								</kody-button>
							</form>

							@if (filteredPackages(profileData.packages).length > 0) {
								<ul class="kody-profile-repos">
									@for (
										pkg of filteredPackages(profileData.packages);
										track pkg.kodyId
									) {
										<li>
											@if (pkg.canOpenDetail === false) {
												<div class="kody-surface-card kody-profile-repo-card">
													<p class="kody-profile-repo-title">{{ pkg.name }}</p>
													@if (pkg.description) {
														<p class="kody-description">
															{{ pkg.description }}
														</p>
													}
												</div>
											} @else {
												<kody-site-link
													[href]="
														packageHref(
															profileData.profile.username,
															pkg.kodyId
														)
													"
													[kodyPreload]="
														packageHref(
															profileData.profile.username,
															pkg.kodyId
														)
													"
													linkClass="kody-surface-card kody-surface-card--interactive kody-profile-repo-card"
												>
													<div
														style="display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap;"
													>
														<p class="kody-profile-repo-title">
															{{ pkg.name }}
														</p>
														<div
															style="display: flex; gap: 0.35rem; flex-wrap: wrap;"
														>
															@if (pkg.isPrivate) {
																<kody-badge tone="neutral">Private</kody-badge>
															}
															@if (pkg.communityListingId) {
																<kody-badge tone="accent">Published</kody-badge>
															}
															@if (pkg.hasApp) {
																<kody-badge tone="neutral">App</kody-badge>
															}
														</div>
													</div>
													@if (pkg.description) {
														<p class="kody-description">
															{{ pkg.description }}
														</p>
													}
													@if (pkg.tags.length > 0) {
														<div
															style="display: flex; gap: 0.35rem; flex-wrap: wrap;"
														>
															@for (tag of pkg.tags.slice(0, 4); track tag) {
																<kody-badge tone="neutral">{{
																	tag
																}}</kody-badge>
															}
														</div>
													}
												</kody-site-link>
											}
										</li>
									}
								</ul>
							} @else {
								<p class="kody-description">No matching repositories.</p>
							}
						</div>
					</div>
				</section>
			} @else if (loaded.orgHome; as orgHome) {
				<section class="kody-profile-page" data-testid="org-home-page">
					<div class="kody-card" style="max-width: 36rem;">
						<h1 class="kody-profile-name">
							{{ orgHome.displayName || '@' + orgHome.slug }}
						</h1>
						<p class="kody-description">
							This organization profile is private, but you are a member.
						</p>
						<div>
							<kody-button [href]="orgHomeHref(orgHome.slug)" variant="primary">
								Open organization workspace
							</kody-button>
						</div>
					</div>
				</section>
			} @else {
				<kody-not-found-page />
			}
		} @else {
			<div style="padding: 4rem 1.5rem; max-width: 72rem; margin: 0 auto;">
				<kody-loading-indicator label="Loading profile…" />
			</div>
		}
	`,
})
export class ProfilePageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly queries = injectPublicQueries()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})
	private readonly queryParamMap = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly username = computed(
		() => this.paramMap().get('username')?.trim() ?? '',
	)
	protected readonly searchQuery = computed(
		() => this.queryParamMap().get('q')?.trim() ?? '',
	)
	protected readonly draftQuery = signal(this.searchQuery())

	protected readonly profileQuery = injectFilteredPageQuery(
		() =>
			this.queries.loadProfile(safeActorKey(), {
				username: this.username(),
				query: this.searchQuery(),
			}),
		() => ['profile', safeActorKey(), this.username()],
	)

	protected readonly isNotFound = computed(() =>
		isRouteNotFoundError(this.profileQuery.error()),
	)

	constructor() {
		effect(() => {
			this.draftQuery.set(this.searchQuery())
		})

		syncPublicQueryHead({
			headSignal: computed(() => this.profileQuery.data()?.head),
			errorSignal: this.profileQuery.error,
			fallbackKey: 'profile',
			fallbackPathname: () =>
				routes.profile.href({ username: this.username() }),
		})
	}

	protected onSearchSubmit(event: Event): void {
		event.preventDefault()
		const q = this.draftQuery().trim()
		const base = routes.profile.href({ username: this.username() })
		void this.router.navigateByUrl(
			q ? `${base}?q=${encodeURIComponent(q)}` : base,
		)
	}

	protected initial(label: string): string {
		return label.replace(/^@/, '').trim().slice(0, 1).toUpperCase() || 'K'
	}

	protected orgHomeHref(slug: string): string {
		return orgOverviewPath(slug)
	}

	protected packageHref(username: string, kodyId: string): string {
		return routes.communityPackage.href({ username, kodyId })
	}

	protected filteredPackages(
		packages: ReadonlyArray<PublicProfilePackageItem>,
	): ReadonlyArray<PublicProfilePackageItem> {
		const q = this.searchQuery().toLowerCase()
		if (!q) return packages
		return packages.filter(
			(pkg) =>
				pkg.name.toLowerCase().includes(q) ||
				pkg.kodyId.toLowerCase().includes(q) ||
				pkg.description.toLowerCase().includes(q) ||
				pkg.tags.some((t) => t.toLowerCase().includes(q)),
		)
	}
}
