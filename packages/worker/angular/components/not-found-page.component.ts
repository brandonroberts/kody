import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
} from '@angular/core'
import { Router } from '@angular/router'
import { buildNotFoundErrorAgentPrompt } from '#universal/error-agent-prompt-presets.ts'
import { routes } from '#universal/routes.ts'
import { KodyButtonComponent } from './button.component.ts'
import { KodyErrorAgentPromptButtonComponent } from './error-agent-prompt-button.component.ts'
import { publicAsset } from './public-assets.ts'

/**
 * Shared HTML 404 page used for generic route misses and missing public
 * package URLs.
 */
@Component({
	selector: 'kody-not-found-page',
	imports: [KodyButtonComponent, KodyErrorAgentPromptButtonComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section data-testid="not-found-page" class="kody-illustrated-error-page">
			<img
				[src]="imageSrc"
				alt="Kody looking disappointed, holding an Ethernet plug and a USB-C cable that do not match"
				width="1254"
				height="1254"
				class="kody-illustrated-error-image"
			/>
			<h1 class="kody-illustrated-error-heading">
				This doesn't quite connect.
			</h1>
			<p class="kody-illustrated-error-copy">
				That address isn't a page we have. It may have moved, never existed, or
				the package was unpublished.
			</p>
			<nav aria-label="What to try next" class="kody-illustrated-error-actions">
				<kody-button [href]="homeHref" variant="primary" size="lg">
					Go home
				</kody-button>
				<kody-button [href]="docsHref" variant="secondary">
					Search the docs
				</kody-button>
				<kody-button [href]="communityHref" variant="secondary">
					Browse packages
				</kody-button>
			</nav>
			<kody-error-agent-prompt-button [prompt]="agentPrompt()" />
		</section>
	`,
})
export class KodyNotFoundPageComponent {
	private readonly router = inject(Router, { optional: true })

	readonly pathname = input<string | undefined>(undefined)

	protected readonly imageSrc = publicAsset('/images/kody-404-disappointed.png')
	protected readonly homeHref = routes.home.href()
	protected readonly docsHref = routes.docs.href()
	protected readonly communityHref = routes.community.href()

	protected readonly resolvedPath = computed(() => {
		const explicit = this.pathname()
		if (explicit !== undefined) return explicit
		const url = this.router?.url
		if (!url) return '/'
		try {
			return new URL(url, 'https://kody.local').pathname
		} catch {
			return '/'
		}
	})

	protected readonly agentPrompt = computed(() =>
		buildNotFoundErrorAgentPrompt({ path: this.resolvedPath() }),
	)
}
