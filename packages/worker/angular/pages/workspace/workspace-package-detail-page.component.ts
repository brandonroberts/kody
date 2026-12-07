import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import { QueryClient } from '@tanstack/angular-query'
import { toast } from '#client/toast.ts'
import { plainHighlightedCode } from '#universal/highlighted-code.ts'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyCodeBlockComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyMarkdownViewComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectPageQuery,
	injectRpcCaller,
	MatchedPageScopeStore,
	readDocumentActorKey,
} from '#angular/core/index.ts'
import { packageFilesQuery } from './workspace-rpc.ts'

export type PackageDetailTab =
	| 'overview'
	| 'files'
	| 'settings'
	| 'credentials'
	| 'collaborators'
	| 'triggers'
	| 'merge-requests'
	| 'approve-publish'
	| 'forks'

const PACKAGE_TABS: ReadonlyArray<{
	id: PackageDetailTab
	label: string
	suffix: string
}> = [
	{ id: 'overview', label: 'Overview', suffix: '' },
	{ id: 'files', label: 'Files', suffix: '/files' },
	{ id: 'credentials', label: 'Credentials', suffix: '/credentials' },
	{ id: 'collaborators', label: 'Collaborators', suffix: '/collaborators' },
	{ id: 'triggers', label: 'Triggers', suffix: '/triggers' },
	{ id: 'merge-requests', label: 'Merge requests', suffix: '/merge-requests' },
	{ id: 'settings', label: 'Settings', suffix: '/settings' },
]

/**
 * Package Detail Shell (`/@<orgSlug>/<packageName>` and sub-tabs:
 * `/settings`, `/credentials`, `/collaborators`, `/triggers`, `/files`,
 * `/merge-requests`).
 *
 * Uses safe `kody-markdown-view` (`linkPolicy="untrusted"`) for READMEs and
 * `kody-copy-code-block` for source file previews.
 */
@Component({
	selector: 'kody-workspace-package-detail-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyCodeBlockComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyMarkdownViewComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.file-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--spacing-xs);
		}
		.file-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			padding: var(--spacing-xs) var(--spacing-sm);
			border-radius: var(--radius-sm);
			border: 1px solid var(--color-border-subtle);
		}
	`,
	template: `
		@if (filesQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<div
				class="kody-package-detail-page"
				data-testid="workspace-package-detail-page"
			>
				<kody-stack gap="lg">
					<header class="kody-page-header">
						<span class="kody-page-eyebrow">
							<kody-site-link
								[href]="'/@' + orgSlug() + '/-/packages'"
								linkClass="kody-text-link kody-text-link--muted"
							>
								@{{ orgSlug() }}
							</kody-site-link>
						</span>
						<kody-inline justify="between" gap="md">
							<kody-inline gap="sm">
								<h1 class="kody-page-title">
									{{ pkgData()?.packageName ?? packageName() }}
								</h1>
								<kody-badge
									[tone]="
										pkgData()?.visibility === 'public' ? 'accent' : 'neutral'
									"
								>
									{{ pkgData()?.visibility ?? 'private' }}
								</kody-badge>
								@if (pkgData()?.locked) {
									<kody-badge tone="warning">Publish locked</kody-badge>
								}
							</kody-inline>
							<kody-button
								[href]="'/@' + orgSlug() + '/-/packages'"
								variant="secondary"
								size="sm"
							>
								All packages
							</kody-button>
						</kody-inline>
						@if (pkgData()?.description; as desc) {
							<p class="kody-page-description">{{ desc }}</p>
						}
					</header>

					<nav aria-label="Package sections" class="kody-underline-link-tabs">
						@for (tab of tabs; track tab.id) {
							<kody-site-link
								[href]="baseHref() + tab.suffix"
								linkClass="kody-underline-link-tab"
								[ariaCurrent]="activeTab() === tab.id ? 'page' : undefined"
							>
								{{ tab.label }}
							</kody-site-link>
						}
					</nav>

					@if (filesQuery.isPending()) {
						<kody-loading-indicator label="Loading package" />
					} @else {
						@switch (activeTab()) {
							@case ('overview') {
								<section class="kody-card">
									<h2 class="kody-card-title">README</h2>
									@if (pkgData()?.readmeMarkdown; as readme) {
										<kody-markdown-view
											[markdown]="readme"
											linkPolicy="untrusted"
										/>
									} @else {
										<p class="kody-description">
											No README.md found in this package yet.
										</p>
									}
								</section>
							}
							@case ('files') {
								<section class="kody-card">
									<h2 class="kody-card-title">Package files</h2>
									@if (files().length === 0) {
										<p class="kody-description">No files committed yet.</p>
									} @else {
										<ul class="file-list">
											@for (file of files(); track file.path) {
												<li class="file-row">
													<kody-site-link
														[href]="baseHref() + '/files/' + file.path"
														linkClass="kody-text-link kody-text-link--primary"
													>
														{{ file.path }}
													</kody-site-link>
													<span class="kody-description">{{
														file.kind ?? 'file'
													}}</span>
												</li>
											}
										</ul>
									}
									@if (pkgData()?.selectedFile; as selected) {
										<kody-stack gap="sm">
											<h3 class="kody-section-title">{{ selected.path }}</h3>
											<kody-copy-code-block
												[code]="selected.content ?? ''"
												[lang]="selected.language ?? undefined"
												[highlighted]="highlightedSelected()"
											/>
										</kody-stack>
									}
								</section>
							}
							@case ('settings') {
								<section class="kody-card">
									<h2 class="kody-card-title">Package settings</h2>
									<p class="kody-description">
										Manage visibility and publish locking for
										<strong>{{
											pkgData()?.packageName ?? packageName()
										}}</strong
										>.
									</p>
									@if (pkgData()?.packageId; as pkgId) {
										<kody-inline gap="sm">
											<kody-button
												type="button"
												variant="secondary"
												size="sm"
												[disabled]="saving()"
												(clicked)="toggleVisibility(pkgId)"
											>
												{{
													pkgData()?.visibility === 'public'
														? 'Switch to private'
														: 'Switch to public'
												}}
											</kody-button>
											<kody-button
												type="button"
												variant="secondary"
												size="sm"
												[disabled]="saving()"
												(clicked)="toggleLock(pkgId)"
											>
												{{
													pkgData()?.locked
														? 'Unlock publishing'
														: 'Lock publishing'
												}}
											</kody-button>
										</kody-inline>
									}
								</section>
							}
							@case ('credentials') {
								<section class="kody-card">
									<h2 class="kody-card-title">Package credentials</h2>
									<p class="kody-description">
										Manage scoped secrets and OAuth credentials mapped to this
										package.
									</p>
									<kody-button
										[href]="'/@' + orgSlug() + '/-/credentials'"
										variant="secondary"
										size="sm"
									>
										Open workspace credentials
									</kody-button>
								</section>
							}
							@case ('collaborators') {
								<section class="kody-card">
									<h2 class="kody-card-title">Package collaborators</h2>
									<p class="kody-description">
										Review members and external collaborators with access to
										this package.
									</p>
									<kody-button
										[href]="'/@' + orgSlug() + '/-/members'"
										variant="secondary"
										size="sm"
									>
										Manage organization members
									</kody-button>
								</section>
							}
							@case ('triggers') {
								<section class="kody-card">
									<h2 class="kody-card-title">Package triggers</h2>
									<p class="kody-description">
										Scheduled jobs and incoming webhooks wired to this package.
									</p>
									<kody-inline gap="sm">
										<kody-button
											[href]="'/@' + orgSlug() + '/-/jobs'"
											variant="secondary"
											size="sm"
										>
											Jobs
										</kody-button>
										<kody-button
											[href]="'/@' + orgSlug() + '/-/webhooks'"
											variant="secondary"
											size="sm"
										>
											Webhooks
										</kody-button>
									</kody-inline>
								</section>
							}
							@case ('merge-requests') {
								<section class="kody-card">
									<h2 class="kody-card-title">Merge requests</h2>
									<p class="kody-description">
										Review proposed changes and package version updates before
										publishing.
									</p>
								</section>
							}
							@case ('approve-publish') {
								<section class="kody-card">
									<h2 class="kody-card-title">Approve publish</h2>
									<p class="kody-description">
										Review pending publish approvals and capability changes for
										this package.
									</p>
								</section>
							}
							@case ('forks') {
								<section class="kody-card">
									<h2 class="kody-card-title">Forks</h2>
									<p class="kody-description">
										Inspect workspace and community forks created from this
										package.
									</p>
								</section>
							}
						}
					}
				</kody-stack>
			</div>
		}
	`,
})
export class WorkspacePackageDetailPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly headService = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)
	private readonly scopeStore = inject(MatchedPageScopeStore)

	protected readonly tabs = PACKAGE_TABS
	protected readonly saving = signal<boolean>(false)

	private readonly actorKey = computed(
		() =>
			this.scopeStore.getCommittedScope()?.actorKey ?? readDocumentActorKey(),
	)

	protected readonly orgSlug = computed(
		() => this.route.snapshot.paramMap.get('orgSlug') ?? '',
	)
	protected readonly packageName = computed(
		() => this.route.snapshot.paramMap.get('packageName') ?? '',
	)
	protected readonly filePath = computed(
		() => this.route.snapshot.paramMap.get('filePath') ?? '',
	)
	protected readonly activeTab = computed<PackageDetailTab>(
		() =>
			(this.route.snapshot.paramMap.get('tab') as PackageDetailTab | null) ??
			(this.route.snapshot.data?.['tab'] as PackageDetailTab | undefined) ??
			'overview',
	)
	protected readonly baseHref = computed(
		() =>
			`/@${encodeURIComponent(this.orgSlug())}/${encodeURIComponent(this.packageName())}`,
	)

	protected readonly filesQuery = injectPageQuery(() =>
		packageFilesQuery(this.actorKey(), {
			username: this.orgSlug(),
			kodyId: this.packageName(),
			filePath: this.filePath(),
		}),
	)

	protected readonly pkgData = computed(() => this.filesQuery.data())
	protected readonly files = computed(() => this.pkgData()?.files ?? [])
	protected readonly highlightedSelected = computed(() => {
		const selected = this.pkgData()?.selectedFile
		return plainHighlightedCode(
			selected?.content ?? '',
			selected?.language ?? undefined,
		)
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `${this.packageName()} · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected async toggleVisibility(packageId: string): Promise<void> {
		this.saving.set(true)
		const next = this.pkgData()?.visibility === 'public' ? 'private' : 'public'
		try {
			await this.rpc.call('packages/setPackageVisibility', 'POST', {
				packageId,
				visibility: next,
			})
			await this.queryClient.invalidateQueries({
				queryKey: ['page', this.actorKey(), 'loadPackageFiles'],
			})
			toast.success(`Visibility updated to ${next}.`)
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Could not update visibility.',
			)
		} finally {
			this.saving.set(false)
		}
	}

	protected async toggleLock(packageId: string): Promise<void> {
		this.saving.set(true)
		const locked = Boolean(this.pkgData()?.locked)
		try {
			await this.rpc.call(
				locked ? 'packages/unlockPackage' : 'packages/lockPackage',
				'POST',
				{ packageId },
			)
			await this.queryClient.invalidateQueries({
				queryKey: ['page', this.actorKey(), 'loadPackageFiles'],
			})
			toast.success(locked ? 'Publishing unlocked.' : 'Publishing locked.')
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Could not update lock state.',
			)
		} finally {
			this.saving.set(false)
		}
	}
}
