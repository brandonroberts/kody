import { _IdGenerator } from '@angular/cdk/a11y'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	InjectionToken,
	input,
	output,
	signal,
	type Signal,
} from '@angular/core'

export type TabsVariant = 'segmented' | 'underline'
export type TabsSize = 'md' | 'lg'

export type TabsContext = {
	id: string
	active: Signal<string | undefined>
	disabled: Signal<boolean>
	variant: Signal<TabsVariant>
	select: (name: string) => void
	registerTab: (name: string, disabled: boolean) => void
}

export const KODY_TABS_CONTEXT = new InjectionToken<TabsContext>(
	'KODY_TABS_CONTEXT',
)

/**
 * WAI-ARIA Tabs with automatic activation: ArrowLeft, ArrowRight, Home, and
 * End move focus and select, skipping disabled tabs.
 */
@Component({
	selector: 'kody-tabs',
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [
		{
			provide: KODY_TABS_CONTEXT,
			useFactory: () => {
				const host = inject(KodyTabsComponent)
				return {
					id: host.baseId,
					active: host.effectiveActive,
					disabled: host.disabled,
					variant: host.variant,
					select: (name: string) => host.selectTab(name),
					registerTab: (name: string, disabled: boolean) =>
						host.registerTab(name, disabled),
				} satisfies TabsContext
			},
		},
	],
	host: {
		'[class]': 'classes()',
	},
	template: `<ng-content />`,
})
export class KodyTabsComponent {
	private readonly idGenerator = inject(_IdGenerator)
	readonly baseId = this.idGenerator.getId('kody-tabs-')

	readonly activeTab = input<string | undefined>(undefined)
	readonly defaultActiveTab = input<string | undefined>(undefined)
	readonly disabled = input<boolean>(false)
	readonly variant = input<TabsVariant>('segmented')
	readonly size = input<TabsSize>('md')

	readonly activeTabChange = output<string>()

	private readonly localActive = signal<string | undefined>(undefined)

	readonly effectiveActive = computed(
		() => this.activeTab() ?? this.localActive() ?? this.defaultActiveTab(),
	)

	protected readonly classes = computed(() =>
		[
			'kody-tabs',
			this.variant() === 'underline' ? 'kody-tabs--underline' : '',
			this.variant() === 'segmented' && this.size() === 'lg'
				? 'kody-tabs--lg'
				: '',
		]
			.filter(Boolean)
			.join(' '),
	)

	registerTab(name: string, disabled: boolean): void {
		if (
			!disabled &&
			this.activeTab() === undefined &&
			this.defaultActiveTab() === undefined &&
			this.localActive() === undefined
		) {
			this.localActive.set(name)
		}
	}

	selectTab(name: string): void {
		if (this.disabled()) return
		this.localActive.set(name)
		this.activeTabChange.emit(name)
	}
}

/** Tablist container handling WAI-ARIA horizontal keyboard navigation. */
@Component({
	selector: 'kody-tab-list',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		role: 'tablist',
		tabindex: '-1',
		class: 'kody-tab-list',
		'[attr.aria-label]': 'ariaLabel() ?? null',
		'[attr.aria-labelledby]': 'ariaLabelledBy() ?? null',
		'[attr.aria-disabled]': 'tabs.disabled() ? "true" : null',
		'(keydown)': 'onKeyDown($event)',
	},
	template: `<ng-content />`,
})
export class KodyTabListComponent {
	protected readonly tabs = inject(KODY_TABS_CONTEXT)

	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaLabelledBy = input<string | undefined>(undefined)

	protected onKeyDown(event: KeyboardEvent): void {
		if (event.defaultPrevented || this.tabs.disabled()) return
		if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
		const list = event.currentTarget as HTMLElement | null
		if (!list) return
		const tabButtons = Array.from(
			list.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'),
		)
		const index = tabButtons.indexOf(
			document.activeElement as HTMLButtonElement,
		)
		if (index < 0 || tabButtons.length === 0) return
		event.preventDefault()
		const nextIndex =
			event.key === 'Home'
				? 0
				: event.key === 'End'
					? tabButtons.length - 1
					: (index +
							(event.key === 'ArrowRight' ? 1 : -1) +
							tabButtons.length) %
						tabButtons.length
		tabButtons[nextIndex]?.focus()
		tabButtons[nextIndex]?.click()
	}
}

/** Individual tab button inside a `KodyTabListComponent`. */
@Component({
	selector: 'kody-tab',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<button
			type="button"
			role="tab"
			class="kody-tab"
			[id]="tabs.id + '-tab-' + name()"
			[attr.aria-selected]="selected()"
			[attr.aria-controls]="tabs.id + '-panel-' + name()"
			[disabled]="isDisabled()"
			[tabIndex]="selected() ? 0 : -1"
			[attr.data-state]="selected() ? 'active' : 'inactive'"
			(click)="select()"
		>
			<ng-content />
		</button>
	`,
})
export class KodyTabComponent {
	protected readonly tabs = inject(KODY_TABS_CONTEXT)

	readonly name = input.required<string>()
	readonly disabled = input<boolean>(false)

	protected readonly selected = computed(
		() => this.tabs.active() === this.name(),
	)
	protected readonly isDisabled = computed(
		() => this.disabled() || this.tabs.disabled(),
	)

	ngOnInit(): void {
		this.tabs.registerTab(this.name(), this.disabled())
	}

	protected select(): void {
		if (!this.isDisabled()) {
			this.tabs.select(this.name())
		}
	}
}

/** Tab panel associated with a matching `KodyTabComponent` by `name`. */
@Component({
	selector: 'kody-tab-panel',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		role: 'tabpanel',
		class: 'kody-tab-panel',
		'[attr.id]': 'tabs.id + "-panel-" + name()',
		'[attr.aria-labelledby]': 'tabs.id + "-tab-" + name()',
		'[hidden]': 'tabs.active() !== name()',
		tabindex: '0',
	},
	template: `<ng-content />`,
})
export class KodyTabPanelComponent {
	protected readonly tabs = inject(KODY_TABS_CONTEXT)
	readonly name = input.required<string>()
}
