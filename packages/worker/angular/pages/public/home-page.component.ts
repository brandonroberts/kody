import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
	KodySiteLinkComponent,
	publicAsset,
} from '#angular/components/index.ts'
import {
	injectPageQuery,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import {
	accountDeletedConfirmationMessage,
	isAccountDeletedHome,
} from '#universal/account-deletion-confirmation.ts'
import { buildWithAgentPrompt } from '#universal/build-with-agent.ts'
import { docHref } from '#universal/docs-nav.ts'
import { homeSoftwareApplicationJsonLdScriptText } from '#universal/home-json-ld.ts'
import {
	landingHeroChooserLabelEmphasis,
	landingHeroChooserLabelLead,
} from '#universal/landing-hero-copy.ts'
import {
	landingClosingBelieveLink,
	landingClosingHeadingEmphasis,
	landingClosingHeadingLead,
	landingClosingLead,
	landingCompareCaption,
	landingCompareWithItems,
	landingCompareWithoutItems,
	landingCompareWithTitle,
	landingCompareWithoutTitle,
	landingHeroHeadlineEmphasis,
	landingHeroHeadlineLead,
	landingHeroHeadlineTail,
	landingHeroPlugLine,
	landingHeroPrimaryCta,
	landingHeroSubhead,
	landingIsHeadingIs,
	landingIsHeadingIsNot,
	landingIsHeadingJoin,
	landingIsHeadingLead,
	landingIsItem,
	landingIsNotItems,
	landingPrimitivesIntroLead,
	landingPrimitivesMoreLead,
	landingPrimitivesMoreLink,
} from '#universal/landing-home-copy.ts'
import {
	landingTestimonials,
	landingTestimonialsStorySlug,
	testimonialAttribution,
	testimonialInitials,
	type LandingTestimonial,
} from '#universal/landing-testimonials.ts'
import {
	primitiveCards,
	primitiveFeatureHref,
} from '#universal/primitive-cards.ts'
import { routes } from '#universal/routes.ts'
import {
	pickWalkthroughHosts,
	type WalkthroughHost,
	type WalkthroughHostPick,
} from '#universal/walkthrough-hosts.ts'
import { withAgentHref, withAgents } from '#universal/with-agents.ts'
import {
	injectPublicQueries,
	publicArtAttrs,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

const ECOSYSTEM_STEPS = [
	{
		kicker: 'Repos',
		title: 'Team git',
		note: 'Shared repos your agents write.',
	},
	{
		kicker: 'Registry',
		title: 'Team npm',
		note: 'Packages anyone can run.',
	},
	{
		kicker: 'Share',
		title: 'Community',
		note: 'Fork public, publish yours.',
	},
] as const

const ECOSYSTEM_TRIGGERS = ['Webhook', 'Cron', 'HTTP', 'App'] as const

/**
 * Kody public homepage (`/`).
 * Full SSR-readable marketing HTML backed by `public/loadHome` via `injectPageQuery`,
 * with `DocumentHeadService` canonical/OG/SoftwareApplication JSON-LD metadata.
 */
@Component({
	selector: 'kody-home-page',
	imports: [
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-home-primitives {
			max-width: var(--layout-max-extended, 72rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem);
			display: grid;
			gap: var(--spacing-xl, 2rem);
		}
		.kody-home-primitives-intro {
			margin: 0;
			max-width: 44rem;
			font-size: 1.05rem;
			line-height: 1.55;
			color: var(--color-text-muted);
		}
		.kody-home-primitives-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(15.5rem, 1fr));
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-home-primitive-card {
			display: grid;
			gap: var(--spacing-sm, 0.75rem);
			padding: var(--spacing-lg, 1.5rem);
			text-decoration: none;
			color: inherit;
		}
		.kody-home-primitive-kicker {
			font-size: 0.78rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-primary-text);
			margin: 0;
		}
		.kody-home-primitive-title {
			margin: 0;
			font-family: var(--font-display);
			font-size: 1.25rem;
			font-weight: 720;
			line-height: 1.2;
		}
		.kody-home-primitive-body {
			margin: 0;
			color: var(--color-text-muted);
			font-size: 0.94rem;
			line-height: 1.5;
		}
		.kody-home-agents-strip {
			display: flex;
			flex-wrap: wrap;
			justify-content: center;
			gap: 0.5rem;
			list-style: none;
			margin: 0;
			padding: 0;
		}
		.kody-home-agent-pill {
			display: inline-flex;
			align-items: center;
			gap: 0.45rem;
			padding: 0.4rem 0.75rem;
			border-radius: 999px;
			border: 1px solid var(--color-border-subtle);
			background: var(--color-surface);
			color: var(--color-text);
			text-decoration: none;
			font-size: 0.88rem;
			font-weight: 550;
		}
		.kody-home-agent-pill:hover {
			border-color: var(--color-primary);
		}
		.kody-home-walkthrough-box {
			display: grid;
			gap: var(--spacing-md, 1rem);
			padding: var(--spacing-xl, 2rem);
		}
		.kody-home-host-picker {
			display: flex;
			flex-wrap: wrap;
			gap: var(--spacing-sm, 0.75rem);
			align-items: center;
		}
		.kody-home-host-select {
			padding: 0.4rem 0.65rem;
			border-radius: var(--radius-md, 0.5rem);
			border: 1px solid var(--color-border);
			background: var(--color-surface);
			color: var(--color-text);
			font: inherit;
		}
		.kody-home-testimonials-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(18rem, 1fr));
			gap: var(--spacing-lg, 1.5rem);
			margin-top: var(--spacing-lg, 1.5rem);
		}
		.kody-home-testimonial-card {
			display: grid;
			gap: var(--spacing-md, 1rem);
			align-content: space-between;
			padding: var(--spacing-lg, 1.5rem);
		}
		.kody-home-testimonial-quote {
			margin: 0;
			font-size: 0.98rem;
			line-height: 1.55;
			color: var(--color-text);
		}
		.kody-home-testimonial-author {
			display: flex;
			align-items: center;
			gap: 0.75rem;
		}
		.kody-home-testimonial-avatar {
			width: 2.5rem;
			height: 2.5rem;
			border-radius: 999px;
			object-fit: cover;
			flex-shrink: 0;
			background: var(--color-primary-soft);
			display: inline-flex;
			align-items: center;
			justify-content: center;
			font-weight: 700;
			font-size: 0.85rem;
			color: var(--color-primary-text);
		}
		.kody-home-testimonial-name {
			font-weight: 650;
			color: var(--color-text);
			text-decoration: none;
		}
		.kody-home-testimonial-meta {
			font-size: 0.84rem;
			color: var(--color-text-muted);
		}
		.kody-home-videos-grid {
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.kody-home-video-player {
			display: grid;
			gap: var(--spacing-sm, 0.75rem);
			padding: var(--spacing-lg, 1.5rem);
		}
		.kody-home-video-chooser {
			display: flex;
			flex-wrap: wrap;
			gap: var(--spacing-sm, 0.75rem);
		}
	`,
	template: `
		<div data-testid="home-page">
			@if (showAccountDeleted()) {
				<p
					role="status"
					data-testid="account-deleted-notice"
					class="landing-account-deleted"
				>
					{{ accountDeletedMessage }}
				</p>
			}

			<section class="landing-hero">
				<div class="landing-hero-intro">
					<h1 class="landing-hero-title">
						{{ heroHeadlineLead }}<em>{{ heroHeadlineEmphasis }}</em
						>{{ heroHeadlineTail }}
					</h1>
					<h2 class="landing-hero-subhead">{{ heroSubhead }}</h2>

					<div class="landing-agents-row">
						<ul class="kody-home-agents-strip" aria-label="Supported AI agents">
							@for (agent of orderedAgents(); track agent.slug) {
								<li>
									<kody-site-link
										[href]="agentHref(agent.slug)"
										[kodyPreload]="agentHref(agent.slug)"
										linkClass="kody-home-agent-pill"
									>
										{{ agent.name }}
									</kody-site-link>
								</li>
							}
						</ul>
					</div>

					<div class="landing-hero-actions">
						<kody-copy-text-button
							[value]="connectPrompt"
							[idleLabel]="heroPrimaryCta"
							copiedLabel="Prompt copied"
							variant="primary"
						/>
						<kody-button
							[href]="connectDocHref"
							[kodyPreload]="connectDocHref"
							variant="secondary"
							size="lg"
						>
							Read the connect guide
						</kody-button>
					</div>
				</div>

				<p class="landing-hero-plug">{{ heroPlugLine }}</p>

				<div class="landing-compare">
					<div class="landing-compare-col landing-compare-col-without">
						<h3 id="compare-without-title" class="landing-compare-title">
							{{ compareWithoutTitle }}
						</h3>
						<ul
							aria-labelledby="compare-without-title"
							class="landing-compare-list"
						>
							@for (item of compareWithoutItems; track item) {
								<li class="landing-compare-item">
									<span class="landing-compare-mark" aria-hidden="true">
										<svg viewBox="0 0 16 16">
											<path d="M5 5l6 6M11 5l-6 6" />
										</svg>
									</span>
									{{ item }}
								</li>
							}
						</ul>
					</div>
					<div class="landing-compare-arrows" aria-hidden="true">
						@for (item of compareWithoutItems; track item) {
							<span class="landing-compare-arrow">
								<svg viewBox="0 0 16 16">
									<path d="M3 8h10M9 4l4 4-4 4" />
								</svg>
							</span>
						}
					</div>
					<div class="landing-compare-col landing-compare-col-with">
						<h3 id="compare-with-title" class="landing-compare-title">
							{{ compareWithTitle }}
						</h3>
						<ul
							aria-labelledby="compare-with-title"
							class="landing-compare-list"
						>
							@for (item of compareWithItems; track item) {
								<li class="landing-compare-item">
									<span class="landing-compare-mark" aria-hidden="true">
										<svg viewBox="0 0 16 16">
											<path d="M3.5 8.5l3 3 6-7" />
										</svg>
									</span>
									{{ item }}
								</li>
							}
						</ul>
					</div>
				</div>
				<p class="landing-compare-caption">{{ compareCaption }}</p>
			</section>

			<section aria-labelledby="primitives-title" class="kody-home-primitives">
				<div>
					<h2 id="primitives-title" class="landing-section-heading">
						Five primitives your agents share
					</h2>
					<p class="kody-home-primitives-intro">
						{{ primitivesIntroLead }}
						{{ primitivesMoreLead }}
						<kody-site-link
							[href]="whatIsKodyHref"
							[kodyPreload]="whatIsKodyHref"
							linkClass="landing-inline-link"
						>
							{{ primitivesMoreLink }}
						</kody-site-link>
					</p>
				</div>
				<div class="kody-home-primitives-grid">
					@for (card of cards; track card.id) {
						<kody-site-link
							[href]="featureHref(card.id)"
							[kodyPreload]="featureHref(card.id)"
							linkClass="kody-surface-card kody-surface-card--interactive kody-home-primitive-card"
						>
							<p class="kody-home-primitive-kicker">{{ card.name }}</p>
							<h3 class="kody-home-primitive-title">{{ card.title }}</h3>
							<p class="kody-home-primitive-body">{{ card.body }}</p>
						</kody-site-link>
					}
				</div>
			</section>

			<section aria-labelledby="is-title" class="landing-vs">
				<h2 id="is-title" class="landing-section-heading">
					{{ isHeadingLead }}<em>{{ isHeadingIs }}</em
					>{{ isHeadingJoin }}<em>{{ isHeadingIsNot }}</em>
				</h2>
				<ul class="landing-vs-list">
					@for (item of isNotItems; track item.kicker) {
						<li class="landing-vs-item">
							<span class="landing-vs-mark" aria-hidden="true">
								<svg viewBox="0 0 16 16">
									<path d="M5 5l6 6M11 5l-6 6" />
								</svg>
							</span>
							<div>
								<p class="landing-vs-kicker">{{ item.kicker }}</p>
								<p class="landing-vs-body">{{ item.body }}</p>
							</div>
						</li>
					}
					<li class="landing-vs-item landing-vs-item-is">
						<span class="landing-vs-mark" aria-hidden="true">
							<svg viewBox="0 0 16 16">
								<path d="M3.5 8.5l3 3 6-7" />
							</svg>
						</span>
						<div>
							<p class="landing-vs-kicker">{{ isItem.kicker }}</p>
							<p class="landing-vs-body">{{ isItem.body }}</p>
						</div>
					</li>
				</ul>
			</section>

			<section aria-labelledby="walkthrough-title" class="landing-proof">
				<div class="kody-surface-card kody-home-walkthrough-box">
					<h2 id="walkthrough-title" class="landing-section-heading">
						Built in one agent. Run from another.
					</h2>
					<div class="kody-home-host-picker">
						<label>
							Build with
							<select
								class="kody-home-host-select"
								[value]="selectedHosts().coding.id"
								(change)="setCodingHost($any($event.target).value)"
							>
								@for (host of selectedHosts().codingRow; track host.id) {
									<option [value]="host.id">{{ host.label }}</option>
								}
							</select>
						</label>
						<label>
							Run later from
							<select
								class="kody-home-host-select"
								[value]="selectedHosts().invoke.id"
								(change)="setInvokeHost($any($event.target).value)"
							>
								@for (host of selectedHosts().chatRow; track host.id) {
									<option [value]="host.id">{{ host.label }}</option>
								}
							</select>
						</label>
					</div>
					<p class="kody-description">
						Build a package once in {{ selectedHosts().coding.label }} with
						credentialed API access, then invoke it on a schedule or straight
						from {{ selectedHosts().invoke.label }} — same account, same
						secrets, zero re-explanation.
					</p>
					<div>
						<kody-button
							[href]="howKodyWorksHref"
							[kodyPreload]="howKodyWorksHref"
							variant="secondary"
						>
							Walk through how Kody works
						</kody-button>
					</div>
				</div>
			</section>

			<section
				aria-labelledby="testimonials-title"
				class="landing-testimonials"
			>
				<h2 id="testimonials-title" class="landing-section-heading">
					What early builders say
				</h2>
				<p class="landing-testimonials-lead">
					A few notes from people already putting Kody to work with the agents
					they use every day.
				</p>
				<div class="kody-home-testimonials-grid">
					@for (entry of testimonials; track entry.name) {
						<figure
							class="kody-surface-card kody-home-testimonial-card"
							style="margin: 0;"
						>
							<blockquote class="kody-home-testimonial-quote">
								“{{ entry.quote }}”
							</blockquote>
							<figcaption class="kody-home-testimonial-author">
								@if (entry.photo) {
									<img
										[src]="asset(entry.photo)"
										[alt]="entry.name"
										width="40"
										height="40"
										loading="lazy"
										decoding="async"
										class="kody-home-testimonial-avatar"
									/>
								} @else {
									<span class="kody-home-testimonial-avatar" aria-hidden="true">
										{{ initials(entry.name) }}
									</span>
								}
								<div>
									<div>
										@if (entry.href) {
											<kody-site-link
												[href]="entry.href"
												target="_blank"
												rel="noreferrer noopener"
												linkClass="kody-home-testimonial-name"
											>
												{{ entry.name }}
											</kody-site-link>
										} @else {
											<span class="kody-home-testimonial-name">{{
												entry.name
											}}</span>
										}
									</div>
									@if (attribution(entry); as role) {
										<div class="kody-home-testimonial-meta">{{ role }}</div>
									}
									@if (entry.storyAnchor; as anchor) {
										<div>
											<kody-site-link
												[href]="storyHref(entry.storyPath, anchor)"
												linkClass="landing-inline-link"
											>
												Read story →
											</kody-site-link>
										</div>
									}
								</div>
							</figcaption>
						</figure>
					}
				</div>
			</section>

			<section aria-labelledby="ecosystem-title" class="landing-ecosystem">
				<div>
					<h2 id="ecosystem-title" class="landing-section-heading">
						Your team&rsquo;s own <em>git</em> and <em>npm</em>.
					</h2>
					<p class="landing-split-copy">
						One workspace your whole team shares: repos any teammate&rsquo;s
						agent can build in, packages the team publishes once, and triggers
						that run them for everyone.
					</p>
					<div class="landing-path landing-path-split">
						<ol
							class="landing-path-rail"
							aria-label="From your team's git to the community"
						>
							@for (step of ecosystemSteps; track step.title; let i = $index) {
								<li class="landing-path-step">
									<span class="landing-path-node" aria-hidden="true">{{
										i + 1
									}}</span>
									<p class="landing-path-kicker">{{ step.kicker }}</p>
									<h3 class="landing-path-label">{{ step.title }}</h3>
									<p class="landing-path-note">{{ step.note }}</p>
								</li>
							}
						</ol>
						<div class="landing-path-stem" aria-hidden="true"></div>
						<ul
							class="landing-path-fan landing-path-fan-chips"
							aria-label="Ways to trigger a package"
						>
							@for (trigger of ecosystemTriggers; track trigger) {
								<li class="landing-chip">{{ trigger }}</li>
							}
						</ul>
					</div>
				</div>
				<img
					[src]="communityArt.src"
					[attr.srcset]="communityArt.srcSet"
					[attr.sizes]="communityArt.sizes"
					[width]="communityArt.width"
					[height]="communityArt.height"
					loading="lazy"
					decoding="async"
					alt="Kody handing a wrapped package across a counter of neatly sorted parcels"
					class="landing-ecosystem-art"
				/>
			</section>

			@if (heroVideos().length > 0) {
				<section aria-labelledby="videos-title" class="landing-videos">
					<h2 id="videos-title" class="landing-section-heading">
						{{ videoChooserLead }}<em>{{ videoChooserEmphasis }}</em>
					</h2>
					<div class="kody-home-videos-grid">
						@if (activeVideo(); as video) {
							<div class="kody-surface-card kody-home-video-player">
								<h3 class="kody-card-title">{{ video.title }}</h3>
								<kody-button
									[href]="'https://www.youtube.com/watch?v=' + video.videoId"
									target="_blank"
									rel="noreferrer noopener"
									variant="secondary"
								>
									Watch on YouTube
								</kody-button>
							</div>
						}
						<div
							class="kody-home-video-chooser"
							role="group"
							aria-label="Product demo videos"
						>
							@for (
								video of heroVideos();
								track video.videoId;
								let idx = $index
							) {
								<kody-button
									type="button"
									[variant]="
										selectedVideoIndex() === idx ? 'primary' : 'secondary'
									"
									size="sm"
									(clicked)="selectedVideoIndex.set(idx)"
								>
									{{ video.title }}
								</kody-button>
							}
						</div>
					</div>
				</section>
			}

			<section
				id="invisible-software"
				aria-labelledby="closing-title"
				class="landing-invite"
			>
				<img
					[src]="greetingArt.src"
					[attr.srcset]="greetingArt.srcSet"
					[attr.sizes]="greetingArt.sizes"
					[width]="greetingArt.width"
					[height]="greetingArt.height"
					loading="lazy"
					decoding="async"
					alt="Kody waving hello with an open hand"
					class="landing-invite-art"
				/>
				<h2
					id="closing-title"
					class="landing-section-heading landing-invite-title"
				>
					{{ closingHeadingLead }}<em>{{ closingHeadingEmphasis }}</em>
				</h2>
				<p class="landing-invite-lead">{{ closingLead }}</p>
				<p class="landing-invite-believe">
					<kody-site-link
						[href]="believeHref"
						[kodyPreload]="believeHref"
						linkClass="landing-inline-link"
					>
						{{ closingBelieveLink }} <span aria-hidden="true">→</span>
					</kody-site-link>
				</p>
				<div class="landing-invite-cta">
					<kody-copy-text-button
						[value]="connectPrompt"
						[idleLabel]="heroPrimaryCta"
						copiedLabel="Prompt copied"
						variant="primary"
					/>
				</div>
			</section>
		</div>
	`,
})
export class HomePageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly queries = injectPublicQueries()

	protected readonly homeQuery = injectPageQuery(() =>
		this.queries.loadHome(safeActorKey(), undefined),
	)

	protected readonly showAccountDeleted = computed(() => {
		const params = this.route.snapshot.queryParamMap
		const qs = params.keys
			.map((key) => `${key}=${params.get(key) ?? ''}`)
			.join('&')
		return isAccountDeletedHome(qs ? `?${qs}` : '')
	})

	private readonly manualHosts = signal<WalkthroughHostPick | null>(null)

	protected readonly selectedHosts = computed<WalkthroughHostPick>(
		() =>
			this.manualHosts() ??
			this.homeQuery.data()?.initialHosts ??
			pickWalkthroughHosts(),
	)

	protected readonly orderedAgents = computed(() => {
		const order = this.homeQuery.data()?.landingAgentOrder
		if (!order || order.length === 0) return withAgents
		const bySlug = new Map<string, (typeof withAgents)[number]>(
			withAgents.map((agent) => [agent.slug, agent]),
		)
		const sorted = order
			.map((slug) => bySlug.get(slug))
			.filter((a): a is (typeof withAgents)[number] => Boolean(a))
		return sorted.length > 0 ? sorted : withAgents
	})

	protected readonly heroVideos = computed(
		() => this.homeQuery.data()?.landingHeroVideos ?? [],
	)
	protected readonly selectedVideoIndex = signal(0)
	protected readonly activeVideo = computed(
		() => this.heroVideos()[this.selectedVideoIndex()] ?? this.heroVideos()[0],
	)

	protected readonly accountDeletedMessage = accountDeletedConfirmationMessage
	protected readonly heroHeadlineLead = landingHeroHeadlineLead
	protected readonly heroHeadlineEmphasis = landingHeroHeadlineEmphasis
	protected readonly heroHeadlineTail = landingHeroHeadlineTail
	protected readonly heroSubhead = landingHeroSubhead
	protected readonly heroPrimaryCta = landingHeroPrimaryCta
	protected readonly heroPlugLine = landingHeroPlugLine
	protected readonly compareWithoutTitle = landingCompareWithoutTitle
	protected readonly compareWithTitle = landingCompareWithTitle
	protected readonly compareWithoutItems = landingCompareWithoutItems
	protected readonly compareWithItems = landingCompareWithItems
	protected readonly compareCaption = landingCompareCaption
	protected readonly primitivesIntroLead = landingPrimitivesIntroLead
	protected readonly primitivesMoreLead = landingPrimitivesMoreLead
	protected readonly primitivesMoreLink = landingPrimitivesMoreLink
	protected readonly cards = primitiveCards
	protected readonly isHeadingLead = landingIsHeadingLead
	protected readonly isHeadingIs = landingIsHeadingIs
	protected readonly isHeadingJoin = landingIsHeadingJoin
	protected readonly isHeadingIsNot = landingIsHeadingIsNot
	protected readonly isNotItems = landingIsNotItems
	protected readonly isItem = landingIsItem
	protected readonly testimonials: ReadonlyArray<LandingTestimonial> =
		landingTestimonials
	protected readonly ecosystemSteps = ECOSYSTEM_STEPS
	protected readonly ecosystemTriggers = ECOSYSTEM_TRIGGERS
	protected readonly videoChooserLead = landingHeroChooserLabelLead
	protected readonly videoChooserEmphasis = landingHeroChooserLabelEmphasis
	protected readonly closingHeadingLead = landingClosingHeadingLead
	protected readonly closingHeadingEmphasis = landingClosingHeadingEmphasis
	protected readonly closingLead = landingClosingLead
	protected readonly closingBelieveLink = landingClosingBelieveLink
	protected readonly believeHref = routes.believe.href()
	protected readonly connectDocHref = docHref('connect-your-agent')
	protected readonly whatIsKodyHref = docHref('what-is-kody')
	protected readonly howKodyWorksHref = docHref('how-kody-works')
	protected readonly connectPrompt = buildWithAgentPrompt({
		onboardingPage: false,
	})
	protected readonly communityArt = publicArtAttrs('kody-community-packages')
	protected readonly greetingArt = publicArtAttrs('kody-greeting')

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.homeQuery.data()?.head),
			errorSignal: this.homeQuery.error,
			fallbackKey: 'home',
			fallbackPathname: () => '/',
			jsonLd: () => homeSoftwareApplicationJsonLdScriptText(),
		})
	}

	protected asset(path: string): string {
		return publicAsset(path)
	}

	protected agentHref(slug: string): string {
		return withAgentHref(slug)
	}

	protected featureHref(id: (typeof primitiveCards)[number]['id']): string {
		return primitiveFeatureHref(id)
	}

	protected initials(name: string): string {
		return testimonialInitials(name)
	}

	protected attribution(entry: { title?: string; company?: string }) {
		return testimonialAttribution(entry)
	}

	protected storyHref(storyPath: string | undefined, anchor: string): string {
		const base =
			storyPath ?? routes.blogPost.href({ slug: landingTestimonialsStorySlug })
		return `${base}#${anchor}`
	}

	protected setCodingHost(id: string): void {
		const current = this.selectedHosts()
		const found = current.codingRow.find(
			(host: WalkthroughHost) => host.id === id,
		)
		if (!found) return
		this.manualHosts.set({ ...current, coding: found })
	}

	protected setInvokeHost(id: string): void {
		const current = this.selectedHosts()
		const found = current.chatRow.find(
			(host: WalkthroughHost) => host.id === id,
		)
		if (!found) return
		this.manualHosts.set({ ...current, invoke: found })
	}
}
