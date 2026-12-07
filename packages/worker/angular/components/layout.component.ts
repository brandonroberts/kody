import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'

export type SpaceToken = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl'
export type LayoutAlign = 'start' | 'center' | 'end' | 'baseline' | 'stretch'
export type LayoutJustify = 'start' | 'center' | 'end' | 'between'

/**
 * Vertical rhythm between siblings. Children keep `margin: 0` and
 * `kody-stack`'s token `gap` separates them.
 */
@Component({
	selector: 'kody-stack',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[class]': 'hostClasses()',
	},
	template: `<ng-content />`,
})
export class KodyStackComponent {
	readonly gap = input<SpaceToken>('md')
	readonly align = input<LayoutAlign | undefined>(undefined)

	protected readonly hostClasses = computed(() =>
		[
			'kody-stack',
			`kody-stack--${this.gap()}`,
			this.align() ? `kody-stack--align-${this.align()}` : '',
		]
			.filter(Boolean)
			.join(' '),
	)
}

/**
 * Wrapping horizontal row for button groups, toolbars, and meta rows.
 * Wraps by default so narrow widths never push actions off screen.
 */
@Component({
	selector: 'kody-inline',
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'[class]': 'hostClasses()',
	},
	template: `<ng-content />`,
})
export class KodyInlineComponent {
	readonly gap = input<SpaceToken>('sm')
	readonly align = input<LayoutAlign>('center')
	readonly justify = input<LayoutJustify>('start')
	readonly wrap = input<boolean>(true)

	protected readonly hostClasses = computed(() =>
		[
			'kody-inline',
			`kody-inline--${this.gap()}`,
			`kody-inline--align-${this.align()}`,
			`kody-inline--justify-${this.justify()}`,
			this.wrap() ? '' : 'kody-inline--nowrap',
		]
			.filter(Boolean)
			.join(' '),
	)
}

/**
 * Titled block inside a panel: an `h3` (or `h4`), optional description and
 * actions (`[kodySectionActions]`), then children in a `Stack`.
 */
@Component({
	selector: 'kody-section',
	imports: [KodyStackComponent, KodyInlineComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
			min-width: 0;
		}
	`,
	template: `
		<section
			class="kody-stack"
			[class]="'kody-stack kody-stack--' + gap()"
			[attr.aria-labelledby]="headingId() ?? null"
		>
			<kody-stack gap="xs">
				<kody-inline justify="between" gap="sm">
					@if (headingLevel() === 4) {
						<h4 [attr.id]="headingId() ?? null" class="kody-section-title">
							{{ title() }}
						</h4>
					} @else {
						<h3 [attr.id]="headingId() ?? null" class="kody-section-title">
							{{ title() }}
						</h3>
					}
					<kody-inline gap="sm">
						<ng-content select="[kodySectionActions]" />
					</kody-inline>
				</kody-inline>
				@if (description(); as desc) {
					<p class="kody-section-description">{{ desc }}</p>
				}
			</kody-stack>
			<ng-content />
		</section>
	`,
})
export class KodySectionComponent {
	readonly title = input.required<string>()
	readonly description = input<string | undefined>(undefined)
	readonly headingLevel = input<3 | 4>(3)
	readonly headingId = input<string | undefined>(undefined)
	readonly gap = input<SpaceToken>('sm')
}

/**
 * Search (`[kodyToolbarSearch]`), sort/filter controls (`[kodyToolbarControls]`),
 * and optional result count line above a list or table.
 */
@Component({
	selector: 'kody-toolbar',
	imports: [KodyInlineComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
			min-width: 0;
		}
	`,
	template: `
		<div role="group" class="kody-stack kody-stack--sm">
			<kody-inline gap="sm" align="end">
				<div class="kody-toolbar-search">
					<ng-content select="[kodyToolbarSearch]" />
				</div>
				<kody-inline gap="sm">
					<ng-content select="[kodyToolbarControls]" />
				</kody-inline>
			</kody-inline>
			@if (count(); as countText) {
				<p class="kody-toolbar-count">{{ countText }}</p>
			}
			<ng-content />
		</div>
	`,
})
export class KodyToolbarComponent {
	readonly count = input<string | undefined>(undefined)
}
