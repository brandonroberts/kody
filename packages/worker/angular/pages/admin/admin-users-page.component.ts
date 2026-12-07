import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import { injectMutation, QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
	KodyDialogActionsComponent,
	KodyDialogComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodySelectComponent,
	KodySelectDirective,
	KodySiteLinkComponent,
	KodyStackComponent,
	KodyTableComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectFilteredPageQuery,
	injectMatchedPageScope,
	injectRpcCaller,
} from '#angular/core/index.ts'
import type {
	AdminCreatedUserSetup,
	AdminUserListItem,
	AdminUsersLoaderData,
	AdminUsersMutationData,
} from '#universal/loader-data.ts'
import type { RoleName } from '#universal/permissions.ts'
import {
	assignAdminUserRoleRpc,
	buildAdminUsersSearchParams,
	createAdminUserRpc,
	createBoundAdminPageQuery,
	loadAdminUsersRpc,
	mintAdminUserVerificationUrlRpc,
	normalizeAdminUsersFilter,
	reconcileAdminUserInCache,
	reconcileAdminUserRoleInCache,
	removeAdminUserRoleRpc,
	requestAdminAccountDeletionRpc,
	resolveAdminAccessError,
	resumeAdminUserEmailRpc,
	suspendAdminUserRpc,
	unsuspendAdminUserRpc,
	verifyAdminUserEmailDestinationRpc,
	verifyAdminUserEmailRpc,
	type AdminPageEnvelope,
	type AdminUsersStatusFilter,
	type AdminUsersVerificationFilter,
	type LoadAdminUsersInput,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminDate,
	formatAdminOrgRole,
	formatAdminPlanLabel,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-users-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
		KodyDialogActionsComponent,
		KodyDialogComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySelectComponent,
		KodySelectDirective,
		KodySiteLinkComponent,
		KodyStackComponent,
		KodyTableComponent,
		KodyToolbarComponent,
		AdminPageHeaderComponent,
		AdminQueryErrorComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.admin-users-layout {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			gap: var(--spacing-lg, 1.5rem);
		}
		.admin-users-layout--split {
			grid-template-columns: minmax(0, 1.25fr) minmax(20rem, 0.95fr);
			align-items: start;
		}
		.admin-panel {
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.admin-row-selected {
			background: var(--color-primary-softest);
		}
		.admin-meta-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
			gap: var(--spacing-sm, 0.75rem);
			margin: 0;
		}
		.admin-meta-item {
			display: grid;
			gap: 0.15rem;
		}
		.admin-meta-label {
			font-size: 0.75rem;
			color: var(--color-text-muted);
		}
		.admin-meta-value {
			margin: 0;
			font-size: 0.9rem;
			word-break: break-word;
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
		.admin-code {
			font-family: var(--font-mono, monospace);
			font-size: 0.8rem;
			word-break: break-all;
		}
		@media (max-width: 1024px) {
			.admin-users-layout--split {
				grid-template-columns: minmax(0, 1fr);
			}
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-users-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Admin users"
					description="Search accounts, inspect roles and organization memberships, verify email delivery, or trigger account deletion approvals."
				>
					<kody-button
						kodyAdminHeaderActions
						variant="primary"
						size="sm"
						(clicked)="openCreateDialog()"
					>
						Create user
					</kody-button>
				</kody-admin-page-header>

				<kody-toolbar [count]="countLabel()">
					<div kodyToolbarSearch>
						<kody-input
							type="search"
							size="sm"
							placeholder="Search username, email, or stable user ID…"
							ariaLabel="Search users"
							[value]="filterInput().query"
							(valueChange)="updateFilter({ query: $event })"
						/>
					</div>
					<div kodyToolbarControls>
						<kody-inline gap="sm">
							<kody-select
								size="sm"
								ariaLabel="Filter by role"
								[value]="filterInput().role"
								(valueChange)="updateFilter({ role: $event })"
							>
								<option value="all">All roles</option>
								@for (role of availableRoles(); track role) {
									<option [value]="role">{{ role }}</option>
								}
							</kody-select>

							<kody-select
								size="sm"
								ariaLabel="Filter by verification"
								[value]="filterInput().verification"
								(valueChange)="updateVerification($event)"
							>
								<option value="all">All verification</option>
								<option value="verified">Verified</option>
								<option value="unverified">Unverified</option>
							</kody-select>

							<kody-select
								size="sm"
								ariaLabel="Filter by status"
								[value]="filterInput().status"
								(valueChange)="updateStatus($event)"
							>
								<option value="all">All statuses</option>
								<option value="active">Active</option>
								<option value="suspended">Suspended</option>
								<option value="deleting">Deleting</option>
							</kody-select>

							<kody-select
								size="sm"
								ariaLabel="Page size"
								[value]="String(filterInput().pageSize)"
								(valueChange)="updatePageSize($event)"
							>
								<option value="25">25 / page</option>
								<option value="50">50 / page</option>
								<option value="100">100 / page</option>
							</kody-select>
						</kody-inline>
					</div>
				</kody-toolbar>

				@if (actionNotice(); as notice) {
					<kody-alert [tone]="notice.tone" role="status">
						{{ notice.message }}
					</kody-alert>
				}

				@if (usersQuery.isPending() && !payload()) {
					<kody-loading-indicator label="Loading users" />
				} @else if (usersQuery.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="usersQuery.error()"
						fallbackMessage="Unable to load admin users."
						(retry)="usersQuery.refetch()"
					/>
				} @else if (payload(); as data) {
					<div
						class="admin-users-layout"
						[class.admin-users-layout--split]="!!selectedUser()"
					>
						<div class="admin-panel">
							@if (data.users.length === 0) {
								<p class="admin-muted">No accounts match the active filters.</p>
							} @else {
								<kody-table>
									<thead>
										<tr>
											<th scope="col">User</th>
											<th scope="col">Plan</th>
											<th scope="col">Roles</th>
											<th scope="col">Status</th>
											<th scope="col">Created</th>
										</tr>
									</thead>
									<tbody>
										@for (user of data.users; track user.stableUserId) {
											<tr
												[class.admin-row-selected]="
													selectedUser()?.stableUserId === user.stableUserId
												"
											>
												<td>
													<kody-stack gap="xs">
														<kody-site-link
															[href]="userDetailHref(user.stableUserId)"
														>
															<strong>@{{ user.username }}</strong>
														</kody-site-link>
														<span class="admin-muted">{{ user.email }}</span>
													</kody-stack>
												</td>
												<td>
													<kody-badge
														[tone]="
															user.effectivePlan === 'free'
																? 'neutral'
																: 'accent'
														"
													>
														{{ formatPlan(user.effectivePlan) }}
													</kody-badge>
												</td>
												<td>
													<kody-inline gap="xs">
														@if (user.roles.length === 0) {
															<span class="admin-muted">None</span>
														} @else {
															@for (role of user.roles; track role) {
																<kody-badge tone="neutral">{{
																	role
																}}</kody-badge>
															}
														}
													</kody-inline>
												</td>
												<td>
													<kody-inline gap="xs">
														@if (user.deleted_at) {
															<kody-badge tone="danger">Deleted</kody-badge>
														} @else if (user.deleting_at) {
															<kody-badge tone="warning">Deleting</kody-badge>
														} @else if (user.suspended_at) {
															<kody-badge tone="danger">Suspended</kody-badge>
														} @else {
															<kody-badge tone="accent">Active</kody-badge>
														}
														@if (!user.email_verified) {
															<kody-badge tone="warning">Unverified</kody-badge>
														}
													</kody-inline>
												</td>
												<td>{{ formatDate(user.created_at) }}</td>
											</tr>
										}
									</tbody>
								</kody-table>
							}
						</div>

						@if (selectedUser(); as detail) {
							<aside
								class="admin-panel"
								aria-label="User details"
								data-testid="admin-user-detail"
							>
								<kody-inline justify="between" gap="sm">
									<kody-stack gap="xs">
										<h2 style="margin: 0">@{{ detail.username }}</h2>
										<span class="admin-muted">{{ detail.email }}</span>
										<span class="admin-muted">Account metadata only</span>
									</kody-stack>
									<kody-button variant="ghost" size="xs" href="/admin/users">
										Close
									</kody-button>
								</kody-inline>

								<dl class="admin-meta-grid">
									<div class="admin-meta-item">
										<dt class="admin-meta-label">Stable ID</dt>
										<dd class="admin-meta-value admin-code">
											{{ detail.stableUserId }}
										</dd>
									</div>
									<div class="admin-meta-item">
										<dt class="admin-meta-label">Effective plan</dt>
										<dd class="admin-meta-value">
											{{ formatPlan(detail.effectivePlan) }}
											({{ detail.entitlementLadder }})
										</dd>
									</div>
									<div class="admin-meta-item">
										<dt class="admin-meta-label">Email verified</dt>
										<dd class="admin-meta-value">
											{{
												detail.email_verified
													? formatDate(detail.email_verified_at)
													: 'Not verified'
											}}
										</dd>
									</div>
									<div class="admin-meta-item">
										<dt class="admin-meta-label">Last active</dt>
										<dd class="admin-meta-value">
											{{ formatDate(detail.last_active_at) }}
										</dd>
									</div>
								</dl>

								<kody-section title="Account controls" [headingLevel]="4">
									<kody-inline gap="sm">
										@if (detail.suspended_at) {
											<kody-button
												variant="secondary"
												size="xs"
												[pending]="userMutationBusy()"
												(clicked)="unsuspendUser(detail.stableUserId)"
											>
												Unsuspend
											</kody-button>
										} @else {
											<kody-button
												variant="danger"
												size="xs"
												[pending]="userMutationBusy()"
												(clicked)="suspendUser(detail.stableUserId)"
											>
												Suspend
											</kody-button>
										}

										@if (!detail.email_verified) {
											<kody-button
												variant="secondary"
												size="xs"
												[pending]="userMutationBusy()"
												(clicked)="verifyEmail(detail.stableUserId)"
											>
												Mark email verified
											</kody-button>
											<kody-button
												variant="secondary"
												size="xs"
												[pending]="userMutationBusy()"
												(clicked)="mintVerificationUrl(detail.stableUserId)"
											>
												Mint verify link
											</kody-button>
										}

										@if (detail.email_outbound_paused_at) {
											<kody-button
												variant="secondary"
												size="xs"
												[pending]="userMutationBusy()"
												(clicked)="resumeEmail(detail.stableUserId)"
											>
												Resume outbound email
											</kody-button>
										}
									</kody-inline>

									@if (mintedVerifyUrl(); as verifyUrl) {
										<kody-alert tone="info">
											<kody-stack gap="xs">
												<span>One-time verification link:</span>
												<code class="admin-code">{{ verifyUrl }}</code>
												<kody-copy-text-button
													[value]="verifyUrl"
													idleLabel="Copy verify URL"
													variant="secondary"
												/>
											</kody-stack>
										</kody-alert>
									}
								</kody-section>

								<kody-section title="Roles" [headingLevel]="4">
									@if (detail.roles.length === 0) {
										<p class="admin-muted">No roles assigned.</p>
									} @else {
										<p class="admin-meta-value">
											{{ detail.roles.join(', ') }}
										</p>
									}
									<kody-inline gap="sm" align="end">
										<div class="admin-meta-item">
											<label
												class="kody-field-label"
												for="admin-user-role-select"
											>
												Role
											</label>
											<select
												id="admin-user-role-select"
												kodySelect
												size="sm"
												[value]="selectedRoleToAssign()"
												(change)="
													selectedRoleToAssign.set($any($event.target).value)
												"
											>
												@for (role of availableRoles(); track role) {
													<option
														[value]="role"
														[selected]="role === selectedRoleToAssign()"
													>
														{{ role }}
													</option>
												}
											</select>
										</div>
										<kody-button
											variant="secondary"
											size="sm"
											[disabled]="hasSelectedRole(detail)"
											[pending]="userMutationBusy()"
											(clicked)="assignSelectedRole(detail.stableUserId)"
										>
											Assign
										</kody-button>
										<kody-button
											variant="ghost"
											size="sm"
											[disabled]="!hasSelectedRole(detail)"
											[pending]="userMutationBusy()"
											(clicked)="removeSelectedRole(detail.stableUserId)"
										>
											Remove
										</kody-button>
									</kody-inline>
								</kody-section>

								<kody-section
									title="Notification destination verification"
									[headingLevel]="4"
								>
									<kody-inline gap="sm" align="end">
										<kody-input
											size="sm"
											type="email"
											placeholder="alerts@example.com"
											ariaLabel="Destination email"
											[value]="destinationEmail()"
											(valueChange)="destinationEmail.set($event)"
										/>
										<kody-button
											variant="secondary"
											size="sm"
											[disabled]="!destinationEmail().trim()"
											[pending]="userMutationBusy()"
											(clicked)="verifyDestination(detail.stableUserId)"
										>
											Verify destination
										</kody-button>
									</kody-inline>
								</kody-section>

								<kody-section title="Organizations & limits" [headingLevel]="4">
									@if (data.selectedUserOrgs.length === 0) {
										<p class="admin-muted">
											No organization memberships found.
										</p>
									} @else {
										<kody-stack gap="xs">
											@for (org of data.selectedUserOrgs; track org.orgId) {
												<kody-inline justify="between" gap="sm">
													<kody-site-link [href]="'/admin/orgs/' + org.slug">
														@{{ org.slug }}
													</kody-site-link>
													<kody-inline gap="xs">
														<kody-badge tone="neutral">
															{{ formatOrgRole(org.role) }}
														</kody-badge>
														<kody-badge tone="neutral">
															{{ formatPlan(org.effectivePlan) }}
														</kody-badge>
													</kody-inline>
												</kody-inline>
											}
										</kody-stack>
									}
								</kody-section>

								<kody-section
									title="Danger zone — account deletion"
									description="Generate a 24-hour approval link to review and confirm permanent account deletion."
									[headingLevel]="4"
								>
									<kody-inline gap="sm">
										<kody-button
											variant="danger"
											size="sm"
											[pending]="requestDeletionMutation.isPending()"
											(clicked)="requestAccountDeletion(detail.stableUserId)"
										>
											Create deletion approval
										</kody-button>
									</kody-inline>
									@if (deletionApprovalPath(); as approvalHref) {
										<kody-alert tone="info">
											<kody-inline justify="between" gap="sm">
												<span>Deletion approval ready.</span>
												<kody-button
													variant="danger"
													size="xs"
													[href]="approvalHref"
												>
													Review &amp; approve
												</kody-button>
											</kody-inline>
										</kody-alert>
									}
								</kody-section>
							</aside>
						}
					</div>
				}
			}

			<kody-dialog
				[open]="createDialogOpen()"
				title="Create user account"
				description="Provision a new Kody account and generate a one-time setup link."
				size="sm"
				[dismissOnOutsideClick]="true"
				(closed)="closeCreateDialog()"
			>
				<kody-stack gap="md">
					<kody-field label="Email">
						<kody-input
							type="email"
							[required]="true"
							placeholder="user@example.com"
							[value]="createEmail()"
							(valueChange)="createEmail.set($event)"
						/>
					</kody-field>
					<kody-field
						label="Username (optional)"
						description="Leave blank to derive a handle from the email address."
					>
						<kody-input
							type="text"
							placeholder="handle"
							[value]="createUsername()"
							(valueChange)="createUsername.set($event)"
						/>
					</kody-field>

					@if (createdUserSetup(); as setup) {
						<kody-alert tone="info">
							<kody-stack gap="xs">
								<strong>Created @{{ setup.username }}</strong>
								<code class="admin-code">{{ setup.setupLink }}</code>
								<kody-copy-text-button
									[value]="setup.setupLink"
									idleLabel="Copy setup link"
									variant="secondary"
								/>
							</kody-stack>
						</kody-alert>
					}

					@if (createMutation.isError()) {
						<kody-alert tone="error" role="alert">
							{{ createMutation.error()?.message ?? 'Unable to create user.' }}
						</kody-alert>
					}

					<kody-dialog-actions>
						<kody-button
							variant="secondary"
							size="sm"
							(clicked)="closeCreateDialog()"
						>
							Close
						</kody-button>
						<kody-button
							variant="primary"
							size="sm"
							[disabled]="!createEmail().trim()"
							[pending]="createMutation.isPending()"
							(clicked)="submitCreateUser()"
						>
							Create user
						</kody-button>
					</kody-dialog-actions>
				</kody-stack>
			</kody-dialog>
		</kody-stack>
	`,
})
export class AdminUsersPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})
	private readonly queryParamMap = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly String = String
	protected readonly formatDate = formatAdminDate
	protected readonly formatPlan = formatAdminPlanLabel
	protected readonly formatOrgRole = formatAdminOrgRole

	protected readonly createDialogOpen = signal(false)
	protected readonly createEmail = signal('')
	protected readonly createUsername = signal('')
	protected readonly createdUserSetup = signal<AdminCreatedUserSetup | null>(
		null,
	)
	protected readonly selectedRoleToAssign = signal<string>('admin')
	protected readonly destinationEmail = signal('')
	protected readonly mintedVerifyUrl = signal<string | null>(null)
	protected readonly deletionApprovalPath = signal<string | null>(null)
	protected readonly actionNotice = signal<{
		tone: 'info' | 'error'
		message: string
	} | null>(null)

	protected readonly filterInput = computed<LoadAdminUsersInput>(() => {
		const params = this.paramMap()
		const q = this.queryParamMap()
		const pathStableId = params.get('stableUserId')
		const selected = pathStableId ?? q.get('selected')
		const detail = Boolean(pathStableId)
		return normalizeAdminUsersFilter({
			query: q.get('q'),
			role: q.get('role'),
			verification: q.get('verification'),
			status: q.get('status'),
			pageSize: q.get('pageSize'),
			selectedStableUserId: selected,
			detail,
			returnTo: detail
				? `/admin/users/${encodeURIComponent(pathStableId ?? '')}`
				: '/admin/users',
		})
	})

	private readonly adminUsersPageQuery = createBoundAdminPageQuery<
		LoadAdminUsersInput,
		AdminPageEnvelope<AdminUsersLoaderData>
	>('loadAdminUsers', loadAdminUsersRpc, this.rpc)

	protected readonly usersQuery = injectFilteredPageQuery(
		() => this.adminUsersPageQuery(this.scope().actorKey, this.filterInput()),
		() => [this.scope().actorKey, 'admin-users'],
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.usersQuery.data(), this.usersQuery.error()),
	)

	protected readonly payload = computed<AdminUsersLoaderData | null>(() => {
		const data = this.usersQuery.data()
		if (!data || data.forbidden) return null
		return data.payload
	})

	protected readonly availableRoles = computed<ReadonlyArray<RoleName>>(
		() => this.payload()?.availableRoles ?? ['admin'],
	)

	protected readonly selectedUser = computed<AdminUserListItem | null>(() => {
		const data = this.payload()
		if (!data) return null
		if (data.selectedUser) return data.selectedUser
		const targetId = this.filterInput().selectedStableUserId
		if (!targetId) return null
		return data.users.find((u) => u.stableUserId === targetId) ?? null
	})

	protected readonly countLabel = computed(() => {
		const data = this.payload()
		if (!data) return undefined
		return `${data.users.length} of ${data.total} users`
	})

	protected readonly createMutation = injectMutation(() => ({
		mutationFn: (input: { email: string; username?: string }) =>
			this.rpc.call<
				{ email: string; username?: string },
				AdminUsersMutationData
			>(createAdminUserRpc.id, createAdminUserRpc.method, input),
		onSuccess: (result) => {
			if (result.createdUser) {
				this.createdUserSetup.set(result.createdUser)
			}
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminUsers'],
			})
		},
	}))

	private readonly runUserMutation = injectMutation(() => ({
		mutationFn: async (task: {
			id: string
			input: Record<string, unknown>
			roleChange?: {
				stableUserId: string
				role: RoleName
				action: 'assign' | 'revoke'
			}
			successMessage: string
		}) => {
			const data = await this.rpc.call<
				Record<string, unknown>,
				AdminUsersMutationData
			>(task.id, 'POST', task.input)
			return { data, task }
		},
		onSuccess: ({ data, task }) => {
			if (data.updatedUser) {
				reconcileAdminUserInCache(this.queryClient, data.updatedUser)
			} else if (task.roleChange) {
				reconcileAdminUserRoleInCache(this.queryClient, task.roleChange)
			}
			if (data.verifyUrl) {
				this.mintedVerifyUrl.set(data.verifyUrl)
			}
			this.actionNotice.set({ tone: 'info', message: task.successMessage })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminUsers'],
			})
		},
		onError: (err) => {
			this.actionNotice.set({
				tone: 'error',
				message: err.message || 'Admin user action failed.',
			})
		},
	}))

	protected readonly requestDeletionMutation = injectMutation(() => ({
		mutationFn: (stableUserId: string) =>
			this.rpc.call<
				{ stableUserId: string },
				{ ok: true; approvalId: string; approvalPath: string }
			>(
				requestAdminAccountDeletionRpc.id,
				requestAdminAccountDeletionRpc.method,
				{ stableUserId },
			),
		onSuccess: (result) => {
			this.deletionApprovalPath.set(
				result.approvalPath ||
					`/admin/account-deletions/${encodeURIComponent(result.approvalId)}`,
			)
			this.actionNotice.set({
				tone: 'info',
				message: 'Account deletion approval created.',
			})
		},
		onError: (err) => {
			this.actionNotice.set({
				tone: 'error',
				message: err.message || 'Unable to create deletion approval.',
			})
		},
	}))

	protected readonly userMutationBusy = computed(() =>
		this.runUserMutation.isPending(),
	)

	constructor() {
		effect(() => {
			const data = this.usersQuery.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: this.selectedUser()
						? `@${this.selectedUser()!.username} | Admin Users | Kody`
						: 'Admin Users | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected userDetailHref(stableUserId: string): string {
		return `/admin/users/${encodeURIComponent(stableUserId)}`
	}

	protected updateFilter(partial: Partial<LoadAdminUsersInput>): void {
		const next = { ...this.filterInput(), ...partial }
		void this.router.navigate([], {
			relativeTo: this.route,
			queryParams: buildAdminUsersSearchParams(next),
			queryParamsHandling: 'merge',
			replaceUrl: true,
		})
	}

	protected updateVerification(value: string): void {
		const verification: AdminUsersVerificationFilter =
			value === 'verified' || value === 'unverified' ? value : 'all'
		this.updateFilter({ verification })
	}

	protected updateStatus(value: string): void {
		const status: AdminUsersStatusFilter =
			value === 'active' || value === 'suspended' || value === 'deleting'
				? value
				: 'all'
		this.updateFilter({ status })
	}

	protected updatePageSize(value: string): void {
		const parsed = Number.parseInt(value, 10)
		this.updateFilter({ pageSize: Number.isFinite(parsed) ? parsed : 25 })
	}

	protected openCreateDialog(): void {
		this.createdUserSetup.set(null)
		this.createEmail.set('')
		this.createUsername.set('')
		this.createDialogOpen.set(true)
	}

	protected closeCreateDialog(): void {
		this.createDialogOpen.set(false)
	}

	protected submitCreateUser(): void {
		const email = this.createEmail().trim()
		if (!email) return
		const username = this.createUsername().trim()
		this.createMutation.mutate({
			email,
			...(username ? { username } : {}),
		})
	}

	protected suspendUser(stableUserId: string): void {
		this.runUserMutation.mutate({
			id: suspendAdminUserRpc.id,
			input: { stableUserId },
			successMessage: 'Account suspended.',
		})
	}

	protected unsuspendUser(stableUserId: string): void {
		this.runUserMutation.mutate({
			id: unsuspendAdminUserRpc.id,
			input: { stableUserId },
			successMessage: 'Account unsuspended.',
		})
	}

	protected verifyEmail(stableUserId: string): void {
		this.runUserMutation.mutate({
			id: verifyAdminUserEmailRpc.id,
			input: { stableUserId },
			successMessage: 'Email marked verified.',
		})
	}

	protected mintVerificationUrl(stableUserId: string): void {
		this.runUserMutation.mutate({
			id: mintAdminUserVerificationUrlRpc.id,
			input: { stableUserId },
			successMessage: 'Verification URL minted.',
		})
	}

	protected resumeEmail(stableUserId: string): void {
		this.runUserMutation.mutate({
			id: resumeAdminUserEmailRpc.id,
			input: { stableUserId },
			successMessage: 'Outbound email resumed.',
		})
	}

	protected hasSelectedRole(detail: AdminUserListItem): boolean {
		return detail.roles.includes(this.selectedRoleToAssign() as RoleName)
	}

	protected assignSelectedRole(stableUserId: string): void {
		const role = this.selectedRoleToAssign() as RoleName
		this.runUserMutation.mutate({
			id: assignAdminUserRoleRpc.id,
			input: { stableUserId, role },
			roleChange: { stableUserId, role, action: 'assign' },
			successMessage: `Assigned ${role} role.`,
		})
	}

	protected removeSelectedRole(stableUserId: string): void {
		this.revokeRole(stableUserId, this.selectedRoleToAssign() as RoleName)
	}

	protected revokeRole(stableUserId: string, role: RoleName): void {
		this.runUserMutation.mutate({
			id: removeAdminUserRoleRpc.id,
			input: { stableUserId, role },
			roleChange: { stableUserId, role, action: 'revoke' },
			successMessage: `Removed ${role} role.`,
		})
	}

	protected verifyDestination(stableUserId: string): void {
		const destinationEmail = this.destinationEmail().trim()
		if (!destinationEmail) return
		this.runUserMutation.mutate({
			id: verifyAdminUserEmailDestinationRpc.id,
			input: { stableUserId, destinationEmail },
			successMessage: `Verified destination ${destinationEmail}.`,
		})
		this.destinationEmail.set('')
	}

	protected requestAccountDeletion(stableUserId: string): void {
		this.deletionApprovalPath.set(null)
		this.requestDeletionMutation.mutate(stableUserId)
	}
}
