import { ChangeDetectionStrategy, Component } from '@angular/core'
import { KodySiteLinkComponent } from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'
import { docHref } from '#universal/docs-nav.ts'
import { routes } from '#universal/routes.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

const BELIEFS = [
	{
		id: 'invisible-software',
		title: 'The best software is invisible.',
		body: 'People want problems solved, not another app to learn. Your team already has agents they like. Kody should make those agents better without asking anyone to open something new.',
		inProduct:
			'There is no Kody chat app. Your agent reaches Kody over MCP, and you keep working where you already work.',
		docSlug: 'what-is-kody',
		docLabel: 'What is Kody?',
	},
	{
		id: 'your-agent',
		title: 'Your agent is your choice.',
		body: 'Agents change fast, and people on the same team prefer different ones. Switching agents should not mean starting over, and one person’s pick should not decide everyone else’s.',
		inProduct:
			'Every agent you connect shares one account: the same memories, credentials, packages, and jobs. Org accounts let a whole team share that home.',
		docSlug: 'connect-your-agent',
		docLabel: 'Connect your agent',
	},
	{
		id: 'keys-stay-out',
		title: 'Keys belong out of the prompt.',
		body: 'An agent can be talked into anything that is in its context. A credential pasted into chat or a .env file is one bad instruction away from leaking.',
		inProduct:
			'No capability returns a credential, and there is deliberately no plaintext secret_get. Code uses keys by name, and Kody fills them in at the network boundary, only for hosts you approved.',
		docSlug: 'secrets',
		docLabel: 'Secrets',
	},
	{
		id: 'done-once',
		title: 'Work done once should stay done.',
		body: 'Asking an agent to redo the same task every morning spends tokens and invites drift. Once something works, it should keep working without a model deciding how to do it again.',
		inProduct:
			'Jobs, workflows, webhooks, and email run saved packages with no model in the loop. Kody runs no chat-model loop and bills no chat tokens.',
		docSlug: 'triggers',
		docLabel: 'Jobs, workflows, and webhooks',
	},
	{
		id: 'you-own-it',
		title: 'You own what your agents build.',
		body: 'The useful things your agents make should not be locked inside one vendor’s chat history or someone else’s runtime.',
		inProduct:
			'Packages are code in your account that you can open, change, schedule, and republish. Installing a public package gives you a fork you own. Kody itself is source-available under a license based on the Functional Source License, free for personal, family, nonprofit, and classroom use.',
		docSlug: 'package-sharing',
		docLabel: 'Sharing a package',
	},
] as const

/** Public What We Believe page (`/believe`). */
@Component({
	selector: 'kody-believe-page',
	imports: [KodySiteLinkComponent, KodyIntentPreloadDirective],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-believe-page {
			max-width: var(--article-measure, 43rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: clamp(2rem, 5vw, 3rem);
		}
		.kody-believe-head h1 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2.1rem, 5vw, 3rem);
			line-height: 1.06;
		}
		.kody-believe-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--spacing-xl, 2rem);
		}
		.kody-believe-item {
			display: grid;
			gap: var(--spacing-sm, 0.65rem);
		}
		.kody-believe-item h2 {
			margin: 0;
			font-family: var(--font-display);
			font-size: 1.4rem;
			display: flex;
			align-items: baseline;
			gap: 0.65rem;
		}
		.kody-believe-num {
			font-family: var(--font-mono);
			font-size: 0.85rem;
			color: var(--color-primary-text);
		}
		.kody-believe-product {
			margin: 0;
			padding: 0.85rem 1rem;
			border-left: 3px solid var(--color-primary);
			background: var(--color-primary-softest);
			color: var(--color-text);
			font-size: 0.94rem;
			line-height: 1.5;
		}
	`,
	template: `
		<article class="kody-believe-page" data-testid="believe-page">
			<header class="kody-believe-head">
				<h1>What we believe</h1>
				<p class="kody-description" style="font-size: 1.08rem;">
					Kody is the shared cloud behind your team&rsquo;s agents. These are
					the beliefs that shape it, and where each one shows up in the product
					today.
				</p>
			</header>

			<ol class="kody-believe-list">
				@for (belief of beliefs; track belief.id; let idx = $index) {
					<li class="kody-believe-item">
						<h2 [id]="belief.id">
							<span class="kody-believe-num" aria-hidden="true">
								{{ formatIndex(idx) }}
							</span>
							{{ belief.title }}
						</h2>
						<p class="kody-description">{{ belief.body }}</p>
						<p class="kody-believe-product">
							<strong>In the product: </strong>{{ belief.inProduct }}
							<kody-site-link
								[href]="docUrl(belief.docSlug)"
								[kodyPreload]="docUrl(belief.docSlug)"
							>
								{{ belief.docLabel }}
							</kody-site-link>
						</p>
					</li>
				}
			</ol>

			<p style="margin: 0;">
				<kody-site-link [href]="homeHref" [kodyPreload]="homeHref">
					← Home
				</kody-site-link>
			</p>
		</article>
	`,
})
export class BelievePageComponent {
	protected readonly beliefs = BELIEFS
	protected readonly homeHref = routes.home.href()

	constructor() {
		applyStaticPublicHead('believe', '/believe')
	}

	protected formatIndex(index: number): string {
		return String(index + 1).padStart(2, '0')
	}

	protected docUrl(slug: string): string {
		return docHref(slug)
	}
}
