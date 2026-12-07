import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'
import {
	kodyMarkAspectRatio,
	kodyMarkOutlinedLeftEyePathD,
	kodyMarkOutlinedNosePathD,
	kodyMarkOutlinedRightEyePathD,
	kodyMarkOutlinedRingPathD,
	kodyMarkPathD,
	kodyMarkPathTransform,
	kodyMarkViewBox,
} from './kody-mark-path.ts'

export type KodyMarkVariant = 'auto' | 'solid' | 'outlined'

/**
 * Inline Kody mark. Light mode uses the outlined filled-path treatment; dark
 * mode uses the solid fill. Both share the same viewBox and silhouette
 * footprint so theme swaps do not shift layout. Ink follows `currentColor`.
 */
@Component({
	selector: 'kody-mark',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: inline-flex;
			flex-shrink: 0;
			color: inherit;
		}
		svg {
			display: block;
			flex-shrink: 0;
			color: inherit;
		}
		.kody-mark-outlined {
			display: inline;
		}
		.kody-mark-solid {
			display: none;
		}
		@media (prefers-color-scheme: dark) {
			.kody-mark-outlined {
				display: none;
			}
			.kody-mark-solid {
				display: inline;
			}
		}
	`,
	template: `
		<svg
			xmlns="http://www.w3.org/2000/svg"
			[attr.viewBox]="viewBox"
			[attr.width]="width()"
			[attr.height]="size()"
			[attr.role]="labelled() ? 'img' : null"
			[attr.aria-hidden]="labelled() ? null : 'true'"
			[attr.aria-label]="labelled() ? title() : null"
			focusable="false"
		>
			@if (labelled()) {
				<title>{{ title() }}</title>
			}
			@if (showOutlined()) {
				<g [class.kody-mark-outlined]="variant() === 'auto'">
					<path
						fill="currentColor"
						fill-rule="evenodd"
						[attr.transform]="pathTransform"
						[attr.d]="outlinedRingD"
					/>
					<path
						fill="currentColor"
						[attr.transform]="pathTransform"
						[attr.d]="outlinedLeftEyeD"
					/>
					<path
						fill="currentColor"
						[attr.transform]="pathTransform"
						[attr.d]="outlinedRightEyeD"
					/>
					<path
						fill="currentColor"
						[attr.transform]="pathTransform"
						[attr.d]="outlinedNoseD"
					/>
				</g>
			}
			@if (showSolid()) {
				<path
					[class.kody-mark-solid]="variant() === 'auto'"
					fill="currentColor"
					fill-rule="evenodd"
					[attr.transform]="pathTransform"
					[attr.d]="solidD"
				/>
			}
		</svg>
	`,
})
export class KodyMarkComponent {
	readonly size = input<number>(34)
	readonly variant = input<KodyMarkVariant>('auto')
	readonly title = input<string>('')

	protected readonly viewBox = kodyMarkViewBox
	protected readonly pathTransform = kodyMarkPathTransform
	protected readonly solidD = kodyMarkPathD
	protected readonly outlinedRingD = kodyMarkOutlinedRingPathD
	protected readonly outlinedLeftEyeD = kodyMarkOutlinedLeftEyePathD
	protected readonly outlinedRightEyeD = kodyMarkOutlinedRightEyePathD
	protected readonly outlinedNoseD = kodyMarkOutlinedNosePathD

	protected readonly width = computed(() =>
		Math.round(this.size() * kodyMarkAspectRatio),
	)
	protected readonly labelled = computed(() => this.title().trim().length > 0)
	protected readonly showOutlined = computed(
		() => this.variant() === 'outlined' || this.variant() === 'auto',
	)
	protected readonly showSolid = computed(
		() => this.variant() === 'solid' || this.variant() === 'auto',
	)
}
