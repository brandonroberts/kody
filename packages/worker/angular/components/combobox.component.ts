import {
	Combobox as NgCombobox,
	ComboboxPopup as NgComboboxPopup,
	ComboboxWidget as NgComboboxWidget,
} from '@angular/aria/combobox'
import { Listbox as NgListbox, Option as NgOption } from '@angular/aria/listbox'
import { DOCUMENT, isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	ElementRef,
	inject,
	input,
	output,
	PLATFORM_ID,
	signal,
} from '@angular/core'
import { KodyIconComponent } from './icon.component.ts'

export type ComboboxOption = {
	id: string
	label: string
	/** Extra prefix-match strings for the filterable picker. */
	keywords?: ReadonlyArray<string>
}

export function matchesComboboxOption(
	option: ComboboxOption,
	query: string,
): boolean {
	const normalized = query.trim().toLocaleLowerCase()
	if (!normalized) return true
	return [
		option.label,
		...option.label.split(/[^\p{L}\p{N}]+/u).slice(1),
		...(option.keywords ?? []),
	].some((candidate) => candidate.toLocaleLowerCase().startsWith(normalized))
}

/**
 * Searchable WAI-ARIA Combobox built on `@angular/aria/combobox` +
 * `@angular/aria/listbox`. Prefix-matches option labels, word boundaries,
 * and extra keywords.
 */
@Component({
	selector: 'kody-combobox',
	imports: [
		NgCombobox,
		NgComboboxPopup,
		NgComboboxWidget,
		NgListbox,
		NgOption,
		KodyIconComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		class: 'kody-combobox-field',
	},
	template: `
		<label
			[id]="labelId()"
			[attr.for]="id()"
			[class]="hideLabel() ? 'kody-visually-hidden' : 'kody-field-label'"
		>
			{{ label() }}
		</label>
		<input
			ngCombobox
			#combobox="ngCombobox"
			data-field-ring=""
			class="kody-control kody-select kody-combobox-input"
			[class.kody-control--sm]="compact()"
			[id]="id()"
			[placeholder]="placeholder() ?? ''"
			[disabled]="disabled()"
			[value]="inputText()"
			(valueChange)="onInputTextChange($event)"
			[expanded]="expanded()"
			(expandedChange)="onExpandedChange($event)"
			[attr.aria-labelledby]="labelId()"
		/>
		@if (expanded()) {
			<div
				class="kody-overlay-positioner"
				style="top: 100%; left: 0; right: 0;"
			>
				<div
					class="kody-overlay-popup kody-combobox-popup"
					[style.min-width.px]="minListWidth() ?? null"
				>
					@if (optionsStatus(); as status) {
						<div role="status" class="kody-combobox-status">{{ status }}</div>
					}
					<ng-template ngComboboxPopup [combobox]="combobox">
						<div
							ngComboboxWidget
							ngListbox
							#listbox="ngListbox"
							[activeDescendant]="listbox.activeDescendant()"
							[value]="selectedArray()"
							(valueChange)="onSelectionChange($event)"
							[attr.aria-labelledby]="labelId()"
						>
							@if (filteredOptions().length === 0) {
								<div class="kody-combobox-empty">No results</div>
							} @else {
								@for (option of filteredOptions(); track option.id) {
									<div
										ngOption
										[value]="option.id"
										[label]="option.label"
										class="kody-overlay-item"
										[attr.data-active]="
											listbox.activeDescendant() === option.id ? 'true' : null
										"
									>
										<span class="kody-menu-check-slot" aria-hidden="true">
											@if (value() === option.id) {
												<kody-icon name="check" size="1rem" />
											}
										</span>
										<span>{{ option.label }}</span>
									</div>
								}
							}
						</div>
					</ng-template>
				</div>
			</div>
		}
	`,
})
export class KodyComboboxComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly doc = inject(DOCUMENT)
	private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef)

	readonly id = input.required<string>()
	readonly label = input.required<string>()
	readonly hideLabel = input<boolean>(false)
	readonly placeholder = input<string | undefined>(undefined)
	readonly minListWidth = input<number | undefined>(undefined)
	readonly compact = input<boolean>(false)
	readonly value = input<string>('')
	readonly options = input.required<ReadonlyArray<ComboboxOption>>()
	readonly disabled = input<boolean>(false)
	readonly optionsStatus = input<string | undefined>(undefined)

	readonly valueChange = output<string>()
	readonly inputValueChange = output<string>()
	readonly openChange = output<boolean>()

	protected readonly expanded = signal<boolean>(false)
	protected readonly inputText = signal<string>('')

	protected readonly labelId = computed(() => `${this.id()}-label`)

	protected readonly selectedOption = computed(
		() => this.options().find((opt) => opt.id === this.value()) ?? null,
	)

	protected readonly selectedArray = computed(() => {
		const id = this.value()
		return id ? [id] : []
	})

	protected readonly filteredOptions = computed(() => {
		const query = this.inputText()
		const selected = this.selectedOption()
		if (selected && query === selected.label) {
			return this.options()
		}
		return this.options().filter((option) =>
			matchesComboboxOption(option, query),
		)
	})

	constructor() {
		effect(() => {
			const selected = this.selectedOption()
			if (!this.expanded()) {
				this.inputText.set(selected?.label ?? '')
			}
		})

		effect((onCleanup) => {
			if (!isPlatformBrowser(this.platformId) || !this.expanded()) return
			const onPointerDown = (event: PointerEvent) => {
				const target = event.target as Node | null
				if (target && !this.hostRef.nativeElement.contains(target)) {
					this.onExpandedChange(false)
				}
			}
			this.doc.addEventListener('pointerdown', onPointerDown, true)
			onCleanup(() => {
				this.doc.removeEventListener('pointerdown', onPointerDown, true)
			})
		})
	}

	protected onInputTextChange(next: string): void {
		this.inputText.set(next)
		this.inputValueChange.emit(next)
	}

	protected onExpandedChange(next: boolean): void {
		if (this.expanded() === next) return
		this.expanded.set(next)
		this.openChange.emit(next)
		if (!next) {
			this.inputText.set(this.selectedOption()?.label ?? '')
		}
	}

	protected onSelectionChange(values: Array<string>): void {
		const nextId = values[0]
		if (!nextId) return
		const option = this.options().find((o) => o.id === nextId)
		if (option) {
			this.inputText.set(option.label)
			this.valueChange.emit(option.id)
			this.onExpandedChange(false)
		}
	}
}
