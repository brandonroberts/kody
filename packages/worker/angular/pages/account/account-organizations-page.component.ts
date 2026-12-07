import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { QueryClient } from '@tanstack/angular-query'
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
	createPageQuery,
	DocumentHeadService,
	injectPageQuery,
	injectRpcCaller,
	invalidateShellQueries,
	readDocumentActorKey,
} from '#angular/core/index.ts'
import { extractErrorMessage } from '../auth/auth-rpc.ts'
import {
	AccountNavComponent,
	type OrganizationsPageResponse,
} from './account-rpc.ts'

@Component({
	selector: 'kody-account-organizations-page',
	imports: [
		AccountNavComponent,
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
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
		}
		.account-shell {
			max-width: 52rem;
			margin: var(--space-xl, 2rem) auto;
			padding: 0 var(--space-md, 1rem);
		}
		.account-card {
			padding: var(--space-lg, 1.25rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-lg, 0.75rem);
			background: var(--color-surface);
		}
		.org-row {
			padding: var(--space-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.5rem);
			background: var(--color-canvas);
		}
		.page-title {
			margin: 0;
			font-size: var(--font-size-2xl, 1.75rem);
			font-weight: 700;
		}
		.muted {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
	`,
	template: `
		<div class="account-shell" data-testid="account-organizations">
			<kody-stack gap="lg">
				<kody-inline justify="between" gap="sm">
					<h1 class="page-title">
						{{ createMode() ? 'Create organization' : 'Organizations' }}
					</h1>
					@if (!createMode()) {
						<kody-button
							href="/account/organizations/new"
							variant="primary"
							size="sm"
						>
							New organization
						</kody-button>
					}
				</kody-inline>

				<kody-account-nav activePath="/account/organizations" />

				@if (error()) {
					<kody-alert tone="error" role="alert">{{ error() }}</kody-alert>
				}
				@if (notice()) {
					<kody-alert tone="info" role="status">{{ notice() }}</kody-alert>
				}

				@if (createMode()) {
					<section class="account-card">
						<kody-section
							title="New team organization"
							description="Create a shared workspace for team repositories, credentials, and agent workflows."
						>
							<form (submit)="createOrganization($event)" novalidate>
								<kody-stack gap="md">
									<kody-field label="Organization name">
										<kody-input
											type="text"
											name="displayName"
											placeholder="Acme Robotics"
											[value]="displayName()"
											(valueChange)="onNameChange($event)"
											[required]="true"
											[disabled]="creating()"
										/>
									</kody-field>

									<kody-field
										label="Workspace slug"
										description="Used in URLs like /@acme/-/overview"
									>
										<kody-input
											type="text"
											name="slug"
											placeholder="acme"
											[value]="slug()"
											(valueChange)="slug.set($event)"
											[required]="true"
											[disabled]="creating()"
										/>
									</kody-field>

									<kody-field label="Visibility">
										<kody-select
											name="profileVisibility"
											[value]="visibility()"
											(valueChange)="onVisibilityChange($event)"
											[disabled]="creating()"
										>
											<option value="private">Private</option>
											<option value="public">Public</option>
										</kody-select>
									</kody-field>

									<kody-inline gap="sm">
										<kody-button
											type="submit"
											variant="primary"
											size="md"
											[pending]="creating()"
											pendingLabel="Creating..."
											[disabled]="creating()"
										>
											Create organization
										</kody-button>
										<kody-button
											href="/account/organizations"
											variant="secondary"
											size="md"
										>
											Cancel
										</kody-button>
									</kody-inline>
								</kody-stack>
							</form>
						</kody-section>
					</section>
				} @else if (orgsQuery.isPending()) {
					<kody-loading-indicator label="Loading organizations..." />
				} @else if (orgsQuery.isError()) {
					<kody-alert tone="error" role="alert">
						{{ extractErr(orgsQuery.error()) }}
					</kody-alert>
				} @else {
					<section class="account-card">
						<kody-section title="Your workspaces">
							@if (organizations().length === 0) {
								<p class="muted">No organizations found.</p>
							} @else {
								<kody-stack gap="sm">
									@for (org of organizations(); track org.slug) {
										<div class="org-row">
											<kody-inline justify="between" gap="sm">
												<kody-stack gap="xs">
													<kody-inline gap="xs">
														<strong>{{ org.displayName || org.slug }}</strong>
														@if (org.personal) {
															<kody-badge tone="neutral">Personal</kody-badge>
														}
														@if (org.role) {
															<kody-badge tone="accent">{{
																org.role
															}}</kody-badge>
														}
													</kody-inline>
													<span class="muted">{{ '@' + org.slug }}</span>
												</kody-stack>
												<kody-button
													[href]="'/@' + org.slug + '/-/overview'"
													variant="secondary"
													size="sm"
												>
													Open workspace
												</kody-button>
											</kody-inline>
										</div>
									}
								</kody-stack>
							}
						</kody-section>
					</section>

					<section class="account-card" id="invites">
						<kody-section title="Pending invitations">
							<p class="muted" data-testid="invites-empty">
								No pending invitations.
							</p>
						</kody-section>
					</section>

					@if (deletedOrganizations().length > 0) {
						<section class="account-card">
							<kody-section
								title="Scheduled for deletion"
								description="Restore a deleted organization before its grace period expires."
							>
								<kody-stack gap="sm">
									@for (org of deletedOrganizations(); track org.slug) {
										<div class="org-row">
											<kody-inline justify="between" gap="sm">
												<strong>{{ org.displayName || org.slug }}</strong>
												<kody-button
													type="button"
													variant="secondary"
													size="xs"
													[disabled]="restoringSlug() === org.slug"
													(clicked)="restoreOrg(org.slug)"
												>
													Restore
												</kody-button>
											</kody-inline>
										</div>
									}
								</kody-stack>
							</kody-section>
						</section>
					}
				}
			</kody-stack>
		</div>
	`,
})
export class AccountOrganizationsPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly head = inject(DocumentHeadService)
	private readonly queryClient = inject(QueryClient)
	private readonly rpc = injectRpcCaller()

	protected readonly createMode = signal(false)
	protected readonly displayName = signal('')
	protected readonly slug = signal('')
	protected readonly visibility = signal<'public' | 'private'>('private')
	protected readonly creating = signal(false)
	protected readonly restoringSlug = signal<string | null>(null)
	protected readonly error = signal<string | null>(null)
	protected readonly notice = signal<string | null>(null)

	private slugEdited = false
	private readonly actorKey = this.safeActorKey()
	private readonly loadOrgsFn = this.rpc.bind<
		undefined,
		OrganizationsPageResponse
	>({
		id: 'org/loadOrganizations',
		method: 'GET',
	})
	private readonly pageQuery = createPageQuery(
		'loadOrganizations',
		this.loadOrgsFn,
	)

	protected readonly orgsQuery = injectPageQuery(() =>
		this.pageQuery(this.actorKey, undefined),
	)
	protected readonly organizations = computed(
		() => this.orgsQuery.data()?.organizations ?? [],
	)
	protected readonly deletedOrganizations = computed(
		() => this.orgsQuery.data()?.deletedOrganizations ?? [],
	)

	constructor() {
		const isCreate = this.route.snapshot.data['createOrg'] === true
		this.createMode.set(isCreate)
		this.head.applyRouteHeadKey(
			isCreate ? 'accountOrganizationsNew' : 'accountOrganizations',
			{
				pathname: isCreate
					? '/account/organizations/new'
					: '/account/organizations',
			},
		)
	}

	private safeActorKey(): string | null {
		try {
			return readDocumentActorKey()
		} catch {
			return null
		}
	}

	protected extractErr(err: unknown): string {
		return extractErrorMessage(err, 'Unable to load organizations.')
	}

	protected onNameChange(value: string): void {
		this.displayName.set(value)
		if (!this.slugEdited) {
			const derived = value
				.toLowerCase()
				.replaceAll(/[^a-z0-9_-]+/g, '-')
				.replaceAll(/^-+|-+$/g, '')
			this.slug.set(derived)
		}
	}

	protected onVisibilityChange(value: string): void {
		this.visibility.set(value === 'public' ? 'public' : 'private')
	}

	protected async createOrganization(event: Event): Promise<void> {
		event.preventDefault()
		const displayName = this.displayName().trim()
		const slug = this.slug().trim()
		if (!displayName || !slug) {
			this.error.set('Enter both an organization name and slug.')
			return
		}
		this.creating.set(true)
		this.error.set(null)
		try {
			const res = await this.rpc.call<
				{
					displayName: string
					slug: string
					profileVisibility: 'public' | 'private'
				},
				{ slug?: string; error?: string }
			>('org/createOrg', 'POST', {
				displayName,
				slug,
				profileVisibility: this.visibility(),
			})
			if (res.error) {
				this.error.set(res.error)
				return
			}
			await Promise.all([
				this.queryClient.invalidateQueries({
					queryKey: ['page', this.actorKey, 'loadOrganizations'],
				}),
				invalidateShellQueries(this.queryClient, this.actorKey),
			])
			await this.router.navigateByUrl(
				`/@${encodeURIComponent(res.slug ?? slug)}/-/overview`,
			)
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not create organization.'))
		} finally {
			this.creating.set(false)
		}
	}

	protected async restoreOrg(orgSlug: string): Promise<void> {
		this.restoringSlug.set(orgSlug)
		this.error.set(null)
		try {
			await this.rpc.call('org/restoreOrganization', 'POST', { orgSlug })
			this.notice.set(`Restored @${orgSlug}.`)
			await this.queryClient.invalidateQueries({
				queryKey: ['page', this.actorKey, 'loadOrganizations'],
			})
		} catch (err) {
			this.error.set(
				extractErrorMessage(err, 'Could not restore organization.'),
			)
		} finally {
			this.restoringSlug.set(null)
		}
	}
}
