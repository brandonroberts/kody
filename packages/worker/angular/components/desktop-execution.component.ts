import { isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	InjectionToken,
	input,
	PLATFORM_ID,
	signal,
	type Signal,
} from '@angular/core'
import {
	injectMutation,
	injectQuery,
	QueryClient,
} from '@tanstack/angular-query'
import {
	desktopSetupOperationState,
	type DesktopSetupOperation,
} from '#client/routes/desktop-setup-operation-state.ts'
import { uiContext, uiState } from '#client/ui-actor.ts'
import {
	desktopSetupContextFirst,
	desktopSetupResumeStep,
	desktopSetupStages,
	type DesktopSetupStageId,
	type DesktopSetupWizardStep,
} from '#universal/desktop-setup-stages.ts'
import { desktopSetupStepState } from '#universal/desktop-setup-step-state.ts'
import {
	chainIsFull,
	type ExecutionContextsPageData,
} from '#universal/execution-contexts.ts'
import { injectRpcCaller, injectUiActor } from '#angular/core/index.ts'
import { KodyButtonComponent } from './button.component.ts'
import { KodyDialogComponent } from './dialog.component.ts'
import { KodyInputDirective, KodySelectDirective } from './input.component.ts'
import type {
	DesktopExecutionBridge,
	DesktopExecutionState,
	DesktopMachineMenuCommand,
} from './desktop-shell.ts'

export const oneRunnerCopy =
	'One runner per machine: this app and the kody CLI share this machine’s registration and its runner.'

export type DesktopExecutionDaemonResult =
	| { ok: true; message: string | null; lines: Array<string> | null }
	| { ok: false; message?: string }

export type DesktopExecutionApi = {
	setExperiment: (input: {
		experiment: string
		enabled: boolean
	}) => Promise<unknown>
	loadExecutionContextsPage: (input: {
		orgSlug: string
		contextId?: string
		search: Array<[string, string]>
	}) => Promise<{ payload: ExecutionContextsPageData }>
	putDesktopExecutionFirst: (input: {
		orgSlug: string
		username: string
		contextId: string
		replaceContextId?: string
		targetOrgSlug?: string
	}) => Promise<unknown>
	runExecutionContextDaemonAction: (input: {
		orgSlug: string
		contextId: string
		action: DesktopMachineMenuCommand
	}) => Promise<DesktopExecutionDaemonResult>
	loadOnboarding: () => Promise<{ payload: { needsOnboarding: boolean } }>
}

/**
 * Optional DI override for the server RPC boundary used by desktop execution
 * components (defaults to live `/_rpc/*` calls via `injectRpcCaller()`).
 */
export const DESKTOP_EXECUTION_API = new InjectionToken<DesktopExecutionApi>(
	'KODY_DESKTOP_EXECUTION_API',
)

export type DesktopMachineContextValue = {
	state: DesktopExecutionState | undefined
	commands: (action: 'status' | 'on' | 'off') => Promise<void>
	forget: () => void
	open: (targetOrgSlug?: string | null) => void
	toggle: () => Promise<void>
	restart: (() => Promise<void>) | null
	autoUpdate: ((enabled: boolean) => Promise<void>) | null
	error: string | null
	orgSlug: string | null
	menuCommand: DesktopMachineMenuCommand | null
	clearMenuCommand: () => void
	needsAccountOnboarding: boolean | null
}

export const DESKTOP_MACHINE_CONTEXT = new InjectionToken<
	Signal<DesktopMachineContextValue | null>
>('KODY_DESKTOP_MACHINE_CONTEXT')

export function injectDesktopMachine(): Signal<DesktopMachineContextValue | null> {
	return (
		inject(DESKTOP_MACHINE_CONTEXT, { optional: true }) ??
		signal<DesktopMachineContextValue | null>(null).asReadonly()
	)
}

export function injectDesktopExecutionApi(): DesktopExecutionApi {
	const override = inject(DESKTOP_EXECUTION_API, { optional: true })
	if (override) return override
	const rpc = injectRpcCaller()
	return {
		setExperiment: (input) => rpc.call('account/setExperiment', 'POST', input),
		loadExecutionContextsPage: (input) =>
			rpc.call<typeof input, { payload: ExecutionContextsPageData }>(
				'execution-contexts/loadExecutionContextsPage',
				'GET',
				input,
			),
		putDesktopExecutionFirst: (input) =>
			rpc.call('execution-contexts/putDesktopExecutionFirst', 'POST', input),
		runExecutionContextDaemonAction: (input) =>
			rpc.call<typeof input, DesktopExecutionDaemonResult>(
				'execution-contexts/runExecutionContextDaemonAction',
				'POST',
				input,
			),
		loadOnboarding: async () => {
			const banner = await rpc.call<
				undefined,
				{ needsOnboarding: boolean } | null
			>('account/loadAccountOnboardingBanner', 'GET', undefined)
			return { payload: { needsOnboarding: Boolean(banner?.needsOnboarding) } }
		},
	}
}

type SetupData = Extract<ExecutionContextsPageData, { enabled: true }>

type ChainReplacementOption = {
	id: string
	label: string
}

@Component({
	selector: 'kody-desktop-setup-stage-list',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.desktop-setup-stages {
			margin: 0 0 var(--space-md, 1rem);
			padding: 0;
			list-style: none;
			display: grid;
			gap: var(--space-xs, 0.25rem);
		}
		.desktop-setup-stage {
			display: flex;
			gap: var(--space-sm, 0.5rem);
			align-items: baseline;
			color: var(--color-text);
		}
		.desktop-setup-stage[data-status='upcoming'] {
			color: var(--color-text-muted);
		}
		.desktop-setup-stage[data-status='current'] {
			font-weight: 600;
		}
		.desktop-setup-stage-marker {
			min-width: 1.5rem;
		}
		.desktop-setup-stage-current {
			color: var(--color-text-muted);
		}
	`,
	template: `
		<ol data-testid="desktop-setup-stages" class="desktop-setup-stages">
			@for (stage of stages(); track stage.id; let index = $index) {
				<li
					class="desktop-setup-stage"
					[attr.data-stage]="stage.id"
					[attr.data-status]="stage.status"
				>
					<span aria-hidden="true" class="desktop-setup-stage-marker">
						@if (stage.status === 'complete') {
							✓
						} @else if (stage.status === 'current') {
							→
						} @else {
							{{ index + 1 }}.
						}
					</span>
					<span>
						{{ stage.label }}
						@if (stage.status === 'current') {
							<span class="desktop-setup-stage-current"> (current)</span>
						}
					</span>
				</li>
			}
		</ol>
	`,
})
export class KodyDesktopSetupStageListComponent {
	readonly stages = input.required<ReturnType<typeof desktopSetupStages>>()
}

@Component({
	selector: 'kody-desktop-execution-provider',
	imports: [
		KodyButtonComponent,
		KodyDialogComponent,
		KodyDesktopSetupStageListComponent,
		KodyInputDirective,
		KodySelectDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [
		{
			provide: DESKTOP_MACHINE_CONTEXT,
			useFactory: () => inject(KodyDesktopExecutionProviderComponent).context,
		},
	],
	styles: `
		:host {
			display: contents;
		}
		.desktop-setup-label {
			display: grid;
			gap: var(--space-sm, 0.5rem);
		}
		.desktop-setup-actions {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-sm, 0.5rem);
		}
	`,
	template: `
		<ng-content />
		@if (bridge() && username()) {
			<kody-dialog
				[open]="opened()"
				[ariaBusy]="busy()"
				size="md"
				[title]="title()"
				(closed)="onDialogClosed()"
			>
				@if (step() !== 'forget' && step() !== 'done') {
					<kody-desktop-setup-stage-list [stages]="stages()" />
				}

				@if (step() === 'forget') {
					<p>
						This stops execution and forgets this app’s setup. The device and
						chain entry stay on the website. Revoke the device there to remove
						access.
					</p>
					<div class="desktop-setup-actions">
						<kody-button
							type="button"
							variant="primary"
							[disabled]="busy()"
							(clicked)="confirmForget()"
							>Forget desktop setup</kody-button
						>
						<kody-button
							type="button"
							variant="secondary"
							[disabled]="busy()"
							(clicked)="opened.set(false)"
							>Cancel</kody-button
						>
					</div>
				} @else if (step() === 'overview') {
					<p>
						Kody can run work here while the desktop app is open.
						{{
							machine.data()?.platform === 'darwin'
								? 'Closing the window keeps it available; quitting stops it.'
								: 'Quitting stops execution.'
						}}
					</p>
					<p>
						A machine is registered to you personally{{
							target() ? ', then made available to @' + target() : ''
						}}. Local folders require separate permission. Your cloud
						credentials stay in Kody cloud.
					</p>
					<div class="desktop-setup-actions">
						<kody-button
							type="button"
							variant="primary"
							[disabled]="busy()"
							(clicked)="prepare()"
							>{{ overviewPrimaryLabel() }}</kody-button
						>
						<kody-button
							type="button"
							variant="secondary"
							[disabled]="busy()"
							(clicked)="close()"
							>Not now</kody-button
						>
					</div>
				} @else if (step() === 'register') {
					@if (existingContext(); as existing) {
						<p>
							The kody CLI already registered this machine{{
								existing.name ? ' as ' + existing.name : ''
							}}. This app uses that registration and its runner instead of
							creating a second one. {{ oneRunnerCopy }}
						</p>
					} @else if (machine.data()?.contextId) {
						<p>
							{{ name() }} is already registered to you personally. Continue to
							confirm the runner and
							{{
								target()
									? 'make it available to @' + target()
									: 'put it first in your personal execution chain'
							}}.
						</p>
					} @else {
						<label class="desktop-setup-label">
							Machine name
							<input
								kodyInput
								type="text"
								[value]="name()"
								(input)="onNameInput($event)"
								pattern="[a-z0-9][a-z0-9-]{0,62}"
								maxlength="63"
								[disabled]="busy() || !!machine.data()?.contextId"
							/>
						</label>
					}

					@if (target(); as targetOrg) {
						<p>
							Registration stays personal. The next step makes this machine
							available in @{{ targetOrg }}.
						</p>
					} @else {
						<p>
							This machine will be first in your personal execution chain. Your
							other entries and cloud fallback settings stay in their current
							order.
						</p>
					}

					@if (!target() && needsReplacement()) {
						<label class="desktop-setup-label">
							Your chain is full. Replace an entry
							<select
								kodySelect
								[value]="replace()"
								(change)="onReplaceChange($event)"
								[disabled]="busy()"
							>
								<option value="">Choose a machine</option>
								@for (opt of replacementOptions(); track opt.id) {
									<option [value]="opt.id">{{ opt.label }}</option>
								}
							</select>
						</label>
					}

					<div class="desktop-setup-actions">
						<kody-button
							type="button"
							variant="primary"
							[disabled]="registerDisabled()"
							(clicked)="registerMachine()"
							>{{ registerPrimaryLabel() }}</kody-button
						>
						<kody-button
							type="button"
							variant="secondary"
							[disabled]="busy()"
							(clicked)="close()"
							>Not now</kody-button
						>
					</div>
				} @else if (step() === 'attach' && target()) {
					<p>
						{{ name() }} will be first in your execution chain in @{{
							target()
						}}. It keeps its personal setup, and your other entries in @{{
							target()
						}}
						stay in their current order.
					</p>

					@if (needsReplacement()) {
						<label class="desktop-setup-label">
							Your chain is full. Replace an entry
							<select
								kodySelect
								[value]="replace()"
								(change)="onReplaceChange($event)"
								[disabled]="busy()"
							>
								<option value="">Choose a machine</option>
								@for (opt of replacementOptions(); track opt.id) {
									<option [value]="opt.id">{{ opt.label }}</option>
								}
							</select>
						</label>
					}

					<div class="desktop-setup-actions">
						<kody-button
							type="button"
							variant="primary"
							[disabled]="busy() || (needsReplacement() && !replace())"
							(clicked)="attachMachine()"
							>{{ attachPrimaryLabel() }}</kody-button
						>
						<kody-button
							type="button"
							variant="secondary"
							[disabled]="busy()"
							(clicked)="close()"
							>Not now</kody-button
						>
					</div>
				} @else {
					<p>
						This machine is first in your execution chain{{
							target() ? ' in @' + target() : ''
						}}
						and its runner is connected. You can pause or resume it from
						Execution contexts.
					</p>
					<div class="desktop-setup-actions">
						<kody-button
							type="button"
							variant="primary"
							(clicked)="opened.set(false)"
							>Done</kody-button
						>
					</div>
				}

				@if (error(); as errorMessage) {
					<p role="alert">{{ errorMessage }}</p>
				}
			</kody-dialog>
		}
	`,
})
export class KodyDesktopExecutionProviderComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly destroyRef = inject(DestroyRef)
	private readonly queryClient = inject(QueryClient)
	private readonly api = injectDesktopExecutionApi()

	readonly actorKey = input<string | null>(null)
	readonly username = input<string | null>(null)
	readonly orgSlug = input<string | null>(null)
	readonly pathname = input<string>('')

	protected readonly oneRunnerCopy = oneRunnerCopy

	protected readonly bridge = computed<DesktopExecutionBridge | null>(() => {
		if (!isPlatformBrowser(this.platformId)) return null
		return window.kodyDesktop?.execution ?? null
	})

	protected readonly opened = signal(false)
	protected readonly editedName = signal('')
	protected readonly replace = signal('')
	protected readonly setup = signal<SetupData | null>(null)
	// Team org this machine should become available to after personal registration.
	protected readonly target = signal<string | null>(null)
	protected readonly attached = signal(false)
	protected readonly menuCommand = signal<DesktopMachineMenuCommand | null>(
		null,
	)

	private readonly wizardActor = injectUiActor<
		{
			status: DesktopSetupWizardStep
		},
		typeof desktopSetupStepState
	>(desktopSetupStepState)

	private readonly operationActor = injectUiActor<
		DesktopSetupOperation,
		typeof desktopSetupOperationState
	>(desktopSetupOperationState)

	protected readonly step = computed(() => this.wizardActor.view().status)
	protected readonly busy = computed(
		() => this.operationActor.view().status === 'running',
	)
	protected readonly error = computed(() => {
		const op = this.operationActor.view()
		return op.status === 'error' ? op.message : null
	})

	protected readonly machine = injectQuery(() => {
		const bridge = this.bridge()
		const actorKey = this.actorKey()
		return {
			queryKey: ['desktop-machine', actorKey] as const,
			queryFn: () => bridge!.getState(),
			enabled: Boolean(bridge),
			refetchInterval: 5000,
			retry: false,
		}
	})

	protected readonly onboarding = injectQuery(() => {
		const bridge = this.bridge()
		const username = this.username()
		const actorKey = this.actorKey()
		return {
			queryKey: ['onboarding', actorKey] as const,
			queryFn: () => this.api.loadOnboarding(),
			enabled: Boolean(bridge && username),
			refetchInterval: (query: {
				state: { data?: { payload: { needsOnboarding: boolean } } }
			}) => (query.state.data?.payload.needsOnboarding ? 4000 : false),
			retry: false,
		}
	})

	private readonly commandsStatusMutation = injectMutation(() => ({
		mutationFn: () => this.bridge()!.commandsStatus(),
		onSuccess: (result: DesktopExecutionState) => {
			this.queryClient.setQueryData(
				['desktop-machine', this.actorKey()],
				result,
			)
		},
	}))

	protected readonly existingContext = computed(() =>
		this.machine.data()?.contextId
			? null
			: (this.machine.data()?.existingContext ?? null),
	)

	protected readonly existingName = computed(() => {
		const existing = this.existingContext()
		return existing?.name && /^[a-z0-9][a-z0-9-]{0,62}$/.test(existing.name)
			? existing.name
			: null
	})

	protected readonly name = computed(
		() =>
			this.editedName() ||
			this.existingName() ||
			this.machine.data()?.name ||
			'',
	)

	protected readonly inChain = computed(() =>
		desktopSetupContextFirst(
			this.setup()?.chain.entries,
			this.machine.data()?.contextId ?? null,
		),
	)

	protected readonly stages = computed(() =>
		desktopSetupStages({
			targetOrgSlug: this.target(),
			cliReady: Boolean(this.machine.data()?.cliReady),
			contextId: this.machine.data()?.contextId ?? null,
			running: Boolean(this.machine.data()?.running),
			attached: this.attached(),
			inChain: this.inChain(),
			focus: this.opened() ? this.stageFocus() : null,
		}),
	)

	protected readonly needsReplacement = computed(() => {
		const setup = this.setup()
		const contextId = this.machine.data()?.contextId
		return Boolean(
			setup &&
			chainIsFull(setup.chain.entries) &&
			!setup.chain.entries.some(
				(entry) => entry.kind === 'context' && entry.id === contextId,
			),
		)
	})

	protected readonly replacementOptions = computed<
		ReadonlyArray<ChainReplacementOption>
	>(() => {
		const setup = this.setup()
		if (!setup) return []
		return setup.chain.entries.flatMap((entry) =>
			entry.kind === 'context'
				? [
						{
							id: entry.id,
							label:
								setup.contexts.find((context) => context.id === entry.id)
									?.name ?? entry.id,
						},
					]
				: [],
		)
	})

	protected readonly title = computed(() => {
		const step = this.step()
		const target = this.target()
		if (step === 'forget') return 'Forget desktop setup?'
		if (step === 'done') {
			return target
				? `This machine is ready in @${target}`
				: 'This machine is ready'
		}
		if (step === 'attach' && target) return `Make available to @${target}`
		if (step === 'register') return 'Register this device personally'
		return 'Run Kody on this machine'
	})

	protected readonly overviewPrimaryLabel = computed(() => {
		const bridge = this.bridge()
		const data = this.machine.data()
		const hasResume = Boolean(data?.cliReady || data?.contextId)
		if (this.busy()) {
			if (hasResume) return 'Loading…'
			return bridge?.approvesInApp
				? 'Waiting for approval…'
				: 'Opening browser…'
		}
		if (hasResume) return 'Resume setup'
		return bridge?.approvesInApp ? 'Continue to approve' : 'Continue in browser'
	})

	protected readonly registerPrimaryLabel = computed(() => {
		if (this.busy()) return 'Registering…'
		if (this.existingContext())
			return 'Use this machine’s existing registration'
		if (this.machine.data()?.contextId) {
			return this.target() ? 'Continue' : 'Enable this machine'
		}
		return 'Register this device'
	})

	protected readonly registerDisabled = computed(() => {
		const data = this.machine.data()
		return (
			this.busy() ||
			(!data?.contextId && !/^[a-z0-9][a-z0-9-]{0,62}$/.test(this.name())) ||
			(!this.target() && this.needsReplacement() && !this.replace())
		)
	})

	protected readonly attachPrimaryLabel = computed(() =>
		this.busy() ? 'Adding…' : `Make available to @${this.target() ?? ''}`,
	)

	readonly context = computed<DesktopMachineContextValue | null>(() => {
		const bridge = this.bridge()
		const username = this.username()
		if (!bridge || !username) return null
		const machineData = this.machine.data()
		const busy = this.busy()
		return {
			state: machineData,
			orgSlug: this.orgSlug(),
			menuCommand: this.menuCommand(),
			clearMenuCommand: () => this.menuCommand.set(null),
			needsAccountOnboarding:
				this.onboarding.data()?.payload.needsOnboarding ?? null,
			commands: async (action: 'status' | 'on' | 'off') => {
				if (action === 'status') {
					await this.commandsStatusMutation.mutateAsync().catch(() => undefined)
					return
				}
				await this.run(async () => {
					const result = await (action === 'on'
						? bridge.enableCommands()
						: bridge.disableCommands())
					this.queryClient.setQueryData(
						['desktop-machine', this.actorKey()],
						result,
					)
				})
			},
			forget: () => {
				this.clearError()
				this.target.set(null)
				this.attached.set(false)
				this.transitionStep({ type: 'FORGET', data: {} })
				this.opened.set(true)
			},
			error:
				this.error() ??
				this.commandsStatusMutation.error()?.message ??
				(busy ? null : (machineData?.error ?? this.machine.error()?.message)) ??
				null,
			open: (targetOrgSlug?: string | null) => {
				this.clearError()
				this.attached.set(false)
				this.target.set(targetOrgSlug ?? null)
				// Drop any prior org's chain snapshot so overview stages do not
				// treat personal membership as team attach (or the reverse).
				this.setup.set(null)
				this.replace.set('')
				// Always start on overview so Continue/Resume loads setup, then
				// advances to the first incomplete stage.
				this.transitionStep({ type: 'RESET', data: {} })
				this.opened.set(true)
			},
			toggle: () =>
				this.run(async () => {
					if (this.machine.data()?.running) await bridge.stop()
					else await bridge.start()
				}),
			restart: bridge.restart
				? () =>
						this.run(async () => {
							await bridge.restart?.()
						})
				: null,
			autoUpdate:
				bridge.enableAutoUpdate && bridge.disableAutoUpdate
					? (enabled: boolean) =>
							this.run(async () => {
								await (enabled
									? bridge.enableAutoUpdate?.()
									: bridge.disableAutoUpdate?.())
							})
					: null,
		}
	})

	private lastAutoOpenDeps: Array<unknown> = []

	constructor() {
		// Subscribe to desktop shell menu commands
		effect((onCleanup) => {
			const bridge = this.bridge()
			if (!bridge?.takeMenuCommand) return
			const take = () => {
				void bridge
					.takeMenuCommand?.()
					.then((command) => {
						if (command) this.menuCommand.set(command)
					})
					.catch(() => {})
			}
			take()
			const unsubscribe = bridge.onMenuCommand?.(take)
			onCleanup(() => {
				unsubscribe?.()
			})
		})

		// Auto-open first-run wizard once account onboarding is done
		effect(() => {
			const bridge = this.bridge()
			const username = this.username()
			const pathname = this.pathname()
			const onboardingData = this.onboarding.data()
			const machineData = this.machine.data()
			const nextDeps = [bridge, username, pathname, onboardingData, machineData]
			if (
				nextDeps.some((value, index) => value !== this.lastAutoOpenDeps[index])
			) {
				this.lastAutoOpenDeps = nextDeps
				if (
					bridge &&
					username &&
					!pathname.startsWith('/onboarding') &&
					!pathname.startsWith('/pending-verification') &&
					onboardingData?.payload.needsOnboarding === false &&
					machineData?.signedIn &&
					machineData.supported &&
					!machineData.blocked &&
					!machineData.onboardingSeen
				) {
					this.opened.set(true)
				}
			}
		})

		this.destroyRef.onDestroy(() => {
			this.lastAutoOpenDeps = []
		})
	}

	protected onNameInput(event: Event): void {
		const target = event.target as HTMLInputElement | null
		if (target) this.editedName.set(target.value)
	}

	protected onReplaceChange(event: Event): void {
		const target = event.target as HTMLSelectElement | null
		if (target) this.replace.set(target.value)
	}

	protected onDialogClosed(): void {
		if (this.step() === 'forget') {
			if (this.getOperation().status !== 'running') this.opened.set(false)
		} else {
			void this.close()
		}
	}

	protected confirmForget(): void {
		const bridge = this.bridge()
		if (!bridge) return
		void this.run(async () => {
			await bridge.forgetSetup()
			this.editedName.set('')
			this.setup.set(null)
			this.attached.set(false)
			this.transitionStep({ type: 'RESET', data: {} })
			this.opened.set(false)
		})
	}

	protected async close(): Promise<void> {
		const bridge = this.bridge()
		if (!bridge || this.getOperation().status === 'running') return
		await this.run(async () => {
			await bridge.dismissOnboarding()
			this.opened.set(false)
		})
	}

	protected async prepare(): Promise<void> {
		const bridge = this.bridge()
		const orgSlug = this.orgSlug()
		if (!bridge || !orgSlug) return
		await this.run(async () => {
			await this.api.setExperiment({
				experiment: 'execution-contexts',
				enabled: true,
			})
			const currentData = this.machine.data()
			const signedIn =
				currentData?.cliReady || currentData?.contextId
					? currentData
					: await bridge.signIn()
			this.queryClient.setQueryData(
				['desktop-machine', this.actorKey()],
				signedIn,
			)
			const target = this.target()
			const page = await this.api.loadExecutionContextsPage({
				orgSlug: target ?? orgSlug,
				search: [],
			})
			if (!page.payload.enabled) {
				throw new Error('Execution contexts could not be enabled. Try again.')
			}
			this.setup.set(page.payload)
			this.replace.set('')
			const first = desktopSetupContextFirst(
				page.payload.chain.entries,
				signedIn?.contextId ?? null,
			)
			const next = desktopSetupResumeStep({
				targetOrgSlug: target,
				cliReady: Boolean(signedIn?.cliReady),
				contextId: signedIn?.contextId ?? null,
				running: Boolean(signedIn?.running),
				attached: this.attached(),
				inChain: first,
			})
			// After sign-in, overview means registration is still open.
			switch (next) {
				case 'overview':
				case 'register':
					this.transitionStep({ type: 'REGISTER', data: {} })
					break
				case 'attach':
					this.transitionStep({ type: 'ATTACH', data: {} })
					break
				case 'done':
					this.transitionStep({ type: 'COMPLETE', data: {} })
					break
				case 'forget':
					this.transitionStep({ type: 'FORGET', data: {} })
					break
			}
		})
	}

	protected async registerMachine(): Promise<void> {
		const bridge = this.bridge()
		const orgSlug = this.orgSlug()
		const username = this.username()
		if (!bridge || !orgSlug || !username) return
		await this.run(async () => {
			let registered = this.machine.data()
			if (!registered?.contextId) {
				registered = await bridge.connect(this.name())
				this.queryClient.setQueryData(
					['desktop-machine', this.actorKey()],
					registered,
				)
			} else if (!registered.running) {
				// Resume after a stopped runner: start it before claiming success.
				registered = await bridge.start()
				this.queryClient.setQueryData(
					['desktop-machine', this.actorKey()],
					registered,
				)
			}
			if (!registered?.contextId) {
				throw new Error('The machine could not be registered. Try again.')
			}
			if (!registered.running) {
				throw new Error(
					'The runner is not connected yet. Start it from This machine, then resume setup.',
				)
			}
			const target = this.target()
			try {
				if (target) {
					const first = desktopSetupContextFirst(
						this.setup()?.chain.entries,
						registered.contextId,
					)
					if (first || this.attached()) {
						// Already first on the team chain; runner start was the missing piece.
					} else {
						// Team destination: keep personal registration, attach next.
						this.transitionStep({ type: 'ATTACH', data: {} })
						return
					}
				} else {
					await this.putMachineFirst(registered.contextId)
				}
			} catch (error) {
				const current = await this.api.loadExecutionContextsPage({
					orgSlug: target ?? orgSlug,
					search: [],
				})
				if (current.payload.enabled) this.setup.set(current.payload)
				this.replace.set('')
				throw error
			}
			await bridge.completeOnboarding()
			await this.queryClient.invalidateQueries({ queryKey: ['shell'] })
			await this.queryClient.invalidateQueries({ queryKey: ['page'] })
			this.transitionStep({ type: 'COMPLETE', data: {} })
		})
	}

	protected async attachMachine(): Promise<void> {
		const bridge = this.bridge()
		const orgSlug = this.orgSlug()
		const username = this.username()
		const target = this.target()
		if (!bridge || !orgSlug || !username || !target) return
		await this.run(async () => {
			let registered = this.machine.data()
			const contextId = registered?.contextId
			if (!contextId) {
				throw new Error('Register this device personally before attaching it.')
			}
			if (!registered?.running) {
				registered = await bridge.start()
				this.queryClient.setQueryData(
					['desktop-machine', this.actorKey()],
					registered,
				)
			}
			if (!registered?.running) {
				throw new Error(
					'The runner is not connected yet. Start it from This machine, then resume setup.',
				)
			}
			try {
				await this.putMachineFirst(contextId)
			} catch (error) {
				const current = await this.api.loadExecutionContextsPage({
					orgSlug: target,
					search: [],
				})
				if (current.payload.enabled) this.setup.set(current.payload)
				this.replace.set('')
				throw error
			}
			await bridge.completeOnboarding()
			await this.queryClient.invalidateQueries({ queryKey: ['shell'] })
			await this.queryClient.invalidateQueries({ queryKey: ['page'] })
			this.transitionStep({ type: 'COMPLETE', data: {} })
		})
	}

	private async putMachineFirst(contextId: string): Promise<void> {
		const orgSlug = this.orgSlug()
		const username = this.username()
		if (!orgSlug || !username) return
		const target = this.target()
		const replace = this.replace()
		await this.api.putDesktopExecutionFirst({
			orgSlug,
			username,
			contextId,
			...(target ? { targetOrgSlug: target } : {}),
			...(this.needsReplacement() && replace
				? { replaceContextId: replace }
				: {}),
		})
		if (target) this.attached.set(true)
	}

	private stageFocus(): DesktopSetupStageId | null {
		const step = this.step()
		if (step === 'register') return 'register'
		if (step === 'attach') return 'attach'
		if (step === 'overview') return 'sign-in'
		return null
	}

	private transitionStep(
		event: Parameters<typeof this.wizardActor.sendEvent>[0],
	): boolean {
		return this.wizardActor.sendEvent(event)
	}

	private transitionOperation(
		event: Parameters<typeof this.operationActor.sendEvent>[0],
	): boolean {
		return this.operationActor.sendEvent(event)
	}

	private getOperation(): DesktopSetupOperation {
		return uiState<DesktopSetupOperation>(
			this.operationActor.actor.getSnapshot() as unknown as {
				value: unknown
				context: { data: object }
			},
		)
	}

	private clearError(): void {
		if (this.getOperation().status === 'error') {
			this.transitionOperation({
				type: 'DISMISS',
				data: uiContext({ status: 'idle' }).data,
			} as Parameters<typeof this.operationActor.sendEvent>[0])
		}
		this.commandsStatusMutation.reset()
	}

	private async refresh(): Promise<void> {
		await this.queryClient.invalidateQueries({
			queryKey: ['desktop-machine', this.actorKey()],
		})
	}

	private async run(action: () => Promise<void>): Promise<void> {
		if (
			!this.transitionOperation({
				type: 'SUBMIT',
				data: uiContext({ status: 'running' }).data,
			} as Parameters<typeof this.operationActor.sendEvent>[0])
		) {
			return
		}
		this.commandsStatusMutation.reset()
		try {
			try {
				await action()
			} finally {
				await this.refresh()
			}
			this.transitionOperation({
				type: 'RESPONSE_OK',
				data: uiContext({ status: 'idle' }).data,
			} as Parameters<typeof this.operationActor.sendEvent>[0])
		} catch (error) {
			this.transitionOperation({
				type: 'RESPONSE_ERROR',
				data: uiContext({
					status: 'error',
					message: error instanceof Error ? error.message : String(error),
				}).data,
			} as Parameters<typeof this.operationActor.sendEvent>[0])
		}
	}
}
