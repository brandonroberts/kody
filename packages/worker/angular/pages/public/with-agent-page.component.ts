import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute } from '@angular/router'
import {
	KodyButtonComponent,
	KodyCopyCodeBlockComponent,
	KodyCopyTextButtonComponent,
	KodyNotFoundPageComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'
import { buildWithAgentPrompt } from '#universal/build-with-agent.ts'
import { docHref } from '#universal/docs-nav.ts'
import {
	withAgents,
	withAgentHref,
	type WithAgent,
} from '#universal/with-agents.ts'
import { applyStaticPublicHead, injectSsrResponseState } from './public-rpc.ts'

/** Per-agent setup guide page (`/with/:agent`). */
@Component({
	selector: 'kody-with-agent-page',
	imports: [
		KodyButtonComponent,
		KodyCopyCodeBlockComponent,
		KodyCopyTextButtonComponent,
		KodyNotFoundPageComponent,
		KodySiteLinkComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-with-agent-page {
			max-width: var(--article-measure, 43rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: var(--spacing-xl, 2rem);
		}
		.kody-with-agent-head h1 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 3rem);
			line-height: 1.08;
		}
		.kody-with-agent-steps {
			margin: 0;
			padding-left: 1.25rem;
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.kody-with-agent-step {
			display: grid;
			gap: var(--spacing-sm, 0.5rem);
		}
	`,
	template: `
		@if (agent(); as current) {
			<article class="kody-with-agent-page" data-testid="with-agent-page">
				<kody-site-link href="/" [kodyPreload]="'/'">← Home</kody-site-link>

				<header class="kody-with-agent-head">
					<h1>Kody with {{ current.name }}</h1>
					<p class="kody-description" style="font-size: 1.08rem;">
						{{ current.pitch }}
					</p>
				</header>

				@if (current.primaryAction; as primary) {
					<div class="kody-card">
						<p class="kody-description">{{ primary.description }}</p>
						<div>
							<kody-button
								[href]="primary.href"
								target="_blank"
								rel="noreferrer noopener"
								variant="primary"
								size="lg"
							>
								{{ primary.label }}
							</kody-button>
						</div>
					</div>
				}

				<section class="kody-card">
					<h2 class="kody-card-title">
						{{ current.primaryAction?.alternativeTitle || 'Setup steps' }}
					</h2>
					<ol class="kody-with-agent-steps">
						@for (step of current.steps; track step.text) {
							<li class="kody-with-agent-step">
								<p style="margin: 0;">{{ step.text }}</p>
								@if (step.prompt) {
									<div>
										<kody-copy-text-button
											[value]="setupPrompt"
											idleLabel="Copy setup prompt"
											copiedLabel="Prompt copied"
											variant="primary"
										/>
									</div>
								}
								@if (step.code) {
									<kody-copy-code-block [code]="step.code" />
								}
								@if (step.link; as link) {
									<div>
										<kody-button
											[href]="link.href"
											target="_blank"
											rel="noreferrer noopener"
											variant="secondary"
											size="sm"
										>
											{{ link.label }}
										</kody-button>
									</div>
								}
							</li>
						}
					</ol>
				</section>

				<p class="kody-description">
					Want every connection option? Read
					<kody-site-link
						[href]="connectDocHref"
						[kodyPreload]="connectDocHref"
					>
						Connect your agent
					</kody-site-link>
					.
				</p>
			</article>
		} @else {
			<kody-not-found-page />
		}
	`,
})
export class WithAgentPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly ssrState = injectSsrResponseState()

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly slug = computed(
		() => this.paramMap().get('agent')?.trim().toLowerCase() ?? '',
	)

	protected readonly agent = computed<WithAgent | null>(
		() =>
			(withAgents as ReadonlyArray<WithAgent>).find(
				(item) => item.slug === this.slug(),
			) ?? null,
	)

	protected readonly setupPrompt = buildWithAgentPrompt({
		onboardingPage: false,
	})
	protected readonly connectDocHref = docHref('connect-your-agent')

	constructor() {
		const found = this.agent()
		if (found) {
			applyStaticPublicHead('withAgent', withAgentHref(found.slug), {
				params: { agent: found.slug },
			})
		} else {
			this.ssrState.setStatus(404)
		}
	}
}
