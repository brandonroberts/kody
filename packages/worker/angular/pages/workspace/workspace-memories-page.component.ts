import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	KodyBadgeComponent,
	KodyCheckboxComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodyMarkdownViewComponent,
	KodyRecordTableComponent,
	KodyRouteErrorPageComponent,
	KodyStackComponent,
	type RecordTableColumn,
	type RecordTableRow,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
} from '#angular/core/index.ts'
import { orgMemoriesQuery } from './workspace-rpc.ts'

/**
 * Org Memories explorer (`/@<orgSlug>/-/memories` & `/@<orgSlug>/-/memories/:memoryId`).
 * Renders memory content safely via `kody-markdown-view` (`linkPolicy="untrusted"`).
 */
@Component({
	selector: 'kody-workspace-memories-page',
	imports: [
		KodyBadgeComponent,
		KodyCheckboxComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodyMarkdownViewComponent,
		KodyRecordTableComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (memoriesQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-memories-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<h1 class="kody-page-title">Memories</h1>
					<p class="kody-page-description">
						Durable knowledge stored by your agents in @{{ orgSlug() }}.
					</p>
				</header>

				@if (memoriesQuery.isPending()) {
					<kody-loading-indicator label="Loading memories" />
				} @else {
					<kody-record-table
						ariaLabel="Workspace memories"
						mode="expand"
						[columns]="columns"
						[rows]="rows()"
						[selectedId]="selectedId()"
						[hasRecord]="selectedMemory() !== null"
						[busy]="memoriesQuery.isFetching()"
						[countLabel]="countLabel()"
						emptyLabel="No memories found."
						(navigated)="selectedId.set($event)"
					>
						<div
							kodyRecordTableToolbar
							class="kody-inline kody-inline--sm"
							style="flex: 1 1 16rem; min-width: 0;"
						>
							<div style="flex: 1 1 12rem; min-width: 0;">
								<kody-input
									type="search"
									size="sm"
									background="canvas"
									ariaLabel="Search memories"
									placeholder="Search memories..."
									[(value)]="searchQuery"
								/>
							</div>
							<label class="kody-inline kody-inline--xs">
								<kody-checkbox
									[checked]="includeDeleted()"
									(checkedChange)="includeDeleted.set($event)"
								/>
								<span>Include deleted</span>
							</label>
						</div>
						@if (selectedMemory(); as mem) {
							<div kodyRecordTableRecord>
								<kody-stack gap="sm">
									<kody-inline justify="between" gap="sm">
										<h2 class="kody-card-title">
											{{ mem.title ?? mem.subject ?? mem.id }}
										</h2>
										@if (mem.category) {
											<kody-badge tone="neutral">{{ mem.category }}</kody-badge>
										}
									</kody-inline>
									@if (mem.content; as body) {
										<kody-markdown-view
											[markdown]="body"
											linkPolicy="untrusted"
										/>
									} @else {
										<p class="kody-description">No body text.</p>
									}
								</kody-stack>
							</div>
						}
					</kody-record-table>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceMemoriesPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly searchQuery = signal<string>(
		this.route.snapshot.queryParamMap.get('q') ?? '',
	)
	protected readonly includeDeleted = signal<boolean>(
		this.route.snapshot.queryParamMap.get('includeDeleted') === 'true',
	)
	protected readonly selectedId = signal<string | null>(
		this.route.snapshot.paramMap.get('memoryId') ??
			this.route.snapshot.queryParamMap.get('selected'),
	)

	protected readonly columns: ReadonlyArray<RecordTableColumn> = [
		{ key: 'title', label: 'Memory', primary: true },
		{ key: 'category', label: 'Category' },
		{ key: 'updatedAt', label: 'Updated', align: 'end' },
	]

	protected readonly memoriesQuery = injectPageQuery(() =>
		orgMemoriesQuery(this.actorKey(), {
			orgSlug: this.orgSlug(),
			memoryId: this.selectedId() ?? undefined,
			query: this.searchQuery(),
			includeDeleted: this.includeDeleted(),
		}),
	)

	protected readonly memories = computed(
		() => this.memoriesQuery.data()?.payload?.memories ?? [],
	)

	protected readonly rows = computed<ReadonlyArray<RecordTableRow>>(() => {
		const slug = encodeURIComponent(this.orgSlug())
		return this.memories().map((mem) => ({
			id: mem.id,
			href: `/@${slug}/-/memories/${encodeURIComponent(mem.id)}`,
			cells: {
				title: mem.title ?? mem.subject ?? mem.id,
				category: mem.category ?? 'general',
				updatedAt: mem.updatedAt ?? '—',
			},
		}))
	})

	protected readonly selectedMemory = computed(() => {
		const explicit = this.memoriesQuery.data()?.payload?.selectedMemory
		const id = this.selectedId()
		if (explicit && (!id || explicit.id === id)) return explicit
		if (!id) return null
		return this.memories().find((m) => m.id === id) ?? null
	})

	protected readonly countLabel = computed(() => {
		const n = this.rows().length
		return `${n} ${n === 1 ? 'memory' : 'memories'}`
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Memories · @${this.orgSlug()} | Kody`,
			})
		})
	}
}
