import { APP_BASE_HREF, isPlatformBrowser } from '@angular/common'
import {
	type ApplicationConfig,
	inject,
	PLATFORM_ID,
	provideEnvironmentInitializer,
	provideZonelessChangeDetection,
} from '@angular/core'
import {
	provideClientHydration,
	withEventReplay,
} from '@angular/platform-browser'
import {
	provideRouter,
	Router,
	withComponentInputBinding,
	withInMemoryScrolling,
	withRouterConfig,
} from '@angular/router'
import {
	createPageQuery,
	createRpcClient,
	installKodyNavigationCoordinator,
	IntentPreloadService,
	MatchedPageScopeStore,
	provideKodyQueryClient,
	RouteAccessCoordinator,
} from './core/index.ts'
import { provideKodyCommands } from './commands/index.ts'
import { routes } from './app.routes.ts'

const preloadAccountPageRpc = createRpcClient<string, unknown>({
	id: 'account/loadAccountPage',
	method: 'GET',
})

const preloadAccountPageQuery = createPageQuery(
	'loadAccountPage',
	preloadAccountPageRpc,
	{ freshAuthorization: true },
)

export const appConfig: ApplicationConfig = {
	providers: [
		{ provide: APP_BASE_HREF, useValue: '/' },
		provideZonelessChangeDetection(),
		provideRouter(
			routes,
			withComponentInputBinding(),
			withInMemoryScrolling({
				scrollPositionRestoration: 'enabled',
				anchorScrolling: 'enabled',
			}),
			withRouterConfig({
				paramsInheritanceStrategy: 'always',
			}),
		),
		provideClientHydration(withEventReplay()),
		provideKodyQueryClient(),
		provideKodyCommands(),
		provideEnvironmentInitializer(() => {
			const platformId = inject(PLATFORM_ID)
			installKodyNavigationCoordinator({
				router: inject(Router),
				scopeStore: inject(MatchedPageScopeStore),
				coordinator: inject(RouteAccessCoordinator),
				isBrowser: isPlatformBrowser(platformId),
			})
			inject(IntentPreloadService).register({
				match: (location) => location.pathname === '/account',
				queries: ({ actorKey }) => [preloadAccountPageQuery(actorKey, '')],
			})
		}),
	],
}
