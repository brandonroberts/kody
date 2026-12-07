import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { QueryClient } from '@tanstack/angular-query'
import { toast } from '#client/toast.ts'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyRecordTableComponent,
	KodyRouteErrorPageComponent,
	KodySelectComponent,
	KodyStackComponent,
	KodyTextareaComponent,
	type RecordTableColumn,
	type RecordTableRow,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import { orgRepositoriesQuery } from './workspace-rpc.ts'

/**
 * Org Repositories list (`/@<orgSlug>/-/repositories`) and repository creation
 * view (`/@<orgSlug>/-/repositories/new`).
 */
@Component({
	selector: 'kody-workspace-repositories-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyRecordTableComponent,
		KodyRouteErrorPageComponent,
		KodySelectComponent,
		KodyStackComponent,
		KodyTextareaComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (reposQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-repositories-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<kody-inline justify="between" gap="md">
						<h1 class="kody-page-title">
							{{ createMode() ? 'New repository' : 'Repositories' }}
						</h1>
						@if (createMode()) {
							<kody-button
								[href]="'/@' + orgSlug() + '/-/repositories'"
								variant="secondary"
								size="sm"
							>
								Back to repositories
							</kody-button>
						} @else {
							<kody-button
								[href]="'/@' + orgSlug() + '/-/repositories/new'"
								variant="primary"
								size="sm"
							>
								<kody-icon name="plus" size="1rem" />
								New repository
							</kody-button>
						}
					</kody-inline>
				</header>

				@if (createMode()) {
					<form class="kody-card" (submit)="submitCreate($event)">
						<kody-stack gap="md">
							@if (createError(); as errMsg) {
								<kody-alert tone="error" role="alert">{{ errMsg }}</kody-alert>
							}
							<kody-field
								label="Repository name"
								description="Lowercase letters, numbers, and hyphens."
							>
								<kody-input
									name="name"
									placeholder="my-agent-tool"
									[required]="true"
									[(value)]="newName"
								/>
							</kody-field>
							<kody-field label="Description">
								<kody-textarea
									name="description"
									placeholder="What does this repository provide?"
									[(value)]="newDescription"
								/>
							</kody-field>
							<kody-field label="Visibility">
								<kody-select name="visibility" [(value)]="newVisibility">
									<option value="private">Private</option>
									<option value="public">Public</option>
								</kody-select>
							</kody-field>
							<kody-inline justify="end" gap="sm">
								<kody-button
									[href]="'/@' + orgSlug() + '/-/repositories'"
									variant="secondary"
								>
									Cancel
								</kody-button>
								<kody-button
									type="submit"
									variant="primary"
									[pending]="creating()"
									pendingLabel="Creating..."
								>
									Create repository
								</kody-button>
							</kody-inline>
						</kody-stack>
					</form>
				} @else {
					<kody-record-table
						ariaLabel="Organization repositories"
						mode="none"
						[columns]="columns"
						[rows]="rows()"
						[busy]="reposQuery.isFetching()"
						[countLabel]="countLabel()"
						emptyLabel="No repositories match your filter."
					>
						<div kodyRecordTableToolbar style="flex: 1 1 14rem; min-width: 0;">
							<kody-input
								type="search"
								size="sm"
								background="canvas"
								ariaLabel="Filter repositories"
								placeholder="Filter repositories..."
								[(value)]="searchQuery"
							/>
						</div>
					</kody-record-table>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceRepositoriesPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)
	protected readonly createMode = computed(
		() => this.route.snapshot.data?.['createMode'] === true,
	)

	protected readonly searchQuery = signal<string>('')
	protected readonly newName = signal<string>('')
	protected readonly newDescription = signal<string>('')
	protected readonly newVisibility = signal<string>('private')
	protected readonly creating = signal<boolean>(false)
	protected readonly createError = signal<string | null>(null)

	protected readonly columns: ReadonlyArray<RecordTableColumn> = [
		{ key: 'name', label: 'Repository', primary: true },
		{ key: 'visibility', label: 'Visibility' },
		{ key: 'description', label: 'Description', sortable: false },
		{ key: 'updatedAt', label: 'Updated', align: 'end' },
	]

	protected readonly reposQuery = injectPageQuery(() =>
		orgRepositoriesQuery(this.actorKey(), {
			slug: this.orgSlug(),
			query: this.searchQuery(),
			includeSignifierCounts: true,
		}),
	)

	protected readonly rows = computed<ReadonlyArray<RecordTableRow>>(() => {
		const slug = encodeURIComponent(this.orgSlug())
		const pkgs = this.reposQuery.data()?.packages ?? []
		return pkgs.map((pkg) => ({
			id: pkg.id,
			href: `/@${slug}/${encodeURIComponent(pkg.kodyId ?? pkg.slug ?? pkg.name)}`,
			cells: {
				name: pkg.name,
				visibility: pkg.visibility ?? 'private',
				description: pkg.description ?? '',
				updatedAt: pkg.updatedAt ?? '—',
			},
		}))
	})

	protected readonly countLabel = computed(() => {
		const total = this.rows().length
		return `${total} ${total === 1 ? 'repository' : 'repositories'}`
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: this.createMode()
					? `New repository · @${this.orgSlug()} | Kody`
					: `Repositories · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected async submitCreate(event: Event): Promise<void> {
		event.preventDefault()
		const name = this.newName().trim()
		if (!name || this.creating()) return
		this.creating.set(true)
		this.createError.set(null)
		try {
			const visibility =
				this.newVisibility() === 'public' ? 'public' : 'private'
			const result = await this.rpc.call<
				{
					ownerSlug: string
					name: string
					description?: string
					visibility: 'private' | 'public'
				},
				{ ok?: boolean; href?: string; slug?: string; error?: string }
			>('repos/createRepository', 'POST', {
				ownerSlug: this.orgSlug(),
				name,
				description: this.newDescription().trim() || undefined,
				visibility,
			})
			if (result?.error) {
				this.createError.set(result.error)
				return
			}
			await this.queryClient.invalidateQueries({
				queryKey: ['page', this.actorKey(), 'loadOrgRepositories'],
			})
			toast.success(`Repository "${name}" created.`)
			const target =
				result?.href ??
				`/@${encodeURIComponent(this.orgSlug())}/${encodeURIComponent(result?.slug ?? name)}`
			await this.router.navigateByUrl(target)
		} catch (error) {
			this.createError.set(
				error instanceof Error ? error.message : 'Could not create repository.',
			)
		} finally {
			this.creating.set(false)
		}
	}
}
