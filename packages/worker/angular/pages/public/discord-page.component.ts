import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodyTextLinkComponent,
} from '#angular/components/index.ts'
import { injectPageQuery } from '#angular/core/index.ts'
import { getOauthLoginErrorMessage } from '#universal/oauth-login-errors.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/** Public Discord community & account linking page (`/discord`). */
@Component({
	selector: 'kody-discord-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodyTextLinkComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-discord-page {
			max-width: 44rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-discord-page h1 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
	`,
	template: `
		@if (discordQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else {
			<section class="kody-discord-page" data-testid="discord-page">
				<header>
					<h1>Kody Discord</h1>
					<p class="kody-description" style="font-size: 1.08rem;">
						Join the Kody Discord to share packages, ask questions, and connect
						with other builders.
					</p>
				</header>

				@if (callbackMessage(); as msg) {
					<kody-alert [tone]="msg.tone">{{ msg.text }}</kody-alert>
				}

				@if (discordQuery.data(); as loaded) {
					<div class="kody-card">
						<h2 class="kody-card-title">Join the community</h2>
						<p class="kody-description">
							Jump straight into Discord to get help, share workflows, and hear
							about releases.
						</p>
						<div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
							@if (loaded.data.inviteUrl) {
								<kody-button
									[href]="loaded.data.inviteUrl"
									target="_blank"
									rel="noreferrer noopener"
									variant="primary"
									size="lg"
								>
									Open Discord invite
								</kody-button>
							}
							@if (loaded.data.signedIn) {
								<kody-button href="/account/security" variant="secondary">
									Manage connected accounts
								</kody-button>
							} @else {
								<kody-button href="/login" variant="secondary">
									Sign in to link Discord
								</kody-button>
							}
						</div>
					</div>
				} @else {
					<kody-loading-indicator label="Loading Discord details…" />
				}

				<p class="kody-description">
					Need direct help? Email
					<kody-text-link tone="muted" href="mailto:support@kody.codes">
						support&#64;kody.codes
					</kody-text-link>
					.
				</p>
			</section>
		}
	`,
})
export class DiscordPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly queries = injectPublicQueries()

	protected readonly discordQuery = injectPageQuery(() =>
		this.queries.loadDiscord(safeActorKey(), undefined),
	)

	protected readonly callbackMessage = computed(() => {
		const params = this.route.snapshot.queryParamMap
		if (params.get('oauthLinked') === 'discord') {
			return { tone: 'info' as const, text: 'Discord connected.' }
		}
		const err = getOauthLoginErrorMessage(params.get('oauthError'))
		return err ? { tone: 'error' as const, text: err } : null
	})

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.discordQuery.data()?.head),
			errorSignal: this.discordQuery.error,
			fallbackKey: 'discord',
			fallbackPathname: () => '/discord',
		})
	}
}
