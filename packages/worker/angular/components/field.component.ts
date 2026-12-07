import { _IdGenerator } from '@angular/cdk/a11y'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	InjectionToken,
	input,
	type Signal,
} from '@angular/core'

export type FieldControlContext = {
	describedBy: Signal<string | undefined>
	invalid: Signal<boolean>
}

export const KODY_FIELD_CONTEXT = new InjectionToken<FieldControlContext>(
	'KODY_FIELD_CONTEXT',
)

/**
 * Joins a custom form control to its enclosing `KodyFieldComponent`.
 * Explicit ARIA attributes passed directly on the control win.
 */
export function injectFieldControl(explicit?: {
	ariaDescribedBy?: Signal<string | undefined>
	ariaInvalid?: Signal<boolean | 'true' | 'false' | undefined>
}) {
	const field = inject(KODY_FIELD_CONTEXT, { optional: true })
	return {
		ariaDescribedBy: computed(() => {
			const parts = [
				field?.describedBy(),
				explicit?.ariaDescribedBy?.(),
			].filter(Boolean)
			return parts.length > 0 ? parts.join(' ') : null
		}),
		ariaInvalid: computed(() => {
			const own = explicit?.ariaInvalid?.()
			if (own !== undefined) return String(own)
			return field?.invalid() ? 'true' : null
		}),
	}
}

/**
 * Labelled form field. The label wraps the control so it is labelled without
 * `for`/`id` wiring; description and error get deterministic IDs only when
 * present and reach nested controls through `KODY_FIELD_CONTEXT`.
 */
@Component({
	selector: 'kody-field',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [
		{
			provide: KODY_FIELD_CONTEXT,
			useFactory: () => {
				const host = inject(KodyFieldComponent)
				return {
					describedBy: host.describedBy,
					invalid: host.invalid,
				} satisfies FieldControlContext
			},
		},
	],
	styles: `
		:host {
			display: block;
			min-width: 0;
		}
	`,
	template: `
		<div class="kody-field">
			<label class="kody-field">
				<span class="kody-field-label">{{ label() }}</span>
				<ng-content />
			</label>
			@if (description(); as desc) {
				<p [id]="descriptionId()" class="kody-field-description">{{ desc }}</p>
			}
			@if (error(); as err) {
				<p [id]="errorId()" class="kody-field-error">{{ err }}</p>
			}
		</div>
	`,
})
export class KodyFieldComponent {
	private readonly idGenerator = inject(_IdGenerator)
	private readonly baseId = this.idGenerator.getId('kody-field-')

	readonly label = input.required<string>()
	readonly description = input<string | undefined>(undefined)
	readonly error = input<string | undefined>(undefined)

	protected readonly descriptionId = computed(() =>
		this.description() ? `${this.baseId}-description` : undefined,
	)
	protected readonly errorId = computed(() =>
		this.error() ? `${this.baseId}-error` : undefined,
	)

	readonly describedBy = computed(() => {
		const ids = [this.descriptionId(), this.errorId()].filter(Boolean)
		return ids.length > 0 ? ids.join(' ') : undefined
	})

	readonly invalid = computed(() => Boolean(this.error()))
}
