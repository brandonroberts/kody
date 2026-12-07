import { ChangeDetectionStrategy, Component } from '@angular/core'
import {
	KodyButtonComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'
import { docHref } from '#universal/docs-nav.ts'
import {
	primitiveCards,
	primitiveFeatureHref,
} from '#universal/primitive-cards.ts'
import { publicSignupPrimaryCta } from '#universal/public-signup-copy.ts'
import { ALL_FEATURE_SLUGS, FEATURE_PAGES } from './features-data.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

/**
 * Features overview (`/features`).
 */
@Component({
	selector: 'kody-features-overview-page',
	imports: [
		KodyButtonComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-features-page {
			max-width: var(--layout-max-extended, 72rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: clamp(2rem, 5vw, 3.5rem);
		}
		.kody-features-head {
			display: grid;
			gap: var(--spacing-md, 1rem);
			max-width: 44rem;
		}
		.kody-features-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2.2rem, 5vw, 3.3rem);
			line-height: 1.06;
			letter-spacing: -0.028em;
		}
		.kody-features-head p {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 1.08rem;
			line-height: 1.55;
		}
		.kody-features-grid {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(17.5rem, 1fr));
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-feature-card {
			display: grid;
			gap: var(--spacing-sm, 0.65rem);
			padding: var(--spacing-lg, 1.5rem);
			text-decoration: none;
			color: inherit;
			align-content: start;
		}
		.kody-feature-eyebrow {
			margin: 0;
			font-size: 0.78rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-primary-text);
		}
		.kody-feature-title {
			margin: 0;
			font-family: var(--font-display);
			font-size: 1.25rem;
			line-height: 1.2;
		}
	`,
	template: `
		<section class="kody-features-page" data-testid="features-page">
			<header class="kody-features-head">
				<p class="kody-feature-eyebrow">Features</p>
				<h1>The cloud primitives your AI agents share.</h1>
				<p>
					Give Claude, Cursor, ChatGPT, Codex, and every other MCP host one
					durable home for memory, packages, triggers, credentials, apps, and
					collaborative files.
				</p>
				<div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
					<kody-button [href]="cta.href" variant="primary" size="lg">
						{{ cta.label }}
					</kody-button>
					<kody-button
						[href]="whatIsKodyHref"
						[kodyPreload]="whatIsKodyHref"
						variant="secondary"
						size="lg"
					>
						Read What is Kody?
					</kody-button>
				</div>
			</header>

			<section style="display: grid; gap: var(--spacing-md, 1rem);">
				<h2 class="kody-card-title" style="font-size: 1.4rem;">
					Core primitives
				</h2>
				<div class="kody-features-grid">
					@for (card of primaryCards; track card.id) {
						<kody-site-link
							[href]="cardHref(card.id)"
							[kodyPreload]="cardHref(card.id)"
							linkClass="kody-surface-card kody-surface-card--interactive kody-feature-card"
						>
							<p class="kody-feature-eyebrow">{{ card.name }}</p>
							<h3 class="kody-feature-title">{{ card.title }}</h3>
							<p class="kody-description">{{ card.body }}</p>
						</kody-site-link>
					}
				</div>
			</section>

			<section style="display: grid; gap: var(--spacing-md, 1rem);">
				<h2 class="kody-card-title" style="font-size: 1.4rem;">
					More workspace capabilities
				</h2>
				<div class="kody-features-grid">
					@for (item of extendedFeatures; track item.slug) {
						<kody-site-link
							[href]="'/features/' + item.slug"
							[kodyPreload]="'/features/' + item.slug"
							linkClass="kody-surface-card kody-surface-card--interactive kody-feature-card"
						>
							<p class="kody-feature-eyebrow">{{ item.eyebrow }}</p>
							<h3 class="kody-feature-title">{{ item.title }}</h3>
							<p class="kody-description">{{ item.lead }}</p>
						</kody-site-link>
					}
				</div>
			</section>
		</section>
	`,
})
export class FeaturesOverviewPageComponent {
	protected readonly primaryCards = primitiveCards
	protected readonly extendedFeatures = ALL_FEATURE_SLUGS.filter(
		(slug) =>
			!['memory', 'packages', 'triggers', 'credentials', 'apps'].includes(slug),
	).map((slug) => FEATURE_PAGES[slug])
	protected readonly cta = publicSignupPrimaryCta()
	protected readonly whatIsKodyHref = docHref('what-is-kody')

	constructor() {
		applyStaticPublicHead('features', '/features')
	}

	protected cardHref(id: (typeof primitiveCards)[number]['id']): string {
		return primitiveFeatureHref(id)
	}
}
