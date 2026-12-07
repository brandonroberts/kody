import { ChangeDetectionStrategy, Component, input } from '@angular/core'
import { KodyMarkdownViewComponent } from '#angular/components/index.ts'

@Component({
	selector: 'kody-markdown-file-viewer',
	imports: [KodyMarkdownViewComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
			flex: 1;
			min-height: 0;
			overflow-y: auto;
		}
		.markdown-viewer-surface {
			max-width: var(--article-measure, 48rem);
			margin-inline: auto;
			padding: var(--spacing-lg, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
		}
	`,
	template: `
		<article class="markdown-viewer-surface" aria-label="Markdown preview">
			<kody-markdown-view
				[markdown]="content()"
				[prose]="true"
				[headingOffset]="1"
				[copyCodeBlocks]="true"
				[headingIds]="true"
			/>
		</article>
	`,
})
export class MarkdownFileViewerComponent {
	readonly content = input.required<string>()
}
