import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute, Router, RouterOutlet } from '@angular/router'
import { KodyCommandTriggerComponent } from '#angular/commands/index.ts'
import {
	KodySelectDirective,
	KodyWorkspaceShellComponent,
	type WorkspaceNavItem,
} from '#angular/components/index.ts'
import {
	createMatchedPageScope,
	injectPageQuery,
	MATCHED_PAGE_SCOPE,
	MATCHED_PAGE_SCOPE_DATA_KEY,
	MatchedPageScopeStore,
	readDocumentActorKey,
	type MatchedPageScope,
} from '#angular/core/index.ts'
import { orgListQuery } from './workspace-rpc.ts'

function readOrgSlugFromRoute(route: ActivatedRoute): string {
	let current: ActivatedRoute | null = route
	while (current) {
		const slug = current.snapshot.paramMap.get('orgSlug')
		if (slug) return slug
		current = current.parent
	}
	return ''
}

function readSectionFromUrl(pathname: string): string {
	const match = pathname.match(/^\/@[^/]+\/-\/([^/?#]+)/)
	return match?.[1] ?? 'overview'
}

/**
 * Org Workspace layout route (`/@<orgSlug>/-`).
 *
 * Wraps `kody-workspace-shell`, provides route-scoped `MATCHED_PAGE_SCOPE`
 * anchored to the committed org so departing org views never observe or mutate
 * the next org during a pending no-flash navigation, and exposes an org
 * switcher + full workspace rail navigation.
 */
@Component({
	selector: 'kody-workspace-layout-route',
	imports: [
		RouterOutlet,
		KodyCommandTriggerComponent,
		KodyWorkspaceShellComponent,
		KodySelectDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	providers: [
		{
			provide: MATCHED_PAGE_SCOPE,
			useFactory: () => {
				const host = inject(WorkspaceLayoutRouteComponent)
				return host.committedScope.asReadonly()
			},
		},
	],
	styles: `
		.workspace-switcher {
			padding: 0 var(--spacing-md) var(--spacing-sm);
		}
		.workspace-switcher-label {
			display: block;
			font-size: 0.72rem;
			font-weight: 600;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-text-muted);
			margin-bottom: var(--spacing-xs);
		}
	`,
	template: `
		<kody-workspace-shell
			[navItems]="navItems()"
			[showAdminLink]="false"
			[fullPanel]="isFullPanel()"
		>
			<kody-command-trigger kodyWorkspaceHeaderActions />
			<div kodyWorkspaceSwitcher class="workspace-switcher">
				<span class="workspace-switcher-label">Workspace</span>
				<select
					kodySelect
					size="sm"
					background="canvas"
					data-testid="org-switcher"
					[attr.aria-label]="'@' + orgSlug() + ': switch organization'"
					[value]="orgSlug()"
					(change)="switchOrg($any($event.target).value)"
				>
					@if (organizations().length === 0) {
						<option [value]="orgSlug()">@{{ orgSlug() }}</option>
					} @else {
						@for (org of organizations(); track org.slug) {
							<option [value]="org.slug">
								{{ org.displayName || org.name || '@' + org.slug }}
							</option>
						}
					}
				</select>
			</div>

			<router-outlet />
		</kody-workspace-shell>
	`,
})
export class WorkspaceLayoutRouteComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly router = inject(Router)
	private readonly scopeStore = inject(MatchedPageScopeStore)
	private readonly destroyRef = inject(DestroyRef)

	readonly committedScope = signal<MatchedPageScope>(this.buildInitialScope())

	protected readonly orgSlug = computed(
		() => this.committedScope().orgSlug ?? readOrgSlugFromRoute(this.route),
	)

	protected readonly currentSection = computed(() =>
		readSectionFromUrl(this.committedScope().pageLocation.pathname),
	)

	protected readonly isFullPanel = computed(
		() => this.currentSection() === 'files',
	)

	private readonly orgsQuery = injectPageQuery(() =>
		orgListQuery(this.committedScope().actorKey, undefined),
	)

	protected readonly organizations = computed(
		() => this.orgsQuery.data()?.organizations ?? [],
	)

	protected readonly navItems = computed<ReadonlyArray<WorkspaceNavItem>>(
		() => {
			const slug = encodeURIComponent(this.orgSlug())
			const base = `/@${slug}/-`
			const current = this.currentSection()
			return [
				{
					href: `${base}/overview`,
					label: 'Overview',
					icon: 'home',
					current: current === 'overview',
				},
				{
					href: `${base}/apps`,
					label: 'Apps',
					icon: 'apps',
					current: current === 'apps',
				},
				{
					href: `${base}/repositories`,
					label: 'Repositories',
					icon: 'code',
					current: current === 'repositories',
				},
				{
					href: `${base}/packages`,
					label: 'Packages',
					icon: 'box',
					current: current === 'packages',
				},
				{
					href: `${base}/skills`,
					label: 'Skills',
					icon: 'book',
					current: current === 'skills',
				},
				{
					href: `${base}/files`,
					label: 'Files',
					icon: 'folder',
					current: current === 'files',
				},
				{
					href: `${base}/credentials`,
					label: 'Credentials',
					icon: 'key',
					current: current === 'credentials',
				},
				{
					href: `${base}/integrations`,
					label: 'Integrations',
					icon: 'plug',
					current: current === 'integrations',
				},
				{
					href: `${base}/mcp-servers`,
					label: 'MCP Servers',
					icon: 'server',
					current: current === 'mcp-servers',
				},
				{
					href: `${base}/jobs`,
					label: 'Jobs',
					icon: 'clock',
					current: current === 'jobs',
				},
				{
					href: `${base}/workflows`,
					label: 'Workflows',
					icon: 'redo',
					current: current === 'workflows',
				},
				{
					href: `${base}/webhooks`,
					label: 'Webhooks',
					icon: 'link',
					current: current === 'webhooks',
				},
				{
					href: `${base}/email`,
					label: 'Email',
					icon: 'mail',
					current: current === 'email',
				},
				{
					href: `${base}/activity`,
					label: 'Activity',
					icon: 'chart',
					current: current === 'activity',
				},
				{
					href: `${base}/waiting`,
					label: 'Waiting',
					icon: 'clock',
					current: current === 'waiting',
				},
				{
					href: `${base}/memories`,
					label: 'Memories',
					icon: 'clipboard',
					current: current === 'memories',
				},
				{
					href: `${base}/usage`,
					label: 'Usage',
					icon: 'trending-up',
					current: current === 'usage',
				},
				{
					href: `${base}/billing`,
					label: 'Billing',
					icon: 'wallet',
					current: current === 'billing',
				},
				{
					href: `${base}/members`,
					label: 'Members',
					icon: 'users',
					current: current === 'members',
				},
				{
					href: `${base}/teams`,
					label: 'Teams',
					icon: 'briefcase',
					current: current === 'teams',
				},
				{
					href: `${base}/grants`,
					label: 'Grants',
					icon: 'shield',
					current: current === 'grants',
				},
				{
					href: `${base}/profiles`,
					label: 'Profiles',
					icon: 'user',
					current: current === 'profiles',
				},
				{
					href: `${base}/settings`,
					label: 'Settings',
					icon: 'settings',
					current: current === 'settings',
				},
			]
		},
	)

	constructor() {
		// Update route-scoped committed identity ONLY when this route's own
		// params or resolved data actually commit — never during pending nav!
		const paramSub = this.route.paramMap.subscribe((params) => {
			const nextSlug = params.get('orgSlug')
			if (!nextSlug) return
			const existing = this.committedScope()
			if (existing.orgSlug !== nextSlug) {
				this.committedScope.set(
					createMatchedPageScope({
						actorKey: existing.actorKey,
						location: this.router.url,
						orgSlug: nextSlug,
						orgScope: { orgSlug: nextSlug },
					}),
				)
			}
		})

		const dataSub = this.route.data.subscribe((data) => {
			const resolved = data[MATCHED_PAGE_SCOPE_DATA_KEY] as
				| MatchedPageScope
				| undefined
			if (resolved) {
				this.committedScope.set(resolved)
			}
		})

		this.destroyRef.onDestroy(() => {
			paramSub.unsubscribe()
			dataSub.unsubscribe()
		})
	}

	private buildInitialScope(): MatchedPageScope {
		const fromData = this.route.snapshot?.data?.[
			MATCHED_PAGE_SCOPE_DATA_KEY
		] as MatchedPageScope | undefined
		if (fromData) return fromData
		const fromChildPageData = (
			this.route.firstChild?.snapshot?.data?.['pageData'] as
				| Record<string, unknown>
				| undefined
		)?.[MATCHED_PAGE_SCOPE_DATA_KEY] as MatchedPageScope | undefined
		if (fromChildPageData) return fromChildPageData
		const fromStore = this.scopeStore.getCommittedScope()
		const slug = readOrgSlugFromRoute(this.route) || fromStore?.orgSlug || ''
		return createMatchedPageScope({
			actorKey: fromStore?.actorKey ?? readDocumentActorKey(),
			location: this.router.url || `/@${slug}/-/overview`,
			orgSlug: slug,
			orgScope: slug ? { orgSlug: slug } : undefined,
		})
	}

	protected switchOrg(nextSlug: string): void {
		if (!nextSlug || nextSlug === this.orgSlug()) return
		const section = this.currentSection()
		const targetSection = section === 'billing' ? 'billing' : section
		void this.router.navigateByUrl(
			`/@${encodeURIComponent(nextSlug)}/-/${targetSection}`,
		)
	}
}
