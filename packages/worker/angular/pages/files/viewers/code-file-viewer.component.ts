import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'
import {
	KodyBadgeComponent,
	KodyCopyTextButtonComponent,
	KodyInlineComponent,
	KodySyntaxHighlightComponent,
} from '#angular/components/index.ts'
import { plainHighlightedCode } from '#universal/highlighted-code.ts'

@Component({
	selector: 'kody-code-file-viewer',
	imports: [
		KodyBadgeComponent,
		KodyCopyTextButtonComponent,
		KodyInlineComponent,
		KodySyntaxHighlightComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-height: 0;
			gap: var(--spacing-sm, 0.5rem);
		}
		.code-toolbar {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-sm, 0.5rem);
			padding: var(--spacing-xs, 0.375rem) var(--spacing-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: 0.5rem;
			background: var(--color-surface);
		}
		.code-surface {
			flex: 1;
			min-height: 18rem;
			max-height: 68vh;
			overflow: auto;
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
		}
	`,
	template: `
		<div class="code-toolbar">
			<kody-inline gap="xs" align="center">
				<kody-badge tone="neutral">{{ language() }}</kody-badge>
				<kody-badge tone="neutral">{{ lineCount() }} lines</kody-badge>
			</kody-inline>
			<kody-copy-text-button
				[value]="content()"
				idleLabel="Copy"
				variant="secondary"
				size="sm"
			/>
		</div>
		<div class="code-surface" aria-label="Source code preview">
			<kody-syntax-highlight [highlighted]="highlighted()" />
		</div>
	`,
})
export class CodeFileViewerComponent {
	readonly content = input.required<string>()
	readonly language = input<string>('text')

	protected readonly highlighted = computed(() =>
		plainHighlightedCode(this.content(), this.language()),
	)

	protected readonly lineCount = computed(() =>
		this.content() ? this.content().split(/\r?\n/).length : 0,
	)
}
