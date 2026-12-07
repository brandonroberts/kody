import type { DocumentHeadKey } from '#universal/document-head.ts'
import { docHref } from '#universal/docs-nav.ts'

export type FeatureSlug =
	| 'agent-profiles'
	| 'apps'
	| 'context'
	| 'credentials'
	| 'email'
	| 'files'
	| 'integrations'
	| 'memory'
	| 'packages'
	| 'secrets'
	| 'skills'
	| 'triggers'

export type FeaturePageContent = {
	slug: FeatureSlug
	headKey: DocumentHeadKey
	eyebrow: string
	title: string
	lead: string
	highlights: ReadonlyArray<{ title: string; body: string }>
	docSlug: string
	docLabel: string
	related: ReadonlyArray<FeatureSlug>
	/** Permanent: preserves inbound links for unified feature slugs (e.g. integrations/secrets -> credentials). */
	canonicalFeature?: FeatureSlug
}

export const FEATURE_PAGES: Record<FeatureSlug, FeaturePageContent> = {
	memory: {
		slug: 'memory',
		headKey: 'featureMemory',
		eyebrow: 'Memory',
		title: 'Team context every agent can find.',
		lead: 'Save durable facts, preferences, and conventions once. Every connected MCP agent — Claude, Cursor, Codex, or ChatGPT — searches the same memory without repeating instructions.',
		highlights: [
			{
				title: 'Cross-agent recall',
				body: 'Facts stored from one session remain searchable from every other connected agent on your personal or team account.',
			},
			{
				title: 'Scoped to your workspace',
				body: 'Keep personal notes separate from team conventions with clear organization boundaries and explicit access controls.',
			},
			{
				title: 'Paired with packages',
				body: 'Store lightweight facts in memory while putting repeatable workflows in versioned packages.',
			},
		],
		docSlug: 'memory',
		docLabel: 'Read the memory docs',
		related: ['packages', 'skills', 'files'],
	},
	packages: {
		slug: 'packages',
		headKey: 'featurePackages',
		eyebrow: 'Packages',
		title: 'Tools your whole team can run.',
		lead: 'Turn a one-off script your agent wrote into a versioned, runnable package backed by git. Inspect source, review diffs, publish updates, and run the same code from any agent or trigger.',
		highlights: [
			{
				title: 'Backed by git repositories',
				body: 'Every package lives in a real git repository you own, with commit history, branches, and merge requests.',
			},
			{
				title: 'Zero model in the loop on rerun',
				body: 'Once saved, packages execute deterministically on Cloudflare Workers without spending chat tokens.',
			},
			{
				title: 'Private or community-shared',
				body: 'Keep packages internal to your organization or publish a snapshot to the public Community catalog.',
			},
		],
		docSlug: 'packages',
		docLabel: 'Read the packages docs',
		related: ['triggers', 'apps', 'credentials'],
	},
	triggers: {
		slug: 'triggers',
		headKey: 'featureTriggers',
		eyebrow: 'Triggers',
		title: 'Workflows that run with no chat open.',
		lead: 'Run saved packages on a cron schedule, on inbound webhooks, on incoming email, or as durable multi-step workflows — reliably and without keeping an agent session alive.',
		highlights: [
			{
				title: 'Scheduled jobs',
				body: 'Run recurring checks, reports, and syncs on standard schedules with full run history and failure visibility.',
			},
			{
				title: 'Inbound webhooks',
				body: 'Give any package a signed HTTPS webhook URL so GitHub, Stripe, or custom services trigger your code directly.',
			},
			{
				title: 'Durable workflows',
				body: 'Chain multi-step operations with retries, waits, and human approval checkpoints when needed.',
			},
		],
		docSlug: 'triggers',
		docLabel: 'Read the triggers docs',
		related: ['packages', 'email', 'credentials'],
	},
	credentials: {
		slug: 'credentials',
		headKey: 'featureCredentials',
		eyebrow: 'Credentials',
		title: 'Connect once. Every agent can use it.',
		lead: 'Store OAuth connections, API keys, and MCP servers in Kody so your agents and packages use them by name — while raw secrets stay out of prompts and are injected only at approved hosts.',
		highlights: [
			{
				title: 'Zero secrets in the prompt',
				body: 'No capability returns plaintext secrets. Kody injects tokens at the network boundary for approved hosts only.',
			},
			{
				title: 'OAuth & token refresh handled',
				body: 'Connect Google, Slack, GitHub, Notion, Discord, and more once; every authorized agent shares the connection safely.',
			},
			{
				title: 'Per-package & per-host approvals',
				body: 'Review and approve exactly which hostnames and scopes each package is allowed to reach.',
			},
		],
		docSlug: 'secrets',
		docLabel: 'Read the credentials & secrets docs',
		related: ['packages', 'agent-profiles', 'triggers'],
	},
	apps: {
		slug: 'apps',
		headKey: 'featureApps',
		eyebrow: 'Package Apps',
		title: 'A place your team opens to get work done.',
		lead: 'Ask your agent to build a focused internal tool or dashboard. Kody hosts the web app, persists its durable data, handles Sign in with Kody authentication, and lets you share access safely.',
		highlights: [
			{
				title: 'Hosted from your package',
				body: 'Ship interactive UIs straight from a Kody package with isolated origins and custom domain support.',
			},
			{
				title: 'Built-in Sign in with Kody',
				body: 'Share an app with teammates or customers without rolling your own auth stack or exposing backend keys.',
			},
			{
				title: 'Durable storage included',
				body: 'Persist state right alongside your package using Kody storage and workspace files.',
			},
		],
		docSlug: 'package-apps',
		docLabel: 'Read the package apps docs',
		related: ['packages', 'files', 'credentials'],
	},
	skills: {
		slug: 'skills',
		headKey: 'featureSkills',
		eyebrow: 'Agent Skills',
		title: 'Reusable playbooks that travel with your agents.',
		lead: 'Author, version, and measure instructions your agents follow across every MCP host. Track usage and roll back cleanly whenever a playbook changes.',
		highlights: [
			{
				title: 'Versioned history & restore',
				body: 'Every edit to a skill is recorded so you can compare revisions and restore a known-good version in one click.',
			},
			{
				title: 'Portable across hosts',
				body: 'Stop copying prompt files across Cursor, Claude Code, and Codex — keep one canonical skill in Kody.',
			},
			{
				title: 'Measured in practice',
				body: 'See which skills your agents reach for and how often they help complete real workflows.',
			},
		],
		docSlug: 'what-is-kody',
		docLabel: 'Explore how Kody works',
		related: ['memory', 'packages', 'agent-profiles'],
	},
	'agent-profiles': {
		slug: 'agent-profiles',
		headKey: 'featureAgentProfiles',
		eyebrow: 'Agent Profiles',
		title: 'Scoped identities for every AI agent.',
		lead: 'Create least-privilege agent profiles with explicit resource grants and optional expiration dates so each workflow or teammate agent only touches what it needs.',
		highlights: [
			{
				title: 'Fine-grained grants',
				body: 'Grant read or invoke access to specific packages, credentials, and resources instead of full-account keys.',
			},
			{
				title: 'Short-lived & revocable tokens',
				body: 'Set automatic expiry windows, shorten lifetimes, or revoke a profile token immediately.',
			},
			{
				title: 'Clear audit trail',
				body: 'Every run attributes activity back to the exact agent profile that initiated it.',
			},
		],
		docSlug: 'connect-your-agent',
		docLabel: 'Read agent connection docs',
		related: ['credentials', 'context', 'packages'],
	},
	context: {
		slug: 'context',
		headKey: 'featureContext',
		eyebrow: 'Execution Contexts',
		title: 'Run agent work on your machine when needed.',
		lead: 'Bridge cloud workflows with local execution contexts so packages can run on approved developer machines or private infrastructure while keeping Kody’s approvals and audit log.',
		highlights: [
			{
				title: 'Local or cloud execution',
				body: 'Route tasks that require local toolchains, private networks, or desktop access to a paired execution context.',
			},
			{
				title: 'Explicit chain & audit controls',
				body: 'Inspect run history, chain configurations, and approvals from your workspace.',
			},
			{
				title: 'Works with the Kody desktop app & CLI',
				body: 'Pair your machine with the Kody desktop app or CLI in seconds.',
			},
		],
		docSlug: 'local-mcp-tunnels',
		docLabel: 'Read local execution docs',
		related: ['packages', 'agent-profiles', 'triggers'],
	},
	email: {
		slug: 'email',
		headKey: 'featureEmail',
		eyebrow: 'Agent Email',
		title: 'Dedicated email inboxes for your agents.',
		lead: 'Give your workspace real email addresses that receive, classify, and trigger saved packages — with outbound sending safeguards and human-in-the-loop review.',
		highlights: [
			{
				title: 'Receive & route automatically',
				body: 'Trigger packages whenever mail arrives, extract structured data, and keep full thread history.',
			},
			{
				title: 'Human triage & destinations',
				body: 'Forward important notifications to verified personal destinations and review drafts before sending.',
			},
			{
				title: 'Built-in abuse safeguards',
				body: 'Clear per-plan send/receive limits and approval gates keep outbound email safe.',
			},
		],
		docSlug: 'triggers',
		docLabel: 'Read automation & email docs',
		related: ['triggers', 'packages', 'credentials'],
	},
	files: {
		slug: 'files',
		headKey: 'featureFiles',
		eyebrow: 'Workspace Files',
		title: 'Shared files for you and your AI agents.',
		lead: 'Collaborate in real time on markdown documents, notes, media, and previews alongside your agents — with live presence, inline comments, and shareable links.',
		highlights: [
			{
				title: 'Real-time collaborative editing',
				body: 'Edit documents together with teammates and watch agent revisions highlight cleanly inline.',
			},
			{
				title: 'Inline comments & review threads',
				body: 'Anchor feedback directly to text selections so humans and agents stay aligned.',
			},
			{
				title: 'Controlled sharing & previews',
				body: 'Share folders or individual documents via scoped invite links with built-in media and Office/HTML previews.',
			},
		],
		docSlug: 'what-is-kody',
		docLabel: 'Read workspace docs',
		related: ['memory', 'apps', 'packages'],
	},
	integrations: {
		slug: 'integrations',
		headKey: 'featureCredentials',
		eyebrow: 'Integrations',
		title: 'Connect your services once across every agent.',
		lead: 'OAuth connections and MCP servers are now part of Kody Credentials — connect Discord, GitHub, Google, Notion, Slack, Spotify, and custom providers once and reuse them everywhere.',
		highlights: [
			{
				title: 'Verified provider walkthroughs',
				body: 'Follow step-by-step console guides verified against real provider dashboards.',
			},
			{
				title: 'Bring your own OAuth app or MCP server',
				body: 'Register custom OAuth apps or connect local MCP servers with per-package locks.',
			},
			{
				title: 'Unified under Credentials',
				body: 'Manage OAuth connections, API keys, and MCP servers in one place with host-level approvals.',
			},
		],
		docSlug: 'oauth',
		docLabel: 'Read the OAuth docs',
		related: ['credentials', 'packages', 'triggers'],
		canonicalFeature: 'credentials',
	},
	secrets: {
		slug: 'secrets',
		headKey: 'featureCredentials',
		eyebrow: 'Secrets',
		title: 'Keys belong out of the prompt.',
		lead: 'Secrets are part of Kody Credentials. Store API keys and tokens encrypted, reference them by name in package code, and let Kody inject them at the network boundary for approved hosts only.',
		highlights: [
			{
				title: 'No plaintext secret_get',
				body: 'Your agent cannot read raw secret values into chat context, eliminating accidental prompt leakage.',
			},
			{
				title: 'Host allowlists enforced at runtime',
				body: 'Every secret specifies exactly which destination hosts may receive it.',
			},
			{
				title: 'Shared across agents & jobs',
				body: 'Scheduled packages and webhooks use the exact same approved credentials with zero re-entry.',
			},
		],
		docSlug: 'secrets',
		docLabel: 'Read the secrets docs',
		related: ['credentials', 'packages', 'agent-profiles'],
		canonicalFeature: 'credentials',
	},
}

export const ALL_FEATURE_SLUGS: ReadonlyArray<FeatureSlug> = [
	'memory',
	'packages',
	'triggers',
	'credentials',
	'apps',
	'files',
	'skills',
	'agent-profiles',
	'context',
	'email',
]

export function featureDocHref(slug: string): string {
	return docHref(slug)
}
