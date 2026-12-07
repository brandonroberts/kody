import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { QueryClient } from '@tanstack/angular-query'
import { toast } from '#client/toast.ts'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyDialogActionsComponent,
	KodyDialogComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	orgRepositoriesQuery,
	type WorkspaceRepoItem,
} from './workspace-rpc.ts'

/**
 * Org Packages management page (`/@<orgSlug>/-/packages`):
 * lists workspace packages with visibility toggle, publish lock/unlock,
 * destructive delete confirmation dialog (`role="alertdialog"`), and links
 * to package detail tabs.
 */
@Component({
	selector: 'kody-workspace-packages-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyDialogActionsComponent,
		KodyDialogComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (packagesQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-packages-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<kody-inline justify="between" gap="md">
						<h1 class="kody-page-title">Packages</h1>
						<kody-button
							[href]="'/@' + orgSlug() + '/-/repositories/new'"
							variant="primary"
							size="sm"
						>
							<kody-icon name="plus" size="1rem" />
							New package
						</kody-button>
					</kody-inline>
				</header>

				<kody-input
					type="search"
					size="sm"
					ariaLabel="Search packages"
					placeholder="Search packages..."
					[(value)]="queryText"
				/>

				@if (packagesQuery.isPending()) {
					<kody-loading-indicator label="Loading packages" />
				} @else if (packages().length === 0) {
					<section class="kody-card">
						<p class="kody-description">
							No packages found for @{{ orgSlug() }}.
						</p>
					</section>
				} @else {
					<kody-stack gap="sm">
						@for (pkg of packages(); track pkg.id) {
							<article class="kody-card">
								<kody-inline justify="between" gap="sm">
									<kody-inline gap="sm">
										<kody-site-link
											[href]="packageHref(pkg)"
											linkClass="kody-card-title kody-text-link kody-text-link--primary"
										>
											{{ pkg.name }}
										</kody-site-link>
										<kody-badge
											[tone]="
												pkg.visibility === 'public' ? 'accent' : 'neutral'
											"
										>
											{{ pkg.visibility ?? 'private' }}
										</kody-badge>
										@if (pkg.locked) {
											<kody-badge tone="warning">Locked</kody-badge>
										}
									</kody-inline>
									<kody-inline gap="xs">
										<kody-button
											[href]="packageHref(pkg) + '/files'"
											variant="ghost"
											size="xs"
										>
											Files
										</kody-button>
										<kody-button
											[href]="packageHref(pkg) + '/settings'"
											variant="ghost"
											size="xs"
										>
											Settings
										</kody-button>
										<kody-button
											type="button"
											variant="secondary"
											size="xs"
											[disabled]="busyPackageId() === pkg.id"
											(clicked)="toggleVisibility(pkg)"
										>
											{{
												pkg.visibility === 'public'
													? 'Make private'
													: 'Make public'
											}}
										</kody-button>
										<kody-button
											type="button"
											variant="secondary"
											size="xs"
											[disabled]="busyPackageId() === pkg.id"
											(clicked)="toggleLock(pkg)"
										>
											{{ pkg.locked ? 'Unlock' : 'Lock' }}
										</kody-button>
										<kody-button
											type="button"
											variant="danger"
											size="xs"
											[disabled]="busyPackageId() === pkg.id"
											(clicked)="deleteTarget.set(pkg)"
										>
											Delete
										</kody-button>
									</kody-inline>
								</kody-inline>
								@if (pkg.description) {
									<p class="kody-description">{{ pkg.description }}</p>
								}
							</article>
						}
					</kody-stack>
				}

				<kody-dialog
					[open]="deleteTarget() !== null"
					role="alertdialog"
					title="Delete package"
					[description]="
						'Delete ' +
						(deleteTarget()?.name ?? '') +
						'? This action cannot be undone.'
					"
					(closed)="deleteTarget.set(null)"
				>
					<kody-dialog-actions>
						<kody-button
							type="button"
							variant="secondary"
							(clicked)="deleteTarget.set(null)"
						>
							Cancel
						</kody-button>
						<kody-button
							type="button"
							variant="danger"
							[pending]="deleting()"
							pendingLabel="Deleting..."
							(clicked)="confirmDelete()"
						>
							Delete package
						</kody-button>
					</kody-dialog-actions>
				</kody-dialog>
			</kody-stack>
		}
	`,
})
export class WorkspacePackagesPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly queryText = signal<string>('')
	protected readonly busyPackageId = signal<string | null>(null)
	protected readonly deleteTarget = signal<WorkspaceRepoItem | null>(null)
	protected readonly deleting = signal<boolean>(false)

	protected readonly packagesQuery = injectPageQuery(() =>
		orgRepositoriesQuery(this.actorKey(), {
			slug: this.orgSlug(),
			query: this.queryText(),
			includeSignifierCounts: true,
		}),
	)

	protected readonly packages = computed(
		() => this.packagesQuery.data()?.packages ?? [],
	)

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Packages · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected packageHref(pkg: WorkspaceRepoItem): string {
		const owner = encodeURIComponent(pkg.ownerUsername ?? this.orgSlug())
		const id = encodeURIComponent(pkg.kodyId ?? pkg.slug ?? pkg.name)
		return `/@${owner}/${id}`
	}

	protected async toggleVisibility(pkg: WorkspaceRepoItem): Promise<void> {
		this.busyPackageId.set(pkg.id)
		const next = pkg.visibility === 'public' ? 'private' : 'public'
		try {
			await this.rpc.call('packages/setPackageVisibility', 'POST', {
				packageId: pkg.id,
				visibility: next,
			})
			await this.invalidatePackages()
			toast.success(`Set ${pkg.name} to ${next}.`)
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Failed to update visibility.',
			)
		} finally {
			this.busyPackageId.set(null)
		}
	}

	protected async toggleLock(pkg: WorkspaceRepoItem): Promise<void> {
		this.busyPackageId.set(pkg.id)
		try {
			await this.rpc.call(
				pkg.locked ? 'packages/unlockPackage' : 'packages/lockPackage',
				'POST',
				{ packageId: pkg.id },
			)
			await this.invalidatePackages()
			toast.success(
				pkg.locked ? `Unlocked ${pkg.name}.` : `Locked ${pkg.name}.`,
			)
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: 'Failed to toggle publish lock.',
			)
		} finally {
			this.busyPackageId.set(null)
		}
	}

	protected async confirmDelete(): Promise<void> {
		const target = this.deleteTarget()
		if (!target || this.deleting()) return
		this.deleting.set(true)
		try {
			await this.rpc.call('packages/deletePackage', 'POST', {
				packageId: target.id,
			})
			this.deleteTarget.set(null)
			await this.invalidatePackages()
			toast.success(`Deleted ${target.name}.`)
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Failed to delete package.',
			)
		} finally {
			this.deleting.set(false)
		}
	}

	private invalidatePackages(): Promise<void> {
		return this.queryClient.invalidateQueries({
			queryKey: ['page', this.actorKey(), 'loadOrgRepositories'],
		})
	}
}
