import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	KodyButtonComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'
import { trackAcquisitionOnboardingClick } from '#client/acquisition-analytics.ts'
import { docHref } from '#universal/docs-nav.ts'
import { routes } from '#universal/routes.ts'
import {
	ACQUISITION_PAGES,
	type AcquisitionPageKey,
} from './acquisition-data.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

/**
 * Shared acquisition/compare/integration landing page component backing:
 * `/use-cases`, `/use-cases/*`, `/compare/composio-alternatives`,
 * `/compare/n8n-alternatives`, `/integrations/claude`, `/integrations/gmail`,
 * and `/integrations/slack`.
 */
@Component({
	selector: 'kody-acquisition-page',
	imports: [
		KodyButtonComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-acq-page {
			max-width: var(--layout-max-content, 64rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: clamp(2rem, 5vw, 3rem);
		}
		.kody-acq-head {
			display: grid;
			gap: var(--spacing-md, 1rem);
			max-width: 44rem;
		}
		.kody-acq-eyebrow {
			margin: 0;
			font-size: 0.8rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-primary-text);
		}
		.kody-acq-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2.1rem, 5vw, 3.2rem);
			line-height: 1.08;
			letter-spacing: -0.028em;
		}
		.kody-acq-head p {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 1.08rem;
			line-height: 1.55;
		}
		.kody-acq-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr));
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-acq-related-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.kody-acq-related-card {
			display: grid;
			gap: 0.35rem;
			padding: var(--spacing-md, 1rem);
			text-decoration: none;
			color: inherit;
		}
	`,
	template: `
		<article
			class="kody-acq-page"
			[attr.data-acquisition-page]="page().key"
			[attr.data-testid]="'acquisition-' + page().key"
			(click)="onPageClick($event)"
		>
			<header class="kody-acq-head">
				<p class="kody-acq-eyebrow">{{ page().eyebrow }}</p>
				<h1>{{ page().title }}</h1>
				<p>{{ page().description }}</p>
				<div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
					<kody-button [href]="onboardingHref" variant="primary" size="lg">
						Get started free
					</kody-button>
					<kody-button
						[href]="connectDocHref"
						[kodyPreload]="connectDocHref"
						variant="secondary"
						size="lg"
					>
						Read the docs
					</kody-button>
				</div>
			</header>

			<section class="kody-acq-grid">
				@for (section of page().sections; track section.heading) {
					<div class="kody-card">
						<h2 class="kody-card-title">{{ section.heading }}</h2>
						<p class="kody-description">{{ section.body }}</p>
					</div>
				}
			</section>

			<section style="display: grid; gap: var(--spacing-md, 1rem);">
				<h2 class="kody-card-title">Explore more</h2>
				<div class="kody-acq-related-grid">
					@for (rel of relatedPages(); track rel.key) {
						<kody-site-link
							[href]="rel.path"
							[kodyPreload]="rel.path"
							linkClass="kody-surface-card kody-surface-card--interactive kody-acq-related-card"
						>
							<p class="kody-acq-eyebrow">{{ rel.eyebrow }}</p>
							<strong style="font-size: 1.02rem;">{{ rel.title }}</strong>
							<p class="kody-description" style="font-size: 0.9rem;">
								{{ rel.description }}
							</p>
						</kody-site-link>
					}
				</div>
			</section>
		</article>
	`,
})
export class AcquisitionPageComponent {
	private readonly route = inject(ActivatedRoute)

	protected readonly pageKey = computed<AcquisitionPageKey>(
		() =>
			(this.route.snapshot.data['pageKey'] as AcquisitionPageKey | undefined) ??
			'useCases',
	)
	protected readonly page = computed(() => ACQUISITION_PAGES[this.pageKey()])
	protected readonly relatedPages = computed(() =>
		this.page().relatedKeys.map((key) => ACQUISITION_PAGES[key]),
	)
	protected readonly onboardingHref = routes.onboarding.href()
	protected readonly connectDocHref = docHref('connect-your-agent')

	constructor() {
		const page = this.page()
		applyStaticPublicHead(page.headKey, page.path)
	}

	protected onPageClick(event: MouseEvent): void {
		const target = event.target instanceof Element ? event.target : null
		if (target?.closest('a')?.getAttribute('href') === '/onboarding') {
			trackAcquisitionOnboardingClick(this.pageKey())
		}
	}
}
