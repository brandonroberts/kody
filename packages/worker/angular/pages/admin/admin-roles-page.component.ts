import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { injectMutation, QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodySelectComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import type {
	AdminRolesLoaderData,
	AdminUsersMutationData,
} from '#universal/loader-data.ts'
import type { RoleName } from '#universal/permissions.ts'
import {
	assignAdminUserRoleRpc,
	createBoundAdminPageQuery,
	loadAdminRolesRpc,
	reconcileAdminUserInCache,
	reconcileAdminUserRoleInCache,
	removeAdminUserRoleRpc,
	resolveAdminAccessError,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-roles-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySelectComponent,
		KodyStackComponent,
		AdminPageHeaderComponent,
		AdminQueryErrorComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.admin-panel {
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.admin-perm-list {
			margin: 0;
			padding-left: 1.25rem;
			display: grid;
			gap: var(--spacing-xs, 0.35rem);
		}
		.admin-code {
			font-family: var(--font-mono, monospace);
			font-size: 0.85rem;
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-roles-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Admin roles"
					description="Inspect RBAC role definitions and assign or revoke roles for a target stable user ID."
				/>

				@if (rolesQuery.isPending()) {
					<kody-loading-indicator label="Loading roles" />
				} @else if (rolesQuery.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="rolesQuery.error()"
						fallbackMessage="Unable to load admin roles."
						(retry)="rolesQuery.refetch()"
					/>
				} @else if (payload(); as data) {
					<div class="admin-panel">
						<kody-section
							title="Assign or revoke user role"
							description="Applies immediately and reconciles cached admin user views."
							[headingLevel]="4"
						>
							<kody-inline gap="md" align="end">
								<kody-field label="Stable user ID">
									<kody-input
										size="sm"
										placeholder="64-hex stable user ID"
										[value]="targetStableUserId()"
										(valueChange)="targetStableUserId.set($event)"
									/>
								</kody-field>
								<kody-field label="Role">
									<kody-select
										size="sm"
										[value]="selectedRole()"
										(valueChange)="selectedRole.set($event)"
									>
										@for (role of data.roles; track role.name) {
											<option [value]="role.name">{{ role.name }}</option>
										}
									</kody-select>
								</kody-field>
								<kody-button
									variant="primary"
									size="sm"
									[disabled]="!targetStableUserId().trim() || !selectedRole()"
									[pending]="roleMutation.isPending()"
									(clicked)="mutateRole('assign')"
								>
									Assign role
								</kody-button>
								<kody-button
									variant="danger"
									size="sm"
									[disabled]="!targetStableUserId().trim() || !selectedRole()"
									[pending]="roleMutation.isPending()"
									(clicked)="mutateRole('revoke')"
								>
									Revoke role
								</kody-button>
							</kody-inline>
							@if (feedback(); as msg) {
								<kody-alert [tone]="msg.tone" role="status">
									{{ msg.text }}
								</kody-alert>
							}
						</kody-section>
					</div>

					<kody-stack gap="md">
						@for (role of data.roles; track role.name) {
							<div class="admin-panel">
								<kody-section
									[title]="role.name"
									[description]="role.description || 'No description provided.'"
									[headingLevel]="4"
								>
									<kody-badge kodySectionActions tone="neutral">
										{{ role.permissions.length }} permissions
									</kody-badge>
									@if (role.permissions.length === 0) {
										<p class="admin-muted">No attached permissions.</p>
									} @else {
										<ul class="admin-perm-list">
											@for (perm of role.permissions; track perm) {
												<li>
													<code class="admin-code">{{ perm }}</code>
												</li>
											}
										</ul>
									}
								</kody-section>
							</div>
						}
					</kody-stack>
				}
			}
		</kody-stack>
	`,
})
export class AdminRolesPageComponent {
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly targetStableUserId = signal('')
	protected readonly selectedRole = signal('admin')
	protected readonly feedback = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	private readonly adminRolesPageQuery = createBoundAdminPageQuery<
		{ returnTo?: string },
		AdminPageEnvelope<AdminRolesLoaderData>
	>('loadAdminRoles', loadAdminRolesRpc, this.rpc)

	protected readonly rolesQuery = injectPageQuery(() =>
		this.adminRolesPageQuery(this.scope().actorKey, {
			returnTo: '/admin/roles',
		}),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.rolesQuery.data(), this.rolesQuery.error()),
	)

	protected readonly payload = computed<AdminRolesLoaderData | null>(() => {
		const data = this.rolesQuery.data()
		if (!data || data.forbidden) return null
		return data.payload
	})

	protected readonly roleMutation = injectMutation(() => ({
		mutationFn: async (input: {
			action: 'assign' | 'revoke'
			stableUserId: string
			role: RoleName
		}) => {
			const descriptor =
				input.action === 'assign'
					? assignAdminUserRoleRpc
					: removeAdminUserRoleRpc
			const result = await this.rpc.call<
				{ stableUserId: string; role: RoleName },
				AdminUsersMutationData
			>(descriptor.id, descriptor.method, {
				stableUserId: input.stableUserId,
				role: input.role,
			})
			return { result, input }
		},
		onSuccess: ({ result, input }) => {
			if (result.updatedUser) {
				reconcileAdminUserInCache(this.queryClient, result.updatedUser)
			} else {
				reconcileAdminUserRoleInCache(this.queryClient, input)
			}
			this.feedback.set({
				tone: 'info',
				text:
					input.action === 'assign'
						? `Assigned role "${input.role}" to ${input.stableUserId}.`
						: `Revoked role "${input.role}" from ${input.stableUserId}.`,
			})
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminUsers'],
			})
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminRoles'],
			})
		},
		onError: (err) => {
			this.feedback.set({
				tone: 'error',
				text: err.message || 'Unable to update user role.',
			})
		},
	}))

	constructor() {
		effect(() => {
			const data = this.rolesQuery.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Admin Roles | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})

		effect(() => {
			const roles = this.payload()?.roles ?? []
			if (
				roles.length > 0 &&
				!roles.some((r) => r.name === this.selectedRole())
			) {
				this.selectedRole.set(roles[0]!.name)
			}
		})
	}

	protected mutateRole(action: 'assign' | 'revoke'): void {
		const stableUserId = this.targetStableUserId().trim()
		const role = this.selectedRole() as RoleName
		if (!stableUserId || !role) return
		this.feedback.set(null)
		this.roleMutation.mutate({ action, stableUserId, role })
	}
}
