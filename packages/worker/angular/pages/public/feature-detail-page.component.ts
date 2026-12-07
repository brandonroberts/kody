import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import {
	injectPageQuery,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import { publicSignupPrimaryCta } from '#universal/public-signup-copy.ts'
import {
	FEATURE_PAGES,
	featureDocHref,
	type FeatureSlug,
} from './features-data.ts'
import {
	applyStaticPublicHead,
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

/**
 * Detail page for `/features/*` (including `/features/files` which loads
 * `public/loadFilesFeature` RPC for authenticated CTA state).
 */
@Component({
	selector: 'kody-feature-detail-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-feature-detail {
			max-width: var(--layout-max-content, 64rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: clamp(2rem, 5vw, 3rem);
		}
		.kody-feature-detail-head {
			display: grid;
			gap: var(--spacing-md, 1rem);
			max-width: 44rem;
		}
		.kody-feature-detail-eyebrow {
			margin: 0;
			font-size: 0.8rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-primary-text);
		}
		.kody-feature-detail-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2.1rem, 5vw, 3.2rem);
			line-height: 1.08;
			letter-spacing: -0.028em;
		}
		.kody-feature-detail-head p {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 1.08rem;
			line-height: 1.55;
		}
		.kody-feature-highlights {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-feature-related {
			display: flex;
			flex-wrap: wrap;
			gap: var(--spacing-sm, 0.75rem);
		}
	`,
	template: `
		<article
			class="kody-feature-detail"
			[attr.data-testid]="'feature-' + feature().slug + '-page'"
		>
			<kody-site-link href="/features" [kodyPreload]="'/features'">
				← All features
			</kody-site-link>

			@if (feature().canonicalFeature; as canonical) {
				<kody-alert tone="info">
					This capability is unified under
					<kody-site-link
						[href]="'/features/' + canonical"
						[kodyPreload]="'/features/' + canonical"
					>
						Kody {{ canonical }}
					</kody-site-link>
					.
				</kody-alert>
			}

			<header class="kody-feature-detail-head">
				<p class="kody-feature-detail-eyebrow">{{ feature().eyebrow }}</p>
				<h1>{{ feature().title }}</h1>
				<p>{{ feature().lead }}</p>
				<div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
					@if (isFilesFeature() && filesLoggedIn()) {
						<kody-button
							href="/account/organizations"
							variant="primary"
							size="lg"
						>
							Open your workspace files
						</kody-button>
					} @else {
						<kody-button [href]="cta.href" variant="primary" size="lg">
							{{ cta.label }}
						</kody-button>
					}
					<kody-button
						[href]="docUrl()"
						[kodyPreload]="docUrl()"
						variant="secondary"
						size="lg"
					>
						{{ feature().docLabel }}
					</kody-button>
				</div>
			</header>

			<section class="kody-feature-highlights">
				@for (item of feature().highlights; track item.title) {
					<div class="kody-card">
						<h2 class="kody-card-title">{{ item.title }}</h2>
						<p class="kody-description">{{ item.body }}</p>
					</div>
				}
			</section>

			<section style="display: grid; gap: var(--spacing-sm, 0.75rem);">
				<h2 class="kody-card-title">Related features</h2>
				<div class="kody-feature-related">
					@for (rel of relatedFeatures(); track rel.slug) {
						<kody-button
							[href]="'/features/' + rel.slug"
							[kodyPreload]="'/features/' + rel.slug"
							variant="secondary"
							size="sm"
						>
							{{ rel.eyebrow }}
						</kody-button>
					}
				</div>
			</section>
		</article>
	`,
})
export class FeatureDetailPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly queries = injectPublicQueries()

	protected readonly slug = computed<FeatureSlug>(
		() =>
			(this.route.snapshot.data['featureSlug'] as FeatureSlug | undefined) ??
			'packages',
	)
	protected readonly feature = computed(() => FEATURE_PAGES[this.slug()])
	protected readonly isFilesFeature = computed(() => this.slug() === 'files')

	private readonly filesFeatureQuery = injectPageQuery(() => ({
		...this.queries.loadFilesFeature(safeActorKey(), undefined),
		enabled: this.isFilesFeature(),
	}))

	protected readonly filesLoggedIn = computed(
		() => this.filesFeatureQuery.data()?.loggedIn === true,
	)

	protected readonly docUrl = computed(() =>
		featureDocHref(this.feature().docSlug),
	)

	protected readonly relatedFeatures = computed(() =>
		this.feature().related.map((slug) => FEATURE_PAGES[slug]),
	)

	protected readonly cta = publicSignupPrimaryCta()

	constructor() {
		const slug = this.slug()
		const content = FEATURE_PAGES[slug]
		if (slug === 'files') {
			syncPublicQueryHead({
				headSignal: computed(() => this.filesFeatureQuery.data()?.head),
				errorSignal: this.filesFeatureQuery.error,
				fallbackKey: 'featureFiles',
				fallbackPathname: () => '/features/files',
			})
		} else {
			applyStaticPublicHead(content.headKey, `/features/${slug}`)
		}
	}
}
