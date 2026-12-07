import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import {
	KodyLoadingIndicatorComponent,
	KodyPageSectionComponent,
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
import {
	orgInviteLinksQuery,
	orgMembersQuery,
	orgPendingInvitesQuery,
} from './workspace-rpc.ts'

/**
 * Org Members page (`/@<orgSlug>/-/members`) with progressive `PageSection`
 * panels for pending invites and invite links when the viewer has write access.
 */
@Component({
	selector: 'kody-workspace-members-page',
	imports: [
		KodyLoadingIndicatorComponent,
		KodyPageSectionComponent,
		KodyRecordTableComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (membersQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-members-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<h1 class="kody-page-title">Members</h1>
					<p class="kody-page-description">
						People with membership roles in @{{ orgSlug() }}.
					</p>
				</header>

				@if (membersQuery.isPending()) {
					<kody-loading-indicator label="Loading members" />
				} @else {
					<kody-record-table
						ariaLabel="Organization members"
						mode="none"
						[columns]="columns"
						[rows]="rows()"
						[showToolbar]="false"
						[countLabel]="countLabel()"
						emptyLabel="No members found."
					/>

					@if (canManageMembers()) {
						<kody-page-section
							label="Pending invites"
							[query]="pendingInvitesSection()"
							[loadWhenVisible]="true"
							minBlockSize="8rem"
							[contentTemplate]="invitesTpl"
						/>
						<kody-page-section
							label="Invite links"
							[query]="inviteLinksSection()"
							[loadWhenVisible]="true"
							minBlockSize="8rem"
							[contentTemplate]="linksTpl"
						/>
					}
				}

				<ng-template #invitesTpl let-invites>
					<section class="kody-card">
						<h2 class="kody-card-title">Pending invites</h2>
						<p class="kody-description">
							{{ asArray(invites).length }} pending invitation(s).
						</p>
					</section>
				</ng-template>

				<ng-template #linksTpl let-links>
					<section class="kody-card">
						<h2 class="kody-card-title">Invite links</h2>
						<p class="kody-description">
							{{ asArray(links).length }} active invite link(s).
						</p>
					</section>
				</ng-template>
			</kody-stack>
		}
	`,
})
export class WorkspaceMembersPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly columns: ReadonlyArray<RecordTableColumn> = [
		{ key: 'name', label: 'Member', primary: true },
		{ key: 'role', label: 'Role' },
		{ key: 'joinedAt', label: 'Joined', align: 'end' },
	]

	protected readonly membersQuery = injectPageQuery(() =>
		orgMembersQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	protected readonly canManageMembers = computed(
		() => this.membersQuery.data()?.canManageMembers === true,
	)

	protected readonly pendingInvitesSection = computed(() =>
		orgPendingInvitesQuery(this.actorKey(), { slug: this.orgSlug() }),
	)
	protected readonly inviteLinksSection = computed(() =>
		orgInviteLinksQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	protected readonly rows = computed<ReadonlyArray<RecordTableRow>>(() =>
		(this.membersQuery.data()?.members ?? []).map((member, index) => ({
			id: member.userId ?? member.id ?? String(index),
			cells: {
				name:
					member.displayName ||
					(member.username ? `@${member.username}` : null) ||
					member.email ||
					'Member',
				role: member.role,
				joinedAt: member.joinedAt ?? '—',
			},
		})),
	)

	protected readonly countLabel = computed(() => {
		const n = this.rows().length
		return `${n} ${n === 1 ? 'member' : 'members'}`
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Members · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected asArray(value: unknown): ReadonlyArray<unknown> {
		return Array.isArray(value) ? value : []
	}
}
