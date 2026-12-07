import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'

export type AlertTone = 'info' | 'error'

/**
 * Boxed message primitive. Intentionally sets no default ARIA `role`:
 * pass `role="alert"` for errors after a user action, `role="status"` for a
 * polite update, and no role for messages present at initial page load.
 */
@Component({
	selector: 'kody-alert',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[class]': 'classes()',
		style: 'display: block',
	},
	template: `<ng-content />`,
})
export class KodyAlertComponent {
	readonly tone = input<AlertTone>('info')

	protected readonly classes = computed(
		() => `kody-alert kody-alert--${this.tone()}`,
	)
}
