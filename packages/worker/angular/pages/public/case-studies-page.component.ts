import { ChangeDetectionStrategy, Component } from '@angular/core'
import { KodySiteLinkComponent } from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'
import {
	caseStudies,
	caseStudyAttribution,
	type CaseStudy,
} from '#universal/case-studies.ts'
import { routes } from '#universal/routes.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

/** Public Case Studies page (`/case-studies`). */
@Component({
	selector: 'kody-case-studies-page',
	imports: [KodySiteLinkComponent, KodyIntentPreloadDirective],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-cases-page {
			max-width: var(--article-measure, 43rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: clamp(2rem, 5vw, 3rem);
		}
		.kody-cases-head h1 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2.1rem, 5vw, 3rem);
			line-height: 1.08;
		}
		.kody-case-item {
			display: grid;
			gap: var(--spacing-xs, 0.4rem);
		}
		.kody-case-item h2 {
			margin: 0;
			font-family: var(--font-display);
			font-size: 1.45rem;
		}
		.kody-case-quote {
			margin: var(--spacing-xs, 0.4rem) 0 0;
			padding-left: var(--spacing-md, 1rem);
			border-left: 3px solid var(--color-border);
			display: grid;
			gap: var(--spacing-sm, 0.75rem);
			color: var(--color-text);
			line-height: 1.6;
		}
		.kody-case-quote p {
			margin: 0;
		}
	`,
	template: `
		<article class="kody-cases-page" data-testid="case-studies-page">
			<header class="kody-cases-head">
				<h1>Case studies</h1>
				<p class="kody-description" style="font-size: 1.05rem;">
					Longer notes from people using Kody: how it shows up in their work, in
					their words. The same stories also live on the
					<kody-site-link [href]="blogStoryHref" [kodyPreload]="blogStoryHref">
						case studies blog post
					</kody-site-link>
					.
				</p>
			</header>

			<div style="display: grid; gap: clamp(2rem, 5vw, 3rem);">
				@for (study of studies; track study.id) {
					<section class="kody-case-item">
						<h2 [id]="study.id">
							@if (study.href) {
								<kody-site-link
									[href]="study.href"
									target="_blank"
									rel="noreferrer noopener"
								>
									{{ study.name }}
								</kody-site-link>
							} @else {
								{{ study.name }}
							}
						</h2>
						@if (attribution(study); as role) {
							<p class="kody-description">{{ role }}</p>
						}
						<blockquote class="kody-case-quote">
							@for (paragraph of paragraphs(study.body); track paragraph) {
								<p>{{ paragraph }}</p>
							}
						</blockquote>
					</section>
				}
			</div>

			<p style="margin: 0;">
				<kody-site-link [href]="homeHref" [kodyPreload]="homeHref">
					← Home
				</kody-site-link>
			</p>
		</article>
	`,
})
export class CaseStudiesPageComponent {
	protected readonly studies: ReadonlyArray<CaseStudy> = caseStudies
	protected readonly blogStoryHref = routes.blogPost.href({
		slug: 'early-kody-users',
	})
	protected readonly homeHref = routes.home.href()

	constructor() {
		applyStaticPublicHead('caseStudies', '/case-studies')
	}

	protected attribution(study: CaseStudy): string | null {
		return caseStudyAttribution(study)
	}

	protected paragraphs(body: string): ReadonlyArray<string> {
		return body.split(/\n\n+/).filter(Boolean)
	}
}
