/**
 * Inventory of agent-blind website/email error surfaces that must stamp
 * `data-error-agent-prompt` (via the shared primitive). Surfaces the agent
 * already sees through MCP/CLI stay in `skip` with a reason.
 *
 * When you add a new user-facing error UI the agent cannot already see, add
 * the file here under `adopt` and use `#universal/error-agent-prompt` /
 * `#angular/components/error-agent-prompt-button.component.ts`. See
 * docs/principles/error-prompt-for-agents.md.
 */

export type ErrorAgentPromptSkip = {
	file: string
	reason: string
}

/** Files that must include the `data-error-agent-prompt` marker. */
export const errorAgentPromptAdoptFiles = [
	'packages/worker/angular/components/internal-error-page.component.ts',
	'packages/worker/angular/components/route-error-page.component.ts',
	'packages/worker/angular/components/not-found-page.component.ts',
	'packages/worker/angular/components/error-agent-prompt-button.component.ts',
	'packages/worker/src/app/internal-error-page.ts',
	'packages/worker/src/package-runtime/package-app-serve.ts',
	'packages/worker/src/app/email/messages.ts',
] as const

/**
 * Known error UIs that intentionally omit the primitive. Keep reasons short.
 * MCP-mirror account CRUD toasts/messages are omitted from this list entirely
 * (they are not scanned as adopt candidates).
 */
export const errorAgentPromptSkipFiles: ReadonlyArray<ErrorAgentPromptSkip> = [
	{
		file: 'packages/worker/client/illustrated-error-page.ts',
		reason: 'Shared CSS helpers only; not a user-facing error surface.',
	},
	{
		file: 'packages/worker/universal/internal-error-page.ts',
		reason: 'Shared 500 copy constants only; not a user-facing error surface.',
	},
]

/** Marker every adopt file must contain (attribute or string constant). */
export const errorAgentPromptMarker = 'data-error-agent-prompt'

/**
 * Filename / path patterns that look like dedicated error pages. A new match
 * outside adopt+skip fails the guard so someone classifies it.
 */
export const errorAgentPromptCandidatePatterns = [
	/(^|\/)internal-error-page\./,
	/(^|\/)not-found-page\./,
	/package-app-serve\./,
	// New dedicated *error-page* modules must be classified in adopt or skip.
	/(^|\/)[\w-]*error-page\./,
] as const
