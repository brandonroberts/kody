import {
	ConfigurableFocusTrapFactory,
	_IdGenerator,
	type ConfigurableFocusTrap,
} from '@angular/cdk/a11y'
import { DOCUMENT, isPlatformBrowser, NgTemplateOutlet } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	type ElementRef,
	inject,
	input,
	output,
	PLATFORM_ID,
	viewChild,
} from '@angular/core'

export type DialogSize = 'sm' | 'md' | 'lg'
export type DialogPlacement = 'center' | 'side'
export type DialogRole = 'dialog' | 'alertdialog'

/** Right-aligned, wrapping row for a dialog's action buttons. */
@Component({
	selector: 'kody-dialog-actions',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		class: 'kody-dialog-actions',
	},
	template: `<ng-content />`,
})
export class KodyDialogActionsComponent {}

/**
 * Modal dialog (`role="dialog"` or `role="alertdialog"`).
 * Traps focus inside the popup while open, sets background siblings `inert`
 * and locks page scroll, closes via `closed` output on Escape (or outside
 * click when `dismissOnOutsideClick` is true and `role !== 'alertdialog'`),
 * and restores focus to the opener on close.
 */
@Component({
	selector: 'kody-dialog',
	imports: [NgTemplateOutlet],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<ng-template #projectedContent><ng-content /></ng-template>
		@if (open()) {
			<div
				class="kody-dialog-backdrop"
				[class.kody-dialog-backdrop--side]="placement() === 'side'"
				aria-hidden="true"
				(click)="onBackdropClick()"
			></div>
			<div
				#popupEl
				tabindex="-1"
				[attr.role]="role()"
				aria-modal="true"
				[attr.aria-busy]="ariaBusy() ? 'true' : null"
				[attr.aria-label]="title() ? null : (ariaLabel() ?? null)"
				[attr.aria-labelledby]="title() ? titleId : null"
				[attr.aria-describedby]="description() ? descriptionId : null"
				[class]="popupClasses()"
			>
				@if (title(); as headingText) {
					<div class="kody-dialog-stack">
						<h2 [id]="titleId" class="kody-dialog-title">{{ headingText }}</h2>
						@if (description(); as descText) {
							<p [id]="descriptionId" class="kody-dialog-description">
								{{ descText }}
							</p>
						}
						<ng-container [ngTemplateOutlet]="projectedContent" />
					</div>
				} @else {
					<ng-container [ngTemplateOutlet]="projectedContent" />
				}
			</div>
		}
	`,
})
export class KodyDialogComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly doc = inject(DOCUMENT)
	private readonly focusTrapFactory = inject(ConfigurableFocusTrapFactory)
	private readonly idGenerator = inject(_IdGenerator)
	private readonly destroyRef = inject(DestroyRef)

	private readonly popupEl = viewChild<ElementRef<HTMLElement>>('popupEl')

	readonly open = input.required<boolean>()
	readonly size = input<DialogSize>('sm')
	readonly placement = input<DialogPlacement>('center')
	readonly role = input<DialogRole>('dialog')
	readonly dismissOnOutsideClick = input<boolean>(false)
	readonly flush = input<boolean>(false)
	readonly title = input<string | undefined>(undefined)
	readonly description = input<string | undefined>(undefined)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaBusy = input<boolean | undefined>(undefined)
	readonly dialogClass = input<string>('')

	readonly closed = output<void>()

	protected readonly baseId = this.idGenerator.getId('kody-dialog-')
	protected readonly titleId = `${this.baseId}-title`
	protected readonly descriptionId = `${this.baseId}-description`

	private focusTrap: ConfigurableFocusTrap | null = null
	private opener: HTMLElement | null = null
	private previousOverflow: string | null = null
	private inertedElements: Array<HTMLElement> = []

	protected readonly popupClasses = computed(() =>
		[
			'kody-dialog-popup',
			`kody-dialog-popup--${this.size()}`,
			this.placement() === 'side' ? 'kody-dialog-popup--side' : '',
			this.flush() ? 'kody-dialog-popup--flush' : '',
			this.dialogClass(),
		]
			.filter(Boolean)
			.join(' '),
	)

	constructor() {
		effect((onCleanup) => {
			if (!isPlatformBrowser(this.platformId)) return
			const isOpen = this.open()
			const popup = this.popupEl()?.nativeElement
			if (!isOpen || !popup) return

			this.opener =
				this.doc.activeElement instanceof HTMLElement
					? this.doc.activeElement
					: null

			// Lock body scroll
			this.previousOverflow = this.doc.body.style.overflow
			this.doc.body.style.overflow = 'hidden'

			// Mark top-level body children not containing the dialog as inert
			this.inertedElements = []
			for (const child of Array.from(this.doc.body.children)) {
				if (
					child instanceof HTMLElement &&
					!child.contains(popup) &&
					!child.inert
				) {
					child.inert = true
					this.inertedElements.push(child)
				}
			}

			// Create and activate CDK focus trap
			this.focusTrap = this.focusTrapFactory.create(popup)
			this.focusTrap.focusInitialElementWhenReady().then((moved) => {
				if (!moved) popup.focus()
			})

			const onKeyDown = (event: KeyboardEvent) => {
				if (event.key === 'Escape') {
					event.preventDefault()
					event.stopPropagation()
					this.closed.emit()
				}
			}
			this.doc.addEventListener('keydown', onKeyDown, true)

			onCleanup(() => {
				this.doc.removeEventListener('keydown', onKeyDown, true)
				this.teardownModalState()
			})
		})

		this.destroyRef.onDestroy(() => {
			this.teardownModalState()
		})
	}

	protected onBackdropClick(): void {
		if (this.role() === 'alertdialog') return
		if (this.dismissOnOutsideClick()) {
			this.closed.emit()
		}
	}

	private teardownModalState(): void {
		if (this.focusTrap) {
			this.focusTrap.destroy()
			this.focusTrap = null
		}
		for (const el of this.inertedElements) {
			el.inert = false
		}
		this.inertedElements = []
		if (this.previousOverflow !== null && isPlatformBrowser(this.platformId)) {
			this.doc.body.style.overflow = this.previousOverflow
			this.previousOverflow = null
		}
		if (this.opener && this.opener.isConnected) {
			this.opener.focus()
		}
		this.opener = null
	}
}
