import { ChangeDetectionStrategy, Component, input } from '@angular/core'
import { KodyMarkComponent } from './kody-mark.component.ts'
import { KodySiteLinkComponent } from './site-link.component.ts'

/**
 * Shared site footer: Kody brand mark, voice tagline, and 5-column responsive
 * navigation grid.
 */
@Component({
	selector: 'kody-site-footer',
	imports: [KodyMarkComponent, KodySiteLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<footer class="kody-site-footer">
			<div class="kody-site-footer-inner">
				<kody-site-link href="/" linkClass="kody-site-footer-brand">
					<kody-mark [size]="28" />
					<span>Kody</span>
				</kody-site-link>

				<p class="kody-site-footer-tagline">
					@if (loggedIn()) {
						You’re home
					} @else {
						Welcome
						<kody-site-link
							[href]="signupHref()"
							linkClass="kody-site-footer-tagline-link"
						>
							home
						</kody-site-link>
					}
				</p>

				<nav aria-label="Footer" class="kody-site-footer-nav">
					<kody-site-link href="/features">Features</kody-site-link>
					<kody-site-link href="/community">Community</kody-site-link>
					<kody-site-link href="/discord">Discord</kody-site-link>
					<kody-site-link href="/docs">Docs</kody-site-link>
					<kody-site-link href="/use-cases">Use cases</kody-site-link>
					<kody-site-link href="/pricing">Pricing</kody-site-link>
					<kody-site-link href="/faq">FAQ</kody-site-link>
					<kody-site-link href="/about">About</kody-site-link>
					<kody-site-link href="/brand-guide">Brand</kody-site-link>
					<kody-site-link href="/contact">Contact</kody-site-link>
					<kody-site-link href="/support">Support</kody-site-link>
					<kody-site-link href="/blog">Blog</kody-site-link>
					<kody-site-link href="/newsletter">Newsletter</kody-site-link>
					<kody-site-link
						href="https://github.com/kody-hq/kody"
						target="_blank"
						rel="noreferrer noopener"
					>
						GitHub
					</kody-site-link>
					<kody-site-link href="/privacy">Privacy</kody-site-link>
					<kody-site-link href="/terms">Terms</kody-site-link>
					@if (loggedIn()) {
						<kody-site-link href="/account">Account</kody-site-link>
					} @else {
						<kody-site-link [href]="loginHref()">Log in</kody-site-link>
					}
					<kody-site-link href="/for/business">For business</kody-site-link>
				</nav>
			</div>
		</footer>
	`,
})
export class KodySiteFooterComponent {
	readonly loggedIn = input<boolean>(false)
	readonly loginHref = input<string>('/login')
	readonly signupHref = input<string>('/signup')
}
