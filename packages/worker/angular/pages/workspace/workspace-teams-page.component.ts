import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import {
	KodyLoadingIndicatorComponent,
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
import { orgTeamsQuery } from './workspace-rpc.ts'

/** Org Teams management view (`/@<orgSlug>/-/teams`). */
@Component({
	selector: 'kody-workspace-teams-page',
	imports: [
		KodyLoadingIndicatorComponent,
		KodyRecordTableComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (teamsQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-teams-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<h1 class="kody-page-title">Teams</h1>
					<p class="kody-page-description">
						Group members into teams for scoped grants and package access.
					</p>
				</header>

				@if (teamsQuery.isPending()) {
					<kody-loading-indicator label="Loading teams" />
				} @else {
					<kody-record-table
						ariaLabel="Organization teams"
						mode="none"
						[columns]="columns"
						[rows]="rows()"
						[showToolbar]="false"
						[countLabel]="countLabel()"
						emptyLabel="No teams created yet."
					/>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceTeamsPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly columns: ReadonlyArray<RecordTableColumn> = [
		{ key: 'name', label: 'Team', primary: true },
		{ key: 'description', label: 'Description', sortable: false },
		{ key: 'memberCount', label: 'Members', align: 'end', sortType: 'number' },
	]

	protected readonly teamsQuery = injectPageQuery(() =>
		orgTeamsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	protected readonly rows = computed<ReadonlyArray<RecordTableRow>>(() =>
		(this.teamsQuery.data()?.teams ?? []).map((team) => ({
			id: team.id,
			cells: {
				name: team.name,
				description: team.description ?? '',
				memberCount: team.memberCount ?? 0,
			},
			values: {
				memberCount: team.memberCount ?? 0,
			},
		})),
	)

	protected readonly countLabel = computed(() => {
		const n = this.rows().length
		return `${n} ${n === 1 ? 'team' : 'teams'}`
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Teams · @${this.orgSlug()} | Kody`,
			})
		})
	}
}
