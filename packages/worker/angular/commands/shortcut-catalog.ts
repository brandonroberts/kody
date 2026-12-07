import {
	formatForDisplay,
	type AppHotkey,
	type Hotkey,
	type HotkeyChord,
} from '@tanstack/angular-hotkeys'

/** Shortcut contexts in the order the keyboard shortcuts dialog lists them. */
export const shortcutContexts = [
	{ id: 'media', title: 'Video and audio player' },
	{ id: 'comments', title: 'Comments' },
	{ id: 'files', title: 'Files and folders' },
	{ id: 'editor', title: 'Pages and text editor' },
	{ id: 'image', title: 'Images' },
	{ id: 'slides', title: 'Slides' },
	{ id: 'avatar', title: 'Profile photo editor' },
	{ id: 'chain', title: 'Reorder execution contexts' },
	{ id: 'command-menu', title: 'Search and commands menu' },
	{ id: 'desktop', title: 'Kody Desktop' },
] as const

export type ShortcutContextId = (typeof shortcutContexts)[number]['id']

export type ShortcutRow = {
	action: string
	keys: Array<Hotkey>
	/** Show the keys as first to last. */
	range: boolean
}

export type ShortcutSection = {
	id: ShortcutContextId
	title: string
	current: boolean
	rows: Array<ShortcutRow>
}

type StaticShortcut = {
	context: ShortcutContextId
	action: string
	keys: Array<Hotkey>
}

/**
 * Shortcuts owned by another keyboard layer (Tiptap editor keymap, slide
 * viewer frame, Kody Desktop menu). Listed in the dialog for discoverability.
 */
const staticShortcuts: Array<StaticShortcut> = [
	{
		context: 'editor',
		action: 'Bold, italic, underline',
		keys: ['Mod+B', 'Mod+I', 'Mod+U'],
	},
	{ context: 'editor', action: 'Undo or redo', keys: ['Mod+Z', 'Mod+Shift+Z'] },
	{
		context: 'editor',
		action: 'Extend table selection',
		keys: [
			'Shift+ArrowLeft',
			'Shift+ArrowRight',
			'Shift+ArrowUp',
			'Shift+ArrowDown',
		],
	},
	{ context: 'editor', action: 'Line break in a table cell', keys: ['Enter'] },
	{
		context: 'slides',
		action: 'Previous or next slide',
		keys: ['ArrowLeft', 'ArrowRight'],
	},
	{ context: 'desktop', action: 'New window', keys: ['Mod+N'] },
	{ context: 'desktop', action: 'Back', keys: ['Mod+['] },
	{ context: 'desktop', action: 'Forward', keys: ['Mod+]'] },
	{ context: 'desktop', action: 'Home', keys: ['Mod+Shift+H'] },
	{ context: 'desktop', action: 'Copy page address', keys: ['Mod+Shift+C'] },
]

function isDirectHotkey(value: unknown): value is Hotkey {
	return (
		typeof value === 'string' ||
		(Array.isArray(value) && value.every((item) => typeof item === 'string'))
	)
}

function rowsFor(hotkeys: ReadonlyArray<AppHotkey>): Array<ShortcutRow> {
	const rows = new Map<string, ShortcutRow>()
	for (const { hotkey, meta } of hotkeys) {
		if (!hotkey || !meta?.name || !isDirectHotkey(hotkey)) continue
		const action = meta.row ?? meta.name
		const row = rows.get(action) ?? { action, keys: [], range: false }
		row.keys.push(hotkey)
		row.range ||= Boolean(meta.range)
		rows.set(action, row)
	}
	return [...rows.values()]
}

/**
 * Groups app hotkeys and the static catalog for the keyboard shortcuts dialog:
 * global rows, then one section per context with the page's active contexts first.
 */
export function groupShortcuts({
	hotkeys,
	current,
	available = () => true,
}: {
	hotkeys: ReadonlyArray<AppHotkey>
	current: ReadonlyArray<string>
	available?: (id: ShortcutContextId) => boolean
}): { global: Array<ShortcutRow>; sections: Array<ShortcutSection> } {
	const sections = shortcutContexts
		.filter(({ id }) => available(id))
		.map(({ id, title }) => ({
			id,
			title,
			current: current.includes(id),
			rows: [
				...rowsFor(hotkeys.filter((item) => item.scope === id)),
				...staticShortcuts
					.filter((item) => item.context === id)
					.map(({ action, keys }) => ({ action, keys, range: false })),
			],
		}))
		.filter((section) => section.rows.length > 0)
	return {
		global: rowsFor(
			hotkeys.filter((item) => !item.scope || item.scope === 'global'),
		),
		sections: [
			...sections.filter((section) => section.current),
			...sections.filter((section) => !section.current),
		],
	}
}

const spokenKeys: Record<string, string> = {
	'?': 'question mark',
	'/': 'slash',
	',': 'comma',
	'.': 'period',
	'<': 'less than',
	'>': 'greater than',
	'+': 'plus',
	'=': 'equals',
	'-': 'minus',
	_: 'underscore',
	'[': 'left bracket',
	']': 'right bracket',
}

function defaultDisplayPlatform(): 'linux' | undefined {
	return typeof document === 'undefined' ? 'linux' : undefined
}

function toChordSteps(hotkey: Hotkey): ReadonlyArray<HotkeyChord> {
	return Array.isArray(hotkey)
		? (hotkey as ReadonlyArray<HotkeyChord>)
		: [hotkey as HotkeyChord]
}

/** Accessible spoken form of a hotkey or multi-step sequence for screen readers. */
export function formatSpokenHotkey(
	hotkey: Hotkey,
	platform: 'mac' | 'windows' | 'linux' | undefined = defaultDisplayPlatform(),
): string {
	return toChordSteps(hotkey)
		.map((step) =>
			formatForDisplay(step, {
				useSymbols: false,
				separatorToken: ' ',
				platform,
			})
				.split(' ')
				.map((part) => spokenKeys[part] ?? part)
				.join(' '),
		)
		.join(' then ')
}

/** Split a hotkey or sequence into step arrays of keycap labels for rendering. */
export function hotkeyKeycapSteps(
	hotkey: Hotkey,
	platform: 'mac' | 'windows' | 'linux' | undefined = defaultDisplayPlatform(),
): Array<Array<string>> {
	return toChordSteps(hotkey).map((step) =>
		formatForDisplay(step, { parts: true, platform }),
	)
}
