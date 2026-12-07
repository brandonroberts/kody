import { ChangeDetectionStrategy, Component } from '@angular/core'
import { KodySiteLinkComponent } from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'
import { docHref } from '#universal/docs-nav.ts'
import { formatMinJobInterval, planLimits } from '#universal/plans.ts'
import { routes } from '#universal/routes.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

const count = new Intl.NumberFormat('en-US')
const freeLimits = planLimits.free

const FAQ_ITEMS = [
	{
		id: 'replace-agents',
		question: 'Does Kody replace Claude, Cursor, ChatGPT, or Codex?',
		paragraphs: [
			'No. Kody is not a chat app and does not replace those products. You connect the agent you already use (Claude, ChatGPT, Cursor, Codex, or any other MCP-capable host) to your Kody account.',
			'That agent gains durable capabilities that outlive the conversation: memory, credentials, saved code, schedules, and execution. You keep talking to the agent you already pay for.',
		],
		link: { label: 'What is Kody?', href: docHref('what-is-kody') },
	},
	{
		id: 'inference',
		question: 'Does Kody call a model / make inference calls?',
		paragraphs: [
			'Kody does not run its own agent loop and does not bill for chat tokens. Your connected agent does the thinking. Kody holds the result so the work can run again without another model in the loop.',
			'Search indexing uses a small embedding model. That is not a chat model and is not billed as inference.',
		],
	},
	{
		id: 'package-prompt-memory',
		question: 'What is a package vs a prompt vs a memory?',
		paragraphs: [
			'Kody does not treat prompts as a saved artifact. A prompt is what you type into your agent.',
			'A package is reusable saved code your agent writes and improves over time. Unlike a one-off execute, it lives in a repo and can expose exports, scheduled jobs, inbound webhooks, and even a small web app.',
			'Use memory sparingly for durable facts that don’t have a better home, like a project nickname. Put repeatable behavior in the package’s code and docs so workflows run reliably.',
		],
	},
	{
		id: 'free-plan',
		question: 'What is included in the Free plan?',
		paragraphs: [
			`The Free plan ($0, no card required) includes the full Kody factory: up to ${count.format(freeLimits.maxSavedPackages)} saved packages, ${count.format(freeLimits.maxScheduledJobs)} scheduled jobs (as fast as every ${formatMinJobInterval(freeLimits.minJobIntervalMs)}), ${count.format(freeLimits.maxSecrets)} secrets, and ${count.format(freeLimits.maxRepos)} connected repos.`,
		],
		link: { label: 'See full Pricing & limits', href: routes.pricing.href() },
	},
	{
		id: 'secrets-safety',
		question: 'Can my agent read my API keys or OAuth tokens?',
		paragraphs: [
			'No. Kody has deliberately no plaintext secret_get capability. Packages and execute calls reference secrets by name, and Kody injects them at the network boundary only for destination hosts you explicitly approved.',
		],
		link: { label: 'Read the secrets docs', href: docHref('secrets') },
	},
	{
		id: 'community-sharing',
		question: 'How does publishing and forking in Community work?',
		paragraphs: [
			'Publishing a package puts a pinned snapshot in the public catalog. Installing or forking creates a copy in your own workspace that you own, inspect, and adapt with your agent.',
		],
		link: { label: 'Browse Community', href: routes.community.href() },
	},
] as const

/** Public FAQ page (`/faq`). */
@Component({
	selector: 'kody-faq-page',
	imports: [KodySiteLinkComponent, KodyIntentPreloadDirective],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-faq-page {
			max-width: var(--layout-max-narrow, 48rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: clamp(1.75rem, 4vw, 2.75rem);
		}
		.kody-faq-head h1 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2.1rem, 5vw, 3rem);
			line-height: 1.08;
		}
		.kody-faq-list {
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.kody-faq-card {
			padding: var(--spacing-md, 1rem) var(--spacing-lg, 1.25rem);
		}
	`,
	template: `
		<section class="kody-faq-page" data-testid="faq-page">
			<header class="kody-faq-head">
				<h1>Frequently asked questions</h1>
				<p class="kody-description" style="font-size: 1.08rem;">
					Straight answers on how Kody works with your agents, credentials,
					packages, and plans.
				</p>
			</header>

			<div class="kody-faq-list">
				@for (item of items; track item.id) {
					<div class="kody-surface-card kody-faq-card" [id]="item.id">
						<details
							class="kody-native-disclosure"
							[attr.data-faq]="item.id"
							[open]="true"
						>
							<summary>{{ item.question }}</summary>
							<div>
								@for (p of item.paragraphs; track p) {
									<p>{{ p }}</p>
								}
								@if ('link' in item && item.link) {
									<p>
										<kody-site-link
											[href]="item.link.href"
											[kodyPreload]="item.link.href"
										>
											{{ item.link.label }} →
										</kody-site-link>
									</p>
								}
							</div>
						</details>
					</div>
				}
			</div>
		</section>
	`,
})
export class FaqPageComponent {
	protected readonly items = FAQ_ITEMS

	constructor() {
		applyStaticPublicHead('faq', '/faq')
	}
}
