import { isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	output,
	PLATFORM_ID,
	signal,
} from '@angular/core'
import {
	formatForDisplay,
	injectAppHotkeyList,
	injectCustomHotkeys,
	injectHotkey,
	injectHotkeyRecorder,
	injectHotkeysContext,
	injectHotkeyScopesState,
	provideHotkeys,
	type AppHotkeyId,
	type Hotkey,
} from '@tanstack/angular-hotkeys'
import {
	KodyButtonComponent,
	KodyDialogComponent,
} from '#angular/components/index.ts'
import { KodyCommandService } from './command.service.ts'
import { appHotkeys } from './hotkeys.ts'
import {
	formatSpokenHotkey,
	groupShortcuts,
	hotkeyKeycapSteps,
	shortcutContexts,
	type ShortcutRow,
} from './shortcut-catalog.ts'

@Component({
	selector: 'kody-hotkey-combo',
	standalone: true,
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<span class="kody-hotkey-combo">
			<span class="kody-sr-only">{{ spoken() }}</span>
			@for (step of steps(); track $index) {
				<span class="kody-hotkey-step" aria-hidden="true">
					@if ($index > 0) {
						<span class="kody-hotkey-sep">then</span>
					}
					@for (label of step; track $index) {
						<kbd class="kody-hotkey-kbd">{{ label }}</kbd>
					}
				</span>
			}
		</span>
	`,
	styles: `
		.kody-hotkey-combo,
		.kody-hotkey-step {
			display: inline-flex;
			align-items: center;
			gap: var(--space-xs, 0.25rem);
		}
		.kody-hotkey-sep {
			color: var(--color-text-muted);
			font-size: 0.75rem;
		}
		.kody-hotkey-kbd {
			display: inline-grid;
			place-items: center;
			min-width: 1.5rem;
			height: 1.5rem;
			box-sizing: border-box;
			padding: 0 var(--space-sm, 0.5rem);
			font-family: var(--font-sans, inherit);
			font-size: 0.75rem;
			font-weight: 600;
			line-height: 1;
			color: var(--color-text);
			background: var(--color-surface);
			border: 1px solid var(--color-border);
			border-radius: 6px;
			box-shadow: inset 0 -1px 0 var(--color-border);
			font-variant-numeric: tabular-nums;
		}
		.kody-sr-only {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip: rect(0 0 0 0);
			white-space: nowrap;
		}
	`,
})
export class KodyHotkeyComboComponent {
	readonly hotkey = input.required<Hotkey>()
	protected readonly spoken = computed(() => formatSpokenHotkey(this.hotkey()))
	protected readonly steps = computed(() => hotkeyKeycapSteps(this.hotkey()))
}

@Component({
	selector: 'kody-shortcut-settings',
	standalone: true,
	imports: [KodyButtonComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<section class="kody-shortcut-settings" aria-label="Customize shortcuts">
			<div class="kody-shortcut-settings__header">
				<h2 class="kody-shortcut-settings__title">Customize shortcuts</h2>
				<kody-button variant="secondary" size="xs" (clicked)="handleBack()">
					{{ backLabel() }}
				</kody-button>
			</div>
			<p class="kody-shortcut-settings__hint">
				Record a shortcut or a two-key sequence. Enter saves, Escape cancels,
				Backspace clears.
			</p>
			@if (error(); as err) {
				<p role="alert" class="kody-shortcut-settings__error">{{ err }}</p>
			}
			<div class="kody-shortcut-settings__list">
				@for (group of groups(); track group.title) {
					<section
						class="kody-shortcut-settings__group"
						[attr.aria-label]="group.title"
					>
						<h3 class="kody-shortcut-settings__group-title">
							{{ group.title }}
						</h3>
						@for (item of group.items; track item.appHotkey.id) {
							<div class="kody-shortcut-settings__row">
								<span class="kody-shortcut-settings__name">
									{{ item.appHotkey.meta?.name ?? item.appHotkey.id }}
								</span>
								<kody-button
									variant="secondary"
									size="xs"
									[ariaLabel]="
										'Change ' +
										(item.appHotkey.meta?.name ?? item.appHotkey.id) +
										' shortcut'
									"
									(clicked)="startRecord(item.appHotkey.id)"
								>
									{{
										recordButtonLabel(item.appHotkey.id, item.appHotkey.hotkey)
									}}
								</kody-button>
								@if (item.isCustom) {
									<kody-button
										variant="secondary"
										size="xs"
										[ariaLabel]="
											'Reset ' +
											(item.appHotkey.meta?.name ?? item.appHotkey.id) +
											' shortcut'
										"
										(clicked)="
											resetShortcut(
												item.appHotkey.id,
												item.appHotkey.defaultHotkey
											)
										"
									>
										Reset
									</kody-button>
								}
							</div>
						}
					</section>
				}
			</div>
		</section>
	`,
	styles: `
		.kody-shortcut-settings {
			padding: var(--space-lg, 1.25rem);
			display: flex;
			flex-direction: column;
			gap: var(--space-sm, 0.5rem);
		}
		.kody-shortcut-settings__header {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-md, 0.75rem);
		}
		.kody-shortcut-settings__title {
			font-size: 1.125rem;
			margin: 0;
		}
		.kody-shortcut-settings__hint {
			margin: 0;
			font-size: 0.75rem;
			color: var(--color-text-muted);
		}
		.kody-shortcut-settings__error {
			margin: 0;
			font-size: 0.8125rem;
			color: var(--color-danger, #dc2626);
		}
		.kody-shortcut-settings__list {
			display: grid;
			gap: var(--space-md, 1rem);
			max-height: 50dvh;
			overflow-y: auto;
		}
		.kody-shortcut-settings__group {
			display: flex;
			flex-direction: column;
			gap: var(--space-xs, 0.25rem);
		}
		.kody-shortcut-settings__group-title {
			margin: 0;
			font-size: 0.75rem;
			font-weight: 600;
			letter-spacing: 0.04em;
			text-transform: uppercase;
			color: var(--color-text-muted);
		}
		.kody-shortcut-settings__row {
			display: flex;
			gap: var(--space-sm, 0.5rem);
			align-items: center;
			min-height: 2rem;
		}
		.kody-shortcut-settings__name {
			flex: 1;
			font-size: 0.875rem;
		}
	`,
})
export class KodyShortcutSettingsComponent {
	readonly backLabel = input<string>('Back to shortcuts')
	readonly back = output<void>()
	readonly recordingChange = output<boolean>()

	private readonly items = injectAppHotkeyList()
	private readonly custom = injectCustomHotkeys()
	private readonly recordingId = signal<AppHotkeyId | null>(null)
	protected readonly error = signal<string | null>(null)

	protected readonly recorder = injectHotkeyRecorder({
		maxSteps: 2,
		recordBy: 'key',
		detectConflicts: true,
		ignoreInputs: false,
		validate: (hotkey) => {
			const id = this.recordingId()
			if (!id) return false
			const [conflict] = this.custom.findConflicts(id, hotkey)
			return conflict
				? `Already used by ${conflict.meta?.name ?? conflict.id}.`
				: true
		},
		onReject: (rejection) => this.error.set(rejection.message ?? null),
		onCancel: () => {
			this.setRecordingId(null)
			this.error.set(null)
		},
		onRecord: (hotkey) => {
			const id = this.recordingId()
			if (id) {
				const conflicts = this.custom.setCustomHotkey(id, hotkey)
				if (conflicts.length) {
					this.error.set('This shortcut is already in use.')
					return
				}
			}
			this.setRecordingId(null)
			this.error.set(null)
		},
		onClear: () => {
			const id = this.recordingId()
			if (id) this.custom.setCustomHotkey(id, null)
			this.recorder.stopRecording()
			this.setRecordingId(null)
		},
	})

	protected readonly groups = computed(() => {
		const list = this.items()
		return [
			{
				title: 'Global',
				items: list.filter(({ appHotkey }) => !appHotkey.scope),
			},
			...shortcutContexts.map(({ id, title }) => ({
				title,
				items: list.filter(({ appHotkey }) => appHotkey.scope === id),
			})),
		].filter((group) => group.items.length > 0)
	})

	private setRecordingId(id: AppHotkeyId | null): void {
		this.recordingId.set(id)
		this.recordingChange.emit(id !== null)
	}

	protected startRecord(id: AppHotkeyId): void {
		this.setRecordingId(id)
		this.error.set(null)
		this.recorder.startRecording()
	}

	private readonly displayPlatform =
		typeof document === 'undefined' ? ('linux' as const) : undefined

	protected recordButtonLabel(id: AppHotkeyId, hotkey: unknown): string {
		if (this.recordingId() === id) {
			const steps = this.recorder.steps()
			return steps.length
				? formatForDisplay(steps, { platform: this.displayPlatform })
				: 'Press keys…'
		}
		if (
			typeof hotkey === 'string' ||
			(Array.isArray(hotkey) &&
				hotkey.every((part) => typeof part === 'string'))
		) {
			return formatForDisplay(hotkey as Hotkey, {
				platform: this.displayPlatform,
			})
		}
		return 'Set shortcut'
	}

	protected resetShortcut(
		id: AppHotkeyId,
		defaultHotkey: Hotkey | null | undefined,
	): void {
		const conflict = defaultHotkey
			? this.custom.findConflicts(id, defaultHotkey)[0]
			: undefined
		if (conflict) {
			this.error.set(`Already used by ${conflict.meta?.name ?? conflict.id}.`)
			return
		}
		this.custom.resetCustomHotkey(id)
		this.error.set(null)
	}

	protected handleBack(): void {
		this.recorder.cancelRecording()
		this.setRecordingId(null)
		this.back.emit()
	}
}

@Component({
	selector: 'kody-shortcuts-dialog-content',
	standalone: true,
	imports: [
		KodyButtonComponent,
		KodyDialogComponent,
		KodyHotkeyComboComponent,
		KodyShortcutSettingsComponent,
	],
	providers: [provideHotkeys({ scope: 'shortcuts-dialog', exclusive: true })],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<kody-dialog
			[open]="true"
			size="lg"
			[dismissOnOutsideClick]="true"
			[flush]="customize()"
			[title]="customize() ? undefined : 'Keyboard shortcuts'"
			[description]="
				customize()
					? undefined
					: 'Global shortcuts work everywhere. This page comes first in the list below.'
			"
			[ariaLabel]="customize() ? 'Customize keyboard shortcuts' : undefined"
			(closed)="handleClose()"
		>
			@if (customize()) {
				<kody-shortcut-settings
					backLabel="Back to shortcuts"
					(back)="customize.set(false)"
					(recordingChange)="recording.set($event)"
				/>
			} @else {
				<section
					aria-labelledby="kody-shortcuts-global"
					class="kody-shortcuts-global"
				>
					<h3 id="kody-shortcuts-global" class="kody-shortcuts-section-title">
						Global
					</h3>
					<dl class="kody-shortcuts-grid kody-shortcuts-grid--columns">
						@for (row of grouped().global; track row.action) {
							<div class="kody-shortcuts-row">
								<dt class="kody-shortcuts-action">{{ row.action }}</dt>
								<dd class="kody-shortcuts-keys">
									@for (hotkey of displayKeys(row); track $index) {
										<span class="kody-shortcuts-key-group">
											@if ($index > 0) {
												<span class="kody-shortcuts-sep">
													{{ row.range ? 'to' : 'or' }}
												</span>
											}
											<kody-hotkey-combo [hotkey]="hotkey" />
										</span>
									}
								</dd>
							</div>
						}
					</dl>
				</section>

				<section aria-label="Shortcuts by context">
					@for (section of grouped().sections; track section.id) {
						<details
							class="kody-shortcuts-details"
							[open]="section.current"
							[attr.data-current]="section.current ? '' : null"
						>
							<summary class="kody-shortcuts-summary">
								<svg
									aria-hidden="true"
									width="12"
									height="12"
									viewBox="0 0 16 16"
									fill="currentColor"
									class="kody-shortcuts-chevron"
								>
									<path d="M5 3l6 5-6 5z" />
								</svg>
								{{ section.title }}
								<span class="kody-shortcuts-count">
									{{ section.current ? 'On this page, ' : '' }}
									{{ section.rows.length }}
									{{ section.rows.length === 1 ? 'shortcut' : 'shortcuts' }}
								</span>
							</summary>
							<div class="kody-shortcuts-details-body">
								<dl class="kody-shortcuts-grid">
									@for (row of section.rows; track row.action) {
										<div class="kody-shortcuts-row">
											<dt class="kody-shortcuts-action">{{ row.action }}</dt>
											<dd class="kody-shortcuts-keys">
												@for (hotkey of displayKeys(row); track $index) {
													<span class="kody-shortcuts-key-group">
														@if ($index > 0) {
															<span class="kody-shortcuts-sep">
																{{ row.range ? 'to' : 'or' }}
															</span>
														}
														<kody-hotkey-combo [hotkey]="hotkey" />
													</span>
												}
											</dd>
										</div>
									}
								</dl>
							</div>
						</details>
					}
				</section>

				<div class="kody-shortcuts-footer">
					<span>
						Shortcuts pause while you type in a text field.
						<kody-hotkey-combo hotkey="Escape" /> closes.
					</span>
					<span class="kody-shortcuts-spacer"></span>
					<kody-button
						variant="secondary"
						size="sm"
						(clicked)="customize.set(true)"
					>
						Customize shortcuts
					</kody-button>
				</div>
			}
		</kody-dialog>
	`,
	styles: `
		.kody-shortcuts-global {
			display: flex;
			flex-direction: column;
			gap: var(--space-xs, 0.25rem);
		}
		.kody-shortcuts-section-title {
			margin: 0;
			font-size: 0.75rem;
			font-weight: 600;
			letter-spacing: 0.04em;
			text-transform: uppercase;
			color: var(--color-text-muted);
		}
		.kody-shortcuts-grid {
			margin: 0;
			display: grid;
			grid-template-columns: 1fr;
			column-gap: var(--space-lg, 1.25rem);
		}
		.kody-shortcuts-grid--columns {
			grid-template-columns: repeat(auto-fill, minmax(min(240px, 100%), 1fr));
		}
		.kody-shortcuts-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-md, 0.75rem);
			min-height: 2.25rem;
			padding: var(--space-xs, 0.25rem) 0;
			border-bottom: 1px solid var(--color-border-subtle, var(--color-border));
		}
		.kody-shortcuts-action {
			font-size: 0.875rem;
		}
		.kody-shortcuts-keys {
			margin: 0;
			display: inline-flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: flex-end;
			gap: var(--space-sm, 0.5rem);
		}
		.kody-shortcuts-key-group {
			display: inline-flex;
			align-items: center;
			gap: var(--space-sm, 0.5rem);
		}
		.kody-shortcuts-sep {
			color: var(--color-text-muted);
			font-size: 0.75rem;
		}
		.kody-shortcuts-details {
			border-top: 1px solid var(--color-border);
		}
		.kody-shortcuts-details:last-of-type {
			border-bottom: 1px solid var(--color-border);
		}
		.kody-shortcuts-summary {
			list-style: none;
			display: flex;
			align-items: center;
			gap: var(--space-sm, 0.5rem);
			min-height: 2.75rem;
			cursor: pointer;
			font-weight: 600;
			font-size: 0.875rem;
			border-radius: var(--radius-sm, 0.375rem);
		}
		.kody-shortcuts-summary::-webkit-details-marker {
			display: none;
		}
		.kody-shortcuts-summary:focus-visible {
			outline: 2px solid var(--color-primary);
			outline-offset: 2px;
		}
		.kody-shortcuts-chevron {
			color: var(--color-text-muted);
			transition: transform 120ms ease;
		}
		.kody-shortcuts-details[open]
			> .kody-shortcuts-summary
			.kody-shortcuts-chevron {
			transform: rotate(90deg);
		}
		.kody-shortcuts-count {
			margin-left: auto;
			color: var(--color-text-muted);
			font-weight: 400;
			font-size: 0.8125rem;
		}
		.kody-shortcuts-details-body {
			padding-bottom: var(--space-md, 0.75rem);
		}
		.kody-shortcuts-footer {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-md, 0.75rem);
			font-size: 0.8125rem;
			color: var(--color-text-muted);
		}
		.kody-shortcuts-spacer {
			flex: 1;
		}
	`,
})
export class KodyShortcutsDialogContentComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly hotkeyList = injectAppHotkeyList()
	private readonly scopesState = injectHotkeyScopesState()

	readonly closed = output<void>()

	protected readonly customize = signal(false)
	protected readonly recording = signal(false)

	protected readonly grouped = computed(() => {
		const hotkeys = this.hotkeyList().map((item) => item.appHotkey)
		const active = this.scopesState().active
		const isDesktop =
			isPlatformBrowser(this.platformId) &&
			typeof window !== 'undefined' &&
			'kodyDesktop' in window
		return groupShortcuts({
			hotkeys,
			current: active,
			available: (id) => id !== 'desktop' || isDesktop,
		})
	})

	constructor() {
		injectHotkeysContext()
		injectHotkey(
			appHotkeys['shortcuts.open'],
			() => this.closed.emit(),
			() => ({
				requireReset: true,
				enabled: !this.customize(),
				scope: 'shortcuts-dialog',
			}),
		)
	}

	protected displayKeys(row: ShortcutRow): Array<Hotkey> {
		if (row.range && row.keys.length > 2) {
			return [row.keys[0]!, row.keys.at(-1)!]
		}
		return row.keys
	}

	protected handleClose(): void {
		if (!this.recording()) {
			this.closed.emit()
		}
	}
}

/**
 * Global keyboard shortcuts (`?`) dialog mountable in the root app shell.
 * Opens automatically when `KodyCommandService.shortcutsOpen()` is true
 * (or when controlled via the optional `[open]` input).
 */
@Component({
	selector: 'kody-shortcuts-dialog',
	standalone: true,
	imports: [KodyShortcutsDialogContentComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (isOpen()) {
			<kody-shortcuts-dialog-content (closed)="handleClose()" />
		}
	`,
})
export class KodyShortcutsDialogComponent {
	private readonly commandService = inject(KodyCommandService)

	/** Optional controlled open state; defaults to `KodyCommandService.shortcutsOpen()`. */
	readonly open = input<boolean | undefined>(undefined)
	readonly closed = output<void>()

	protected readonly isOpen = computed(
		() => this.open() ?? this.commandService.shortcutsOpen(),
	)

	protected handleClose(): void {
		if (this.open() === undefined) {
			this.commandService.closeShortcuts()
		}
		this.closed.emit()
	}
}
