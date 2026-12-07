import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
} from '@angular/core'
import { Router } from '@angular/router'
import { buildInternalErrorAgentPrompt } from '#universal/error-agent-prompt-presets.ts'
import {
	internalErrorPageCopy,
	internalErrorPageHeading,
	internalErrorPageImageAlt,
	internalErrorPageImageSrc,
} from '#universal/internal-error-page.ts'
import { routes } from '#universal/routes.ts'
import { normalizeRedirectTo } from '#universal/safe-redirect.ts'
import { KodyButtonComponent } from './button.component.ts'
import { KodyErrorAgentPromptButtonComponent } from './error-agent-prompt-button.component.ts'
import { publicAsset } from './public-assets.ts'

/** Shared HTML 500 error view rendered inside the app shell on unexpected errors. */
@Component({
	selector: 'kody-internal-error-page',
	imports: [KodyButtonComponent, KodyErrorAgentPromptButtonComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section
			data-testid="internal-error-page"
			class="kody-illustrated-error-page"
		>
			<img
				[src]="imageSrc"
				[alt]="imageAlt"
				width="1024"
				height="1536"
				class="kody-illustrated-error-image kody-illustrated-error-image--tall"
			/>
			<h1 class="kody-illustrated-error-heading">{{ heading }}</h1>
			<p class="kody-illustrated-error-copy">{{ copy }}</p>
			<nav aria-label="What to try next" class="kody-illustrated-error-actions">
				<kody-button
					[href]="retryHref()"
					variant="primary"
					size="lg"
					[reloadDocument]="true"
				>
					Try again
				</kody-button>
				<kody-button [href]="homeHref" variant="secondary">
					Go home
				</kody-button>
			</nav>
			<kody-error-agent-prompt-button [prompt]="agentPrompt()" />
		</section>
	`,
})
export class KodyInternalErrorPageComponent {
	private readonly router = inject(Router, { optional: true })

	readonly pathname = input<string | undefined>(undefined)

	protected readonly imageSrc = publicAsset(internalErrorPageImageSrc)
	protected readonly imageAlt = internalErrorPageImageAlt
	protected readonly heading = internalErrorPageHeading
	protected readonly copy = internalErrorPageCopy
	protected readonly homeHref = routes.home.href()

	protected readonly retryHref = computed(
		() =>
			normalizeRedirectTo(this.pathname() ?? this.router?.url ?? '/') ?? '/',
	)

	protected readonly agentPrompt = computed(() =>
		buildInternalErrorAgentPrompt({ path: this.retryHref() }),
	)
}
