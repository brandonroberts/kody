import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'

export type BadgeTone = 'neutral' | 'accent' | 'warning' | 'danger'

/**
 * Short, non-interactive status pill (`neutral`, `accent`, `warning`, `danger`).
 * Every tone shares one box geometry so badges in a row align evenly.
 */
@Component({
	selector: 'kody-badge',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[class]': 'classes()',
	},
	template: `<ng-content />`,
})
export class KodyBadgeComponent {
	readonly tone = input<BadgeTone>('neutral')

	protected readonly classes = computed(
		() => `kody-badge kody-badge--${this.tone()}`,
	)
}
