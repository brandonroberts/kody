import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import { NavigationEnd, Router, RouterOutlet } from '@angular/router'
import { filter } from 'rxjs'
import { KodyCommandService } from '#angular/commands/index.ts'
import {
	KodySiteFooterComponent,
	KodySiteHeaderComponent,
	KodyToasterComponent,
	type SiteHeaderOrganization,
} from '#angular/components/index.ts'
import { injectShellQuery, IntentPreloadService } from '#angular/core/index.ts'
import { safeActorKey } from './public-rpc.ts'

/**
 * Shared chrome for public, marketing, docs, blog, community, and profile routes:
 * sticky `kody-site-header`, `<router-outlet />`, `kody-site-footer`, and `kody-toaster`.
 */
@Component({
	selector: 'kody-public-shell-layout',
	imports: [
		RouterOutlet,
		KodySiteHeaderComponent,
		KodySiteFooterComponent,
		KodyToasterComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			min-height: 100dvh;
		}
		.kody-public-main {
			flex: 1 1 auto;
			min-width: 0;
		}
	`,
	template: `
		<kody-site-header
			[loggedIn]="loggedIn()"
			[organizations]="organizations()"
			[username]="username()"
			[avatarUrl]="avatarUrl()"
			[showAdminLink]="showAdminLink()"
			[currentPathname]="currentPathname()"
		/>
		<main id="main" tabindex="-1" class="kody-public-main">
			<router-outlet />
		</main>
		<kody-site-footer [loggedIn]="loggedIn()" />
		<kody-toaster />
	`,
})
export class PublicShellLayoutComponent {
	private readonly router = inject(Router)
	private readonly commandService = inject(KodyCommandService)
	protected readonly preloader = inject(IntentPreloadService, {
		optional: true,
	})

	protected readonly currentUrl = signal(this.router.url || '/')

	protected readonly currentPathname = computed(() => {
		try {
			return new URL(this.currentUrl(), 'https://kody.local').pathname
		} catch {
			return '/'
		}
	})

	protected readonly currentSearch = computed(() => {
		try {
			return new URL(this.currentUrl(), 'https://kody.local').search
		} catch {
			return ''
		}
	})

	private readonly shellQuery = injectShellQuery(() => ({
		actorKey: safeActorKey(),
		search: this.currentSearch(),
		orgSlug: null,
	}))

	protected readonly loggedIn = computed(
		() => this.shellQuery.data()?.session != null,
	)

	protected readonly username = computed(
		() => this.shellQuery.data()?.session?.username ?? '',
	)

	protected readonly avatarUrl = computed(
		() => this.shellQuery.data()?.session?.avatarUrl ?? null,
	)

	protected readonly showAdminLink = computed(() =>
		Boolean(this.shellQuery.data()?.session?.roles?.includes('admin')),
	)

	protected readonly organizations = computed<
		ReadonlyArray<SiteHeaderOrganization>
	>(() =>
		(this.shellQuery.data()?.session?.organizations ?? []).map((org) => ({
			slug: org.slug,
			name: org.displayName?.trim() || org.slug,
			personal: org.personal,
		})),
	)

	constructor() {
		effect(() => {
			const shell = this.shellQuery.data()
			if (!shell) return
			if (shell.session) {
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
			} else {
				this.commandService.setSession(null)
			}
		})

		this.router.events
			.pipe(
				filter(
					(event): event is NavigationEnd => event instanceof NavigationEnd,
				),
				takeUntilDestroyed(),
			)
			.subscribe((event) => {
				this.currentUrl.set(event.urlAfterRedirects || '/')
			})
	}
}
