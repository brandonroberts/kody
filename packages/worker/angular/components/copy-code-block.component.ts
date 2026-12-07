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
	plainHighlightedCode,
	type HighlightedCode,
} from '#universal/highlighted-code.ts'
import { KodyButtonComponent } from './button.component.ts'
import { KodyIconComponent, type IconName } from './icon.component.ts'
import { KodySyntaxHighlightComponent } from './syntax-highlight.component.ts'

export type CopyFeedbackStatus = 'idle' | 'copying' | 'copied' | 'error'

/**
 * Highlighted `<pre>` code block with an optional corner copy button for
 * first-party markdown surfaces and snippets.
 */
@Component({
	selector: 'kody-copy-code-block',
	imports: [
		KodyButtonComponent,
		KodyIconComponent,
		KodySyntaxHighlightComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[attr.lang]': 'null',
	},
	styles: `
		:host {
			display: block;
			min-width: 0;
			max-width: 100%;
		}
	`,
	template: `
		<div class="kody-copy-code" [attr.data-copy-code]="copy() ? '' : null">
			<kody-syntax-highlight [highlighted]="resolvedHighlighted()" />
			@if (copy()) {
				<kody-button
					size="sm"
					variant="secondary"
					[iconOnly]="true"
					type="button"
					[disabled]="status() === 'copying'"
					[ariaBusy]="status() === 'copying'"
					[dataCopyState]="visibleCopyState()"
					ariaLabel="Copy code to clipboard"
					buttonClass="kody-copy-code-btn"
					(clicked)="copyCode()"
				>
					<kody-icon [name]="copyIcon()" size="1rem" />
				</kody-button>
				<span role="status" class="kody-visually-hidden">
					{{ statusAnnouncement() }}
				</span>
			}
		</div>
	`,
})
export class KodyCopyCodeBlockComponent {
	private readonly destroyRef = inject(DestroyRef)

	readonly code = input.required<string>()
	readonly lang = input<string | null | undefined>(undefined)
	readonly copy = input<boolean>(true)
	readonly highlighted = input<HighlightedCode | undefined>(undefined)

	protected readonly status = signal<CopyFeedbackStatus>('idle')

	private resetTimer: ReturnType<typeof setTimeout> | null = null
	private destroyed = false

	protected readonly resolvedHighlighted = computed(
		() =>
			this.highlighted() ??
			plainHighlightedCode(this.code(), this.lang() ?? undefined),
	)

	protected readonly visibleCopyState = computed<'idle' | 'copied' | 'error'>(
		() => {
			const s = this.status()
			return s === 'copying' ? 'idle' : s
		},
	)

	protected readonly copyIcon = computed<IconName>(() => {
		switch (this.visibleCopyState()) {
			case 'copied':
				return 'check'
			case 'error':
				return 'warning-triangle'
			default:
				return 'copy'
		}
	})

	protected readonly statusAnnouncement = computed(() => {
		switch (this.visibleCopyState()) {
			case 'copied':
				return 'Copied'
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

	protected async copyCode(): Promise<void> {
		if (this.status() === 'copying') return
		this.status.set('copying')
		if (this.resetTimer !== null) {
			clearTimeout(this.resetTimer)
			this.resetTimer = null
		}
		try {
			await writeClipboardText(this.code())
			if (this.destroyed) return
			this.status.set('copied')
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
