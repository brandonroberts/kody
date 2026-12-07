import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'
import { KodySiteLinkComponent } from './site-link.component.ts'

export type TextLinkTone = 'primary' | 'muted' | 'prose'

/**
 * Inline text link routed through `KodySiteLinkComponent`.
 * Underlines on hover (`prose` is always underlined) and shows the shared focus ring.
 */
@Component({
	selector: 'kody-text-link',
	imports: [KodySiteLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<kody-site-link
			[href]="href()"
			[reloadDocument]="reloadDocument()"
			[download]="download()"
			[target]="target()"
			[rel]="rel()"
			[ariaLabel]="ariaLabel()"
			[ariaCurrent]="ariaCurrent()"
			[linkClass]="classes()"
		>
			<ng-content />
		</kody-site-link>
	`,
})
export class KodyTextLinkComponent {
	readonly href = input.required<string>()
	readonly tone = input<TextLinkTone>('primary')
	readonly reloadDocument = input<boolean>(false)
	readonly download = input<string | boolean | undefined>(undefined)
	readonly target = input<string | undefined>(undefined)
	readonly rel = input<string | undefined>(undefined)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaCurrent = input<string | undefined>(undefined)
	readonly linkClass = input<string>('')

	protected readonly classes = computed(() =>
		['kody-text-link', `kody-text-link--${this.tone()}`, this.linkClass()]
			.filter(Boolean)
			.join(' '),
	)
}
