import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	inject,
	signal,
} from '@angular/core'
import { NavigationEnd, Router, RouterOutlet } from '@angular/router'
import { filter } from 'rxjs'
import {
	KodyBadgeComponent,
	KodySelectComponent,
	KodyWorkspaceShellComponent,
	type WorkspaceNavItem,
} from '#angular/components/index.ts'
import { ADMIN_NAV_ITEMS, resolveAdminNavSection } from './admin-shared.ts'

/**
 * Admin Console layout shell (`/admin/*`).
 *
 * Wraps `KodyWorkspaceShellComponent` with the full admin left navigation rail,
 * active-section highlighting across nested routes, and a compact mobile section
 * picker so every admin section stays reachable on narrow viewports.
 */
@Component({
	selector: 'kody-admin-shell',
	imports: [
		RouterOutlet,
		KodyBadgeComponent,
		KodySelectComponent,
		KodyWorkspaceShellComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.admin-rail-badge {
			padding: 0 var(--spacing-md, 1rem) var(--spacing-sm, 0.75rem);
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-xs, 0.5rem);
		}
		.admin-rail-heading {
			font-size: 0.72rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-text-muted);
		}
		.admin-mobile-nav {
			display: none;
			padding: var(--spacing-sm, 0.75rem) var(--spacing-md, 1rem);
			border-bottom: 1px solid var(--color-border);
			background: var(--color-surface);
		}
		.admin-content {
			max-width: var(--layout-max-wide, 96rem);
			margin: 0 auto;
			padding: var(--spacing-lg, 1.5rem) var(--page-gutter, 1.5rem);
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
		}
		@media (max-width: 768px) {
			.admin-mobile-nav {
				display: flex;
				align-items: center;
				justify-content: space-between;
				gap: var(--spacing-sm, 0.75rem);
			}
			.admin-content {
				padding: var(--spacing-md, 1rem);
			}
		}
	`,
	template: `
		<kody-workspace-shell [navItems]="navItems()" [showAdminLink]="false">
			<div kodyWorkspaceSwitcher class="admin-rail-badge">
				<span class="admin-rail-heading">Admin Console</span>
				<kody-badge tone="warning">Staff</kody-badge>
			</div>

			<div class="admin-mobile-nav">
				<span class="admin-rail-heading">Admin section</span>
				<kody-select
					size="sm"
					background="canvas"
					ariaLabel="Switch admin section"
					[value]="activeHref()"
					(valueChange)="navigateSection($event)"
				>
					@for (item of allNavItems; track item.id) {
						<option [value]="item.href">{{ item.label }}</option>
					}
				</kody-select>
			</div>

			<div class="admin-content" data-testid="admin-shell-content">
				<router-outlet />
			</div>
		</kody-workspace-shell>
	`,
})
export class AdminShellComponent {
	private readonly router = inject(Router)
	private readonly destroyRef = inject(DestroyRef)

	protected readonly allNavItems = ADMIN_NAV_ITEMS
	private readonly currentPath = signal<string>(
		this.extractPathname(this.router.url),
	)

	protected readonly activeSectionId = computed(() =>
		resolveAdminNavSection(this.currentPath()),
	)

	protected readonly activeHref = computed(() => {
		const id = this.activeSectionId()
		return ADMIN_NAV_ITEMS.find((item) => item.id === id)?.href ?? '/admin'
	})

	protected readonly navItems = computed<ReadonlyArray<WorkspaceNavItem>>(
		() => {
			const activeId = this.activeSectionId()
			return ADMIN_NAV_ITEMS.map((item) => ({
				href: item.href,
				label: item.label,
				icon: item.icon,
				current: item.id === activeId,
			}))
		},
	)

	constructor() {
		const sub = this.router.events
			.pipe(filter((event) => event instanceof NavigationEnd))
			.subscribe((event) => {
				this.currentPath.set(this.extractPathname(event.urlAfterRedirects))
			})
		this.destroyRef.onDestroy(() => sub.unsubscribe())
	}

	protected navigateSection(href: string): void {
		if (!href || href === this.activeHref()) return
		void this.router.navigateByUrl(href)
	}

	private extractPathname(url: string): string {
		if (!url) return '/admin'
		try {
			return new URL(url, 'https://kody.local').pathname
		} catch {
			return '/admin'
		}
	}
}
