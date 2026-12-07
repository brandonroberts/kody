import {
	computed,
	DestroyRef,
	inject,
	Injectable,
	makeEnvironmentProviders,
	signal,
	type EnvironmentProviders,
} from '@angular/core'
import { provideHotkeys, type CustomHotkeys } from '@tanstack/angular-hotkeys'
import type { SessionInfo } from '#client/session.ts'
import { orgSlugFromPathname } from '#universal/org-pages.ts'
import { commandCatalog, type CommandSessionLike } from './catalog.ts'
import { appHotkeys } from './hotkeys.ts'
import type { Command } from './model.ts'
import {
	customHotkeysStorageKey,
	readSavedCustomHotkeys,
	saveCustomHotkeys,
} from './preferences.ts'

/**
 * Global command palette & keyboard shortcuts state coordinator.
 *
 * App shell mounts `<kody-command-menu />` and `<kody-shortcuts-dialog />`
 * once; pages can register contextual commands via `registerPageCommands()`
 * (automatically cleaned up on destroy) or update session/pathname signals.
 */
const customHotkeysSignal = signal<CustomHotkeys>({})

@Injectable({ providedIn: 'root' })
export class KodyCommandService {
	private readonly registrations = signal<
		Record<string, ReadonlyArray<Command>>
	>({})
	private readonly actorSignal = signal<string>('public')

	readonly menuOpen = signal(false)
	readonly shortcutsOpen = signal(false)
	readonly session = signal<SessionInfo | CommandSessionLike | null>(null)
	readonly pathname = signal('/')
	readonly customHotkeys = customHotkeysSignal
	lastOpener: Element | null = null

	readonly actor = this.actorSignal.asReadonly()

	readonly pageCommands = computed<Array<Command>>(() =>
		Object.values(this.registrations()).flat(),
	)

	readonly activeOrgSlug = computed<string | undefined>(() => {
		const session = this.session()
		const pathname = this.pathname()
		const organizations = session?.organizations ?? []
		const routeSlug = orgSlugFromPathname(pathname)
		return (
			organizations.find((org) => org.slug === routeSlug)?.slug ??
			organizations.find((org) => org.personal)?.slug ??
			organizations[0]?.slug
		)
	})

	readonly catalog = computed<Array<Command>>(() =>
		commandCatalog(this.session(), this.activeOrgSlug(), this.pathname()),
	)

	openMenu(): void {
		if (typeof document !== 'undefined') {
			this.lastOpener = document.activeElement
		}
		this.shortcutsOpen.set(false)
		this.menuOpen.set(true)
	}

	closeMenu(): void {
		this.menuOpen.set(false)
	}

	toggleMenu(): void {
		if (this.menuOpen()) {
			this.closeMenu()
		} else {
			this.openMenu()
		}
	}

	openShortcuts(): void {
		this.menuOpen.set(false)
		this.shortcutsOpen.set(true)
	}

	closeShortcuts(): void {
		this.shortcutsOpen.set(false)
	}

	openShortcutsFromMenu(): void {
		this.menuOpen.set(false)
		this.shortcutsOpen.set(true)
	}

	setPathname(pathname: string): void {
		this.pathname.set(pathname || '/')
	}

	setSession(session: SessionInfo | CommandSessionLike | null): void {
		this.session.set(session)
		const nextActor = session?.username?.trim() || 'public'
		if (nextActor !== this.actorSignal()) {
			this.loadCustomHotkeysForActor(nextActor)
		}
	}

	loadCustomHotkeysForActor(actor: string | null | undefined): void {
		const normalized = actor?.trim() || 'public'
		this.actorSignal.set(normalized)
		this.customHotkeys.set(
			readSavedCustomHotkeys(customHotkeysStorageKey(normalized)),
		)
	}

	updateCustomHotkeys(next: CustomHotkeys): void {
		this.customHotkeys.set(next)
		saveCustomHotkeys(customHotkeysStorageKey(this.actorSignal()), next)
	}

	registerPageCommands(
		id: string,
		commands: ReadonlyArray<Command>,
	): () => void {
		this.registrations.update((previous) => ({
			...previous,
			[id]: commands,
		}))
		return () => {
			this.registrations.update((previous) => {
				if (!(id in previous)) return previous
				const next = { ...previous }
				delete next[id]
				return next
			})
		}
	}
}

/**
 * Register contextual commands for the current component and automatically
 * unregister them when the component is destroyed.
 */
export function registerComponentCommands(
	id: string,
	commands: ReadonlyArray<Command>,
): () => void {
	const service = inject(KodyCommandService)
	const destroyRef = inject(DestroyRef)
	const unregister = service.registerPageCommands(id, commands)
	destroyRef.onDestroy(unregister)
	return unregister
}

/**
 * Environment provider installing `@tanstack/angular-hotkeys` with Kody's
 * `appHotkeys` catalog and persisted per-actor custom keybindings.
 */
export function provideKodyCommands(): EnvironmentProviders {
	return makeEnvironmentProviders([
		provideHotkeys({
			appHotkeys,
			customHotkeys: () => customHotkeysSignal(),
			onCustomHotkeysChange: (next) => {
				if (activeCommandService) {
					activeCommandService.updateCustomHotkeys(next)
				} else {
					customHotkeysSignal.set(next)
				}
			},
		}),
	])
}

let activeCommandService: KodyCommandService | null = null

/** Bind the root `KodyCommandService` instance for hotkey persistence callbacks. */
export function bindCommandServicePersistence(
	service: KodyCommandService,
): void {
	activeCommandService = service
}
