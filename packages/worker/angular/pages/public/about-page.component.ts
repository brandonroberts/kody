import { ChangeDetectionStrategy, Component } from '@angular/core'
import { KodyTextLinkComponent } from '#angular/components/index.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

/** Public About page (`/about`). */
@Component({
	selector: 'kody-about-page',
	imports: [KodyTextLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-prose-page {
			max-width: 42rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-prose-page h1 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
	`,
	template: `
		<section class="kody-prose-page" data-testid="about-page">
			<header>
				<h1>About Kody</h1>
				<p class="kody-description" style="font-size: 1.08rem;">
					Kody is Your agents&apos; cloud: the memory, credentials, packages,
					jobs, and apps your AI agent keeps, portable across every MCP host.
				</p>
			</header>

			<p class="kody-description">
				You use Kody from the agent you already pay for — Cursor, ChatGPT,
				Claude, Codex, Copilot, Grok, or any other MCP-capable host. There is no
				separate Kody chat app. Kody does not run its own agent loop and does
				not bill for chat tokens. Your connected agent does the thinking; Kody
				holds the durable result so the work can run again without another model
				in the loop.
			</p>

			<p class="kody-description">
				Accounts work for individuals and teams (organizations, teams, and
				grants). Each account holds isolated packages, jobs, credentials,
				memories, email inboxes, and durable storage. The public MCP surface is
				two tools: <code>search</code> and <code>execute</code>. Connected
				agents also reach the same account over the HTTP Open API at
				api.kody.codes when you mint a scoped token.
			</p>

			<p class="kody-description">
				Kent C. Dodds operates the hosted service at kody.codes and is the data
				controller for that deployment. The project is open on
				<kody-text-link
					tone="muted"
					href="https://github.com/kody-hq/kody"
					target="_blank"
					rel="noreferrer noopener"
				>
					GitHub
				</kody-text-link>
				. A free plan is available with no card required to start; plan caps and
				paid options are on
				<kody-text-link tone="muted" href="/pricing">Pricing</kody-text-link>.
				Privacy, retention, and subprocessors are described on
				<kody-text-link tone="muted" href="/privacy">Privacy</kody-text-link>.
			</p>

			<p class="kody-description">
				Want the capability tour before connecting? Read
				<kody-text-link tone="muted" href="/docs/what-is-kody">
					What is Kody?
				</kody-text-link>
				or the compact index at
				<kody-text-link tone="muted" href="/llms.txt">/llms.txt</kody-text-link
				>. Questions and support channels are listed on
				<kody-text-link tone="muted" href="/contact">Contact</kody-text-link>.
			</p>
		</section>
	`,
})
export class AboutPageComponent {
	constructor() {
		applyStaticPublicHead('about', '/about')
	}
}
