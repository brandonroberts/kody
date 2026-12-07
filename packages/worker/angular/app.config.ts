import { isPlatformBrowser } from '@angular/common'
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
	installKodyNavigationCoordinator,
	MatchedPageScopeStore,
	provideKodyQueryClient,
	RouteAccessCoordinator,
} from './core/index.ts'
import { provideKodyCommands } from './commands/index.ts'
import { routes } from './app.routes.ts'

export const appConfig: ApplicationConfig = {
	providers: [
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
		}),
	],
}
