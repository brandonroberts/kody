import { ChangeDetectionStrategy, Component } from '@angular/core'
import {
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'
import { buildWithAgentPrompt } from '#universal/build-with-agent.ts'
import { routes } from '#universal/routes.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

const BUSINESS_PILLARS = [
	{
		title: 'Shared team workspace, individual agent choice',
		body: 'Let every engineer or analyst use Claude, Cursor, ChatGPT, or Codex while sharing one organization repo, package registry, and team memory.',
	},
	{
		title: 'Role-based grants & scoped agent profiles',
		body: 'Control exactly which people, teams, and agent profiles can manage credentials, approve package capabilities, or invoke production workflows.',
	},
	{
		title: 'Zero secrets leaked into chat transcripts',
		body: 'Keep API keys and OAuth tokens in encrypted vaults with host allowlists and approval workflows so credentials never enter model prompts.',
	},
	{
		title: 'Auditability & deterministic reruns',
		body: 'Every package run, approval, and webhook invocation is logged, and scheduled automations execute saved code without chat-token drift.',
	},
] as const

/** Business & Agencies landing page (`/for/business`). */
@Component({
	selector: 'kody-business-page',
	imports: [
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-business-page {
			max-width: var(--layout-max-extended, 72rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: clamp(2rem, 5vw, 3.5rem);
		}
		.kody-business-head {
			display: grid;
			gap: var(--spacing-md, 1rem);
			max-width: 46rem;
		}
		.kody-business-eyebrow {
			margin: 0;
			font-size: 0.8rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-primary-text);
		}
		.kody-business-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2.2rem, 5vw, 3.4rem);
			line-height: 1.06;
			letter-spacing: -0.028em;
		}
		.kody-business-head p {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 1.1rem;
			line-height: 1.55;
		}
		.kody-business-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr));
			gap: var(--spacing-lg, 1.5rem);
		}
	`,
	template: `
		<section class="kody-business-page" data-testid="business-page">
			<header class="kody-business-head">
				<p class="kody-business-eyebrow">Kody for Business &amp; Agencies</p>
				<h1>Give your whole team one governed cloud behind every AI agent.</h1>
				<p>
					Stop scattering automations across personal laptops, chat histories,
					and untracked .env files. Kody gives teams shared git-backed packages,
					governed credentials, scoped agent profiles, and reliable triggers.
				</p>
				<div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
					<kody-button
						href="mailto:kody@kody.codes"
						variant="primary"
						size="lg"
					>
						Talk with us
					</kody-button>
					<kody-copy-text-button
						[value]="businessPrompt"
						idleLabel="Copy team setup prompt"
						copiedLabel="Prompt copied"
						variant="secondary"
					/>
					<kody-button
						[href]="pricingHref"
						[kodyPreload]="pricingHref"
						variant="ghost"
						size="lg"
					>
						Compare plans
					</kody-button>
				</div>
			</header>

			<section class="kody-business-grid">
				@for (pillar of pillars; track pillar.title) {
					<div class="kody-card">
						<h2 class="kody-card-title">{{ pillar.title }}</h2>
						<p class="kody-description">{{ pillar.body }}</p>
					</div>
				}
			</section>

			<div
				class="kody-surface-card"
				style="padding: var(--spacing-xl, 2rem); display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 1rem;"
			>
				<div>
					<h2 class="kody-card-title">Ready to pilot Kody with your team?</h2>
					<p class="kody-description">
						Email
						<kody-site-link href="mailto:kody@kody.codes">
							kody&#64;kody.codes
						</kody-site-link>
						to discuss higher limits, org onboarding, or custom requirements.
					</p>
				</div>
				<kody-button
					[href]="caseStudiesHref"
					[kodyPreload]="caseStudiesHref"
					variant="secondary"
				>
					Read builder stories
				</kody-button>
			</div>
		</section>
	`,
})
export class BusinessPageComponent {
	protected readonly pillars = BUSINESS_PILLARS
	protected readonly pricingHref = routes.pricing.href()
	protected readonly caseStudiesHref = routes.caseStudies.href()
	protected readonly businessPrompt = buildWithAgentPrompt({
		business: true,
		onboardingPage: false,
	})

	constructor() {
		applyStaticPublicHead('business', '/for/business')
	}
}
