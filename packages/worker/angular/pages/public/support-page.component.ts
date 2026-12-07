import { ChangeDetectionStrategy, Component } from '@angular/core'
import { KodyTextLinkComponent } from '#angular/components/index.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

/** Public Support page (`/support`). */
@Component({
	selector: 'kody-support-page',
	imports: [KodyTextLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-support-page {
			max-width: 42rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-support-page h1 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
	`,
	template: `
		<section class="kody-support-page" data-testid="support-page">
			<header style="display: grid; gap: var(--spacing-sm, 0.75rem);">
				<h1>Support</h1>
				<p class="kody-description" style="font-size: 1.08rem;">
					For help with the hosted Kody service at kody.codes, email
					<kody-text-link tone="prose" href="mailto:support@kody.codes">
						support&#64;kody.codes
					</kody-text-link>
					.
				</p>
				<p class="kody-description">
					A lot of what you experience as Kody is the agent you connected:
					ChatGPT, Claude, Cursor, Codex, or another host. If something feels
					off, try the same request with a better model before writing in.
					Stronger models usually get more out of search, packages, and memory.
				</p>
			</header>

			<p class="kody-description">
				Site blocked by a DNS filter, or signup mail never arrives? See
				<kody-text-link tone="prose" href="/docs/cant-open-or-get-mail">
					If you can't open kody.codes or get mail from us
				</kody-text-link>
				.
			</p>

			<p style="margin: 0;">
				<kody-text-link tone="muted" href="/faq">FAQ</kody-text-link>
				·
				<kody-text-link tone="muted" href="/docs/cant-open-or-get-mail">
					Can't open or get mail
				</kody-text-link>
				·
				<kody-text-link tone="muted" href="/discord">Discord</kody-text-link>
				·
				<kody-text-link tone="muted" href="/privacy">Privacy</kody-text-link>
			</p>
		</section>
	`,
})
export class SupportPageComponent {
	constructor() {
		applyStaticPublicHead('support', '/support')
	}
}
