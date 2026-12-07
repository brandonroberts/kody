import { ChangeDetectionStrategy, Component, input } from '@angular/core'
import {
	ERROR_AGENT_PROMPT_IDLE_LABEL,
	ERROR_AGENT_PROMPT_TEST_ID,
} from '#universal/error-agent-prompt.ts'
import {
	KodyCopyTextButtonComponent,
	type CopyTextButtonVariant,
} from './copy-text-button.component.ts'

/**
 * Hydrated "Copy prompt for your agent" control. Always stamps
 * `data-error-agent-prompt` and `ERROR_AGENT_PROMPT_TEST_ID` so the inventory
 * guard can locate it on error surfaces.
 */
@Component({
	selector: 'kody-error-agent-prompt-button',
	imports: [KodyCopyTextButtonComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	host: {
		'data-error-agent-prompt': '',
		'[attr.data-testid]': 'testId',
		class: 'kody-error-agent-prompt',
	},
	template: `
		@if (hint(); as hintText) {
			<p class="kody-error-agent-prompt-hint">{{ hintText }}</p>
		}
		<kody-copy-text-button
			[value]="prompt()"
			[idleLabel]="idleLabel"
			[variant]="variant()"
			[size]="size()"
			[buttonClass]="buttonClass()"
			[ariaLabel]="idleLabel"
		/>
	`,
})
export class KodyErrorAgentPromptButtonComponent {
	readonly prompt = input.required<string>()
	readonly hint = input<string | undefined>(undefined)
	readonly variant = input<CopyTextButtonVariant>('secondary')
	readonly size = input<'md' | 'sm' | undefined>(undefined)
	readonly buttonClass = input<string>('')

	protected readonly idleLabel = ERROR_AGENT_PROMPT_IDLE_LABEL
	protected readonly testId = ERROR_AGENT_PROMPT_TEST_ID
}
