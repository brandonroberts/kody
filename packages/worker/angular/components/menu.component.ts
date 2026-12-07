import {
	Menu as NgMenu,
	MenuContent as NgMenuContent,
	MenuItem as NgMenuItem,
	MenuTrigger as NgMenuTrigger,
} from '@angular/aria/menu'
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
	viewChild,
} from '@angular/core'
import type { ButtonSize, ButtonVariant } from './button.component.ts'
import { KodySiteLinkComponent } from './site-link.component.ts'

export type MenuAlign = 'start' | 'center' | 'end'
export type MenuSide = 'top' | 'bottom'
export type MenuItemTone = 'default' | 'danger'

/**
 * Menu action item built on `@angular/aria/menu`'s `MenuItem` host directive.
 * Supports keyboard arrow navigation, typeahead, disabled skipping, and `danger` tone.
 */
@Component({
	selector: 'kody-menu-item',
	changeDetection: ChangeDetectionStrategy.OnPush,
	hostDirectives: [
		{
			directive: NgMenuItem,
			inputs: ['value', 'disabled', 'searchTerm'],
		},
	],
	host: {
		'[class]': 'classes()',
		'[attr.data-disabled]': 'disabled() ? "" : null',
		'[attr.data-testid]': 'testId() ?? null',
		'(click)': 'onActivate($event)',
	},
	template: `<ng-content />`,
})
export class KodyMenuItemComponent {
	readonly value = input<string>('')
	readonly tone = input<MenuItemTone>('default')
	readonly disabled = input<boolean>(false)
	readonly searchTerm = input<string>('')
	readonly testId = input<string | undefined>(undefined)

	readonly selected = output<void>()

	protected readonly classes = computed(() =>
		[
			'kody-overlay-item',
			'kody-menu-item',
			this.tone() === 'danger' ? 'kody-menu-item--danger' : '',
		]
			.filter(Boolean)
			.join(' '),
	)

	protected onActivate(event: MouseEvent): void {
		if (this.disabled()) {
			event.preventDefault()
			return
		}
		this.selected.emit()
	}
}

/**
 * Menu link item navigating via `KodySiteLinkComponent` (supports SPA routes
 * and `reloadDocument` for server-only routes).
 */
@Component({
	selector: 'kody-menu-link-item',
	imports: [KodySiteLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	hostDirectives: [
		{
			directive: NgMenuItem,
			inputs: ['value', 'disabled', 'searchTerm'],
		},
	],
	host: {
		style: 'display: block',
	},
	template: `
		<kody-site-link
			[href]="href()"
			[reloadDocument]="reloadDocument()"
			[target]="target()"
			[rel]="rel()"
			linkClass="kody-overlay-item kody-menu-item"
		>
			<ng-content />
		</kody-site-link>
	`,
})
export class KodyMenuLinkItemComponent {
	readonly href = input.required<string>()
	readonly reloadDocument = input<boolean>(false)
	readonly target = input<string | undefined>(undefined)
	readonly rel = input<string | undefined>(undefined)
	readonly value = input<string>('')
	readonly disabled = input<boolean>(false)
	readonly searchTerm = input<string>('')
}

/** Menu checkbox item toggling a boolean setting with a leading check slot. */
@Component({
	selector: 'kody-menu-checkbox-item',
	changeDetection: ChangeDetectionStrategy.OnPush,
	hostDirectives: [
		{
			directive: NgMenuItem,
			inputs: ['value', 'disabled', 'searchTerm'],
		},
	],
	host: {
		class: 'kody-overlay-item kody-menu-item',
		role: 'menuitemcheckbox',
		'[attr.aria-checked]': 'checked() ? "true" : "false"',
		'[attr.data-disabled]': 'disabled() ? "" : null',
		'(click)': 'toggle($event)',
	},
	template: `
		<span aria-hidden="true" class="kody-menu-check-slot">
			@if (checked()) {
				✓
			}
		</span>
		<ng-content />
	`,
})
export class KodyMenuCheckboxItemComponent {
	readonly checked = input<boolean>(false)
	readonly value = input<string>('')
	readonly disabled = input<boolean>(false)
	readonly searchTerm = input<string>('')

	readonly checkedChange = output<boolean>()

	protected toggle(event: MouseEvent): void {
		if (this.disabled()) {
			event.preventDefault()
			return
		}
		this.checkedChange.emit(!this.checked())
	}
}

/** Visual separator between menu item groups. */
@Component({
	selector: 'kody-menu-separator',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		role: 'separator',
		class: 'kody-menu-separator',
		style: 'display: block',
	},
	template: ``,
})
export class KodyMenuSeparatorComponent {}

/** Labeled group of related menu items. */
@Component({
	selector: 'kody-menu-group',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		role: 'group',
		'[attr.aria-label]': 'label()',
		style: 'display: block',
	},
	template: `
		<div class="kody-menu-group-label" aria-hidden="true">{{ label() }}</div>
		<ng-content />
	`,
})
export class KodyMenuGroupComponent {
	readonly label = input.required<string>()
}

/**
 * WAI-ARIA Menu Button built on `@angular/aria/menu` (`ngMenuTrigger`, `ngMenu`,
 * `ngMenuContent`). Enter, Space, or ArrowDown opens and focuses the first item;
 * arrows and typing move highlight; Escape or outside click closes and returns
 * focus to the trigger. Non-modal so the page continues to scroll.
 */
@Component({
	selector: 'kody-menu',
	imports: [NgMenu, NgMenuTrigger, NgMenuContent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		class: 'kody-overlay-anchor',
	},
	template: `
		<button
			#triggerBtn
			type="button"
			ngMenuTrigger
			#trigger="ngMenuTrigger"
			[menu]="menu"
			[disabled]="disabled()"
			[class]="triggerClasses()"
			[attr.aria-label]="triggerAriaLabel() ?? null"
			[attr.data-testid]="triggerTestId() ?? null"
			data-button=""
		>
			<ng-content select="[kodyMenuTrigger]" />
			@if (triggerLabel(); as label) {
				{{ label }}
			}
		</button>
		<div
			class="kody-overlay-positioner"
			[style.top]="
				side() === 'bottom' ? 'calc(100% + ' + sideOffset() + 'px)' : null
			"
			[style.bottom]="
				side() === 'top' ? 'calc(100% + ' + sideOffset() + 'px)' : null
			"
			[style.left]="
				align() === 'start' ? '0' : align() === 'center' ? '50%' : null
			"
			[style.right]="align() === 'end' ? '0' : null"
			[style.transform]="align() === 'center' ? 'translateX(-50%)' : null"
			[hidden]="!menu.visible()"
		>
			<div
				ngMenu
				#menu="ngMenu"
				class="kody-overlay-popup kody-menu-popup"
				[attr.aria-label]="ariaLabel()"
				(itemSelected)="onItemSelected($event)"
			>
				<ng-template ngMenuContent>
					<ng-content />
				</ng-template>
			</div>
		</div>
	`,
})
export class KodyMenuComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly doc = inject(DOCUMENT)
	private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef)

	private readonly menuDir = viewChild<NgMenu<string>>('menu')
	private readonly triggerDir = viewChild<NgMenuTrigger<string>>('trigger')

	readonly ariaLabel = input.required<string>()
	readonly triggerLabel = input<string | undefined>(undefined)
	readonly triggerAriaLabel = input<string | undefined>(undefined)
	readonly triggerTestId = input<string | undefined>(undefined)
	readonly triggerVariant = input<ButtonVariant>('secondary')
	readonly triggerSize = input<ButtonSize>('sm')
	readonly triggerIconOnly = input<boolean>(false)
	readonly disabled = input<boolean>(false)
	readonly align = input<MenuAlign>('start')
	readonly side = input<MenuSide>('bottom')
	readonly sideOffset = input<number>(4)

	readonly itemSelected = output<string | undefined>()

	protected readonly triggerClasses = computed(() =>
		[
			'kody-btn',
			`kody-btn--${this.triggerVariant()}`,
			`kody-btn--${this.triggerSize()}`,
			this.triggerIconOnly() ? 'kody-btn--icon-only' : '',
		]
			.filter(Boolean)
			.join(' '),
	)

	constructor() {
		effect((onCleanup) => {
			if (!isPlatformBrowser(this.platformId)) return
			const menu = this.menuDir()
			if (!menu || !menu.visible()) return

			const onPointerDown = (event: PointerEvent) => {
				const target = event.target as Node | null
				if (target && !this.hostRef.nativeElement.contains(target)) {
					menu.close()
				}
			}
			this.doc.addEventListener('pointerdown', onPointerDown, true)
			onCleanup(() => {
				this.doc.removeEventListener('pointerdown', onPointerDown, true)
			})
		})
	}

	open(): void {
		this.triggerDir()?.open()
	}

	close(): void {
		this.menuDir()?.close()
	}

	protected onItemSelected(value: string | undefined): void {
		this.itemSelected.emit(value)
	}
}
