import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute } from '@angular/router'
import { QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCheckboxComponent,
	KodyCopyTextButtonComponent,
	KodyDialogActionsComponent,
	KodyDialogComponent,
	KodyFieldComponent,
	KodyLoadingIndicatorComponent,
	KodyMarkdownViewComponent,
	KodyNotFoundPageComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
	KodyTextareaDirective,
	KodyTextLinkComponent,
} from '#angular/components/index.ts'
import {
	injectPageQuery,
	isRouteNotFoundError,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import { routes } from '#universal/routes.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/**
 * Public Community listing & Package detail page (`/community/:listingId` and `/@:username/:kodyId`).
 * Renders untrusted README via safe `kody-markdown-view` (`linkPolicy="untrusted"`),
 * install/fork dialog with safety acknowledgement, admin feature toggle, and report form.
 */
@Component({
	selector: 'kody-community-detail-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCheckboxComponent,
		KodyCopyTextButtonComponent,
		KodyDialogActionsComponent,
		KodyDialogComponent,
		KodyFieldComponent,
		KodyLoadingIndicatorComponent,
		KodyMarkdownViewComponent,
		KodyNotFoundPageComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyTextareaDirective,
		KodyTextLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-pkg-detail {
			max-width: var(--layout-max-content, 64rem);
			margin-inline: auto;
			padding: clamp(2rem, 5vw, 3.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
			display: grid;
			gap: var(--spacing-xl, 2rem);
		}
		.kody-pkg-detail-head {
			display: flex;
			flex-wrap: wrap;
			align-items: flex-start;
			justify-content: space-between;
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-pkg-detail-id {
			display: flex;
			align-items: center;
			gap: var(--spacing-md, 1rem);
		}
		.kody-pkg-detail-icon {
			width: 3.5rem;
			height: 3.5rem;
			border-radius: 0.85rem;
			object-fit: cover;
			border: 1px solid var(--color-border-subtle);
			background: var(--color-surface);
		}
		.kody-pkg-detail-title {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(1.75rem, 4vw, 2.5rem);
			line-height: 1.1;
		}
		.kody-pkg-detail-owner {
			margin: 0.25rem 0 0;
			color: var(--color-text-muted);
			font-size: 0.95rem;
		}
		.kody-pkg-detail-actions {
			display: flex;
			flex-wrap: wrap;
			gap: var(--spacing-sm, 0.5rem);
		}
		.kody-pkg-detail-badges {
			display: flex;
			flex-wrap: wrap;
			gap: 0.45rem;
		}
		.kody-pkg-readme {
			padding: var(--spacing-xl, 2rem);
		}
	`,
	template: `
		@if (isNotFound()) {
			<kody-not-found-page />
		} @else if (packageQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else if (packageQuery.data(); as loaded) {
			@if (loaded.kind === 'unauthorized') {
				<section class="kody-pkg-detail" data-testid="package-unauthorized">
					<kody-alert tone="info">
						Sign in to view this private package.
					</kody-alert>
					<div>
						<kody-button href="/login" variant="primary">Sign in</kody-button>
					</div>
				</section>
			} @else if (loaded.kind === 'no_access') {
				<section class="kody-pkg-detail" data-testid="package-no-access">
					<kody-alert tone="error">
						You do not have access to this package. Ask the owner to share it
						with you.
					</kody-alert>
					<div>
						<kody-button [href]="communityHref" variant="secondary">
							Browse public packages
						</kody-button>
					</div>
				</section>
			} @else {
				<article class="kody-pkg-detail" data-testid="community-detail-page">
					<kody-site-link [href]="communityHref" [kodyPreload]="communityHref">
						← Community packages
					</kody-site-link>

					<header class="kody-pkg-detail-head">
						<div class="kody-pkg-detail-id">
							@if (loaded.header.iconUrl) {
								<img
									[src]="loaded.header.iconUrl"
									alt=""
									width="56"
									height="56"
									class="kody-pkg-detail-icon"
								/>
							}
							<div>
								<h1 class="kody-pkg-detail-title">
									{{
										loaded.header.listing?.name ||
											'@' + loaded.header.username + '/' + loaded.header.kodyId
									}}
								</h1>
								<p class="kody-pkg-detail-owner">
									@if (loaded.header.ownerProfilePublic) {
										<kody-site-link
											[href]="profileHref(loaded.header.username)"
											[kodyPreload]="profileHref(loaded.header.username)"
										>
											&#64;{{ loaded.header.username }}
										</kody-site-link>
									} @else {
										<span>&#64;{{ loaded.header.username }}</span>
									}
									<span>/{{ loaded.header.kodyId }}</span>
								</p>
							</div>
						</div>

						<div class="kody-pkg-detail-actions">
							@if (loaded.header.listing; as listing) {
								@if (loaded.data.loggedIn) {
									<kody-button
										type="button"
										variant="primary"
										(clicked)="openInstallDialog()"
									>
										Install / Fork package
									</kody-button>
								} @else {
									<kody-button href="/login" variant="primary">
										Sign in to fork
									</kody-button>
								}
							} @else if (
								loaded.data.loggedIn && !loaded.header.viewerIsOwner
							) {
								<kody-button
									type="button"
									variant="primary"
									[pending]="installPending()"
									pendingLabel="Forking…"
									(clicked)="
										forkPrivatePackage(
											loaded.header.username,
											loaded.header.kodyId
										)
									"
								>
									Fork package
								</kody-button>
							}
							<kody-copy-text-button
								[value]="
									'@' + loaded.header.username + '/' + loaded.header.kodyId
								"
								idleLabel="Copy handle"
								copiedLabel="Copied"
								variant="secondary"
							/>
						</div>
					</header>

					@if (loaded.header.description) {
						<p class="kody-description" style="font-size: 1.05rem;">
							{{ loaded.header.description }}
						</p>
					}

					<div class="kody-pkg-detail-badges">
						@if (loaded.header.isPrivate) {
							<kody-badge tone="neutral">Private</kody-badge>
						} @else {
							<kody-badge tone="accent">Public</kody-badge>
						}
						@if (loaded.header.listing?.featured) {
							<kody-badge tone="accent">Featured</kody-badge>
						}
						@if (loaded.header.listing?.license) {
							<kody-badge tone="neutral">
								{{ loaded.header.listing?.license }}
							</kody-badge>
						}
						@if (loaded.header.listing?.version) {
							<kody-badge tone="neutral">
								v{{ loaded.header.listing?.version }}
							</kody-badge>
						}
						@for (tag of loaded.header.listing?.tags ?? []; track tag) {
							<kody-badge tone="neutral">{{ tag }}</kody-badge>
						}
					</div>

					@if (installFeedback(); as feedback) {
						<kody-alert [tone]="feedback.tone">
							{{ feedback.message }}
						</kody-alert>
					}

					@if (loaded.data.viewerCanManage && loaded.data.redirectsToApp) {
						<kody-alert
							tone="info"
							data-testid="package-redirects-to-app-banner"
						>
							Visitors to this page go straight to the app. You see it because
							you can manage this package.
							<kody-text-link
								tone="prose"
								[href]="settingsHref(loaded.data.username, loaded.data.kodyId)"
							>
								Change in settings
							</kody-text-link>
						</kody-alert>
					}

					<section class="kody-surface-card kody-pkg-readme">
						<h2
							class="kody-card-title"
							style="margin-bottom: var(--spacing-md, 1rem);"
						>
							README
						</h2>
						@if (loaded.data.readmeContent) {
							<kody-markdown-view
								[markdown]="loaded.data.readmeContent"
								[headingOffset]="1"
								linkPolicy="untrusted"
								[fences]="loaded.data.readmeFences ?? []"
								[imageBaseHref]="loaded.data.imageBaseHref ?? ''"
							/>
						} @else {
							<p class="kody-description">
								This package does not have a README yet.
							</p>
						}
					</section>

					@if (loaded.header.listing && loaded.data.viewerIsAdmin) {
						<section class="kody-card">
							<h2 class="kody-card-title">Admin controls</h2>
							<div>
								<kody-button
									type="button"
									variant="secondary"
									[pending]="featurePending()"
									pendingLabel="Updating…"
									(clicked)="
										toggleFeatured(
											loaded.header.listing.id,
											!loaded.header.listing.featured
										)
									"
								>
									{{
										loaded.header.listing.featured
											? 'Remove from featured'
											: 'Feature in onboarding'
									}}
								</kody-button>
							</div>
						</section>
					}

					@if (loaded.header.listing; as listing) {
						<details class="kody-native-disclosure">
							<summary>Report this package</summary>
							<div
								style="display: grid; gap: var(--spacing-sm, 0.75rem); max-width: 34rem;"
							>
								@if (loaded.data.loggedIn) {
									<kody-field label="Why are you reporting this listing?">
										<textarea
											kodyTextarea
											rows="3"
											placeholder="Describe the issue…"
											[value]="reportReason()"
											(input)="reportReason.set($any($event.target).value)"
										></textarea>
									</kody-field>
									@if (reportFeedback(); as feedback) {
										<kody-alert [tone]="feedback.tone">
											{{ feedback.message }}
										</kody-alert>
									}
									<div>
										<kody-button
											type="button"
											variant="secondary"
											[disabled]="!reportReason().trim()"
											[pending]="reportPending()"
											pendingLabel="Submitting…"
											(clicked)="submitReport(listing.id)"
										>
											Submit report
										</kody-button>
									</div>
								} @else {
									<p class="kody-description">
										<kody-text-link href="/login">Sign in</kody-text-link> to
										report a package.
									</p>
								}
							</div>
						</details>

						<kody-dialog
							[open]="installDialogOpen()"
							title="Install and fork package"
							description="Installing creates a fork in your workspace that you own and can inspect or modify."
							(closed)="installDialogOpen.set(false)"
						>
							<div style="display: grid; gap: var(--spacing-md, 1rem);">
								<label
									style="display: inline-flex; align-items: flex-start; gap: 0.5rem;"
								>
									<kody-checkbox
										[checked]="acknowledged()"
										(checkedChange)="acknowledged.set($event === true)"
									/>
									<span>
										I understand this package is community-authored code and
										will only run with credentials I explicitly grant.
									</span>
								</label>
							</div>
							<kody-dialog-actions>
								<kody-button
									type="button"
									variant="secondary"
									(clicked)="installDialogOpen.set(false)"
								>
									Cancel
								</kody-button>
								<kody-button
									type="button"
									variant="primary"
									[disabled]="!acknowledged()"
									[pending]="installPending()"
									pendingLabel="Installing…"
									(clicked)="confirmInstall(listing.id)"
								>
									Fork into workspace
								</kody-button>
							</kody-dialog-actions>
						</kody-dialog>
					}
				</article>
			}
		} @else {
			<div style="padding: 4rem 1.5rem; max-width: 64rem; margin: 0 auto;">
				<kody-loading-indicator label="Loading package…" />
			</div>
		}
	`,
})
export class CommunityDetailPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly queryClient = inject(QueryClient)
	private readonly queries = injectPublicQueries()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})
	private readonly queryParamMap = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly listingId = computed(
		() => this.paramMap().get('listingId')?.trim() || undefined,
	)
	protected readonly username = computed(
		() => this.paramMap().get('username')?.trim() ?? '',
	)
	protected readonly kodyId = computed(
		() => this.paramMap().get('kodyId')?.trim() ?? '',
	)
	protected readonly installOrg = computed(
		() => this.queryParamMap().get('org')?.trim() || null,
	)

	protected readonly packageQuery = injectPageQuery(() =>
		this.queries.loadPackage(safeActorKey(), {
			username: this.username(),
			kodyId: this.kodyId(),
			...(this.listingId() ? { listingId: this.listingId() } : {}),
			...(this.installOrg()
				? { search: `?org=${encodeURIComponent(this.installOrg()!)}` }
				: {}),
		}),
	)

	protected readonly isNotFound = computed(() =>
		isRouteNotFoundError(this.packageQuery.error()),
	)

	protected readonly installDialogOpen = signal(false)
	protected readonly acknowledged = signal(false)
	protected readonly installPending = signal(false)
	protected readonly installFeedback = signal<{
		tone: 'info' | 'error'
		message: string
	} | null>(null)
	protected readonly featurePending = signal(false)
	protected readonly reportReason = signal('')
	protected readonly reportPending = signal(false)
	protected readonly reportFeedback = signal<{
		tone: 'info' | 'error'
		message: string
	} | null>(null)

	protected readonly communityHref = routes.community.href()

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => {
				const data = this.packageQuery.data()
				return data && 'head' in data ? data.head : undefined
			}),
			errorSignal: this.packageQuery.error,
			fallbackKey: 'communityPackage',
			fallbackPathname: () =>
				this.listingId()
					? routes.communityDetail.href({ listingId: this.listingId()! })
					: routes.communityPackage.href({
							username: this.username(),
							kodyId: this.kodyId(),
						}),
		})
	}

	protected profileHref(username: string): string {
		return routes.profile.href({ username })
	}

	protected settingsHref(username: string, kodyId: string): string {
		return routes.communityPackageSettings.href({ username, kodyId })
	}

	protected openInstallDialog(): void {
		this.acknowledged.set(false)
		this.installDialogOpen.set(true)
	}

	protected async confirmInstall(listingId: string): Promise<void> {
		if (!this.acknowledged() || this.installPending()) return
		this.installPending.set(true)
		this.installFeedback.set(null)
		try {
			await this.queries.installCommunityPackage({
				listingId,
				acknowledged: true,
				org: this.installOrg(),
			})
			this.installDialogOpen.set(false)
			this.installFeedback.set({
				tone: 'info',
				message: 'Package forked into your workspace.',
			})
			await this.queryClient.invalidateQueries({
				queryKey: ['page', safeActorKey(), 'loadPackage'],
			})
		} catch (error) {
			this.installFeedback.set({
				tone: 'error',
				message:
					error instanceof Error ? error.message : 'Unable to install package.',
			})
		} finally {
			this.installPending.set(false)
		}
	}

	protected async forkPrivatePackage(
		username: string,
		kodyId: string,
	): Promise<void> {
		if (this.installPending()) return
		this.installPending.set(true)
		this.installFeedback.set(null)
		try {
			await this.queries.forkReadablePackage({
				username,
				kodyId,
				org: this.installOrg(),
			})
			this.installFeedback.set({
				tone: 'info',
				message: 'Package forked into your workspace.',
			})
			await this.queryClient.invalidateQueries({
				queryKey: ['page', safeActorKey(), 'loadPackage'],
			})
		} catch (error) {
			this.installFeedback.set({
				tone: 'error',
				message:
					error instanceof Error ? error.message : 'Unable to fork package.',
			})
		} finally {
			this.installPending.set(false)
		}
	}

	protected async toggleFeatured(
		listingId: string,
		featured: boolean,
	): Promise<void> {
		if (this.featurePending()) return
		this.featurePending.set(true)
		try {
			await this.queries.featureCommunityPackage({ listingId, featured })
			await this.queryClient.invalidateQueries({
				queryKey: ['page', safeActorKey(), 'loadPackage'],
			})
		} finally {
			this.featurePending.set(false)
		}
	}

	protected async submitReport(listingId: string): Promise<void> {
		const reason = this.reportReason().trim()
		if (!reason || this.reportPending()) return
		this.reportPending.set(true)
		this.reportFeedback.set(null)
		try {
			await this.queries.reportCommunityPackage({ listingId, reason })
			this.reportReason.set('')
			this.reportFeedback.set({
				tone: 'info',
				message: 'Report submitted. Thank you.',
			})
		} catch (error) {
			this.reportFeedback.set({
				tone: 'error',
				message:
					error instanceof Error ? error.message : 'Unable to submit report.',
			})
		} finally {
			this.reportPending.set(false)
		}
	}
}
