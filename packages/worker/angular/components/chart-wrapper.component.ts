import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'
import type { ChartValue } from '@tanstack/charts'
import {
	Chart as TanStackAngularChart,
	type ChartOptions,
} from '@tanstack/charts/angular'
import { motion } from '@tanstack/charts/motion'

const defaultMotionRenderer = motion({
	transition: { type: 'spring' },
	respectReducedMotion: true,
})

/**
 * Shared chart host wrapping `@tanstack/charts/angular` (`<tanstack-chart>`)
 * with Kody's spring motion renderer (respecting `prefers-reduced-motion`),
 * accessible container title/description, and optional legend slot.
 */
@Component({
	selector: 'kody-chart-wrapper',
	imports: [TanStackAngularChart],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		class: 'kody-chart-wrapper',
	},
	template: `
		@if (title(); as heading) {
			<div class="kody-stack kody-stack--xs">
				<h3 class="kody-section-title">{{ heading }}</h3>
				@if (description(); as desc) {
					<p class="kody-section-description">{{ desc }}</p>
				}
			</div>
		}
		<div
			class="kody-chart-surface"
			role="img"
			[attr.aria-label]="ariaLabel() ?? title() ?? 'Chart'"
		>
			<tanstack-chart [options]="resolvedOptions()" />
		</div>
		<ng-content />
	`,
})
export class KodyChartWrapperComponent<
	TDatum = unknown,
	TXValue extends ChartValue = ChartValue,
	TYValue extends ChartValue = ChartValue,
> {
	readonly options =
		input.required<Omit<ChartOptions<TDatum, TXValue, TYValue>, 'renderer'>>()
	readonly title = input<string | undefined>(undefined)
	readonly description = input<string | undefined>(undefined)
	readonly ariaLabel = input<string | undefined>(undefined)

	protected readonly resolvedOptions = computed(
		() =>
			({
				...this.options(),
				renderer: defaultMotionRenderer,
			}) as ChartOptions<TDatum, TXValue, TYValue>,
	)
}
