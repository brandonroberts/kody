import { NgTemplateOutlet } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
} from '@angular/core'
import { KodySiteLinkComponent } from './site-link.component.ts'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg'

/**
 * The shared Kody Button primitive.
 * Renders a native `<button>` by default, or a `KodySiteLinkComponent`
 * (or hard reload `<a>`) when `href` is provided.
 */
@Component({
	selector: 'kody-button',
	imports: [NgTemplateOutlet, KodySiteLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<ng-template #projectedContent><ng-content /></ng-template>
		@if (href(); as linkHref) {
			<kody-site-link
				[href]="linkHref"
				[reloadDocument]="reloadDocument()"
				[download]="download()"
				[target]="target()"
				[rel]="rel()"
				[linkClass]="classes()"
				[ariaLabel]="ariaLabel()"
				[ariaDescribedBy]="ariaDescribedBy()"
				[ariaCurrent]="ariaCurrent()"
				[title]="title()"
				[dataButton]="true"
				(clicked)="clicked.emit($event)"
			>
				<ng-container [ngTemplateOutlet]="projectedContent" />
			</kody-site-link>
		} @else {
			<button
				data-button=""
				[type]="type()"
				[class]="classes()"
				[disabled]="isDisabled()"
				[attr.aria-busy]="ariaBusyAttr()"
				[attr.aria-label]="ariaLabel() ?? null"
				[attr.aria-describedby]="ariaDescribedBy() ?? null"
				[attr.aria-expanded]="ariaExpanded() ?? null"
				[attr.aria-pressed]="ariaPressed() ?? null"
				[attr.popovertarget]="popoverTarget() ?? null"
				[attr.data-open]="dataOpen() ? '' : null"
				[attr.data-copy-state]="dataCopyState() ?? null"
				[attr.title]="title() ?? null"
				[attr.data-testid]="testId() ?? null"
				(click)="handleClick($event)"
			>
				@if (pendingLabel(); as pendingText) {
					<span class="kody-btn-pending-stack">
						<span
							class="kody-btn-pending-label"
							[attr.aria-hidden]="pending() ? 'true' : null"
							[style.visibility]="pending() ? 'hidden' : null"
						>
							<ng-container [ngTemplateOutlet]="projectedContent" />
						</span>
						<span
							class="kody-btn-pending-label"
							[attr.aria-hidden]="pending() ? null : 'true'"
							[style.visibility]="pending() ? null : 'hidden'"
						>
							{{ pendingText }}
						</span>
					</span>
				} @else {
					<ng-container [ngTemplateOutlet]="projectedContent" />
				}
			</button>
		}
	`,
})
export class KodyButtonComponent {
	readonly variant = input<ButtonVariant>('primary')
	readonly size = input<ButtonSize>('sm')
	readonly iconOnly = input<boolean>(false)
	readonly mobileFullWidth = input<boolean>(false)
	readonly href = input<string | undefined>(undefined)
	readonly type = input<'button' | 'submit' | 'reset'>('button')
	readonly disabled = input<boolean>(false)
	readonly pending = input<boolean>(false)
	readonly pendingLabel = input<string | undefined>(undefined)
	readonly reloadDocument = input<boolean>(false)
	readonly download = input<string | boolean | undefined>(undefined)
	readonly target = input<string | undefined>(undefined)
	readonly rel = input<string | undefined>(undefined)
	readonly popoverTarget = input<string | undefined>(undefined)
	readonly dataOpen = input<boolean>(false)
	readonly dataCopyState = input<string | undefined>(undefined)
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaExpanded = input<string | boolean | undefined>(undefined)
	readonly ariaPressed = input<string | boolean | undefined>(undefined)
	readonly ariaCurrent = input<string | undefined>(undefined)
	readonly ariaBusy = input<boolean | undefined>(undefined)
	readonly title = input<string | undefined>(undefined)
	readonly testId = input<string | undefined>(undefined)
	readonly buttonClass = input<string>('')

	readonly clicked = output<MouseEvent>()

	protected readonly isDisabled = computed(
		() => this.pending() || this.disabled(),
	)

	protected readonly ariaBusyAttr = computed(() => {
		if (this.pending()) return 'true'
		const explicit = this.ariaBusy()
		return explicit !== undefined ? String(explicit) : null
	})

	protected readonly classes = computed(() =>
		[
			'kody-btn',
			`kody-btn--${this.variant()}`,
			`kody-btn--${this.size()}`,
			this.iconOnly() ? 'kody-btn--icon-only' : '',
			this.mobileFullWidth() ? 'kody-btn--mobile-full-width' : '',
			this.buttonClass(),
		]
			.filter(Boolean)
			.join(' '),
	)

	protected handleClick(event: MouseEvent): void {
		if (this.isDisabled()) {
			event.preventDefault()
			return
		}
		this.clicked.emit(event)
	}
}
