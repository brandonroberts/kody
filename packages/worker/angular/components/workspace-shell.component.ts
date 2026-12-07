import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
	signal,
} from '@angular/core'
import { KodyButtonComponent } from './button.component.ts'
import { KodyIconComponent, type IconName } from './icon.component.ts'
import { KodyMarkComponent } from './kody-mark.component.ts'
import { KodySiteLinkComponent } from './site-link.component.ts'

export type WorkspaceRailMode = 'compact' | 'auto' | 'show'

export type WorkspaceNavItem = {
	href: string
	label: string
	icon?: IconName
	current?: boolean
}

/**
 * Signed-in workspace layout shell with collapsible sticky sidebar rail
 * (`compact` / `auto` / `show`), brand header, projected workspace switcher
 * (`[kodyWorkspaceSwitcher]`), primary navigation items, Resources & Admin
 * links, and `<main id="main" tabindex="-1" data-workspace-panel>`.
 */
@Component({
	selector: 'kody-workspace-shell',
	imports: [
		KodyButtonComponent,
		KodyIconComponent,
		KodyMarkComponent,
		KodySiteLinkComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div
			data-workspace-layout=""
			class="kody-workspace-layout"
			[attr.data-rail-compact]="isCompact() ? '' : null"
			[attr.data-workspace-files]="fullPanel() ? '' : null"
		>
			<aside
				aria-label="Workspace navigation"
				tabindex="-1"
				class="kody-workspace-rail"
				[attr.data-rail-compact]="isCompact() ? '' : null"
				[attr.data-rail-expanded]="isExpanded() ? '' : null"
				(mouseenter)="hovered.set(true)"
				(mouseleave)="hovered.set(false)"
				(focusin)="focused.set(true)"
				(focusout)="onRailFocusOut($event)"
			>
				<div class="kody-workspace-rail-inner">
					<div data-rail-header="" class="kody-workspace-rail-header">
						<kody-site-link
							href="/"
							ariaLabel="Kody home"
							linkClass="kody-workspace-rail-brand"
						>
							<kody-mark [size]="24" />
							@if (isExpanded()) {
								<span data-rail-label="">Kody</span>
							}
						</kody-site-link>
						@if (isExpanded()) {
							<div class="kody-inline kody-inline--xs">
								<ng-content select="[kodyWorkspaceHeaderActions]" />
							</div>
						}
					</div>

					<ng-content select="[kodyWorkspaceSwitcher]" />

					<div class="kody-workspace-rail-scroll" data-workspace-scroll="">
						@if (navItems().length > 0) {
							<nav aria-label="Workspace" class="kody-workspace-rail-nav">
								@for (item of navItems(); track item.href) {
									<kody-site-link
										[href]="item.href"
										[ariaCurrent]="item.current ? 'page' : undefined"
									>
										@if (item.icon; as iconName) {
											<kody-icon [name]="iconName" size="1rem" />
										}
										@if (isExpanded()) {
											<span data-rail-label="">{{ item.label }}</span>
										}
									</kody-site-link>
								}
							</nav>
						}

						<ng-content select="[kodyWorkspaceNav]" />

						<nav aria-label="Resources" class="kody-workspace-rail-nav">
							<kody-site-link href="/docs">
								<kody-icon name="book" size="1rem" />
								@if (isExpanded()) {
									<span data-rail-label="">Documentation</span>
								}
							</kody-site-link>
							@if (showAdminLink()) {
								<kody-site-link href="/admin/users">
									<kody-icon name="shield" size="1rem" />
									@if (isExpanded()) {
										<span data-rail-label="">Admin</span>
									}
								</kody-site-link>
							}
						</nav>
					</div>

					<div class="kody-workspace-rail-footer" data-rail-mode-bar="">
						<div
							role="group"
							aria-label="Sidebar mode"
							class="kody-workspace-rail-mode-group"
						>
							<kody-button
								variant="ghost"
								size="xs"
								ariaLabel="Hide sidebar"
								title="Keep sidebar compact"
								[ariaPressed]="railMode() === 'compact'"
								(clicked)="setRailMode('compact')"
							>
								<kody-icon name="sidebar-collapse" size="12px" />
								@if (isExpanded()) {
									<span>Hide</span>
								}
							</kody-button>
							<kody-button
								variant="ghost"
								size="xs"
								ariaLabel="Automatic sidebar"
								title="Adjust sidebar to screen width"
								[ariaPressed]="railMode() === 'auto'"
								(clicked)="setRailMode('auto')"
							>
								<kody-icon name="sidebar-auto" size="12px" />
								@if (isExpanded()) {
									<span>Auto</span>
								}
							</kody-button>
							<kody-button
								variant="ghost"
								size="xs"
								ariaLabel="Keep sidebar open"
								title="Keep sidebar open until mobile"
								[ariaPressed]="railMode() === 'show'"
								(clicked)="setRailMode('show')"
							>
								<kody-icon name="lock" size="12px" />
								@if (isExpanded()) {
									<span>Keep open</span>
								}
							</kody-button>
						</div>
					</div>
				</div>
			</aside>

			<main
				id="main"
				tabindex="-1"
				data-workspace-panel=""
				class="kody-workspace-main"
				[class.kody-workspace-main--full]="fullPanel()"
			>
				<ng-content />
			</main>
		</div>
	`,
})
export class KodyWorkspaceShellComponent {
	readonly navItems = input<ReadonlyArray<WorkspaceNavItem>>([])
	readonly showAdminLink = input<boolean>(false)
	readonly fullPanel = input<boolean>(false)
	readonly initialRailMode = input<WorkspaceRailMode>('auto')

	readonly railModeChange = output<WorkspaceRailMode>()

	protected readonly railMode = signal<WorkspaceRailMode>('auto')
	protected readonly hovered = signal<boolean>(false)
	protected readonly focused = signal<boolean>(false)

	protected readonly isCompact = computed(() => this.railMode() === 'compact')
	protected readonly isExpanded = computed(
		() => !this.isCompact() || this.hovered() || this.focused(),
	)

	ngOnInit(): void {
		this.railMode.set(this.initialRailMode())
	}

	protected setRailMode(mode: WorkspaceRailMode): void {
		this.railMode.set(mode)
		this.railModeChange.emit(mode)
	}

	protected onRailFocusOut(event: FocusEvent): void {
		const rail = event.currentTarget as HTMLElement | null
		const next = event.relatedTarget as Node | null
		if (!rail || !next || !rail.contains(next)) {
			this.focused.set(false)
		}
	}
}
