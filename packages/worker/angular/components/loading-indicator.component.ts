import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'
import {
	kodyMarkOutlinedLeftEyePathD,
	kodyMarkOutlinedNosePathD,
	kodyMarkOutlinedOuterPathD,
	kodyMarkOutlinedRightEyePathD,
	kodyMarkPathTransform,
	kodyMarkViewBox,
} from './kody-mark-path.ts'

/**
 * Shared loading indicator using `.kody-loading` CSS animations from
 * `public/styles.css`. Compact (`inline` or `overlay`) draws a ring;
 * default draws the tracing Kody mark outline.
 */
@Component({
	selector: 'kody-loading-indicator',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<span role="status" [attr.aria-label]="label()" [class]="classes()">
			@if (compact()) {
				<span class="kody-loading-ring" aria-hidden="true"></span>
			} @else {
				<svg
					aria-hidden="true"
					[attr.viewBox]="viewBox"
					class="kody-loading-mark"
				>
					<g
						[attr.transform]="pathTransform"
						fill="none"
						stroke="currentColor"
						stroke-width="18"
						stroke-linecap="round"
						stroke-linejoin="round"
					>
						@for (d of outlinePaths; track $index) {
							<path [attr.d]="d" pathLength="1" />
						}
					</g>
				</svg>
			}
		</span>
	`,
})
export class KodyLoadingIndicatorComponent {
	readonly label = input<string>('Loading')
	readonly inline = input<boolean>(false)
	readonly overlay = input<boolean>(false)

	protected readonly viewBox = kodyMarkViewBox
	protected readonly pathTransform = kodyMarkPathTransform
	protected readonly outlinePaths = [
		kodyMarkOutlinedOuterPathD,
		kodyMarkOutlinedLeftEyePathD,
		kodyMarkOutlinedRightEyePathD,
		kodyMarkOutlinedNosePathD,
	] as const

	protected readonly compact = computed(() => this.inline() || this.overlay())

	protected readonly classes = computed(() => {
		if (this.overlay()) {
			return 'kody-loading kody-loading-inline kody-loading-overlay'
		}
		if (this.inline()) {
			return 'kody-loading kody-loading-inline'
		}
		return 'kody-loading'
	})
}
