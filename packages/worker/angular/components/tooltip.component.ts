import { DOCUMENT, isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	ElementRef,
	inject,
	input,
	PLATFORM_ID,
} from '@angular/core'

export type TooltipSide = 'top' | 'bottom'
export type TooltipAlign = 'center' | 'start' | 'end'

/**
 * Hover and focus hint. Render as the last child of its trigger and point the
 * trigger's `aria-describedby` at `id`. Ships in SSR HTML so it works before
 * hydration, and Escape dismisses it until pointer or focus leaves (WCAG 1.4.13).
 */
@Component({
	selector: 'kody-tooltip',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		role: 'tooltip',
		'aria-hidden': 'true',
		'[attr.id]': 'id()',
		'[class]': 'classes()',
	},
	template: `<ng-content />`,
})
export class KodyTooltipComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly doc = inject(DOCUMENT)
	private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef)
	private readonly destroyRef = inject(DestroyRef)

	/** Fixed stable string ID matching the trigger's `aria-describedby`. */
	readonly id = input.required<string>()
	readonly side = input<TooltipSide>('top')
	readonly align = input<TooltipAlign>('center')
	readonly tooltipClass = input<string>('')

	protected readonly classes = computed(() =>
		[
			'kody-tooltip',
			`kody-tooltip--${this.side()}`,
			`kody-tooltip--${this.align()}`,
			this.tooltipClass(),
		]
			.filter(Boolean)
			.join(' '),
	)

	constructor() {
		if (!isPlatformBrowser(this.platformId)) return
		queueMicrotask(() => {
			const node = this.hostRef.nativeElement
			const trigger = node.parentElement
			if (!trigger) return

			const reset = () => {
				delete trigger.dataset['tooltipDismissed']
			}

			const onKeyDown = (event: KeyboardEvent) => {
				if (event.key !== 'Escape' || 'tooltipDismissed' in trigger.dataset) {
					return
				}
				const focused = trigger.closest(':focus-visible') as HTMLElement | null
				if (!focused && !trigger.matches(':hover')) return
				const visible = getComputedStyle(node).visibility === 'visible'
				trigger.dataset['tooltipDismissed'] = ''
				if (focused && focused !== trigger) {
					focused.addEventListener('blur', reset, { once: true })
				}
				if (focused && visible) event.preventDefault()
			}

			this.doc.addEventListener('keydown', onKeyDown, true)
			trigger.addEventListener('blur', reset)
			trigger.addEventListener('pointerenter', reset)
			trigger.addEventListener('pointerleave', reset)

			this.destroyRef.onDestroy(() => {
				this.doc.removeEventListener('keydown', onKeyDown, true)
				trigger.removeEventListener('blur', reset)
				trigger.removeEventListener('pointerenter', reset)
				trigger.removeEventListener('pointerleave', reset)
			})
		})
	}
}
