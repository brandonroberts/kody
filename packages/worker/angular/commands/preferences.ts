import {
	validateHotkey,
	type CustomHotkeys,
	type Hotkey,
} from '@tanstack/angular-hotkeys'
import { z } from 'zod'
import { appHotkeys } from './hotkeys.ts'
import type { CommandHistory } from './model.ts'

const historySchema = z.record(
	z.string(),
	z.object({
		count: z.number().finite().nonnegative(),
		lastUsed: z.number().finite().nonnegative(),
		pinned: z.boolean().optional(),
	}),
)

const hotkeySchema = z.custom<Hotkey>(
	(value) =>
		(typeof value === 'string' ||
			(Array.isArray(value) &&
				value.every((item) => typeof item === 'string'))) &&
		validateHotkey(value).valid,
)

const savedHotkeysSchema = z.record(z.string(), hotkeySchema.nullable())

export function commandHistoryStorageKey(actor: string | null | undefined) {
	return `kody:commands:v1:${actor || 'public'}`
}

export function customHotkeysStorageKey(actor: string | null | undefined) {
	return `kody:shortcuts:v1:${actor || 'public'}`
}

export function readCommandHistory(key: string): CommandHistory {
	if (typeof localStorage === 'undefined') return {}
	try {
		return historySchema.parse(JSON.parse(localStorage.getItem(key) ?? '{}'))
	} catch {
		return {}
	}
}

export function saveCommandHistory(key: string, history: CommandHistory): void {
	if (typeof localStorage === 'undefined') return
	// Only identifiers and usage counts are stored, never resource labels or content.
	const entries = Object.entries(history)
		.sort(
			(a, b) =>
				Number(Boolean(b[1].pinned)) - Number(Boolean(a[1].pinned)) ||
				b[1].lastUsed - a[1].lastUsed,
		)
		.slice(0, 200)
	try {
		localStorage.setItem(key, JSON.stringify(Object.fromEntries(entries)))
	} catch {
		/* The menu still works when browser storage is unavailable. */
	}
}

export function readSavedCustomHotkeys(key: string): CustomHotkeys {
	if (typeof localStorage === 'undefined') return {}
	try {
		const parsed = savedHotkeysSchema.parse(
			JSON.parse(localStorage.getItem(key) ?? '{}'),
		)
		return Object.fromEntries(
			Object.entries(parsed).filter(([id]) => id in appHotkeys),
		) as CustomHotkeys
	} catch {
		return {}
	}
}

export function saveCustomHotkeys(key: string, custom: CustomHotkeys): void {
	if (typeof localStorage === 'undefined') return
	try {
		localStorage.setItem(key, JSON.stringify(custom))
	} catch {
		/* Shortcuts still work for this session when storage is unavailable. */
	}
}
