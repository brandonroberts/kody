import { commandTextScore } from '#universal/command-search.ts'
import type { IconName } from '#universal/icon-names.ts'

export type CommandKind =
	| 'page'
	| 'workspace'
	| 'action'
	| 'repository'
	| 'job'
	| 'credential'
	| 'memory'
	| 'guide'
	| 'workflow'

export type Command = {
	id: string
	title: string
	subtitle?: string
	keywords?: string
	kind: CommandKind
	icon: IconName
	href?: string
	context?: boolean
	jobAction?: {
		id: string
		orgSlug: string
		operation: 'run' | 'pause' | 'resume'
	}
	confirm?: string
	run?: () => void | Promise<void>
}

export type CommandHistoryEntry = {
	count: number
	lastUsed: number
	pinned?: boolean
}

export type CommandHistory = Record<string, CommandHistoryEntry>

export type ParsedCommandQuery = {
	text: string
	kind: CommandKind | undefined
	commandsOnly: boolean
}

const kindAliases: Record<string, CommandKind> = {
	page: 'page',
	pages: 'page',
	workspace: 'workspace',
	workspaces: 'workspace',
	action: 'action',
	actions: 'action',
	repositories: 'repository',
	repository: 'repository',
	repo: 'repository',
	repos: 'repository',
	job: 'job',
	jobs: 'job',
	credential: 'credential',
	credentials: 'credential',
	memory: 'memory',
	memories: 'memory',
	doc: 'guide',
	docs: 'guide',
	guide: 'guide',
	guides: 'guide',
	workflow: 'workflow',
	workflows: 'workflow',
}

export function parseCommandQuery(value: string): ParsedCommandQuery {
	const commandsOnly = value.trimStart().startsWith('>')
	const raw = value.trim().replace(/^>\s*/, '')
	const match =
		/^(pages?|workspaces?|actions?|repositories|repository|repos?|jobs?|credentials?|memories|memory|docs?|guides?|workflows?):\s*/i.exec(
			raw,
		)
	return {
		text: (match ? raw.slice(match[0].length) : raw).trim(),
		kind: match ? kindAliases[match[1]!.toLowerCase()] : undefined,
		commandsOnly,
	}
}

export function rankCommands(
	commands: ReadonlyArray<Command>,
	query: string,
	history: CommandHistory,
	now = Date.now(),
	options: { literal?: boolean } = {},
): Array<Command> {
	const parsed: ParsedCommandQuery = options.literal
		? { text: query, kind: undefined, commandsOnly: false }
		: parseCommandQuery(query)
	return commands
		.flatMap((command) => {
			if (parsed.kind && command.kind !== parsed.kind) return []
			if (
				parsed.commandsOnly &&
				!['action', 'page', 'workspace'].includes(command.kind)
			) {
				return []
			}
			const textScore = commandTextScore(
				command.title,
				`${command.subtitle ?? ''} ${command.keywords ?? ''}`,
				parsed.text,
			)
			if (textScore === null) return []
			const use = history[command.id]
			const learned = use
				? Math.min(12, Math.log2(use.count + 1) * 3) +
					Math.max(0, 8 - (now - use.lastUsed) / 86_400_000)
				: 0
			const base =
				command.kind === 'page' ? 10 : command.kind === 'guide' ? -10 : 0
			const score =
				base +
				textScore +
				learned +
				(command.context ? 10 : 0) +
				(use?.pinned ? 18 : 0)
			return [{ command, score }]
		})
		.sort(
			(a, b) =>
				b.score - a.score || a.command.title.localeCompare(b.command.title),
		)
		.map(({ command }) => command)
}
