import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	inject,
	input,
	signal,
} from '@angular/core'
import { writeClipboardText } from '#client/clipboard.ts'
import {
	KodyButtonComponent,
	type ButtonSize,
	type ButtonVariant,
} from './button.component.ts'
import { KodyIconComponent } from './icon.component.ts'
import {
	KodyTooltipComponent,
	type TooltipAlign,
	type TooltipSide,
} from './tooltip.component.ts'

export const ONBOARDING_COPIED_CONNECT_ACTION_EVENT =
	'kody-onboarding-connect-copied'

export type CopyTextButtonVariant =
	| 'primary'
	| 'secondary'
	| 'pill'
	| 'ghost'
	| 'chip'

export type CopyTextButtonTooltip = {
	id: string
	text: string
	side?: TooltipSide
	align?: TooltipAlign
}

/**
 * Button that copies `value` to the clipboard and shows layout-stable
 * blur-crossfade "Copied" / "Copy failed" feedback before returning to idle.
 */
@Component({
	selector: 'kody-copy-text-button',
	imports: [KodyButtonComponent, KodyIconComponent, KodyTooltipComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<kody-button
			type="button"
			[variant]="resolvedStyle().variant"
			[size]="resolvedStyle().size"
			[iconOnly]="iconOnly()"
			[disabled]="status() === 'copying'"
			[ariaBusy]="status() === 'copying'"
			[ariaLabel]="ariaLabel()"
			[ariaDescribedBy]="tooltip()?.id"
			[title]="resolvedTitle()"
			[buttonClass]="resolvedClass()"
			(clicked)="copyValue($event)"
		>
			@if (iconOnly()) {
				<kody-icon
					[name]="visibleCopyState() === 'copied' ? 'check' : 'copy'"
					size="14"
				/>
			} @else {
				<span
					data-swap-label=""
					[attr.data-active]="visibleCopyState() === 'idle' ? 'true' : null"
					[attr.aria-hidden]="visibleCopyState() === 'idle' ? null : 'true'"
				>
					{{ idleLabel() }}
				</span>
				<span
					data-swap-label=""
					[attr.data-active]="visibleCopyState() === 'copied' ? 'true' : null"
					[attr.aria-hidden]="visibleCopyState() === 'copied' ? null : 'true'"
				>
					{{ copiedLabel() }}
				</span>
				<span
					data-swap-label=""
					[attr.data-active]="visibleCopyState() === 'error' ? 'true' : null"
					[attr.aria-hidden]="visibleCopyState() === 'error' ? null : 'true'"
				>
					Copy failed
				</span>
			}
			<span role="status" class="kody-visually-hidden">
				{{ statusAnnouncement() }}
			</span>
			@if (tooltip(); as tip) {
				<kody-tooltip
					[id]="tip.id"
					[side]="tip.side ?? 'bottom'"
					[align]="tip.align ?? 'center'"
				>
					{{ tip.text }}
				</kody-tooltip>
			}
		</kody-button>
	`,
})
export class KodyCopyTextButtonComponent {
	private readonly destroyRef = inject(DestroyRef)

	readonly value = input.required<string>()
	readonly idleLabel = input<string>('Copy')
	readonly copiedLabel = input<string>('Copied')
	readonly variant = input<CopyTextButtonVariant>('primary')
	readonly size = input<'md' | 'sm' | undefined>(undefined)
	readonly iconOnly = input<boolean>(false)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly title = input<string | undefined>(undefined)
	readonly buttonClass = input<string>('')
	readonly tooltip = input<CopyTextButtonTooltip | undefined>(undefined)
	readonly signalsConnectAction = input<boolean>(false)

	protected readonly status = signal<'idle' | 'copying' | 'copied' | 'error'>(
		'idle',
	)

	private resetTimer: ReturnType<typeof setTimeout> | null = null
	private destroyed = false

	protected readonly visibleCopyState = computed<'idle' | 'copied' | 'error'>(
		() => {
			const s = this.status()
			return s === 'copying' ? 'idle' : s
		},
	)

	protected readonly resolvedStyle = computed<{
		variant: ButtonVariant
		size: ButtonSize
	}>(() => {
		if (this.iconOnly()) {
			return { variant: 'secondary', size: 'xs' }
		}
		const variant = this.variant()
		const size = this.size()
		switch (variant) {
			case 'primary':
				return { variant: 'primary', size: size ?? 'md' }
			case 'secondary':
				return { variant: 'secondary', size: size ?? 'md' }
			case 'pill':
				return { variant: 'primary', size: size === 'sm' ? 'sm' : 'lg' }
			case 'ghost':
				return { variant: 'secondary', size: size === 'sm' ? 'sm' : 'lg' }
			case 'chip':
				return { variant: 'secondary', size: 'xs' }
		}
	})

	protected readonly resolvedTitle = computed(
		() =>
			this.title() ??
			(this.iconOnly() ? (this.ariaLabel() ?? 'Copy') : undefined),
	)

	protected readonly resolvedClass = computed(() =>
		[this.iconOnly() ? '' : 'kody-swap-label', this.buttonClass()]
			.filter(Boolean)
			.join(' '),
	)

	protected readonly statusAnnouncement = computed(() => {
		switch (this.visibleCopyState()) {
			case 'copied':
				return this.copiedLabel()
			case 'error':
				return 'Copy failed'
			default:
				return ''
		}
	})

	constructor() {
		this.destroyRef.onDestroy(() => {
			this.destroyed = true
			if (this.resetTimer !== null) clearTimeout(this.resetTimer)
		})
	}

	protected async copyValue(event: MouseEvent): Promise<void> {
		if (this.status() === 'copying') return
		this.status.set('copying')
		if (this.resetTimer !== null) {
			clearTimeout(this.resetTimer)
			this.resetTimer = null
		}
		try {
			await writeClipboardText(this.value())
			if (this.destroyed) return
			this.status.set('copied')
			if (
				this.signalsConnectAction() &&
				event.currentTarget instanceof HTMLElement
			) {
				event.currentTarget.dispatchEvent(
					new CustomEvent(ONBOARDING_COPIED_CONNECT_ACTION_EVENT, {
						bubbles: true,
					}),
				)
			}
		} catch {
			if (this.destroyed) return
			this.status.set('error')
		}
		this.resetTimer = setTimeout(() => {
			this.resetTimer = null
			if (!this.destroyed) this.status.set('idle')
		}, 2000)
	}
}
