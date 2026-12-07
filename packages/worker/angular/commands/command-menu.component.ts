import { DOCUMENT, isPlatformBrowser } from '@angular/common'
import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	type ElementRef,
	inject,
	input,
	output,
	PLATFORM_ID,
	signal,
	viewChild,
} from '@angular/core'
import { NavigationEnd, Router } from '@angular/router'
import {
	formatForDisplay,
	injectAppHotkeys,
	injectHotkey,
	injectHotkeys,
	injectHotkeysContext,
	provideHotkeys,
} from '@tanstack/angular-hotkeys'
import {
	injectMutation,
	injectQuery,
	QueryClient,
} from '@tanstack/angular-query'
import {
	KodyButtonComponent,
	KodyIconComponent,
} from '#angular/components/index.ts'
import { injectRpcCaller, readDocumentActorKey } from '#angular/core/index.ts'
import { writeClipboardText } from '#client/clipboard.ts'
import { toast } from '#client/toast.ts'
import { routes } from '#universal/routes.ts'
import type { OrgRole } from '@kody-internal/shared/request-context.ts'
import {
	bindCommandServicePersistence,
	KodyCommandService,
} from './command.service.ts'
import { appHotkeys, menuResultDigits, navigationHotkeys } from './hotkeys.ts'
import {
	parseCommandQuery,
	rankCommands,
	type Command,
	type CommandHistory,
} from './model.ts'
import {
	commandHistoryStorageKey,
	readCommandHistory,
	saveCommandHistory,
} from './preferences.ts'

type SearchCommandsResult = {
	items: ReadonlyArray<{
		id: string
		name: string
		kodyId: string
		ownerUsername: string
	}>
	credentials?: ReadonlyArray<{
		id: string
		name: string
		kind: string
		provider?: string | null
		status?: string
		orgSlug: string
	}>
}

let dialogIdCounter = 0

@Component({
	selector: 'kody-command-dialog-panel',
	standalone: true,
	imports: [KodyButtonComponent, KodyIconComponent],
	providers: [provideHotkeys({ scope: 'command-menu', exclusive: true })],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<dialog
			#dialogEl
			aria-label="Search and commands"
			class="kody-cmd-dialog"
			(cancel)="onDialogCancel($event)"
			(click)="onDialogBackdropClick($event)"
		>
			@if (confirmation(); as pending) {
				<div class="kody-cmd-confirm">
					<h2 #confirmHeadingEl tabindex="-1" class="kody-cmd-confirm__title">
						{{ pending.title }}
					</h2>
					<p class="kody-cmd-confirm__body">{{ pending.confirm }}</p>
					<div class="kody-cmd-confirm__actions">
						<kody-button
							variant="secondary"
							size="xs"
							[disabled]="busy()"
							(clicked)="execute(pending, true)"
						>
							{{ busy() ? 'Working…' : 'Confirm' }}
							<kbd class="kody-cmd-inline-kbd">{{ confirmShortcut }}</kbd>
						</kody-button>
						<kody-button
							variant="secondary"
							size="xs"
							[disabled]="busy()"
							(clicked)="back()"
						>
							Cancel
						</kody-button>
					</div>
				</div>
			} @else {
				<div class="kody-cmd-searchbar">
					<kody-icon name="search" size="1.25rem" />
					<input
						#searchInputEl
						type="text"
						class="kody-cmd-input"
						[value]="query()"
						(input)="updateQuery($any($event.target).value)"
						[placeholder]="
							actionsTarget()
								? 'Actions for ' + actionsTarget()!.title
								: 'Search Kody or type a command…'
						"
						aria-label="Search Kody"
						role="combobox"
						aria-expanded="true"
						[attr.aria-controls]="listId"
						[attr.aria-activedescendant]="activeOptionId()"
						aria-autocomplete="list"
						autocomplete="off"
						autofocus
						maxlength="200"
					/>
					<kody-button
						variant="secondary"
						size="xs"
						ariaLabel="Close commands"
						(clicked)="back()"
					>
						Esc
					</kody-button>
				</div>

				<div class="kody-cmd-filters">
					@if (actionsTarget()) {
						<kody-button
							variant="secondary"
							size="xs"
							(clicked)="exitActions()"
						>
							Back
						</kody-button>
					} @else {
						<select
							aria-label="Search workspace"
							class="kody-cmd-select"
							[value]="selectedSlug() ?? ''"
							(change)="selectWorkspace($any($event.target).value)"
						>
							@for (org of organizations(); track org.slug) {
								<option [value]="org.slug">{{ '@' + org.slug }}</option>
							}
							@if (!organizations().length) {
								<option value="">Kody</option>
							}
						</select>
						<kody-button
							variant="secondary"
							size="xs"
							[ariaPressed]="favoritesOnly()"
							(clicked)="toggleFavoritesFilter()"
						>
							Favorites
						</kody-button>
						<kody-button
							variant="secondary"
							size="xs"
							[ariaPressed]="parsedQuery().commandsOnly"
							(clicked)="toggleCommandsOnly()"
						>
							Commands
						</kody-button>
					}
					<span role="status" class="kody-cmd-status">
						@if (loading()) {
							Searching…
						} @else {
							{{ rows().length }}{{ ranked().length > 60 ? '+' : '' }}
							{{ rows().length === 1 ? 'result' : 'results' }}
						}
					</span>
				</div>

				<div
					#listEl
					[id]="listId"
					role="listbox"
					[attr.aria-label]="actionsTarget() ? 'Actions' : 'Results'"
					class="kody-cmd-list"
				>
					@for (command of rows(); track command.id; let i = $index) {
						<div
							[id]="optionId(i)"
							role="option"
							tabindex="-1"
							class="kody-cmd-row"
							[attr.aria-selected]="active()?.id === command.id"
							(mousemove)="selectIndex(i)"
							(click)="execute(command)"
						>
							<span class="kody-cmd-row__icon">
								<kody-icon [name]="command.icon" size="1.0625rem" />
							</span>
							<span class="kody-cmd-row__text">
								<span class="kody-cmd-row__title">
									{{ command.title }}
									@if (history()[command.id]?.pinned) {
										<span aria-label="Favorite" class="kody-cmd-row__star">
											★
										</span>
									}
								</span>
								<span class="kody-cmd-row__subtitle">
									{{ command.subtitle ?? command.href ?? '' }}
								</span>
							</span>
							<span class="kody-cmd-row__kind">{{ command.kind }}</span>
							@if (i < 9) {
								<kbd class="kody-cmd-row__shortcut">
									{{ resultShortcutPrefix }}{{ i + 1 }}
								</kbd>
							}
						</div>
					} @empty {
						<p class="kody-cmd-empty">
							@if (favoritesOnly()) {
								No matching favorites. Select a result and use Favorite to save
								it.
							} @else if (loading()) {
								Searching your workspace…
							} @else {
								No matches. Try a different name or switch workspaces.
							}
						</p>
					}
				</div>

				<div class="kody-cmd-footer">
					<span class="kody-cmd-keyboard-only">
						<kody-button
							variant="secondary"
							size="xs"
							(clicked)="shortcutsRequested.emit()"
						>
							Keyboard shortcuts
						</kody-button>
					</span>
					<span class="kody-cmd-footer__spacer">↑ ↓</span>
					<kody-button
						variant="secondary"
						size="xs"
						[disabled]="!active() || busy()"
						(clicked)="execute(active())"
					>
						{{ busy() ? 'Working…' : 'Open' }} ↵
					</kody-button>
					@if (!actionsTarget()) {
						<kody-button
							variant="secondary"
							size="xs"
							[disabled]="!selectedResult()"
							(clicked)="enterActions()"
						>
							Actions {{ actionsShortcut }}
						</kody-button>
					}
				</div>
			}

			@if (error(); as err) {
				<p role="alert" class="kody-cmd-error">{{ err }}</p>
			}

			@if (searchQuery.isError()) {
				<div role="status" class="kody-cmd-search-error">
					Could not search workspace resources.
					<kody-button
						variant="secondary"
						size="xs"
						(clicked)="searchQuery.refetch()"
					>
						Retry
					</kody-button>
				</div>
			}
		</dialog>
	`,
	styles: `
		.kody-cmd-dialog {
			padding: 0;
			width: min(720px, calc(100vw - 24px));
			max-width: none;
			max-height: calc(100dvh - 40px);
			margin: min(15vh, 5.5rem) auto auto;
			border: 1px solid var(--color-border);
			border-radius: 16px;
			background: var(--color-surface);
			color: var(--color-text);
			font-family: var(--font-sans, inherit);
			font-size: 0.875rem;
			box-shadow: 0 24px 100px rgba(0, 0, 0, 0.35);
			overflow: auto;
		}
		.kody-cmd-dialog::backdrop {
			background: rgba(0, 0, 0, 0.4);
			backdrop-filter: blur(4px);
		}
		.kody-cmd-dialog button:focus-visible,
		.kody-cmd-dialog select:focus-visible {
			outline: 2px solid var(--color-primary);
			outline-offset: 2px;
		}
		@media (max-width: 600px) {
			.kody-cmd-dialog {
				margin: var(--space-md, 0.75rem) auto;
				border-radius: 12px;
			}
		}
		.kody-cmd-confirm {
			padding: var(--space-lg, 1.25rem);
			display: flex;
			flex-direction: column;
			gap: var(--space-md, 0.75rem);
		}
		.kody-cmd-confirm__title {
			font-size: 1.125rem;
			margin: 0;
		}
		.kody-cmd-confirm__body {
			margin: 0;
		}
		.kody-cmd-confirm__actions {
			display: flex;
			gap: var(--space-sm, 0.5rem);
			align-items: center;
		}
		.kody-cmd-searchbar {
			display: flex;
			align-items: center;
			gap: var(--space-md, 0.75rem);
			padding: var(--space-md, 0.75rem) var(--space-lg, 1.25rem);
			border-bottom: 1px solid var(--color-border);
		}
		.kody-cmd-input {
			flex: 1;
			min-width: 0;
			border: none;
			background: transparent;
			color: inherit;
			font: inherit;
			font-size: 0.9375rem;
			outline: none;
		}
		.kody-cmd-filters {
			display: flex;
			gap: var(--space-sm, 0.5rem);
			padding: var(--space-sm, 0.5rem) var(--space-md, 0.75rem);
			flex-wrap: wrap;
			align-items: center;
			border-bottom: 1px solid var(--color-border);
		}
		.kody-cmd-select {
			border: 1px solid var(--color-border);
			border-radius: var(--radius-xs, 0.375rem);
			padding: var(--space-xs, 0.25rem) var(--space-sm, 0.5rem);
			background: transparent;
			color: inherit;
			font: inherit;
			font-size: 0.75rem;
			cursor: pointer;
			max-width: 230px;
		}
		.kody-cmd-select:hover {
			background: var(--color-primary-soft);
		}
		.kody-cmd-status {
			margin-left: auto;
			font-size: 0.75rem;
			color: var(--color-text-muted);
		}
		.kody-cmd-list {
			overflow-y: auto;
			max-height: min(440px, 52dvh);
			min-height: 160px;
			padding: var(--space-sm, 0.5rem);
		}
		.kody-cmd-row {
			display: flex;
			align-items: center;
			gap: var(--space-md, 0.75rem);
			padding: var(--space-sm, 0.5rem) var(--space-md, 0.75rem);
			border-radius: 9px;
			cursor: pointer;
			min-height: 50px;
			box-sizing: border-box;
		}
		.kody-cmd-row[aria-selected='true'] {
			background: var(--color-primary-soft);
			color: var(--color-primary-text, var(--color-text));
		}
		.kody-cmd-row__icon {
			display: grid;
			place-items: center;
			width: 34px;
			height: 34px;
			border: 1px solid var(--color-border);
			border-radius: 8px;
			flex-shrink: 0;
		}
		.kody-cmd-row__text {
			min-width: 0;
			flex: 1;
		}
		.kody-cmd-row__title {
			display: block;
			font-weight: 550;
			overflow-wrap: anywhere;
		}
		.kody-cmd-row__star {
			margin-left: var(--space-sm, 0.5rem);
			color: var(--color-primary);
		}
		.kody-cmd-row__subtitle {
			display: block;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
			font-size: 0.75rem;
			color: var(--color-text-muted);
		}
		.kody-cmd-row__kind {
			font-size: 0.6875rem;
			color: var(--color-text-muted);
		}
		.kody-cmd-row__shortcut {
			font-size: 0.6875rem;
			color: var(--color-text-muted);
			min-width: 1.5rem;
			text-align: right;
		}
		.kody-cmd-empty {
			padding: var(--space-lg, 1.25rem);
			color: var(--color-text-muted);
			margin: 0;
		}
		.kody-cmd-footer {
			display: flex;
			gap: var(--space-sm, 0.5rem);
			align-items: center;
			border-top: 1px solid var(--color-border);
			padding: var(--space-sm, 0.5rem) var(--space-md, 0.75rem);
			font-size: 0.75rem;
			color: var(--color-text-muted);
			flex-wrap: wrap;
		}
		.kody-cmd-footer__spacer {
			margin-left: auto;
		}
		.kody-cmd-keyboard-only {
			display: contents;
		}
		@media (hover: none) and (pointer: coarse) {
			.kody-cmd-keyboard-only {
				display: none;
			}
		}
		.kody-cmd-inline-kbd {
			font-size: 0.6875rem;
			margin-left: 0.25rem;
		}
		.kody-cmd-error {
			padding: 0 var(--space-lg, 1.25rem) var(--space-md, 0.75rem);
			color: var(--color-danger, #dc2626);
			margin: 0;
		}
		.kody-cmd-search-error {
			padding: var(--space-sm, 0.5rem) var(--space-lg, 1.25rem);
			font-size: 0.75rem;
			display: flex;
			align-items: center;
			gap: var(--space-sm, 0.5rem);
		}
	`,
})
export class KodyCommandDialogPanelComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly doc = inject(DOCUMENT)
	private readonly router = inject(Router)
	private readonly destroyRef = inject(DestroyRef)
	private readonly rpc = injectRpcCaller()
	private readonly queryClient = inject(QueryClient)
	private readonly commandService = inject(KodyCommandService)

	readonly closed = output<void>()
	readonly shortcutsRequested = output<void>()

	private readonly dialogEl =
		viewChild<ElementRef<HTMLDialogElement>>('dialogEl')
	private readonly searchInputEl =
		viewChild<ElementRef<HTMLInputElement>>('searchInputEl')
	private readonly confirmHeadingEl =
		viewChild<ElementRef<HTMLHeadingElement>>('confirmHeadingEl')

	private readonly displayPlatform =
		typeof document === 'undefined' ? ('linux' as const) : undefined
	private readonly instanceId = `kody-cmd-${++dialogIdCounter}`
	protected readonly listId = `${this.instanceId}-results`
	protected readonly confirmShortcut = formatForDisplay('Mod+Enter', {
		platform: this.displayPlatform,
	})
	protected readonly actionsShortcut = formatForDisplay('Mod+ArrowRight', {
		platform: this.displayPlatform,
	})
	protected readonly resultShortcutPrefix = formatForDisplay('Mod+1', {
		platform: this.displayPlatform,
	}).slice(0, -1)

	protected readonly query = signal('')
	protected readonly debouncedQuery = signal('')
	protected readonly selectedSlug = signal<string | undefined>(
		this.commandService.activeOrgSlug(),
	)
	protected readonly selectedIndex = signal(0)
	protected readonly selectionId = signal<string | null>(null)
	protected readonly actionsTarget = signal<Command | null>(null)
	protected readonly confirmation = signal<Command | null>(null)
	protected readonly busy = signal(false)
	protected readonly error = signal<string | null>(null)
	protected readonly favoritesOnly = signal(false)

	private readonly historyKey = computed(() =>
		commandHistoryStorageKey(this.commandService.session()?.username),
	)
	protected readonly history = signal<CommandHistory>(
		readCommandHistory(this.historyKey()),
	)

	protected readonly organizations = computed(
		() => this.commandService.session()?.organizations ?? [],
	)
	protected readonly parsedQuery = computed(() =>
		parseCommandQuery(this.query()),
	)
	private readonly parsedDebounced = computed(() =>
		parseCommandQuery(this.debouncedQuery()),
	)

	private debounceHandle: ReturnType<typeof setTimeout> | null = null

	private readonly jobActionMutation = injectMutation(() => ({
		mutationFn: async (action: NonNullable<Command['jobAction']>) => {
			if (action.operation === 'run') {
				await this.rpc.call('jobs/runJobNow', 'POST', {
					orgSlug: action.orgSlug,
					jobId: action.id,
				})
				toast.success('Job run requested')
			} else {
				await this.rpc.call('jobs/setJobKillSwitch', 'POST', {
					orgSlug: action.orgSlug,
					jobId: action.id,
					killSwitchEnabled: action.operation === 'pause',
				})
				toast.success(
					action.operation === 'pause' ? 'Job paused' : 'Job resumed',
				)
			}
		},
		onSettled: () => {
			void this.queryClient.invalidateQueries({ queryKey: ['page'] })
		},
	}))

	protected readonly searchQuery = injectQuery(() => {
		const session = this.commandService.session()
		const slug = this.selectedSlug()
		const text = this.parsedDebounced().text.slice(0, 200)
		return {
			queryKey: [
				'command-search',
				session?.username ?? null,
				slug ?? null,
				text,
			] as const,
			queryFn: ({ signal }: { signal: AbortSignal }) =>
				this.rpc.call<
					{ query: string; orgSlug?: string | null },
					SearchCommandsResult
				>(
					'shell/searchCommands',
					'GET',
					{ query: text, orgSlug: slug ?? null },
					{ signal },
				),
			enabled: Boolean(session && isPlatformBrowser(this.platformId)),
			staleTime: 15_000,
			gcTime: 60_000,
			retry: false,
		}
	})

	protected readonly loading = computed(
		() =>
			this.query() !== this.debouncedQuery() || this.searchQuery.isFetching(),
	)

	private readonly resourceCommands = computed<Array<Command>>(() => {
		const data = this.searchQuery.data()
		if (!data) return []
		const slug = this.selectedSlug()
		const repoCommands: Array<Command> = (data.items ?? []).map((item) => ({
			id: `repository:${slug ?? item.ownerUsername}:${item.id}`,
			title: item.name,
			subtitle: `@${item.ownerUsername}/${item.kodyId}`,
			keywords: `${item.kodyId} ${item.ownerUsername}`,
			kind: 'repository' as const,
			icon: 'code' as const,
			href: routes.communityPackage.href({
				username: item.ownerUsername,
				kodyId: item.kodyId,
			}),
		}))
		const credCommands: Array<Command> = (data.credentials ?? []).map(
			(cred) => ({
				id: `credential:${cred.orgSlug}:${cred.id}`,
				title: cred.name,
				subtitle: `${cred.kind}${cred.provider ? ` · ${cred.provider}` : cred.status ? ` · ${cred.status}` : ''}`,
				keywords: `${cred.kind} ${cred.provider ?? ''}`,
				kind: 'credential' as const,
				icon: 'key' as const,
				href: `/@${encodeURIComponent(cred.orgSlug)}/-/credentials/${encodeURIComponent(cred.id)}`,
			}),
		)
		return [...repoCommands, ...credCommands]
	})

	private readonly allCommands = computed<Array<Command>>(() => {
		const session = this.commandService.session()
		const slug = this.selectedSlug()
		const pathname = this.commandService.pathname()
		const baseCatalog = this.commandService.catalog()
		const includePageCommands = slug === this.commandService.activeOrgSlug()

		const copyPage: Command = {
			id: 'copy-page',
			title: 'Copy page link',
			kind: 'action',
			icon: 'link',
			context: true,
			run: async () => {
				if (typeof location !== 'undefined') {
					await writeClipboardText(location.href)
					toast.success('Link copied')
				}
			},
		}
		const clearHistory: Command = {
			id: 'clear-history',
			title: 'Clear command history and favorites',
			kind: 'action',
			icon: 'refresh',
			confirm: 'Clear your command history and favorites on this browser?',
			run: () => {
				saveCommandHistory(this.historyKey(), {})
				this.history.set({})
			},
		}

		const jobBound = this.commandService.pageCommands().map((cmd) => {
			const jobAction = cmd.jobAction
			if (!jobAction) return cmd
			return {
				...cmd,
				run: async () => {
					await this.jobActionMutation.mutateAsync(jobAction)
				},
			}
		})

		const combined = [
			...baseCatalog,
			...this.resourceCommands(),
			...(includePageCommands ? jobBound : []),
			copyPage,
			clearHistory,
		]
		// Ensure session/pathname reactivity stays tracked
		void session
		void pathname
		return [...new Map(combined.map((cmd) => [cmd.id, cmd])).values()]
	})

	protected readonly ranked = computed(() =>
		rankCommands(this.allCommands(), this.query(), this.history()),
	)

	private readonly results = computed(() => {
		const list = this.ranked()
		const hist = this.history()
		const filtered = this.favoritesOnly()
			? list.filter((cmd) => Boolean(hist[cmd.id]?.pinned))
			: list
		return filtered.slice(0, 60)
	})

	protected readonly selectedResult = computed(() => {
		const list = this.results()
		const id = this.selectionId()
		if (id) {
			const found = list.find((cmd) => cmd.id === id)
			if (found) return found
		}
		return list[Math.min(this.selectedIndex(), Math.max(0, list.length - 1))]
	})

	protected readonly rows = computed<Array<Command>>(() => {
		const target = this.actionsTarget()
		if (!target) return this.results()
		const isPinned = Boolean(this.history()[target.id]?.pinned)
		const list: Array<Command> = [
			{
				...target,
				title: target.kind === 'action' ? target.title : `Open ${target.title}`,
			},
			{
				id: 'pin',
				title: isPinned ? 'Remove from favorites' : 'Add to favorites',
				kind: 'action',
				icon: 'star',
				run: () => {
					this.togglePin(target)
					this.actionsTarget.set(null)
				},
			},
		]
		if (target.href) {
			const href = target.href
			list.push({
				id: 'copy',
				title: 'Copy link',
				kind: 'action',
				icon: 'link',
				run: async () => {
					const fullUrl =
						typeof location !== 'undefined'
							? new URL(href, location.origin).href
							: href
					await writeClipboardText(fullUrl)
					toast.success('Link copied')
				},
			})
		}
		return list
	})

	protected readonly active = computed(() => {
		const list = this.rows()
		const id = this.selectionId()
		if (id) {
			const found = list.find((cmd) => cmd.id === id)
			if (found) return found
		}
		return list[Math.min(this.selectedIndex(), Math.max(0, list.length - 1))]
	})

	protected readonly activeOptionId = computed(() => {
		const current = this.active()
		if (!current) return null
		const idx = this.rows().indexOf(current)
		return idx >= 0 ? this.optionId(idx) : null
	})

	constructor() {
		injectHotkeysContext()

		injectHotkeys(
			() => [
				{
					hotkey: appHotkeys['commands.open'],
					callback: () => this.back(),
					options: { requireReset: true, ignoreInputs: 'auto' },
				},
				{
					hotkey: appHotkeys['menu.back'],
					callback: () => this.back(),
				},
				{
					hotkey: appHotkeys['menu.next'],
					callback: () => {
						const list = this.rows()
						if (!list.length) return
						const current = this.active()
						const nextIndex =
							((current ? list.indexOf(current) : -1) + 1) % list.length
						this.selectIndex(nextIndex)
					},
					options: {
						target: this.searchInputEl,
						enabled: !this.confirmation(),
					},
				},
				{
					hotkey: appHotkeys['menu.previous'],
					callback: () => {
						const list = this.rows()
						if (!list.length) return
						const current = this.active()
						const prevIndex =
							((current ? list.indexOf(current) : 0) - 1 + list.length) %
							list.length
						this.selectIndex(prevIndex)
					},
					options: {
						target: this.searchInputEl,
						enabled: !this.confirmation(),
					},
				},
				{
					hotkey: appHotkeys['menu.open'],
					callback: () => void this.execute(this.active()),
					options: {
						target: this.searchInputEl,
						enabled: !this.confirmation() && !this.busy(),
					},
				},
				{
					hotkey: appHotkeys['menu.confirm'],
					callback: () =>
						void this.execute(
							this.confirmation() ?? this.active(),
							Boolean(this.confirmation()),
						),
					options: { enabled: !this.busy() },
				},
				{
					hotkey: appHotkeys['menu.favorite'],
					callback: () => {
						const sel = this.selectedResult()
						if (sel) this.togglePin(sel)
					},
					options: { enabled: !this.confirmation() },
				},
				{
					hotkey: appHotkeys['menu.actions'],
					callback: () => this.enterActions(),
					options: {
						enabled: !this.actionsTarget() && !this.confirmation(),
					},
				},
				{
					hotkey: appHotkeys['menu.results'],
					callback: () => this.exitActions(),
					options: { enabled: Boolean(this.actionsTarget()) },
				},
				...menuResultDigits.map((digit) => ({
					hotkey: appHotkeys[`menu.result${digit}`],
					callback: () => void this.execute(this.rows()[digit - 1]),
					options: { enabled: !this.confirmation() && !this.busy() },
				})),
			],
			() => ({
				target: this.dialogEl,
				ignoreInputs: false,
				preventDefault: true,
			}),
		)

		let previousOpener: Element | null = this.commandService.lastOpener
		let opened = false
		const focusSearchInput = () => {
			const input = this.searchInputEl()?.nativeElement
			if (!input) return false
			input.focus()
			return this.doc.activeElement === input
		}
		const ensureDialogOpen = () => {
			if (!isPlatformBrowser(this.platformId)) return
			const dialog = this.dialogEl()?.nativeElement
			if (!dialog) return
			if (
				!previousOpener &&
				this.doc.activeElement &&
				this.doc.activeElement !== dialog
			) {
				previousOpener = this.doc.activeElement
			}
			if (!dialog.open && typeof dialog.showModal === 'function') {
				dialog.showModal()
			}
			if (!opened && !this.confirmation()) {
				const input = this.searchInputEl()?.nativeElement
				if (input) {
					opened = true
					input.focus()
					queueMicrotask(() => {
						if (
							this.dialogEl()?.nativeElement.open &&
							!this.confirmation() &&
							this.doc.activeElement !== input
						) {
							input.focus()
						}
					})
				}
			}
		}

		effect(() => {
			this.dialogEl()
			this.searchInputEl()
			ensureDialogOpen()
		})

		afterNextRender(() => {
			ensureDialogOpen()
			if (!this.confirmation()) {
				focusSearchInput()
			}
		})

		effect(() => {
			if (!isPlatformBrowser(this.platformId)) return
			if (this.confirmation()) {
				this.confirmHeadingEl()?.nativeElement.focus()
			}
		})

		this.destroyRef.onDestroy(() => {
			if (this.debounceHandle) clearTimeout(this.debounceHandle)
			const dialog = this.dialogEl()?.nativeElement
			if (dialog?.open) dialog.close()
			const opener = previousOpener ?? this.commandService.lastOpener
			this.commandService.lastOpener = null
			if (opener instanceof HTMLElement && opener.isConnected) {
				opener.focus()
			}
		})
	}

	protected optionId(index: number): string {
		return `${this.instanceId}-${index}`
	}

	protected selectIndex(next: number): void {
		this.selectedIndex.set(next)
		this.selectionId.set(this.rows()[next]?.id ?? null)
	}

	private resetSelection(): void {
		this.selectedIndex.set(0)
		this.selectionId.set(null)
	}

	protected updateQuery(value: string): void {
		this.query.set(value)
		if (this.debounceHandle) clearTimeout(this.debounceHandle)
		this.debounceHandle = setTimeout(() => {
			this.debouncedQuery.set(value)
		}, 180)
		this.resetSelection()
		this.actionsTarget.set(null)
		this.error.set(null)
	}

	protected selectWorkspace(slug: string): void {
		this.selectedSlug.set(slug || undefined)
		this.resetSelection()
	}

	protected toggleFavoritesFilter(): void {
		this.favoritesOnly.update((v) => !v)
		this.resetSelection()
	}

	protected toggleCommandsOnly(): void {
		const current = this.query()
		this.updateQuery(
			this.parsedQuery().commandsOnly
				? current.replace(/^\s*>\s*/, '')
				: `> ${current}`,
		)
	}

	protected enterActions(): void {
		const sel = this.selectedResult()
		if (!sel) return
		this.actionsTarget.set(sel)
		this.resetSelection()
	}

	protected exitActions(): void {
		this.actionsTarget.set(null)
		this.resetSelection()
	}

	private togglePin(command: Command): void {
		this.selectionId.set(command.id)
		const previous = this.history()
		const next: CommandHistory = {
			...previous,
			[command.id]: {
				count: previous[command.id]?.count ?? 0,
				lastUsed: previous[command.id]?.lastUsed ?? 0,
				pinned: !previous[command.id]?.pinned,
			},
		}
		saveCommandHistory(this.historyKey(), next)
		this.history.set(next)
	}

	protected async execute(
		command: Command | undefined,
		confirmed = false,
	): Promise<void> {
		if (!command || this.busy()) return
		if (command.confirm && !confirmed) {
			this.confirmation.set(command)
			return
		}
		this.busy.set(true)
		this.error.set(null)
		try {
			if (command.run) {
				await command.run()
			} else if (command.href) {
				await this.router.navigateByUrl(command.href)
			}
			if (command.id !== 'clear-history' && command.id !== 'pin') {
				const previous = this.history()
				const next: CommandHistory = {
					...previous,
					[command.id]: {
						...previous[command.id],
						count: (previous[command.id]?.count ?? 0) + 1,
						lastUsed: Date.now(),
					},
				}
				saveCommandHistory(this.historyKey(), next)
				this.history.set(next)
			}
			if (command.id !== 'pin') {
				this.closed.emit()
			}
		} catch (failure) {
			this.error.set(
				failure instanceof Error
					? failure.message
					: 'Could not complete this command. Try again.',
			)
			this.confirmation.set(null)
		} finally {
			this.busy.set(false)
		}
	}

	protected back(): void {
		if (this.busy()) return
		if (this.confirmation()) {
			this.confirmation.set(null)
			if (isPlatformBrowser(this.platformId)) {
				queueMicrotask(() => this.searchInputEl()?.nativeElement.focus())
				requestAnimationFrame(() => this.searchInputEl()?.nativeElement.focus())
			}
		} else if (this.actionsTarget()) {
			this.exitActions()
		} else {
			this.closed.emit()
		}
	}

	protected onDialogCancel(event: Event): void {
		event.preventDefault()
		this.back()
	}

	protected onDialogBackdropClick(event: MouseEvent): void {
		const dialog = this.dialogEl()?.nativeElement
		if (dialog && event.target === dialog) {
			this.back()
		}
	}
}

/**
 * Global Command Menu controller + dialog mountable once in the root app shell.
 * Registers global `Mod+K`, `?`, `/`, and `G <key>` navigation chords via
 * `@tanstack/angular-hotkeys` and renders the lazy-opened Command Palette panel.
 */
@Component({
	selector: 'kody-command-menu',
	standalone: true,
	imports: [KodyCommandDialogPanelComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (commandService.menuOpen()) {
			<kody-command-dialog-panel
				(closed)="commandService.closeMenu()"
				(shortcutsRequested)="commandService.openShortcutsFromMenu()"
			/>
		}
	`,
})
export class KodyCommandMenuComponent {
	protected readonly commandService = inject(KodyCommandService)
	private readonly router = inject(Router)
	private readonly doc = inject(DOCUMENT)
	private readonly platformId = inject(PLATFORM_ID)
	private readonly destroyRef = inject(DestroyRef)
	private readonly rpc = injectRpcCaller()

	private readonly shellQuery = injectQuery(() => {
		const isBrowser = isPlatformBrowser(this.platformId)
		const actorKey = this.safeActorKey()
		const pathname = this.commandService.pathname()
		const shouldLoad =
			isBrowser &&
			actorKey !== null &&
			this.commandService.session() === null &&
			(pathname.startsWith('/account') ||
				this.commandService.menuOpen() ||
				this.commandService.shortcutsOpen())
		return {
			queryKey: ['shell', actorKey, '', null] as const,
			queryFn: ({ signal }: { signal: AbortSignal }) =>
				this.rpc.call<
					{ pathname: string; search: string },
					{
						session: {
							username?: string | null
							roles?: ReadonlyArray<string>
							featureFlags?: Record<string, boolean>
							organizations: ReadonlyArray<{
								slug: string
								displayName?: string | null
								personal?: boolean
								role?: OrgRole | null
							}>
						} | null
					}
				>('shell/loadShell', 'GET', { pathname: '/', search: '' }, { signal }),
			enabled: shouldLoad,
			staleTime: 60_000,
			gcTime: 5 * 60_000,
			retry: false,
		}
	})

	private safeActorKey(): string | null {
		try {
			return readDocumentActorKey()
		} catch {
			return null
		}
	}

	constructor() {
		bindCommandServicePersistence(this.commandService)

		// Sync pathname with Angular Router
		const parsePathname = (url: string) => {
			try {
				return new URL(url || '/', 'https://kody.local').pathname || '/'
			} catch {
				return '/'
			}
		}
		this.commandService.setPathname(parsePathname(this.router.url))
		const navSub = this.router.events.subscribe((event) => {
			if (event instanceof NavigationEnd) {
				this.commandService.setPathname(parsePathname(event.urlAfterRedirects))
			}
		})
		this.destroyRef.onDestroy(() => navSub.unsubscribe())

		// Sync shell session into KodyCommandService when loaded
		effect(() => {
			const shell = this.shellQuery.data()
			if (!shell?.session) return
			this.commandService.setSession({
				username: shell.session.username ?? undefined,
				roles: shell.session.roles ? [...shell.session.roles] : [],
				featureFlags: shell.session.featureFlags,
				organizations: shell.session.organizations.map((org) => ({
					slug: org.slug,
					name: org.displayName?.trim() || org.slug,
					displayName: org.displayName ?? undefined,
					personal: org.personal,
					role: org.role ?? (org.personal ? 'owner' : null),
				})),
			})
		})

		// Hydrate saved custom hotkeys whenever active actor session settles on browser
		effect(() => {
			const username = this.commandService.session()?.username
			if (isPlatformBrowser(this.platformId)) {
				this.commandService.loadCustomHotkeysForActor(username)
			}
		})

		const resolvedAppHotkeys = injectAppHotkeys()

		// Mod+K (or customized binding) opens command menu
		injectHotkey(
			() => resolvedAppHotkeys()['commands.open'],
			() => this.commandService.toggleMenu(),
			() => ({
				requireReset: true,
				enabled: !this.commandService.menuOpen(),
				ignoreInputs: 'auto',
			}),
		)

		// ? (or customized binding) opens keyboard shortcuts dialog
		injectHotkey(
			() => resolvedAppHotkeys()['shortcuts.open'],
			() => {
				if (!isPlatformBrowser(this.platformId)) return
				if (
					!this.doc.fullscreenElement &&
					!this.doc.querySelector('dialog:modal')
				) {
					this.commandService.openShortcuts()
				}
			},
			{ requireReset: true },
		)

		// / (or customized binding) focuses page search input or opens command menu
		injectHotkey(
			() => resolvedAppHotkeys()['search.focus'],
			() => {
				if (!isPlatformBrowser(this.platformId)) return
				const fields = Array.from(
					this.doc.querySelectorAll<HTMLInputElement>(
						'main input[type="search"], main input[role="searchbox"]',
					),
				)
				const visible = fields.find(
					(el) => el.getClientRects().length > 0 && !el.disabled,
				)
				if (visible) {
					visible.focus()
				} else {
					this.commandService.openMenu()
				}
			},
		)

		// Go-To navigation chords (using reactive resolvedAppHotkeys so custom shortcuts work)
		injectHotkeys(() => {
			const catalog = this.commandService.catalog()
			const resolved = resolvedAppHotkeys()
			return navigationHotkeys.map(([id, title]) => {
				const command = catalog.find(
					(item) => item.kind === 'page' && item.title === title,
				)
				return {
					hotkey: resolved[id],
					callback: () => {
						if (command?.href) {
							void this.router
								.navigateByUrl(command.href)
								.catch((err) => toast.error(String(err)))
						}
					},
					options: { enabled: Boolean(command), ignoreInputs: true },
				}
			})
		})
	}
}

/** Icon trigger button that opens the global command palette. */
@Component({
	selector: 'kody-command-trigger',
	standalone: true,
	imports: [KodyButtonComponent, KodyIconComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<kody-button
			variant="ghost"
			size="sm"
			[iconOnly]="true"
			[ariaLabel]="label()"
			[title]="label()"
			(clicked)="commandService.openMenu()"
		>
			<kody-icon name="search" size="1.125rem" />
		</kody-button>
	`,
})
export class KodyCommandTriggerComponent {
	protected readonly commandService = inject(KodyCommandService)
	readonly label = input<string>('Search and commands')
}
