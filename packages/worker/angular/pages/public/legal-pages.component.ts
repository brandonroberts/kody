import { ChangeDetectionStrategy, Component } from '@angular/core'
import { KodyTextLinkComponent } from '#angular/components/index.ts'
import {
	privacyLastUpdated,
	termsLastUpdated,
} from '#client/routes/legal-last-updated.ts'
import { privacyRetentionPeriods } from '#universal/privacy-retention.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

/** Public Privacy Policy (`/privacy`). */
@Component({
	selector: 'kody-privacy-page',
	imports: [KodyTextLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-legal-page {
			max-width: 48rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-legal-page h1 {
			margin: 0 0 var(--spacing-xs, 0.4rem);
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
		.kody-legal-list {
			margin: 0;
			padding-left: 1.25rem;
			display: grid;
			gap: 0.4rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<section class="kody-legal-page" data-testid="privacy-page">
			<header>
				<h1>Privacy</h1>
				<p class="kody-description" style="font-size: 1.08rem;">
					What Kody collects, why it is needed, and the choices you have.
				</p>
				<p
					class="kody-description"
					style="font-size: 0.88rem; margin-top: 0.4rem;"
				>
					Last updated:
					<time [attr.datetime]="lastUpdated">{{ lastUpdated }}</time>
				</p>
			</header>

			<section class="kody-card">
				<h2 class="kody-card-title">Who is responsible for your data</h2>
				<p class="kody-description">
					Kent C. Dodds, operator of Kody at kody.codes, is the data controller
					for the hosted service. Reach the operator at
					<kody-text-link tone="muted" href="mailto:support@kody.codes">
						support&#64;kody.codes
					</kody-text-link>
					. Data is processed in the United States on Cloudflare&apos;s network.
				</p>
			</section>

			<section class="kody-card">
				<h2 class="kody-card-title">What Kody stores per account</h2>
				<p class="kody-description">
					Each signed-in user gets a fully isolated assistant. Kody stores
					account profile details, secrets, memories, packages and their source,
					jobs, email inboxes and messages, durable storage, MCP server
					configuration, OAuth grants, package invocation tokens, and
					short-lived execution history. All of this stays scoped to your
					account except content you deliberately publish to Community or a
					public profile.
				</p>
				<p class="kody-description">
					The Kody CLI and desktop app send version, build date, platform, and
					an optional random install ID. Set <code>KODY_TELEMETRY=0</code> or
					<code>DO_NOT_TRACK=1</code> to omit the install ID.
				</p>
			</section>

			<section class="kody-card">
				<h2 class="kody-card-title">Connected accounts &amp; secrets</h2>
				<p class="kody-description">
					OAuth tokens and standalone credentials are stored encrypted in your
					account only. Your agent and package code reference them by name; Kody
					substitutes them at the network boundary for approved hosts and never
					returns raw values to chat or search.
				</p>
			</section>

			<section class="kody-card">
				<h2 class="kody-card-title">Retention</h2>
				<ul class="kody-legal-list">
					@for (period of retentionPeriods; track period) {
						<li>{{ period }}</li>
					}
				</ul>
			</section>

			<section class="kody-card">
				<h2 class="kody-card-title">Your rights &amp; controls</h2>
				<p class="kody-description">
					You can export your account data or delete your account directly from
					<kody-text-link tone="muted" href="/account">
						Account settings
					</kody-text-link>
					, or email
					<kody-text-link tone="muted" href="mailto:support@kody.codes">
						support&#64;kody.codes
					</kody-text-link>
					for privacy inquiries.
				</p>
			</section>
		</section>
	`,
})
export class PrivacyPageComponent {
	protected readonly lastUpdated = privacyLastUpdated
	protected readonly retentionPeriods = privacyRetentionPeriods

	constructor() {
		applyStaticPublicHead('privacy', '/privacy')
	}
}

/** Public Terms and Acceptable Use (`/terms`). */
@Component({
	selector: 'kody-terms-page',
	imports: [KodyTextLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-legal-page {
			max-width: 48rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-legal-page h1 {
			margin: 0 0 var(--spacing-xs, 0.4rem);
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
		.kody-legal-list {
			margin: 0;
			padding-left: 1.25rem;
			display: grid;
			gap: 0.4rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<section class="kody-legal-page" data-testid="terms-page">
			<header>
				<h1>Terms and Acceptable Use</h1>
				<p class="kody-description" style="font-size: 1.08rem;">
					The plain-spoken agreement for creating an account and using Kody.
				</p>
				<p
					class="kody-description"
					style="font-size: 0.88rem; margin-top: 0.4rem;"
				>
					Last updated:
					<time [attr.datetime]="lastUpdated">{{ lastUpdated }}</time>
				</p>
			</header>

			<section class="kody-card">
				<h2 class="kody-card-title">Who runs Kody</h2>
				<p class="kody-description">
					Kody at kody.codes is operated by Kent C. Dodds. Questions about these
					terms or the service can go to
					<kody-text-link tone="muted" href="mailto:support@kody.codes">
						support&#64;kody.codes
					</kody-text-link>
					.
				</p>
			</section>

			<section class="kody-card">
				<h2 class="kody-card-title">Your account</h2>
				<p class="kody-description">
					You are responsible for activity under your account, including agents
					and packages you connect or run. Keep credentials and secrets private.
					You must be at least 13 and legally able to agree to these terms. You
					may export or delete your account data from Account settings.
				</p>
			</section>

			<section class="kody-card">
				<h2 class="kody-card-title">Acceptable use</h2>
				<p class="kody-description">Do not use Kody to:</p>
				<ul class="kody-legal-list">
					<li>Send spam, phishing, or other abusive email</li>
					<li>
						Attack, scrape, or disrupt third-party systems without permission
					</li>
					<li>Probe or abuse other users&apos; accounts or data</li>
					<li>
						Circumvent plan limits, suspensions, or security controls —
						including by creating extra accounts or farming Free compute
					</li>
					<li>Host or distribute malware, or violate applicable law</li>
				</ul>
			</section>

			<section class="kody-card">
				<h2 class="kody-card-title">Your agent, your access</h2>
				<p class="kody-description">
					Kody provides code execution, packages, scheduled jobs, secrets,
					email, and integrations that you and your connected AI agents direct.
					Scope access deliberately, review packages before installing them, and
					revoke connections you no longer use.
				</p>
			</section>

			<section class="kody-card">
				<h2 class="kody-card-title">Plans, billing, and warranties</h2>
				<p class="kody-description">
					Published plan caps and pricing are listed on
					<kody-text-link tone="muted" href="/pricing">Pricing</kody-text-link>.
					The hosted service is provided as-is without warranties to the fullest
					extent permitted by law.
				</p>
			</section>
		</section>
	`,
})
export class TermsPageComponent {
	protected readonly lastUpdated = termsLastUpdated

	constructor() {
		applyStaticPublicHead('terms', '/terms')
	}
}
