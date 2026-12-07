import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
} from '@angular/core'
import {
	highlightPreClass,
	type HighlightedCode,
} from '#universal/highlighted-code.ts'

function rootStyleFromTokens(
	fg: string | undefined,
	bg: string | undefined,
): Record<string, string> {
	const style: Record<string, string> = {}
	for (const value of [bg, fg]) {
		if (!value) continue
		const [first, ...rest] = value.split(';')
		if (first && value === bg) style['backgroundColor'] = first
		if (first && value === fg) style['color'] = first
		for (const part of rest) {
			const separator = part.indexOf(':')
			if (separator <= 0) continue
			style[part.slice(0, separator)] = part.slice(separator + 1)
		}
	}
	return style
}

/**
 * Paints pre-tokenized highlight data using Angular text interpolation and
 * inline style bindings — strictly ZERO `[innerHTML]`, so untrusted code can
 * never inject markup.
 */
@Component({
	selector: 'kody-syntax-highlight',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		@if (isPlain()) {
			<pre [class]="preClass"><code>{{ highlighted().code }}</code></pre>
		} @else {
			<pre
				[class]="preClass"
				[style]="rootStyle()"
			><code>@for (line of highlighted().lines; track $index; let last = $last) {<span class="line">@for (token of line; track $index) {<span [style]="token.style">{{ token.content }}</span>}@if (!last) {{{ '
' }}}</span>}</code></pre>
		}
	`,
})
export class KodySyntaxHighlightComponent {
	readonly highlighted = input.required<HighlightedCode>()

	protected readonly preClass = highlightPreClass

	protected readonly isPlain = computed(
		() => this.highlighted().plain || this.highlighted().lines.length === 0,
	)

	protected readonly rootStyle = computed(() =>
		rootStyleFromTokens(this.highlighted().fg, this.highlighted().bg),
	)
}
