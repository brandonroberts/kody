import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	type ElementRef,
	input,
	output,
	viewChild,
} from '@angular/core'
import { injectFieldControl } from './field.component.ts'

export type TriStateChecked = boolean | 'mixed'

/**
 * Native checkbox supporting `boolean | 'mixed'` (sets `indeterminate` on the
 * underlying `<input type="checkbox">`).
 */
@Component({
	selector: 'kody-checkbox',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<input
			#inputEl
			type="checkbox"
			class="kody-choice-control"
			[id]="id() ?? null"
			[name]="name() ?? null"
			[value]="value() ?? 'on'"
			[checked]="checked() === true"
			[disabled]="disabled()"
			[required]="required()"
			[attr.aria-label]="ariaLabel() ?? null"
			[attr.aria-labelledby]="ariaLabelledBy() ?? null"
			[attr.aria-describedby]="field.ariaDescribedBy()"
			[attr.aria-invalid]="field.ariaInvalid()"
			(change)="onChange($event)"
		/>
	`,
})
export class KodyCheckboxComponent {
	private readonly inputEl = viewChild<ElementRef<HTMLInputElement>>('inputEl')

	readonly checked = input<TriStateChecked>(false)
	readonly disabled = input<boolean>(false)
	readonly required = input<boolean>(false)
	readonly id = input<string | undefined>(undefined)
	readonly name = input<string | undefined>(undefined)
	readonly value = input<string | undefined>(undefined)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaLabelledBy = input<string | undefined>(undefined)
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaInvalid = input<boolean | 'true' | 'false' | undefined>(
		undefined,
	)

	readonly checkedChange = output<boolean>()

	protected readonly field = injectFieldControl({
		ariaDescribedBy: this.ariaDescribedBy,
		ariaInvalid: this.ariaInvalid,
	})

	constructor() {
		effect(() => {
			const el = this.inputEl()?.nativeElement
			if (el) {
				el.indeterminate = this.checked() === 'mixed'
			}
		})
	}

	protected onChange(event: Event): void {
		const target = event.target as HTMLInputElement | null
		if (target) this.checkedChange.emit(target.checked)
	}
}

/** Native radio button; group radios with the same `name` inside a `<fieldset>`. */
@Component({
	selector: 'kody-radio',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<input
			type="radio"
			class="kody-choice-control"
			[id]="id() ?? null"
			[name]="name() ?? null"
			[value]="value()"
			[checked]="checked()"
			[disabled]="disabled()"
			[required]="required()"
			[attr.aria-label]="ariaLabel() ?? null"
			[attr.aria-labelledby]="ariaLabelledBy() ?? null"
			[attr.aria-describedby]="field.ariaDescribedBy()"
			[attr.aria-invalid]="field.ariaInvalid()"
			(change)="onChange($event)"
		/>
	`,
})
export class KodyRadioComponent {
	readonly checked = input<boolean>(false)
	readonly value = input.required<string>()
	readonly name = input<string | undefined>(undefined)
	readonly id = input<string | undefined>(undefined)
	readonly disabled = input<boolean>(false)
	readonly required = input<boolean>(false)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaLabelledBy = input<string | undefined>(undefined)
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaInvalid = input<boolean | 'true' | 'false' | undefined>(
		undefined,
	)

	readonly checkedChange = output<boolean>()

	protected readonly field = injectFieldControl({
		ariaDescribedBy: this.ariaDescribedBy,
		ariaInvalid: this.ariaInvalid,
	})

	protected onChange(event: Event): void {
		const target = event.target as HTMLInputElement | null
		if (target) this.checkedChange.emit(target.checked)
	}
}

/**
 * On/off toggle that applies immediately. Renders `role="switch"` on a native
 * `<button type="button">` so Space and Enter toggle it. A `'mixed'` switch
 * renders `role="checkbox"` with `aria-checked="mixed"` (the switch role has
 * no mixed state), a centered thumb, and a half-filled track.
 */
@Component({
	selector: 'kody-switch',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<button
			type="button"
			class="kody-switch"
			[id]="id() ?? null"
			[attr.role]="role()"
			[attr.aria-checked]="ariaChecked()"
			[attr.aria-busy]="ariaBusy() ? 'true' : null"
			[disabled]="disabled()"
			[attr.aria-label]="ariaLabel() ?? null"
			[attr.aria-labelledby]="ariaLabelledBy() ?? null"
			[attr.aria-describedby]="field.ariaDescribedBy()"
			[attr.aria-invalid]="field.ariaInvalid()"
			[attr.data-testid]="testId() ?? null"
			(click)="toggle($event)"
		></button>
	`,
})
export class KodySwitchComponent {
	readonly checked = input.required<TriStateChecked>()
	readonly disabled = input<boolean>(false)
	readonly id = input<string | undefined>(undefined)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaLabelledBy = input<string | undefined>(undefined)
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaInvalid = input<boolean | 'true' | 'false' | undefined>(
		undefined,
	)
	readonly ariaBusy = input<boolean | undefined>(undefined)
	readonly testId = input<string | undefined>(undefined)

	readonly checkedChange = output<boolean>()

	protected readonly field = injectFieldControl({
		ariaDescribedBy: this.ariaDescribedBy,
		ariaInvalid: this.ariaInvalid,
	})

	protected readonly role = computed(() =>
		this.checked() === 'mixed' ? 'checkbox' : 'switch',
	)

	protected readonly ariaChecked = computed(() => {
		const val = this.checked()
		return val === 'mixed' ? 'mixed' : val ? 'true' : 'false'
	})

	protected toggle(event: MouseEvent): void {
		if (this.disabled() || event.defaultPrevented) return
		this.checkedChange.emit(this.checked() !== true)
	}
}
