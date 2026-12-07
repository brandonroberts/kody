import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	input,
	signal,
	viewChild,
} from '@angular/core'
import { injectQuery } from '@tanstack/angular-query'
import { desktopSetupPanelAction } from '#universal/desktop-setup-stages.ts'
import { KodyBadgeComponent } from './badge.component.ts'
import { KodyButtonComponent } from './button.component.ts'
import { KodySwitchComponent } from './choice-controls.component.ts'
import {
	injectDesktopExecutionApi,
	injectDesktopMachine,
	oneRunnerCopy,
} from './desktop-execution.component.ts'
import type {
	DesktopExecutionState,
	DesktopMachineMenuCommand,
} from './desktop-shell.ts'
import { KodyIconComponent } from './icon.component.ts'
import {
	KodyMenuComponent,
	KodyMenuItemComponent,
	KodyMenuSeparatorComponent,
} from './menu.component.ts'

type StatusTone = 'ok' | 'warning' | 'idle'

function machineStatus(
	state: DesktopExecutionState | undefined,
	pausedInKody: { by?: string | null } | null,
): { label: string; tone: StatusTone | null } {
	if (!state) return { label: 'Checking this machine…', tone: null }
	if (!state.supported) {
		return {
			label: 'Local execution is not available on this platform.',
			tone: null,
		}
	}
	if (state.blocked) {
		return {
			label:
				'This app manages a registration for another workspace. Switch to that account to manage it.',
			tone: null,
		}
	}
	if (state.contextId) {
		if (pausedInKody) {
			return {
				label: `Paused in Kody${pausedInKody.by ? ` by @${pausedInKody.by}` : ''}`,
				tone: 'warning',
			}
		}
		if (state.running) {
			return {
				label:
					state.runner?.mode === 'service' || state.runner?.mode === 'external'
						? 'Running · shared with the kody CLI'
						: 'Running',
				tone: 'ok',
			}
		}
		return { label: state.runner?.label || 'Runner paused', tone: 'idle' }
	}
	if (state.existingContext) {
		return { label: 'Registered with the kody CLI', tone: 'idle' }
	}
	if (state.cliReady) {
		return { label: 'Signed in · Setup incomplete', tone: 'idle' }
	}
	return { label: 'Not set up', tone: 'idle' }
}

function platformNoun(platform: string): string {
	if (platform === 'darwin') return 'Mac'
	if (platform === 'win32') return 'PC'
	return 'machine'
}

function autoUpdateCopy(
	enabled: boolean,
	context: {
		client?: {
			version?: string | null
			outdated?: boolean
			latestVersion?: string | null
		} | null
	} | null,
): string {
	const client = context?.client
	if (client?.outdated && client.latestVersion) {
		return `Outdated: ${client.latestVersion} is out.`
	}
	if (client?.version) {
		return client.latestVersion
			? 'Runner is up to date.'
			: "Couldn't check for updates."
	}
	return `Automatic runner updates are ${enabled ? 'on' : 'off'}.`
}

/**
 * Local desktop machine control panel (`This machine` card) showing runner
 * status, routing/commands/auto-update switches, overflow actions, and logs.
 * `orgSlug`: the team org this page is for, if not the personal workspace.
 */
@Component({
	selector: 'kody-desktop-machine-panel',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyMenuComponent,
		KodyMenuItemComponent,
		KodyMenuSeparatorComponent,
		KodySwitchComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
		.desktop-machine-card {
			margin-bottom: var(--space-lg, 1.5rem);
			background: var(--color-surface);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-lg, 0.75rem);
			box-shadow: var(--shadow-sm);
		}
		.desktop-machine-head {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-md, 1rem);
			padding: var(--space-lg, 1.5rem) var(--space-lg, 1.5rem)
				var(--space-md, 1rem);
		}
		.desktop-machine-identity {
			display: flex;
			align-items: center;
			gap: var(--space-md, 1rem);
			min-width: 0;
		}
		.desktop-machine-icon-well {
			display: inline-flex;
			align-items: center;
			justify-content: center;
			flex: none;
			width: 2.5rem;
			height: 2.5rem;
			border-radius: var(--radius-md, 0.5rem);
			background: var(--color-primary-soft);
			color: var(--color-primary-text);
		}
		.desktop-machine-identity-text {
			min-width: 0;
		}
		.desktop-machine-name {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-sm, 0.5rem);
			margin: 0;
			font-size: var(--font-size-lg, 1.125rem);
			overflow-wrap: anywhere;
		}
		.desktop-machine-status {
			display: flex;
			align-items: center;
			gap: var(--space-sm, 0.5rem);
			margin: var(--space-xs, 0.25rem) 0 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
		.desktop-machine-dot {
			flex: none;
			width: 0.5rem;
			height: 0.5rem;
			border-radius: var(--radius-full, 9999px);
			background: var(--dot-color, var(--color-text-muted));
			box-shadow: 0 0 0 3px
				color-mix(
					in srgb,
					var(--dot-color, var(--color-text-muted)) 20%,
					transparent
				);
		}
		.desktop-machine-dot[data-tone='ok'] {
			--dot-color: var(--color-primary);
		}
		.desktop-machine-dot[data-tone='warning'] {
			--dot-color: var(--color-warning);
		}
		.desktop-machine-dot[data-tone='idle'] {
			--dot-color: var(--color-text-muted);
		}
		.desktop-machine-actions {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-sm, 0.5rem);
		}
		.desktop-machine-rows {
			border-top: 1px solid var(--color-border-subtle);
		}
		.desktop-machine-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-md, 1rem);
			padding: var(--space-md, 1rem) var(--space-lg, 1.5rem);
		}
		.desktop-machine-row + .desktop-machine-row {
			border-top: 1px solid var(--color-border-subtle);
		}
		.desktop-machine-row-text {
			min-width: 0;
		}
		.desktop-machine-row-label {
			margin: 0;
			font-weight: 600;
		}
		.desktop-machine-row-desc {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
		.desktop-machine-row-controls {
			display: flex;
			align-items: center;
			gap: var(--space-md, 1rem);
			flex: none;
		}
		.desktop-machine-messages {
			display: grid;
			gap: var(--space-sm, 0.5rem);
			padding: var(--space-md, 1rem) var(--space-lg, 1.5rem);
			border-top: 1px solid var(--color-border-subtle);
		}
		.desktop-machine-messages > p {
			margin: 0;
		}
		.desktop-machine-unavailable {
			color: var(--color-text-muted);
		}
		.desktop-machine-log {
			margin: 0;
			max-height: 16rem;
			overflow: auto;
			padding: var(--space-sm, 0.5rem);
			background: var(--color-background);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.25rem);
			font-size: 0.8125rem;
			white-space: pre-wrap;
		}
		.desktop-machine-footer {
			margin: 0;
			padding: var(--space-md, 1rem) var(--space-lg, 1.5rem);
			border-top: 1px solid var(--color-border-subtle);
			background: var(--color-background);
			border-radius: 0 0 var(--radius-lg, 0.75rem) var(--radius-lg, 0.75rem);
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
	`,
	template: `
		@if (machine(); as m) {
			<section
				aria-label="This machine"
				data-testid="desktop-machine"
				class="desktop-machine-card"
			>
				<div class="desktop-machine-head">
					<div class="desktop-machine-identity">
						<span aria-hidden="true" class="desktop-machine-icon-well">
							<kody-icon name="monitor" size="1.375rem" />
						</span>
						<div class="desktop-machine-identity-text">
							<h2 id="desktop-machine-heading" class="desktop-machine-name">
								{{ state()?.name || 'This machine' }}
								@if (state()?.name) {
									<kody-badge>This machine</kody-badge>
								}
							</h2>
							<p
								data-testid="desktop-machine-status"
								[attr.title]="state()?.runner?.label || null"
								class="desktop-machine-status"
							>
								@if (status().tone; as tone) {
									<span
										aria-hidden="true"
										class="desktop-machine-dot"
										[attr.data-tone]="tone"
									></span>
								}
								{{ status().label }}
							</p>
						</div>
					</div>

					<div class="desktop-machine-actions">
						@if (ready() && state()?.contextId) {
							<kody-button
								type="button"
								variant="secondary"
								[disabled]="!!state()?.busy"
								(clicked)="onToggleRunning()"
								>{{ state()?.running ? 'Pause' : 'Resume' }}</kody-button
							>
						}
						@if (
							ready() &&
							state()?.contextId &&
							state()?.runner?.canRestart &&
							m.restart
						) {
							<kody-button
								type="button"
								variant="secondary"
								[disabled]="!!state()?.busy"
								(clicked)="onRestart()"
								>Restart</kody-button
							>
						}
						@if (ready() && !canManage()) {
							<kody-button
								type="button"
								variant="primary"
								[disabled]="
									!!state()?.busy || panelAction().kind === 'unavailable'
								"
								(clicked)="m.open(orgSlug())"
								>{{ panelAction().label }}</kody-button
							>
						}
						@if (canReadLogs() || canUpdate() || canManage() || canForget()) {
							<kody-menu
								#actionsMenu
								align="end"
								ariaLabel="Machine actions"
								triggerVariant="secondary"
								[triggerIconOnly]="true"
								triggerAriaLabel="More actions for this machine"
								triggerTestId="desktop-machine-more"
							>
								<kody-icon
									kodyMenuTrigger
									name="dots-horizontal"
									size="1.25rem"
								/>
								@if (canReadLogs()) {
									<kody-menu-item
										value="logs"
										[disabled]="routingBusy()"
										testId="desktop-machine-logs"
										(selected)="onMenuDaemon('logs')"
										>{{
											logLines() ? 'Refresh runner log' : 'Show runner log'
										}}</kody-menu-item
									>
								}
								@if (canUpdate()) {
									<kody-menu-item
										value="update"
										[disabled]="!!state()?.busy || routingBusy()"
										testId="desktop-machine-update"
										(selected)="onMenuDaemon('update')"
										>Update runner now</kody-menu-item
									>
								}
								@if (canManage()) {
									<kody-menu-item
										value="manage"
										[disabled]="!!state()?.busy"
										(selected)="onMenuManage()"
										>{{ panelAction().label }}</kody-menu-item
									>
								}
								@if (canForget()) {
									@if (canReadLogs() || canUpdate() || canManage()) {
										<kody-menu-separator />
									}
									<kody-menu-item
										value="forget"
										tone="danger"
										[disabled]="!!state()?.busy"
										testId="desktop-machine-forget"
										(selected)="onMenuForget()"
										>Forget this machine…</kody-menu-item
									>
								}
							</kody-menu>
						}
					</div>
				</div>

				@if (showRouting() || showCommands() || showAutoUpdate()) {
					<div class="desktop-machine-rows">
						@if (showRouting()) {
							<div class="desktop-machine-row">
								<div class="desktop-machine-row-text">
									<p
										id="desktop-machine-routing-label"
										class="desktop-machine-row-label"
									>
										Accept new executes
									</p>
									<p class="desktop-machine-row-desc">
										@if (pausedInKody(); as paused) {
											<span data-testid="desktop-machine-paused">
												Paused in Kody{{
													paused.reason ? ': ' + paused.reason : ''
												}}. Chains skip this machine and host commands are
												refused until it is resumed. The runner stays connected.
											</span>
										} @else {
											Turn off to stop routing work here without stopping the
											runner.
										}
									</p>
								</div>
								<div class="desktop-machine-row-controls">
									<kody-switch
										ariaLabelledBy="desktop-machine-routing-label"
										[ariaBusy]="routingBusy()"
										[checked]="!pausedInKody()"
										[disabled]="!canRoute() || !!state()?.busy || routingBusy()"
										testId="desktop-machine-routing"
										(checkedChange)="
											daemon(pausedInKody() ? 'resume' : 'pause')
										"
									/>
								</div>
							</div>
						}

						@if (showCommands() && state(); as currentState) {
							<div class="desktop-machine-row">
								<div class="desktop-machine-row-text">
									<p
										id="desktop-machine-commands-label"
										class="desktop-machine-row-label"
									>
										Host commands
									</p>
									<p class="desktop-machine-row-desc">
										Let packages run commands directly on this
										{{ platformNoun(currentState.platform) }}.
									</p>
								</div>
								<div class="desktop-machine-row-controls">
									<kody-switch
										ariaLabelledBy="desktop-machine-commands-label"
										[checked]="currentState.commandsEnabled === true"
										[disabled]="
											currentState.busy || currentState.commandsEnabled === null
										"
										testId="desktop-machine-commands"
										(checkedChange)="onToggleCommands()"
									/>
								</div>
							</div>
						}

						@if (showAutoUpdate() && state(); as currentState) {
							<div class="desktop-machine-row">
								<div class="desktop-machine-row-text">
									<p
										id="desktop-machine-auto-update-label"
										class="desktop-machine-row-label"
									>
										Automatic updates
									</p>
									<p class="desktop-machine-row-desc">
										{{
											autoUpdateCopy(
												currentState.autoUpdate === true,
												serverContext()
											)
										}}
									</p>
								</div>
								<div class="desktop-machine-row-controls">
									@if (canUpdate()) {
										<kody-button
											type="button"
											variant="ghost"
											size="sm"
											[disabled]="currentState.busy || routingBusy()"
											testId="desktop-machine-update-now"
											(clicked)="daemon('update')"
											>Update now</kody-button
										>
									}
									<kody-switch
										ariaLabelledBy="desktop-machine-auto-update-label"
										[checked]="currentState.autoUpdate === true"
										[disabled]="currentState.busy"
										testId="desktop-machine-auto-update"
										(checkedChange)="onToggleAutoUpdate($event)"
									/>
								</div>
							</div>
						}
					</div>
				}

				@if (
					(ready() && panelAction().kind === 'unavailable') ||
					notice() ||
					logLines() ||
					m.error ||
					routingError()
				) {
					<div class="desktop-machine-messages">
						@if (ready() && panelAction().kind === 'unavailable') {
							<p
								data-testid="desktop-setup-unavailable"
								class="desktop-machine-unavailable"
							>
								{{ unavailableReason() }}
							</p>
						}
						@if (notice(); as noticeMessage) {
							<p role="status">{{ noticeMessage }}</p>
						}
						@if (logLines(); as lines) {
							<pre
								data-testid="desktop-machine-log"
								class="desktop-machine-log"
								>{{
									lines.length
										? lines.join(
												'
'
											)
										: 'No log lines yet.'
								}}</pre>
						}
						@if (m.error) {
							<p role="alert">{{ m.error }}</p>
						}
						@if (routingError(); as err) {
							<p role="alert">{{ err }}</p>
						}
					</div>
				}

				@if (showFooter()) {
					<p
						data-testid="desktop-machine-runner-note"
						class="desktop-machine-footer"
					>
						@if (runnerMode() === 'external') {
							{{ oneRunnerCopy }} It was started with
							<code>kody daemon</code> outside this app.
						} @else {
							Runs as a background service installed by
							<code>kody daemon install</code>. This app controls it, so there's
							only one runner per machine.
						}
					</p>
				}
			</section>
		}
	`,
})
export class KodyDesktopMachinePanelComponent {
	private readonly api = injectDesktopExecutionApi()
	private readonly actionsMenu = viewChild<KodyMenuComponent>('actionsMenu')

	/** The team org this page is for, if not the personal workspace. */
	readonly orgSlug = input<string | null>(null)

	protected readonly machine = injectDesktopMachine()
	protected readonly oneRunnerCopy = oneRunnerCopy
	protected readonly platformNoun = platformNoun
	protected readonly autoUpdateCopy = autoUpdateCopy

	protected readonly contextId = computed(
		() => this.machine()?.state?.contextId ?? null,
	)
	protected readonly machineOrgSlug = computed(
		() => this.machine()?.orgSlug ?? null,
	)

	// Poll host commands status every 15s while registered
	protected readonly statusPoll = injectQuery(() => {
		const contextId = this.contextId()
		return {
			queryKey: ['desktop-machine-status-poll', contextId] as const,
			queryFn: async () => {
				await this.machine()?.commands('status')
				return true
			},
			enabled: Boolean(contextId),
			refetchInterval: 15000,
			refetchIntervalInBackground: true,
			refetchOnWindowFocus: false,
			retry: false,
			gcTime: 0,
		}
	})

	protected readonly server = injectQuery(() => {
		const orgSlug = this.machineOrgSlug()
		const contextId = this.contextId()
		return {
			queryKey: ['desktop-machine-server', orgSlug, contextId] as const,
			queryFn: async () => {
				const page = await this.api.loadExecutionContextsPage({
					orgSlug: orgSlug!,
					contextId: contextId!,
					search: [],
				})
				return page.payload.enabled ? page.payload.selected : null
			},
			enabled: Boolean(orgSlug && contextId),
			refetchInterval: 15000,
			retry: false,
		}
	})

	protected readonly routingBusy = signal(false)
	protected readonly routingError = signal<string | null>(null)
	protected readonly notice = signal<string | null>(null)
	protected readonly logLines = signal<Array<string> | null>(null)

	protected readonly state = computed(() => this.machine()?.state)
	protected readonly serverContext = computed(() => this.server.data() ?? null)
	protected readonly pausedInKody = computed(
		() => this.serverContext()?.paused ?? null,
	)
	protected readonly panelAction = computed(() =>
		desktopSetupPanelAction({
			state: this.state(),
			needsAccountOnboarding: this.machine()?.needsAccountOnboarding ?? null,
		}),
	)
	protected readonly unavailableReason = computed(() => {
		const action = this.panelAction()
		return action.kind === 'unavailable' ? action.reason : ''
	})
	protected readonly ready = computed(() => {
		const s = this.state()
		return Boolean(s?.supported && !s.blocked)
	})
	protected readonly status = computed(() =>
		machineStatus(this.state(), this.pausedInKody()),
	)
	protected readonly online = computed(
		() => this.serverContext()?.status === 'online',
	)
	protected readonly canUpdate = computed(
		() =>
			this.ready() &&
			Boolean(this.serverContext()?.canControlDaemon) &&
			this.online(),
	)
	protected readonly canReadLogs = computed(
		() => this.ready() && Boolean(this.serverContext()?.canReadDaemonLogs),
	)
	protected readonly canManage = computed(
		() => this.ready() && this.panelAction().kind === 'manage',
	)
	protected readonly canForget = computed(() => Boolean(this.state()?.hasSetup))
	protected readonly canRoute = computed(() => {
		const ctx = this.serverContext()
		return this.pausedInKody()
			? ctx?.canResume === true
			: ctx?.canPause === true
	})
	protected readonly showRouting = computed(
		() =>
			this.ready() &&
			Boolean(this.serverContext()) &&
			(this.canRoute() || Boolean(this.pausedInKody())),
	)
	protected readonly showCommands = computed(() => {
		const s = this.state()
		return Boolean(s?.contextId && s.supported)
	})
	protected readonly showAutoUpdate = computed(() => {
		const m = this.machine()
		const s = this.state()
		return (
			this.ready() &&
			typeof s?.autoUpdate === 'boolean' &&
			Boolean(m?.autoUpdate)
		)
	})
	protected readonly runnerMode = computed(() => this.state()?.runner?.mode)
	protected readonly showFooter = computed(() => {
		const mode = this.runnerMode()
		const s = this.state()
		return (
			this.ready() &&
			(mode === 'service' ||
				mode === 'external' ||
				(!s?.contextId && Boolean(s?.existingContext)))
		)
	})

	constructor() {
		effect(() => {
			const m = this.machine()
			const menuCommand = m?.menuCommand ?? null
			const serverReady = this.server.isFetched()
			if (!menuCommand || !serverReady) return
			m?.clearMenuCommand()
			void this.daemon(menuCommand)
		})
	}

	protected async daemon(action: DesktopMachineMenuCommand): Promise<void> {
		const orgSlug = this.machineOrgSlug()
		const contextId = this.contextId()
		if (!orgSlug || !contextId) return
		this.routingBusy.set(true)
		this.routingError.set(null)
		this.notice.set(null)
		try {
			const result = await this.api.runExecutionContextDaemonAction({
				orgSlug,
				contextId,
				action,
			})
			if (!result.ok) {
				this.routingError.set(
					result.message ?? `Could not ${action} this machine.`,
				)
			} else if (action === 'logs') {
				this.logLines.set(result.lines ?? [])
			} else if (action === 'update') {
				this.notice.set(result.message)
			}
		} catch (error) {
			this.routingError.set(
				error instanceof Error ? error.message : String(error),
			)
		} finally {
			this.routingBusy.set(false)
			await this.server.refetch()
		}
	}

	protected onToggleRunning(): void {
		void this.machine()?.toggle()
	}

	protected onRestart(): void {
		void this.machine()?.restart?.()
	}

	protected onToggleCommands(): void {
		const m = this.machine()
		const s = this.state()
		if (!m || !s) return
		void m.commands(s.commandsEnabled ? 'off' : 'on')
	}

	protected onToggleAutoUpdate(enabled: boolean): void {
		void this.machine()?.autoUpdate?.(enabled)
	}

	protected onMenuDaemon(action: DesktopMachineMenuCommand): void {
		this.actionsMenu()?.close()
		void this.daemon(action)
	}

	protected onMenuManage(): void {
		this.actionsMenu()?.close()
		this.machine()?.open(this.orgSlug())
	}

	protected onMenuForget(): void {
		this.actionsMenu()?.close()
		this.machine()?.forget()
	}
}
