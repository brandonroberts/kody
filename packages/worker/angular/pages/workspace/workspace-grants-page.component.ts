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
import { orgGrantsQuery } from './workspace-rpc.ts'

/** Org-wide RBAC Grants view (`/@<orgSlug>/-/grants`). */
@Component({
	selector: 'kody-workspace-grants-page',
	imports: [
		KodyLoadingIndicatorComponent,
		KodyRecordTableComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (grantsQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-grants-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<h1 class="kody-page-title">Grants</h1>
					<p class="kody-page-description">
						Organization-wide permission grants assigned to members and teams.
					</p>
				</header>

				@if (grantsQuery.isPending()) {
					<kody-loading-indicator label="Loading grants" />
				} @else {
					<kody-record-table
						ariaLabel="Organization permission grants"
						mode="none"
						[columns]="columns"
						[rows]="rows()"
						[showToolbar]="false"
						[countLabel]="countLabel()"
						emptyLabel="No explicit org-wide grants configured."
					/>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceGrantsPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly columns: ReadonlyArray<RecordTableColumn> = [
		{ key: 'subject', label: 'Subject', primary: true },
		{ key: 'permissions', label: 'Permissions' },
		{ key: 'scope', label: 'Scope' },
		{ key: 'createdAt', label: 'Granted', align: 'end' },
	]

	protected readonly grantsQuery = injectPageQuery(() =>
		orgGrantsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	protected readonly rows = computed<ReadonlyArray<RecordTableRow>>(() =>
		(this.grantsQuery.data()?.grants ?? []).map((grant) => ({
			id: grant.id,
			cells: {
				subject: grant.subjectName ?? grant.subjectType ?? grant.id,
				permissions: grant.permissions?.join(', ') ?? grant.permission ?? '—',
				scope: grant.scope ?? 'org',
				createdAt: grant.createdAt ?? '—',
			},
		})),
	)

	protected readonly countLabel = computed(() => {
		const n = this.rows().length
		return `${n} ${n === 1 ? 'grant' : 'grants'}`
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Grants · @${this.orgSlug()} | Kody`,
			})
		})
	}
}
