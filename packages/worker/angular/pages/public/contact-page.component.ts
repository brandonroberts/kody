import { ChangeDetectionStrategy, Component } from '@angular/core'
import { KodyTextLinkComponent } from '#angular/components/index.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

/** Public Contact page (`/contact`). */
@Component({
	selector: 'kody-contact-page',
	imports: [KodyTextLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-contact-page {
			max-width: 42rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-contact-page h1 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
	`,
	template: `
		<section class="kody-contact-page" data-testid="contact-page">
			<header>
				<h1>Contact Kody</h1>
				<p class="kody-description" style="font-size: 1.08rem;">
					How to reach the people who run the hosted Kody service at kody.codes.
				</p>
			</header>

			<p class="kody-description">
				For help with your account, billing, connections, packages, or anything
				else on the hosted service, email
				<kody-text-link tone="muted" href="mailto:support@kody.codes">
					support&#64;kody.codes
				</kody-text-link>
				. A lot of what you experience as Kody is the agent you connected; if
				something feels off, try the same request with a stronger model before
				writing in.
			</p>

			<p class="kody-description">
				For teams and sales questions about plans beyond Free, email
				<kody-text-link tone="muted" href="mailto:kody@kody.codes">
					kody&#64;kody.codes
				</kody-text-link>
				. Pricing details, including the $0 Free plan caps, are on
				<kody-text-link tone="muted" href="/pricing">Pricing</kody-text-link>.
			</p>

			<p class="kody-description">
				Security reports for the hosted product go to
				<kody-text-link tone="muted" href="mailto:me@kentcdodds.com">
					me&#64;kentcdodds.com
				</kody-text-link>
				or through
				<kody-text-link
					tone="muted"
					href="https://github.com/kody-hq/kody/security/advisories/new"
					target="_blank"
					rel="noreferrer noopener"
				>
					GitHub private vulnerability reporting
				</kody-text-link>
				. The public policy is in
				<kody-text-link
					tone="muted"
					href="https://github.com/kody-hq/kody/blob/main/SECURITY.md"
					target="_blank"
					rel="noreferrer noopener"
				>
					SECURITY.md
				</kody-text-link>
				, and
				<kody-text-link tone="muted" href="/.well-known/security.txt">
					/.well-known/security.txt
				</kody-text-link>
				lists the same contacts.
			</p>

			<p class="kody-description">
				Community chat is on the official Discord (
				<kody-text-link tone="muted" href="/discord">
					join via /discord
				</kody-text-link>
				). Product source, issues, and pull requests live at
				<kody-text-link
					tone="muted"
					href="https://github.com/kody-hq/kody"
					target="_blank"
					rel="noreferrer noopener"
				>
					github.com/kody-hq/kody
				</kody-text-link>
				. More product context is on
				<kody-text-link tone="muted" href="/about">About</kody-text-link>,
				<kody-text-link tone="muted" href="/faq">FAQ</kody-text-link>, and
				<kody-text-link tone="muted" href="/support">Support</kody-text-link>.
			</p>
		</section>
	`,
})
export class ContactPageComponent {
	constructor() {
		applyStaticPublicHead('contact', '/contact')
	}
}
