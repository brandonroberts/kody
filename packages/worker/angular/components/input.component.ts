import {
	ChangeDetectionStrategy,
	Component,
	computed,
	Directive,
	inject,
	InjectionToken,
	input,
	model,
	output,
	type Signal,
} from '@angular/core'
import { injectFieldControl } from './field.component.ts'

export type ControlSize = 'sm' | 'md'
export type ControlBackground = 'surface' | 'canvas'

export type TextInputType =
	| 'text'
	| 'email'
	| 'password'
	| 'search'
	| 'tel'
	| 'url'
	| 'number'
	| 'date'
	| 'datetime-local'
	| 'month'
	| 'time'
	| 'week'

export type InputGroupContext = {
	size: Signal<ControlSize>
	background: Signal<ControlBackground>
}

export const KODY_INPUT_GROUP_CONTEXT = new InjectionToken<InputGroupContext>(
	'KODY_INPUT_GROUP_CONTEXT',
)

/**
 * Visual wrapper for a `KodyInputAddonComponent` and a `KodyInputComponent` /
 * `input[kodyInput]`. Owns the outer border, corners, background, and focus ring.
 */
@Component({
	selector: 'kody-input-group',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [
		{
			provide: KODY_INPUT_GROUP_CONTEXT,
			useFactory: () => {
				const host = inject(KodyInputGroupComponent)
				return {
					size: host.size,
					background: host.background,
				} satisfies InputGroupContext
			},
		},
	],
	host: {
		'[class]': 'hostClasses()',
	},
	template: `<ng-content />`,
})
export class KodyInputGroupComponent {
	readonly size = input<ControlSize>('md')
	readonly background = input<ControlBackground>('surface')

	protected readonly hostClasses = computed(() =>
		[
			'kody-input-group',
			this.size() === 'sm' ? 'kody-input-group--sm' : '',
			this.background() === 'canvas' ? 'kody-input-group--canvas' : '',
		]
			.filter(Boolean)
			.join(' '),
	)
}

/** Static text joined to the start of a `KodyInputGroupComponent`. */
@Component({
	selector: 'kody-input-addon',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		class: 'kody-input-addon',
	},
	template: `<ng-content />`,
})
export class KodyInputAddonComponent {}

/** Attribute directive applying Kody field styles and ARIA bindings to a native `<input>`. */
@Directive({
	selector: 'input[kodyInput]',
	host: {
		'data-field-ring': '',
		'[class]': 'controlClasses()',
		'[attr.aria-describedby]': 'field.ariaDescribedBy()',
		'[attr.aria-invalid]': 'field.ariaInvalid()',
	},
})
export class KodyInputDirective {
	private readonly group = inject(KODY_INPUT_GROUP_CONTEXT, { optional: true })

	readonly size = input<ControlSize>('md')
	readonly background = input<ControlBackground>('surface')
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaInvalid = input<boolean | 'true' | 'false' | undefined>(
		undefined,
	)

	protected readonly field = injectFieldControl({
		ariaDescribedBy: this.ariaDescribedBy,
		ariaInvalid: this.ariaInvalid,
	})

	protected readonly controlClasses = computed(() => {
		const effectiveSize = this.group ? this.group.size() : this.size()
		const effectiveBg = this.group ? this.group.background() : this.background()
		return [
			'kody-control',
			effectiveSize === 'sm' ? 'kody-control--sm' : '',
			effectiveBg === 'canvas' ? 'kody-control--canvas' : '',
		]
			.filter(Boolean)
			.join(' ')
	})
}

/** Standalone text-like `<input>` component with two-way `value` model signal. */
@Component({
	selector: 'kody-input',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<input
			data-field-ring=""
			[class]="controlClasses()"
			[type]="type()"
			[id]="id() ?? null"
			[name]="name() ?? null"
			[value]="value()"
			[placeholder]="placeholder() ?? ''"
			[disabled]="disabled()"
			[readOnly]="readonly()"
			[required]="required()"
			[attr.autocomplete]="autocomplete() ?? null"
			[attr.aria-label]="ariaLabel() ?? null"
			[attr.aria-describedby]="field.ariaDescribedBy()"
			[attr.aria-invalid]="field.ariaInvalid()"
			(input)="onInput($event)"
			(blur)="blurred.emit($event)"
		/>
	`,
})
export class KodyInputComponent {
	private readonly group = inject(KODY_INPUT_GROUP_CONTEXT, { optional: true })

	readonly type = input<TextInputType>('text')
	readonly size = input<ControlSize>('md')
	readonly background = input<ControlBackground>('surface')
	readonly id = input<string | undefined>(undefined)
	readonly name = input<string | undefined>(undefined)
	readonly value = model<string>('')
	readonly placeholder = input<string | undefined>(undefined)
	readonly disabled = input<boolean>(false)
	readonly readonly = input<boolean>(false)
	readonly required = input<boolean>(false)
	readonly autocomplete = input<string | undefined>(undefined)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaInvalid = input<boolean | 'true' | 'false' | undefined>(
		undefined,
	)

	readonly blurred = output<FocusEvent>()

	protected readonly field = injectFieldControl({
		ariaDescribedBy: this.ariaDescribedBy,
		ariaInvalid: this.ariaInvalid,
	})

	protected readonly controlClasses = computed(() => {
		const effectiveSize = this.group ? this.group.size() : this.size()
		const effectiveBg = this.group ? this.group.background() : this.background()
		return [
			'kody-control',
			effectiveSize === 'sm' ? 'kody-control--sm' : '',
			effectiveBg === 'canvas' ? 'kody-control--canvas' : '',
		]
			.filter(Boolean)
			.join(' ')
	})

	protected onInput(event: Event): void {
		const target = event.target as HTMLInputElement | null
		if (target) this.value.set(target.value)
	}
}

/** Attribute directive applying Kody field styles and ARIA bindings to a native `<textarea>`. */
@Directive({
	selector: 'textarea[kodyTextarea]',
	host: {
		'data-field-ring': '',
		'[class]': 'controlClasses()',
		'[attr.aria-describedby]': 'field.ariaDescribedBy()',
		'[attr.aria-invalid]': 'field.ariaInvalid()',
	},
})
export class KodyTextareaDirective {
	readonly size = input<ControlSize>('md')
	readonly background = input<ControlBackground>('surface')
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaInvalid = input<boolean | 'true' | 'false' | undefined>(
		undefined,
	)

	protected readonly field = injectFieldControl({
		ariaDescribedBy: this.ariaDescribedBy,
		ariaInvalid: this.ariaInvalid,
	})

	protected readonly controlClasses = computed(() =>
		[
			'kody-control',
			'kody-textarea',
			this.size() === 'sm' ? 'kody-control--sm' : '',
			this.background() === 'canvas' ? 'kody-control--canvas' : '',
		]
			.filter(Boolean)
			.join(' '),
	)
}

/** Standalone `<textarea>` component with two-way `value` model signal. */
@Component({
	selector: 'kody-textarea',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<textarea
			data-field-ring=""
			[class]="controlClasses()"
			[id]="id() ?? null"
			[name]="name() ?? null"
			[rows]="rows()"
			[value]="value()"
			[placeholder]="placeholder() ?? ''"
			[disabled]="disabled()"
			[readOnly]="readonly()"
			[required]="required()"
			[attr.aria-label]="ariaLabel() ?? null"
			[attr.aria-describedby]="field.ariaDescribedBy()"
			[attr.aria-invalid]="field.ariaInvalid()"
			(input)="onInput($event)"
			(blur)="blurred.emit($event)"
		></textarea>
	`,
})
export class KodyTextareaComponent {
	readonly size = input<ControlSize>('md')
	readonly background = input<ControlBackground>('surface')
	readonly id = input<string | undefined>(undefined)
	readonly name = input<string | undefined>(undefined)
	readonly rows = input<number>(4)
	readonly value = model<string>('')
	readonly placeholder = input<string | undefined>(undefined)
	readonly disabled = input<boolean>(false)
	readonly readonly = input<boolean>(false)
	readonly required = input<boolean>(false)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaInvalid = input<boolean | 'true' | 'false' | undefined>(
		undefined,
	)

	readonly blurred = output<FocusEvent>()

	protected readonly field = injectFieldControl({
		ariaDescribedBy: this.ariaDescribedBy,
		ariaInvalid: this.ariaInvalid,
	})

	protected readonly controlClasses = computed(() =>
		[
			'kody-control',
			'kody-textarea',
			this.size() === 'sm' ? 'kody-control--sm' : '',
			this.background() === 'canvas' ? 'kody-control--canvas' : '',
		]
			.filter(Boolean)
			.join(' '),
	)

	protected onInput(event: Event): void {
		const target = event.target as HTMLTextAreaElement | null
		if (target) this.value.set(target.value)
	}
}

/** Attribute directive applying Kody field styles and ARIA bindings to a native `<select>`. */
@Directive({
	selector: 'select[kodySelect]',
	host: {
		'data-field-ring': '',
		'[class]': 'controlClasses()',
		'[attr.aria-describedby]': 'field.ariaDescribedBy()',
		'[attr.aria-invalid]': 'field.ariaInvalid()',
	},
})
export class KodySelectDirective {
	readonly size = input<ControlSize>('md')
	readonly background = input<ControlBackground>('surface')
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaInvalid = input<boolean | 'true' | 'false' | undefined>(
		undefined,
	)

	protected readonly field = injectFieldControl({
		ariaDescribedBy: this.ariaDescribedBy,
		ariaInvalid: this.ariaInvalid,
	})

	protected readonly controlClasses = computed(() =>
		[
			'kody-control',
			'kody-select',
			this.size() === 'sm' ? 'kody-control--sm' : '',
			this.background() === 'canvas' ? 'kody-control--canvas' : '',
		]
			.filter(Boolean)
			.join(' '),
	)
}

/** Standalone `<select>` component projecting `<option>` / `<optgroup>` children. */
@Component({
	selector: 'kody-select',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<select
			data-field-ring=""
			[class]="controlClasses()"
			[id]="id() ?? null"
			[name]="name() ?? null"
			[value]="value()"
			[disabled]="disabled()"
			[required]="required()"
			[attr.aria-label]="ariaLabel() ?? null"
			[attr.aria-describedby]="field.ariaDescribedBy()"
			[attr.aria-invalid]="field.ariaInvalid()"
			(change)="onChange($event)"
		>
			<ng-content />
		</select>
	`,
})
export class KodySelectComponent {
	readonly size = input<ControlSize>('md')
	readonly background = input<ControlBackground>('surface')
	readonly id = input<string | undefined>(undefined)
	readonly name = input<string | undefined>(undefined)
	readonly value = model<string>('')
	readonly disabled = input<boolean>(false)
	readonly required = input<boolean>(false)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaInvalid = input<boolean | 'true' | 'false' | undefined>(
		undefined,
	)

	protected readonly field = injectFieldControl({
		ariaDescribedBy: this.ariaDescribedBy,
		ariaInvalid: this.ariaInvalid,
	})

	protected readonly controlClasses = computed(() =>
		[
			'kody-control',
			'kody-select',
			this.size() === 'sm' ? 'kody-control--sm' : '',
			this.background() === 'canvas' ? 'kody-control--canvas' : '',
		]
			.filter(Boolean)
			.join(' '),
	)

	protected onChange(event: Event): void {
		const target = event.target as HTMLSelectElement | null
		if (target) this.value.set(target.value)
	}
}
