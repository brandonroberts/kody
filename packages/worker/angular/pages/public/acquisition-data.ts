import {
	acquisitionPageMeta,
	acquisitionPageSummaries,
} from '#universal/acquisition/metadata.ts'
import type { DocumentHeadKey } from '#universal/document-head.ts'

export type AcquisitionPageKey = keyof typeof acquisitionPageMeta

export type AcquisitionSection = {
	heading: string
	body: string
}

export type AcquisitionPageDetail = {
	key: AcquisitionPageKey
	headKey: DocumentHeadKey
	path: string
	eyebrow: string
	title: string
	description: string
	sections: ReadonlyArray<AcquisitionSection>
	relatedKeys: ReadonlyArray<AcquisitionPageKey>
}

export const ACQUISITION_PAGES: Record<
	AcquisitionPageKey,
	AcquisitionPageDetail
> = {
	useCases: {
		...acquisitionPageMeta.useCases,
		headKey: 'useCases',
		eyebrow: 'Use cases',
		sections: [
			{
				heading: 'Reusable agent tools, not one-off chat scripts',
				body: 'Turn repeated tasks from Claude Code, Cursor, or Codex into saved Kody packages backed by git, with credentials filled at the network boundary.',
			},
			{
				heading: 'Run workflows without an open chat window',
				body: 'Attach cron schedules, inbound webhooks, or email triggers to saved packages so finished automations keep running with zero model tokens in the loop.',
			},
			{
				heading: 'One shared home across every MCP host',
				body: 'Keep shared memory, OAuth connections, and team packages accessible from whichever AI client you prefer today or tomorrow.',
			},
		],
		relatedKeys: [
			'automation',
			'customTools',
			'mcpGateway',
			'scheduledWorkflows',
			'sharedMemory',
		],
	},
	automation: {
		...acquisitionPageMeta.automation,
		headKey: 'automation',
		eyebrow: 'Use case',
		sections: [
			{
				heading: 'Code your agent writes, infrastructure Kody runs',
				body: 'Skip brittle drag-and-drop graphs. Let your agent write clean TypeScript packages, test them against your connected accounts, and schedule them to run reliably.',
			},
			{
				heading: 'Deterministic by default, AI when needed',
				body: 'Packages execute plain code with no chat model in the loop unless your workflow explicitly calls a model or hands work back to your agent.',
			},
			{
				heading: 'Safe credential boundaries',
				body: 'OAuth tokens and API keys stay encrypted in Kody and are injected only on approved hosts.',
			},
		],
		relatedKeys: ['scheduledWorkflows', 'n8nAlternatives', 'customTools'],
	},
	customTools: {
		...acquisitionPageMeta.customTools,
		headKey: 'customTools',
		eyebrow: 'Use case',
		sections: [
			{
				heading: 'Build once inside Claude Code',
				body: 'When you solve a workflow in Claude Code, ask it to save the solution as a Kody package instead of leaving an ad-hoc script in a scratch folder.',
			},
			{
				heading: 'Immediately available in Cursor, ChatGPT, and Codex',
				body: 'Every MCP host connected to your Kody account discovers and runs your saved package through Kody’s two-tool MCP surface.',
			},
			{
				heading: 'Share or fork with your team',
				body: 'Publish packages internally in your organization workspace or share them to the Community catalog.',
			},
		],
		relatedKeys: ['claudeIntegrations', 'mcpGateway', 'sharedMemory'],
	},
	mcpGateway: {
		...acquisitionPageMeta.mcpGateway,
		headKey: 'mcpGateway',
		eyebrow: 'Use case',
		sections: [
			{
				heading: 'One MCP endpoint instead of twenty config files',
				body: 'Connect your agent to Kody once over Streamable HTTP with OAuth. Kody exposes search and execute while managing your underlying connections, packages, and local MCP servers.',
			},
			{
				heading: 'Keep context windows lean',
				body: 'Instead of dumping hundreds of tool schemas into every prompt, agents search for the exact capability or package they need on demand.',
			},
			{
				heading: 'Lock sensitive servers to specific packages',
				body: 'Restrict a connected MCP server so only vetted package code can invoke it, never arbitrary ad-hoc execution.',
			},
		],
		relatedKeys: ['composioAlternatives', 'sharedMemory', 'customTools'],
	},
	scheduledWorkflows: {
		...acquisitionPageMeta.scheduledWorkflows,
		headKey: 'scheduledWorkflows',
		eyebrow: 'Use case',
		sections: [
			{
				heading: 'Cron jobs backed by saved packages',
				body: 'Build a daily briefing, health check, or sync workflow with Claude and attach a schedule so it runs automatically every morning or every 15 minutes.',
			},
			{
				heading: 'Zero token drift on recurring runs',
				body: 'Because the saved code runs directly in Kody, scheduled executions stay fast, predictable, and free of chat-model billing.',
			},
			{
				heading: 'Full execution history & notifications',
				body: 'Inspect run logs, catch failures early, and send summaries to Slack, Discord, or email.',
			},
		],
		relatedKeys: ['automation', 'n8nAlternatives', 'slack'],
	},
	sharedMemory: {
		...acquisitionPageMeta.sharedMemory,
		headKey: 'sharedMemory',
		eyebrow: 'Use case',
		sections: [
			{
				heading: 'Stop re-explaining context across agents',
				body: 'Save key project facts, team preferences, and architecture decisions in Kody so Claude Code, Cursor, and Codex all search the same shared memory.',
			},
			{
				heading: 'Memory for facts, packages for behavior',
				body: 'Keep lightweight durable facts in memory and encode repeatable procedures in packages and skills so workflows never rely on luck.',
			},
			{
				heading: 'Private to your account or shared with your org',
				body: 'Every account is strictly isolated, with explicit team workspaces when you want shared context.',
			},
		],
		relatedKeys: ['customTools', 'mcpGateway', 'claudeIntegrations'],
	},
	composioAlternatives: {
		...acquisitionPageMeta.composioAlternatives,
		headKey: 'composioAlternatives',
		eyebrow: 'Compare',
		sections: [
			{
				heading: 'More than an OAuth wrapper',
				body: 'Alongside OAuth connections and API keys, Kody gives your agent git-backed packages, cron jobs, webhooks, email inboxes, apps, and shared memory in one isolated cloud.',
			},
			{
				heading: 'Your credentials stay out of prompts',
				body: 'Bring your own OAuth apps or API keys with strict host allowlists and zero plaintext secret retrieval.',
			},
			{
				heading: 'Built for personal and team agent workflows',
				body: 'Start free with no card required and keep full ownership of every line of code your agents write.',
			},
		],
		relatedKeys: ['mcpGateway', 'n8nAlternatives', 'claudeIntegrations'],
	},
	n8nAlternatives: {
		...acquisitionPageMeta.n8nAlternatives,
		headKey: 'n8nAlternatives',
		eyebrow: 'Compare',
		sections: [
			{
				heading: 'Agent-authored code instead of visual node graphs',
				body: 'When your AI agent can already write TypeScript in seconds, Kody lets it save real git-versioned packages instead of clicking through hundreds of visual nodes.',
			},
			{
				heading: 'Triggers, retries, and webhooks included',
				body: 'Run saved packages on cron schedules, inbound webhooks, incoming email, or durable multi-step workflows.',
			},
			{
				heading: 'Use from chat or run unattended',
				body: 'Invoke the exact same package interactively from Claude or Cursor, or let it run on a schedule in the background.',
			},
		],
		relatedKeys: ['automation', 'scheduledWorkflows', 'composioAlternatives'],
	},
	claudeIntegrations: {
		...acquisitionPageMeta.claudeIntegrations,
		headKey: 'claudeIntegrations',
		eyebrow: 'Integration',
		sections: [
			{
				heading: 'Connect Claude once over MCP',
				body: 'Connect Claude Desktop, Claude Web, or Claude Code to Kody and unlock all your connected services, secrets, packages, and memory.',
			},
			{
				heading: 'Keep working across other agents',
				body: 'Everything you connect or build with Claude stays available if you open Cursor, ChatGPT, or Codex later.',
			},
			{
				heading: 'Zero raw tokens in chat',
				body: 'Kody handles OAuth refresh and injects headers at the network boundary only for hosts you approved.',
			},
		],
		relatedKeys: ['customTools', 'gmail', 'slack'],
	},
	gmail: {
		...acquisitionPageMeta.gmail,
		headKey: 'gmail',
		eyebrow: 'Integration',
		sections: [
			{
				heading: 'Connect Google once, reuse across packages',
				body: 'Follow Kody’s verified Google console guide to connect Gmail with the exact scopes you approve.',
			},
			{
				heading: 'Drafts first, explicit control over sends',
				body: 'Build inbox triage, digest, and drafting workflows where you review messages before automating sends.',
			},
			{
				heading: 'Schedule recurring inbox checks',
				body: 'Turn a working Gmail workflow into a scheduled package that runs automatically without an open chat.',
			},
		],
		relatedKeys: ['claudeIntegrations', 'slack', 'scheduledWorkflows'],
	},
	slack: {
		...acquisitionPageMeta.slack,
		headKey: 'slack',
		eyebrow: 'Integration',
		sections: [
			{
				heading: 'Reusable Slack workflows with memory',
				body: 'Connect Slack to Kody, post digests or alerts from saved packages, and store durable state so you never double-post.',
			},
			{
				heading: 'Combine Slack with GitHub, Gmail, and webhooks',
				body: 'Wire inbound webhooks or scheduled jobs to summarize updates across your tools into the right channel.',
			},
			{
				heading: 'Review before scheduling',
				body: 'Run your package interactively from your agent first, then turn on a cron schedule once the output looks right.',
			},
		],
		relatedKeys: ['gmail', 'scheduledWorkflows', 'automation'],
	},
}

export { acquisitionPageSummaries }
