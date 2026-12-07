import { NgTemplateOutlet } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	signal,
} from '@angular/core'
import { KodyButtonComponent } from './button.component.ts'
import { KodyMarkComponent } from './kody-mark.component.ts'
import { KodySiteLinkComponent } from './site-link.component.ts'

export type SiteHeaderOrganization = {
	slug: string
	name: string
	personal?: boolean
}

const MARKETING_LINKS = [
	{ href: '/features', label: 'Features' },
	{ href: '/community', label: 'Community' },
	{ href: '/docs', label: 'Docs' },
	{ href: '/pricing', label: 'Pricing' },
	{ href: '/blog', label: 'Blog' },
] as const

/**
 * Sticky site header: Kody brand mark, marketing navigation
 * (Features · Community · Docs · Pricing · Blog), optional Admin link,
 * Workspace / Log in actions, projected account corner (`[kodyHeaderAccount]`),
 * and responsive mobile popover menu.
 */
@Component({
	selector: 'kody-site-header',
	imports: [
		NgTemplateOutlet,
		KodyButtonComponent,
		KodyMarkComponent,
		KodySiteLinkComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<ng-template #accountSlot>
			<ng-content select="[kodyHeaderAccount]" />
		</ng-template>
		@if (focused()) {
			<header class="site-header kody-site-header" data-focused-header="">
				<div class="kody-site-nav">
					<kody-site-link href="/" linkClass="kody-site-brand">
						<kody-mark [size]="34" />
						<span>Kody</span>
					</kody-site-link>
					<div class="kody-site-nav-actions kody-site-nav-actions--end">
						@if (loggedIn()) {
							<kody-site-link
								[href]="workspaceHref()"
								linkClass="kody-site-nav-login"
							>
								Workspace
							</kody-site-link>
							<ng-container [ngTemplateOutlet]="accountSlot" />
						} @else {
							<kody-site-link
								[href]="loginHref()"
								linkClass="kody-site-nav-login"
							>
								Log in
							</kody-site-link>
						}
					</div>
				</div>
			</header>
		} @else {
			<header class="site-header kody-site-header">
				<nav aria-label="Main" class="kody-site-nav">
					<kody-site-link href="/" linkClass="kody-site-brand">
						<kody-mark [size]="34" />
						<span>Kody</span>
					</kody-site-link>

					<div class="kody-site-nav-links">
						@for (link of marketingLinks; track link.href) {
							<kody-site-link
								[href]="link.href"
								[ariaCurrent]="navAriaCurrent(link.href)"
							>
								{{ link.label }}
							</kody-site-link>
						}
						@if (showAdminLink()) {
							<kody-site-link
								href="/admin/users"
								[ariaCurrent]="navAriaCurrent('/admin/users')"
							>
								Admin
							</kody-site-link>
						}
					</div>

					<div class="kody-site-nav-actions">
						@if (loggedIn()) {
							<kody-site-link
								[href]="workspaceHref()"
								linkClass="kody-site-nav-login"
							>
								Workspace
							</kody-site-link>
							<ng-container [ngTemplateOutlet]="accountSlot" />
						} @else {
							<kody-site-link
								[href]="loginHref()"
								linkClass="kody-site-nav-login"
							>
								Log in
							</kody-site-link>
						}
					</div>

					<kody-button
						size="md"
						variant="secondary"
						[iconOnly]="true"
						type="button"
						popoverTarget="kody-site-menu"
						ariaLabel="Menu"
						[ariaExpanded]="menuOpen() ? 'true' : 'false'"
						[dataOpen]="menuOpen()"
						buttonClass="kody-site-menu-toggle"
						(clicked)="toggleMobileMenu()"
					>
						<span aria-hidden="true" class="kody-site-burger">
							<span></span>
							<span></span>
							<span></span>
						</span>
					</kody-button>

					<div
						id="kody-site-menu"
						popover="auto"
						class="kody-site-menu-panel"
						[attr.data-open]="menuOpen() ? '' : null"
						(toggle)="onPopoverToggle($event)"
					>
						<div class="kody-site-menu-group">
							@for (link of marketingLinks; track link.href) {
								<kody-site-link
									[href]="link.href"
									[ariaCurrent]="navAriaCurrent(link.href)"
									(clicked)="menuOpen.set(false)"
								>
									{{ link.label }}
								</kody-site-link>
							}
							@if (showAdminLink()) {
								<kody-site-link
									href="/admin/users"
									[ariaCurrent]="navAriaCurrent('/admin/users')"
									(clicked)="menuOpen.set(false)"
								>
									Admin
								</kody-site-link>
							}
						</div>
						<div class="kody-site-menu-group">
							@if (loggedIn()) {
								<kody-site-link
									[href]="workspaceHref()"
									(clicked)="menuOpen.set(false)"
								>
									Workspace
								</kody-site-link>
								<kody-site-link href="/account" (clicked)="menuOpen.set(false)">
									Account
								</kody-site-link>
							} @else {
								<kody-site-link
									[href]="loginHref()"
									(clicked)="menuOpen.set(false)"
								>
									Log in
								</kody-site-link>
							}
						</div>
					</div>
				</nav>
			</header>
		}
	`,
})
export class KodySiteHeaderComponent {
	readonly focused = input<boolean>(false)
	readonly loggedIn = input<boolean>(false)
	readonly organizations = input<ReadonlyArray<SiteHeaderOrganization>>([])
	readonly displayName = input<string>('')
	readonly username = input<string>('')
	readonly avatarUrl = input<string | null>(null)
	readonly showAdminLink = input<boolean>(false)
	readonly loginHref = input<string>('/login')
	readonly currentPathname = input<string>('/')

	protected readonly marketingLinks = MARKETING_LINKS
	protected readonly menuOpen = signal<boolean>(false)

	protected readonly workspaceHref = computed(() => {
		const personal = this.organizations().find((org) => org.personal)
		if (personal) return `/@${encodeURIComponent(personal.slug)}/-/overview`
		return '/account/organizations'
	})

	protected navAriaCurrent(href: string): 'page' | undefined {
		const current = this.currentPathname()
		return current === href || current.startsWith(`${href}/`)
			? 'page'
			: undefined
	}

	protected toggleMobileMenu(): void {
		this.menuOpen.update((open) => !open)
	}

	protected onPopoverToggle(event: Event): void {
		const toggleEvent = event as Event & { newState?: string }
		if (toggleEvent.newState) {
			this.menuOpen.set(toggleEvent.newState === 'open')
		}
	}
}
