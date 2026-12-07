import { isPlatformBrowser, NgTemplateOutlet } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	type ElementRef,
	inject,
	input,
	PLATFORM_ID,
	signal,
	viewChild,
	type TemplateRef,
} from '@angular/core'
import {
	defaultRangeExtractor,
	injectVirtualizer,
} from '@tanstack/angular-virtual'

export type VirtualCollectionItemContext = {
	$implicit: number
	index: number
	key: string
}

/**
 * Windowed virtual list/grid backed by `@tanstack/angular-virtual`.
 * Retains focused item across scrolling and responsive `ResizeObserver` column
 * reflows, and supports Arrow/Home/End keyboard navigation.
 */
@Component({
	selector: 'kody-virtual-collection',
	imports: [NgTemplateOutlet],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex: 1;
			min-height: 0;
			min-width: 0;
			height: 100%;
		}
	`,
	template: `
		<div
			#scrollRoot
			class="kody-virtual-collection"
			data-virtual-collection=""
			[attr.aria-label]="label() ?? null"
			(focusin)="onFocusIn($event)"
			(keydown)="onKeyDown($event)"
		>
			<div
				class="kody-virtual-collection-inner"
				[style.height.px]="virtualizer.getTotalSize()"
			>
				@for (cell of renderedCells(); track cell.key) {
					<div
						class="kody-virtual-collection-item"
						[style.left]="cell.left"
						[style.width]="cell.width"
						[style.height.px]="rowHeight()"
						[style.transform]="'translateY(' + cell.top + 'px)'"
					>
						<ng-container
							[ngTemplateOutlet]="itemTemplate()"
							[ngTemplateOutletContext]="{
								$implicit: cell.index,
								index: cell.index,
								key: cell.key,
							}"
						/>
					</div>
				}
			</div>
		</div>
	`,
})
export class KodyVirtualCollectionComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly scrollRoot =
		viewChild<ElementRef<HTMLDivElement>>('scrollRoot')

	readonly keys = input.required<ReadonlyArray<string>>()
	readonly itemTemplate =
		input.required<TemplateRef<VirtualCollectionItemContext>>()
	readonly grid = input<boolean>(false)
	readonly rowHeight = input<number>(32)
	readonly itemWidth = input<number>(130)
	readonly label = input<string | undefined>(undefined)
	readonly activeKey = input<string | undefined>(undefined)

	protected readonly columns = signal<number>(1)
	protected readonly focusedKey = signal<string | null>(null)
	private pendingFocusKey: string | null = null

	private readonly focusedIndex = computed(() => {
		const key = this.focusedKey()
		return key ? this.keys().indexOf(key) : -1
	})

	protected readonly virtualizer = injectVirtualizer(() => {
		const cols = this.columns()
		const allKeys = this.keys()
		const fIndex = this.focusedIndex()
		return {
			scrollElement: this.scrollRoot(),
			count: Math.ceil(allKeys.length / cols),
			estimateSize: () => this.rowHeight(),
			getItemKey: (index: number) => allKeys[index * cols] ?? index,
			overscan: 5,
			initialRect: { width: 800, height: 600 },
			rangeExtractor: (range) => {
				const indexes = defaultRangeExtractor(range)
				if (fIndex >= 0) indexes.push(Math.floor(fIndex / cols))
				return [...new Set(indexes)].sort((a, b) => a - b)
			},
		}
	})

	protected readonly renderedCells = computed(() => {
		const allKeys = this.keys()
		const cols = this.columns()
		const isGrid = this.grid()
		const gap = isGrid ? 12 : 0
		const cells: Array<{
			index: number
			key: string
			top: number
			left: string
			width: string
		}> = []
		for (const row of this.virtualizer.getVirtualItems()) {
			const countInRow = Math.min(cols, allKeys.length - row.index * cols)
			for (let lane = 0; lane < countInRow; lane++) {
				const index = row.index * cols + lane
				const key = allKeys[index]
				if (key === undefined) continue
				cells.push({
					index,
					key,
					top: row.start,
					left: `calc(${(lane * 100) / cols}% + ${(gap * lane) / cols}px)`,
					width: `calc((100% - ${gap * (cols - 1)}px) / ${cols})`,
				})
			}
		}
		return cells
	})

	constructor() {
		effect(() => {
			const active = this.activeKey()
			const allKeys = this.keys()
			const cols = this.columns()
			if (active && allKeys.includes(active)) {
				this.focusedKey.set(active)
				this.virtualizer.scrollToIndex(
					Math.floor(allKeys.indexOf(active) / cols),
					{ align: 'auto' },
				)
			}
		})

		effect((onCleanup) => {
			if (!isPlatformBrowser(this.platformId)) return
			const root = this.scrollRoot()?.nativeElement
			if (!root || !this.grid()) {
				this.columns.set(1)
				return
			}
			const widthPx = this.itemWidth()
			const observer = new ResizeObserver(([entry]) => {
				const w = entry?.contentRect.width ?? widthPx
				this.columns.set(Math.max(1, Math.floor((w + 12) / (widthPx + 12))))
			})
			observer.observe(root)
			onCleanup(() => observer.disconnect())
		})

		effect(() => {
			// Re-run whenever rendered cells update to fulfill deferred focus
			this.renderedCells()
			if (!this.pendingFocusKey || !isPlatformBrowser(this.platformId)) return
			const root = this.scrollRoot()?.nativeElement
			const el = root?.querySelector<HTMLElement>(
				`[data-browser-item="${CSS.escape(this.pendingFocusKey)}"]`,
			)
			if (el) {
				this.pendingFocusKey = null
				el.focus({ preventScroll: true })
			}
		})
	}

	protected onFocusIn(event: FocusEvent): void {
		const target = event.target as Element | null
		const item = target?.closest<HTMLElement>('[data-browser-item]')
		if (item?.dataset['browserItem']) {
			this.focusedKey.set(item.dataset['browserItem'])
		}
	}

	protected onKeyDown(event: KeyboardEvent): void {
		if (
			event.altKey ||
			event.ctrlKey ||
			event.metaKey ||
			event.shiftKey ||
			(event.target as Element | null)?.closest(
				'input,textarea,select,[contenteditable=true]',
			)
		) {
			return
		}
		const item = (event.target as Element | null)?.closest<HTMLElement>(
			'[data-browser-item]',
		)
		if (!item) return
		const allKeys = this.keys()
		const index = allKeys.indexOf(item.dataset['browserItem'] ?? '')
		if (index < 0) return
		const cols = this.columns()
		const isGrid = this.grid()
		const step =
			event.key === 'ArrowDown'
				? cols
				: event.key === 'ArrowUp'
					? -cols
					: isGrid && event.key === 'ArrowRight'
						? 1
						: isGrid && event.key === 'ArrowLeft'
							? -1
							: 0
		if (!step && event.key !== 'Home' && event.key !== 'End') return
		event.preventDefault()
		event.stopPropagation()
		const nextIndex =
			event.key === 'Home'
				? 0
				: event.key === 'End'
					? allKeys.length - 1
					: Math.max(0, Math.min(allKeys.length - 1, index + step))
		this.focusIndex(nextIndex)
	}

	private focusIndex(index: number): void {
		const id = this.keys()[index]
		if (id === undefined) return
		this.focusedKey.set(id)
		this.pendingFocusKey = id
		this.virtualizer.scrollToIndex(Math.floor(index / this.columns()), {
			align: 'auto',
		})
		if (!isPlatformBrowser(this.platformId)) return
		const root = this.scrollRoot()?.nativeElement
		const el = root?.querySelector<HTMLElement>(
			`[data-browser-item="${CSS.escape(id)}"]`,
		)
		if (el) {
			this.pendingFocusKey = null
			el.focus({ preventScroll: true })
		}
	}
}
