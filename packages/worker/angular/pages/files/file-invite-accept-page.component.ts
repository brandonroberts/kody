import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute, Router } from '@angular/router'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodySectionComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	acceptFileInvitationRpc,
	callFilesRpc,
	fileInvitationQuery,
} from './files-rpc.ts'

@Component({
	selector: 'kody-file-invite-accept-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodySectionComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.invite-shell {
			max-width: var(--layout-max-narrow, 36rem);
			margin: 3rem auto;
			padding: 0 var(--page-gutter, 1.25rem);
		}
		.invite-card {
			padding: var(--spacing-xl, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: 1rem;
			background: var(--color-surface);
		}
		.invite-file-name {
			margin: 0;
			font-size: 1.25rem;
			font-weight: 700;
		}
		.invite-copy {
			margin: 0;
			color: var(--color-text-muted);
			line-height: 1.55;
		}
	`,
	template: `
		<main class="invite-shell" data-testid="file-invite-page">
			@if (inviteQuery.error(); as error) {
				<kody-route-error-page [error]="error" />
			} @else if (inviteQuery.isPending() && !offer()) {
				<kody-loading-indicator label="Loading file invitation…" />
			} @else if (offer(); as invitation) {
				<div class="invite-card">
					<kody-section title="File invitation">
						<kody-stack gap="md">
							@if (invitation.ok) {
								<h2 class="invite-file-name">{{ invitation.name }}</h2>
								<p class="invite-copy">
									Shared by &#64;{{ invitation.orgSlug }}.
									{{ presetDescription(invitation.preset) }}
								</p>

								@if (invitation.accepted) {
									<kody-site-link [href]="invitation.href">
										Open file
									</kody-site-link>
								} @else {
									<kody-button
										variant="primary"
										size="lg"
										[pending]="accepting()"
										pendingLabel="Accepting…"
										(clicked)="acceptInvitation()"
									>
										Accept invitation
									</kody-button>
								}
							} @else {
								<kody-alert tone="info">
									{{ invitation.message }}
								</kody-alert>
							}

							@if (statusMessage(); as msg) {
								<kody-alert tone="error">{{ msg }}</kody-alert>
							}
						</kody-stack>
					</kody-section>
				</div>
			}
		</main>
	`,
})
export class FileInviteAcceptPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly rpc = injectRpcCaller()
	private readonly headService = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly token = computed(() => this.paramMap().get('token') ?? '')

	protected readonly inviteQuery = injectPageQuery(() =>
		fileInvitationQuery(this.scope().actorKey, { token: this.token() }),
	)

	protected readonly offer = computed(() => this.inviteQuery.data() ?? null)
	protected readonly accepting = signal(false)
	protected readonly statusMessage = signal('')

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: 'File invitation | Kody',
				robots: 'noindex, nofollow',
			})
		})
	}

	protected presetDescription(preset: string): string {
		if (preset === 'manage') {
			return 'You can manage access and edit this file.'
		}
		if (preset === 'contribute') {
			return 'You can view and edit this file.'
		}
		return 'You can view and download this file.'
	}

	protected async acceptInvitation(): Promise<void> {
		const token = this.token()
		if (!token) return
		this.accepting.set(true)
		this.statusMessage.set('')
		try {
			const result = await callFilesRpc(this.rpc, acceptFileInvitationRpc, {
				token,
			})
			if (result.ok) {
				await this.router.navigateByUrl(result.href)
			} else {
				this.statusMessage.set(result.message)
			}
		} catch {
			this.statusMessage.set('Could not accept this invitation. Try again.')
		} finally {
			this.accepting.set(false)
		}
	}
}
