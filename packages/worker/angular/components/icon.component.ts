import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'
import { iconGlyphShapes, type IconName } from './icon-glyphs.ts'

export type { IconName } from './icon-glyphs.ts'

const iconicGlyphViewBox = '3.75 3.75 16.5 16.5'

/**
 * Renders any of the 67 Iconic SVG glyphs cropped to `3.75 3.75 16.5 16.5`.
 * Uses pure Angular SVG templates (zero innerHTML, zero React).
 */
@Component({
	selector: 'kody-icon',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: inline-flex;
			align-items: center;
			justify-content: center;
			flex: none;
			line-height: 1;
		}
		svg {
			display: block;
		}
	`,
	template: `
		<svg
			[attr.data-icon]="name()"
			[attr.viewBox]="viewBox"
			[attr.width]="size()"
			[attr.height]="size()"
			fill="none"
			[attr.aria-hidden]="labelled() ? null : 'true'"
			[attr.role]="labelled() ? 'img' : null"
			[attr.aria-label]="labelled() ? title() : null"
			focusable="false"
		>
			@for (shape of shapes(); track $index) {
				@switch (shape.tag) {
					@case ('path') {
						<svg:path
							[attr.d]="shape.d"
							[attr.stroke]="shape.stroke ?? null"
							[attr.stroke-width]="shape.strokeWidth ?? null"
							[attr.stroke-linecap]="shape.strokeLinecap ?? null"
							[attr.stroke-linejoin]="shape.strokeLinejoin ?? null"
							[attr.fill]="shape.fill ?? null"
							[attr.fill-rule]="shape.fillRule ?? null"
							[attr.clip-rule]="shape.clipRule ?? null"
							[attr.opacity]="shape.opacity ?? null"
						/>
					}
					@case ('circle') {
						<svg:circle
							[attr.cx]="shape.cx"
							[attr.cy]="shape.cy"
							[attr.r]="shape.r"
							[attr.stroke]="shape.stroke ?? null"
							[attr.stroke-width]="shape.strokeWidth ?? null"
							[attr.stroke-linecap]="shape.strokeLinecap ?? null"
							[attr.stroke-linejoin]="shape.strokeLinejoin ?? null"
							[attr.fill]="shape.fill ?? null"
							[attr.opacity]="shape.opacity ?? null"
						/>
					}
					@case ('rect') {
						<svg:rect
							[attr.x]="shape.x"
							[attr.y]="shape.y"
							[attr.width]="shape.width"
							[attr.height]="shape.height"
							[attr.rx]="shape.rx ?? null"
							[attr.ry]="shape.ry ?? null"
							[attr.stroke]="shape.stroke ?? null"
							[attr.stroke-width]="shape.strokeWidth ?? null"
							[attr.stroke-linecap]="shape.strokeLinecap ?? null"
							[attr.stroke-linejoin]="shape.strokeLinejoin ?? null"
							[attr.fill]="shape.fill ?? null"
							[attr.opacity]="shape.opacity ?? null"
						/>
					}
				}
			}
		</svg>
	`,
})
export class KodyIconComponent {
	readonly name = input.required<IconName>()
	readonly size = input<string>('1em')
	readonly title = input<string | undefined>(undefined)

	protected readonly viewBox = iconicGlyphViewBox
	protected readonly shapes = computed(() => iconGlyphShapes[this.name()] ?? [])
	protected readonly labelled = computed(() => Boolean(this.title()?.trim()))
}
