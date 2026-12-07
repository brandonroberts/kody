import {
	InjectionToken,
	mergeApplicationConfig,
	type Provider,
} from '@angular/core'
import {
	type BootstrapContext,
	bootstrapApplication,
} from '@angular/platform-browser'
import { AppComponent } from './app.component.ts'
import { config } from './app.config.server.ts'

export const KODY_SERVER_REQUEST = new InjectionToken<Request>(
	'KODY_SERVER_REQUEST',
)
export const KODY_SERVER_ENV = new InjectionToken<unknown>('KODY_SERVER_ENV')
export const KODY_DOCUMENT_FAILURE = new InjectionToken<
	{ status: 403 | 404 | 500 } | undefined
>('KODY_DOCUMENT_FAILURE')

export function bootstrapServerApp(
	context: BootstrapContext,
	extraProviders: Array<Provider> = [],
) {
	const merged =
		extraProviders.length > 0
			? mergeApplicationConfig(config, { providers: extraProviders })
			: config
	return bootstrapApplication(AppComponent, merged, context)
}
