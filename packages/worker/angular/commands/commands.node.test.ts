import { expect, test } from 'vitest'
import { commandCatalog } from './catalog.ts'
import { KodyCommandService } from './command.service.ts'
import { appHotkeys, navigationHotkeys } from './hotkeys.ts'
import { parseCommandQuery, rankCommands, type Command } from './model.ts'
import {
	commandHistoryStorageKey,
	customHotkeysStorageKey,
	readCommandHistory,
	readSavedCustomHotkeys,
} from './preferences.ts'
import { formatSpokenHotkey, groupShortcuts } from './shortcut-catalog.ts'

test('angular commands: parseCommandQuery handles > prefix and kind filters', () => {
	expect(parseCommandQuery('  > repo: api  ')).toEqual({
		text: 'api',
		kind: 'repository',
		commandsOnly: true,
	})
	expect(parseCommandQuery('docs: getting started')).toEqual({
		text: 'getting started',
		kind: 'guide',
		commandsOnly: false,
	})
	expect(parseCommandQuery('overview')).toEqual({
		text: 'overview',
		kind: undefined,
		commandsOnly: false,
	})
})

test('angular commands: rankCommands boosts pinned, contextual, and recent commands', () => {
	const now = 1_750_000_000_000
	const commands: Array<Command> = [
		{
			id: 'guide:a',
			title: 'Overview alpha',
			kind: 'guide',
			icon: 'book',
		},
		{
			id: 'action:plain',
			title: 'Overview beta',
			kind: 'action',
			icon: 'sparkles',
		},
		{
			id: 'action:pinned',
			title: 'Overview gamma',
			kind: 'action',
			icon: 'star',
		},
	]
	const ranked = rankCommands(
		commands,
		'overview',
		{
			'action:pinned': { count: 4, lastUsed: now - 1000, pinned: true },
		},
		now,
	)
	expect(ranked[0]?.id).toBe('action:pinned')
	expect(ranked[1]?.id).toBe('action:plain')
	expect(ranked[2]?.id).toBe('guide:a')
})

test('angular commands: commandCatalog builds public and admin commands', () => {
	const publicCommands = commandCatalog(null, undefined, '/')
	expect(publicCommands.some((c) => c.href === '/docs')).toBe(true)
	expect(publicCommands.some((c) => c.id === 'admin')).toBe(false)

	const adminCommands = commandCatalog(
		{
			username: 'alice',
			roles: ['admin'],
			featureFlags: {},
			organizations: [
				{ slug: 'acme', displayName: 'Acme', personal: false, role: 'owner' },
			],
		},
		'acme',
		'/@acme/-/repositories',
	)
	expect(adminCommands.some((c) => c.id === 'admin')).toBe(true)
	expect(adminCommands.some((c) => c.id === 'new-repo:acme')).toBe(true)
	expect(adminCommands.some((c) => c.id === 'workspace:acme')).toBe(true)
})

test('angular commands: groupShortcuts puts active contexts first and includes global + static rows', () => {
	const hotkeys = Object.values(appHotkeys)
	const grouped = groupShortcuts({
		hotkeys,
		current: ['files'],
		available: (id) => id !== 'desktop',
	})
	expect(
		grouped.global.some((row) => row.action === 'Search and commands'),
	).toBe(true)
	expect(grouped.sections[0]?.id).toBe('files')
	expect(grouped.sections[0]?.current).toBe(true)
	expect(grouped.sections.some((s) => s.id === 'desktop')).toBe(false)
	const editor = grouped.sections.find((s) => s.id === 'editor')
	expect(editor?.rows.some((r) => r.action === 'Bold, italic, underline')).toBe(
		true,
	)
})

test('angular commands: formatSpokenHotkey formats punctuation and sequences for screen readers', () => {
	expect(formatSpokenHotkey('?')).toBe('question mark')
	expect(formatSpokenHotkey(['G', 'O'])).toContain('then')
})

test('angular commands: navigationHotkeys all exist in appHotkeys', () => {
	for (const [id] of navigationHotkeys) {
		expect(id in appHotkeys).toBe(true)
	}
})

test('angular commands: preferences helpers are SSR-safe when localStorage is absent', () => {
	expect(commandHistoryStorageKey('alice')).toBe('kody:commands:v1:alice')
	expect(customHotkeysStorageKey(null)).toBe('kody:shortcuts:v1:public')
	expect(readCommandHistory('kody:commands:v1:test')).toEqual({})
	expect(readSavedCustomHotkeys('kody:shortcuts:v1:test')).toEqual({})
})

test('angular commands: KodyCommandService manages open state, session, and page registrations', () => {
	const service = new KodyCommandService()
	expect(service.menuOpen()).toBe(false)
	expect(service.shortcutsOpen()).toBe(false)

	service.openMenu()
	expect(service.menuOpen()).toBe(true)
	service.openShortcutsFromMenu()
	expect(service.menuOpen()).toBe(false)
	expect(service.shortcutsOpen()).toBe(true)
	service.closeShortcuts()
	expect(service.shortcutsOpen()).toBe(false)

	service.setSession({
		username: 'alice',
		roles: ['user'],
		organizations: [
			{ slug: 'alice', personal: true, role: 'owner' },
			{ slug: 'team', personal: false, role: 'member' },
		],
	})
	service.setPathname('/@team/-/files')
	expect(service.activeOrgSlug()).toBe('team')

	const unregister = service.registerPageCommands('test-page', [
		{
			id: 'custom:1',
			title: 'Custom action',
			kind: 'action',
			icon: 'sparkles',
		},
	])
	expect(service.pageCommands()).toHaveLength(1)
	unregister()
	expect(service.pageCommands()).toHaveLength(0)
})
