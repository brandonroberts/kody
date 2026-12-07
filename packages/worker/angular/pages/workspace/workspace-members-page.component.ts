import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyPageSectionComponent,
	KodyRouteErrorPageComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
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
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyPageSectionComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.org-member-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--spacing-xs, 0.5rem);
		}
		.org-member-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-md, 0.75rem);
			padding: var(--spacing-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
			background: var(--color-surface);
		}
	`,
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

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				@if (membersQuery.isPending()) {
					<kody-loading-indicator label="Loading members" />
				} @else {
					<section class="kody-card" aria-label="Organization members">
						<kody-stack gap="sm">
							<kody-inline justify="between" gap="sm">
								<h2 class="kody-card-title">Members</h2>
								<span class="kody-description">{{ countLabel() }}</span>
							</kody-inline>
							@if (members().length === 0) {
								<p class="kody-description">No members found.</p>
							} @else {
								<ul class="org-member-list">
									@for (
										member of members();
										track member.userId ?? member.id ?? $index
									) {
										<li class="org-member-row" data-testid="org-member">
											<kody-stack gap="xs">
												<strong>
													{{
														member.displayName ||
															(member.username
																? '@' + member.username
																: 'Member')
													}}
												</strong>
												@if (member.username) {
													<span class="kody-description">
														@{{ member.username }}
													</span>
												}
											</kody-stack>
											<kody-inline gap="sm" align="center">
												<kody-badge tone="neutral">
													{{ member.roleLabel ?? member.role }}
												</kody-badge>
												@if (
													canManageMembers() &&
													member.userId &&
													member.role !== 'owner'
												) {
													@if (confirmingUserId() === member.userId) {
														<kody-button
															type="button"
															variant="danger"
															size="xs"
															[pending]="removingUserId() === member.userId"
															(clicked)="removeMember(member.userId)"
														>
															Confirm remove
														</kody-button>
														<kody-button
															type="button"
															variant="ghost"
															size="xs"
															[disabled]="removingUserId() === member.userId"
															(clicked)="confirmingUserId.set(null)"
														>
															Cancel
														</kody-button>
													} @else {
														<kody-button
															type="button"
															variant="ghost"
															size="xs"
															[disabled]="removingUserId() !== null"
															(clicked)="confirmingUserId.set(member.userId)"
														>
															Remove
														</kody-button>
													}
												}
											</kody-inline>
										</li>
									}
								</ul>
							}
						</kody-stack>
					</section>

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
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly confirmingUserId = signal<string | null>(null)
	protected readonly removingUserId = signal<string | null>(null)
	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	protected readonly membersQuery = injectPageQuery(() =>
		orgMembersQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	protected readonly canManageMembers = computed(() => {
		const data = this.membersQuery.data() as
			| { canManage?: boolean; canManageMembers?: boolean }
			| undefined
		return data?.canManage === true || data?.canManageMembers === true
	})

	protected readonly pendingInvitesSection = computed(() =>
		orgPendingInvitesQuery(this.actorKey(), { slug: this.orgSlug() }),
	)
	protected readonly inviteLinksSection = computed(() =>
		orgInviteLinksQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	protected readonly members = computed<
		ReadonlyArray<{
			id?: string
			userId?: string
			username?: string | null
			displayName?: string | null
			email?: string | null
			role: string
			roleLabel?: string
		}>
	>(() => this.membersQuery.data()?.members ?? [])

	protected readonly countLabel = computed(() => {
		const n = this.members().length
		return `${n} ${n === 1 ? 'member' : 'members'}`
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Members · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected async removeMember(userId: string): Promise<void> {
		if (this.removingUserId()) return
		this.removingUserId.set(userId)
		this.notice.set(null)
		try {
			await this.rpc.call('org/removeOrgMember', 'POST', {
				slug: this.orgSlug(),
				userId,
			})
			this.confirmingUserId.set(null)
			await this.queryClient.invalidateQueries({
				queryKey: ['page', this.actorKey(), 'loadOrgMembers'],
			})
			this.notice.set({ tone: 'info', text: 'Member removed.' })
		} catch (error) {
			this.notice.set({
				tone: 'error',
				text:
					error instanceof Error ? error.message : 'Unable to remove member.',
			})
		} finally {
			this.removingUserId.set(null)
		}
	}

	protected asArray(value: unknown): ReadonlyArray<unknown> {
		return Array.isArray(value) ? value : []
	}
}
