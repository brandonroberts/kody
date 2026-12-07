import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	type Signal,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute, Router, RouterOutlet } from '@angular/router'
import { KodyCommandTriggerComponent } from '#angular/commands/index.ts'
import {
	KodyWorkspaceShellComponent,
	type WorkspaceNavItem,
} from '#angular/components/index.ts'
import {
	createMatchedPageScope,
	MATCHED_PAGE_SCOPE,
	MatchedPageScopeStore,
	readDocumentActorKey,
	type MatchedPageScope,
} from '#angular/core/index.ts'

function createOperationsMatchedScope(): Signal<MatchedPageScope> {
	const route = inject(ActivatedRoute)
	const router = inject(Router)
	const scopeStore = inject(MatchedPageScopeStore)

	const paramMap = toSignal(route.paramMap, {
		initialValue: route.snapshot.paramMap,
	})

	return computed(() => {
		const committed = scopeStore.committedScope()
		const slug = paramMap().get('orgSlug') ?? committed?.orgSlug ?? null
		const actorKey = committed?.actorKey ?? readDocumentActorKey()
		const href =
			committed?.pageLocation.href ??
			router.url ??
			(slug ? `/@${slug}/-/credentials` : '/')
		return createMatchedPageScope({
			actorKey,
			location: href,
			orgSlug: slug,
			orgScope: slug ? { orgSlug: slug } : undefined,
			routeId: 'operations',
		})
	})
}

@Component({
	selector: 'kody-operations-layout',
	standalone: true,
	imports: [
		KodyCommandTriggerComponent,
		KodyWorkspaceShellComponent,
		RouterOutlet,
	],
	providers: [
		{
			provide: MATCHED_PAGE_SCOPE,
			useFactory: createOperationsMatchedScope,
		},
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<kody-workspace-shell [navItems]="navItems()">
			<kody-command-trigger kodyWorkspaceHeaderActions />
			<router-outlet />
		</kody-workspace-shell>
	`,
})
export class OperationsLayoutComponent {
	private readonly scope = inject(MATCHED_PAGE_SCOPE)
	private readonly router = inject(Router)

	readonly navItems = computed<ReadonlyArray<WorkspaceNavItem>>(() => {
		const slug = this.scope().orgSlug
		if (!slug) return []
		const base = `/@${encodeURIComponent(slug)}/-`
		const currentPath = new URL(this.router.url || '/', 'https://kody.local')
			.pathname
		const segments = currentPath.split('/').filter(Boolean)
		const activeSection = segments[2] ?? ''
		const item = (path: string, label: string): WorkspaceNavItem => {
			const href = `${base}/${path}`
			return {
				href,
				label,
				current: activeSection === path,
			}
		}
		return [
			item('overview', 'Overview'),
			item('repositories', 'Repositories'),
			item('apps', 'Apps'),
			item('credentials', 'Credentials'),
			item('secrets', 'Secrets'),
			item('secret-providers', 'Secret providers'),
			item('integrations', 'Integrations'),
			item('mcp-servers', 'MCP servers'),
			item('email', 'Email'),
			item('jobs', 'Jobs'),
			item('workflows', 'Workflows'),
			item('webhooks', 'Webhooks'),
			item('execution-contexts', 'Execution contexts'),
			item('values', 'Values'),
			item('files', 'Files'),
			item('usage', 'Usage'),
			item('billing', 'Billing'),
			item('settings', 'Settings'),
		]
	})
}
