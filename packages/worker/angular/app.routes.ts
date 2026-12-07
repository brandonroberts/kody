import {
	ChangeDetectionStrategy,
	Component,
	inject,
	type OnInit,
} from '@angular/core'
import { Title } from '@angular/platform-browser'
import type { Route, Routes } from '@angular/router'
import {
	KODY_RESPONSE_STATE,
	type KodySsrResponseState,
} from '#angular/core/index.ts'
import { KodyNotFoundPageComponent } from './components/not-found-page.component.ts'
import { accountRoutes } from './routes/account.routes.ts'
import { adminRoutes } from './routes/admin.routes.ts'
import { authRoutes } from './routes/auth.routes.ts'
import { filesRoutes } from './routes/files.routes.ts'
import { operationsRoutes } from './routes/operations.routes.ts'
import { publicRoutes } from './routes/public.routes.ts'
import { workspaceRoutes } from './routes/workspace.routes.ts'

export { KODY_RESPONSE_STATE, type KodySsrResponseState }

@Component({
	selector: 'kody-not-found-fallback',
	standalone: true,
	imports: [KodyNotFoundPageComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<main id="main" tabindex="-1">
			<kody-not-found-page />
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
