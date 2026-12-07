import {
	ChangeDetectionStrategy,
	Component,
	inject,
	InjectionToken,
	type OnInit,
} from '@angular/core'
import { Title } from '@angular/platform-browser'
import { type Route, RouterLink, type Routes } from '@angular/router'
import { accountRoutes } from './routes/account.routes.ts'
import { adminRoutes } from './routes/admin.routes.ts'
import { authRoutes } from './routes/auth.routes.ts'
import { filesRoutes } from './routes/files.routes.ts'
import { operationsRoutes } from './routes/operations.routes.ts'
import { publicRoutes } from './routes/public.routes.ts'
import { workspaceRoutes } from './routes/workspace.routes.ts'

export type KodySsrResponseState = {
	status: number
	redirectTo?: { href: string; status: number }
	headers: Headers
	errors: Array<unknown>
}

export const KODY_RESPONSE_STATE = new InjectionToken<KodySsrResponseState>(
	'KODY_RESPONSE_STATE',
)

@Component({
	selector: 'kody-not-found-fallback',
	standalone: true,
	imports: [RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<main
			id="main"
			tabindex="-1"
			style="max-width: 48rem; margin: 0 auto; padding: 4rem 1.5rem;"
			data-testid="not-found-page"
		>
			<h1>Page not found</h1>
			<p>The page you requested could not be found.</p>
			<a routerLink="/">Go home</a>
		</main>
	`,
})
export class NotFoundFallbackComponent implements OnInit {
	private readonly title = inject(Title)
	private readonly responseState = inject(KODY_RESPONSE_STATE, {
		optional: true,
	})

	ngOnInit(): void {
		this.title.setTitle('Not found | Kody')
		if (this.responseState && this.responseState.status === 200) {
			this.responseState.status = 404
		}
	}
}

/**
 * Unify all `/@:orgSlug/-/*` sections (Workspace Core, Operations, and Files)
 * under ONE persistent `WorkspaceLayoutRouteComponent` shell so navigating
 * between org sections (e.g. `/@kody/-/overview` <-> `/@kody/-/credentials` <->
 * `/@kody/-/files`) never tears down the sidebar or `<main>` container (zero
 * loading flashes). Non-org routes (`/@:orgSlug/:packageName/...`,
 * `/files/invites/:token`, `/shared-files/...`) remain alongside it.
 */
function buildUnifiedOrgRoutes(): Routes {
	const [workspaceShell, ...workspaceExtraRoutes] = workspaceRoutes
	const [operationsShell, ...operationsExtraRoutes] = operationsRoutes
	const [orgFilesRoute, ...nonOrgFilesRoutes] = filesRoutes

	const orgFilesChildren: Routes = orgFilesRoute
		? [
				{
					path: 'files',
					canActivate: orgFilesRoute.canActivate,
					data: orgFilesRoute.data,
					loadComponent: orgFilesRoute.loadComponent,
				},
				{
					path: 'files/:fileId',
					canActivate: orgFilesRoute.canActivate,
					data: orgFilesRoute.data,
					loadComponent: orgFilesRoute.loadComponent,
				},
			]
		: []

	const unifiedWorkspaceShell: Route | null = workspaceShell
		? {
				...workspaceShell,
				children: [
					...(workspaceShell.children ?? []),
					...(operationsShell?.children ?? []),
					...orgFilesChildren,
				],
			}
		: null

	return [
		...(unifiedWorkspaceShell ? [unifiedWorkspaceShell] : []),
		...workspaceExtraRoutes,
		...operationsExtraRoutes,
		...nonOrgFilesRoutes,
	]
}

export const routes: Routes = [
	...authRoutes,
	...accountRoutes,
	...adminRoutes,
	...buildUnifiedOrgRoutes(),
	...publicRoutes,
	{
		path: '**',
		component: NotFoundFallbackComponent,
	},
]
