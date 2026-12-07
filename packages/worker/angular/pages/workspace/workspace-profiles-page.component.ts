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
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
	KodyDialogActionsComponent,
	KodyDialogComponent,
	KodyFieldComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import { orgProfilesQuery } from './workspace-rpc.ts'

/**
 * Delegated Agent Profiles page (`/@<orgSlug>/-/profiles`):
 * create scoped profiles, mint one-time tokens (displayed strictly outside
 * Query cache), and revoke profiles with `alertdialog` confirmation.
 */
@Component({
	selector: 'kody-workspace-profiles-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
		KodyDialogActionsComponent,
		KodyDialogComponent,
		KodyFieldComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (profilesQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-profiles-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<kody-inline justify="between" gap="md">
						<h1 class="kody-page-title">Profiles</h1>
						<kody-button
							type="button"
							variant="primary"
							size="sm"
							(clicked)="createOpen.set(true)"
						>
							<kody-icon name="plus" size="1rem" />
							New profile
						</kody-button>
					</kody-inline>
					<p class="kody-page-description">
						Least-privilege delegated agent profiles and scoped access tokens.
					</p>
				</header>

				@if (mintedToken(); as tokenVal) {
					<kody-alert tone="info" role="status">
						<kody-stack gap="sm">
							<strong
								>One-time token minted (copy now — never shown again):</strong
							>
							<kody-inline gap="sm">
								<code>{{ tokenVal }}</code>
								<kody-copy-text-button
									[value]="tokenVal"
									variant="chip"
									idleLabel="Copy token"
								/>
								<kody-button
									type="button"
									variant="ghost"
									size="xs"
									(clicked)="mintedToken.set(null)"
								>
									Dismiss
								</kody-button>
							</kody-inline>
						</kody-stack>
					</kody-alert>
				}

				@if (profilesQuery.isPending()) {
					<kody-loading-indicator label="Loading profiles" />
				} @else if (profiles().length === 0) {
					<section class="kody-card">
						<p class="kody-description">No delegated profiles created yet.</p>
					</section>
				} @else {
					<kody-stack gap="sm">
						@for (profile of profiles(); track profile.id) {
							<article class="kody-card">
								<kody-inline justify="between" gap="sm">
									<kody-inline gap="sm">
										<h2 class="kody-card-title">{{ profile.name }}</h2>
										<kody-badge
											[tone]="profile.revokedAt ? 'danger' : 'accent'"
										>
											{{ profile.revokedAt ? 'Revoked' : 'Active' }}
										</kody-badge>
									</kody-inline>
									@if (!profile.revokedAt) {
										<kody-inline gap="xs">
											<kody-button
												type="button"
												variant="secondary"
												size="xs"
												[disabled]="busy()"
												(clicked)="mintToken(profile.id, profile.name)"
											>
												Mint token
											</kody-button>
											<kody-button
												type="button"
												variant="danger"
												size="xs"
												[disabled]="busy()"
												(clicked)="revokeTarget.set(profile)"
											>
												Revoke
											</kody-button>
										</kody-inline>
									}
								</kody-inline>
								<div class="kody-detail-grid">
									<div class="kody-detail-item">
										<span class="kody-detail-label">Grants</span>
										<span class="kody-detail-value">{{
											profile.grantCount ?? 0
										}}</span>
									</div>
									<div class="kody-detail-item">
										<span class="kody-detail-label">Tokens</span>
										<span class="kody-detail-value">{{
											profile.tokenCount ?? 0
										}}</span>
									</div>
									<div class="kody-detail-item">
										<span class="kody-detail-label">Expires</span>
										<span class="kody-detail-value">{{
											profile.expiresAt ?? 'No expiry'
										}}</span>
									</div>
								</div>
							</article>
						}
					</kody-stack>
				}

				<kody-dialog
					[open]="createOpen()"
					title="New delegated profile"
					description="Create a scoped profile for an autonomous agent."
					(closed)="createOpen.set(false)"
				>
					<form (submit)="createProfile($event)">
						<kody-stack gap="md">
							<kody-field label="Profile name">
								<kody-input
									name="profileName"
									placeholder="ci-publisher"
									[required]="true"
									[(value)]="newProfileName"
								/>
							</kody-field>
							<kody-dialog-actions>
								<kody-button
									type="button"
									variant="secondary"
									(clicked)="createOpen.set(false)"
								>
									Cancel
								</kody-button>
								<kody-button
									type="submit"
									variant="primary"
									[pending]="busy()"
									pendingLabel="Creating..."
								>
									Create profile
								</kody-button>
							</kody-dialog-actions>
						</kody-stack>
					</form>
				</kody-dialog>

				<kody-dialog
					[open]="revokeTarget() !== null"
					role="alertdialog"
					title="Revoke profile"
					[description]="
						'Revoke ' +
						(revokeTarget()?.name ?? '') +
						' and invalidate all of its tokens?'
					"
					(closed)="revokeTarget.set(null)"
				>
					<kody-dialog-actions>
						<kody-button
							type="button"
							variant="secondary"
							(clicked)="revokeTarget.set(null)"
						>
							Cancel
						</kody-button>
						<kody-button
							type="button"
							variant="danger"
							[pending]="busy()"
							pendingLabel="Revoking..."
							(clicked)="confirmRevoke()"
						>
							Revoke profile
						</kody-button>
					</kody-dialog-actions>
				</kody-dialog>
			</kody-stack>
		}
	`,
})
export class WorkspaceProfilesPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly createOpen = signal<boolean>(false)
	protected readonly newProfileName = signal<string>('')
	protected readonly busy = signal<boolean>(false)
	protected readonly mintedToken = signal<string | null>(null)
	protected readonly revokeTarget = signal<{ id: string; name: string } | null>(
		null,
	)

	protected readonly profilesQuery = injectPageQuery(() =>
		orgProfilesQuery(this.actorKey(), { orgSlug: this.orgSlug() }),
	)

	protected readonly profiles = computed(
		() => this.profilesQuery.data()?.payload?.profiles ?? [],
	)

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Profiles · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected async createProfile(event: Event): Promise<void> {
		event.preventDefault()
		const name = this.newProfileName().trim()
		if (!name || this.busy()) return
		this.busy.set(true)
		try {
			await this.rpc.call('profiles/createProfile', 'POST', {
				orgSlug: this.orgSlug(),
				name,
				parentProfileId: null,
				expiresAt: null,
				grants: [],
			})
			this.newProfileName.set('')
			this.createOpen.set(false)
			await this.invalidateProfiles()
			toast.success(`Profile "${name}" created.`)
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Could not create profile.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected async mintToken(
		profileId: string,
		profileName: string,
	): Promise<void> {
		if (this.busy()) return
		this.busy.set(true)
		try {
			const res = await this.rpc.call<
				{
					orgSlug: string
					profileId: string
					name: string
					expiresAt: string | null
				},
				{ token?: string }
			>('profiles/createProfileToken', 'POST', {
				orgSlug: this.orgSlug(),
				profileId,
				name: `${profileName}-token`,
				expiresAt: null,
			})
			if (res?.token) {
				this.mintedToken.set(res.token)
			}
			await this.invalidateProfiles()
			toast.success('Profile token minted.')
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Could not mint token.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected async confirmRevoke(): Promise<void> {
		const target = this.revokeTarget()
		if (!target || this.busy()) return
		this.busy.set(true)
		try {
			await this.rpc.call('profiles/revokeProfile', 'POST', {
				orgSlug: this.orgSlug(),
				profileId: target.id,
			})
			this.revokeTarget.set(null)
			await this.invalidateProfiles()
			toast.success(`Revoked profile "${target.name}".`)
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Could not revoke profile.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	private invalidateProfiles(): Promise<void> {
		return this.queryClient.invalidateQueries({
			queryKey: ['page', this.actorKey(), 'loadProfilesPage'],
		})
	}
}
