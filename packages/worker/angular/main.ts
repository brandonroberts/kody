import './zod-jitless.ts'
import 'tw-fade/dist/tw-fade.css'
import '../public/styles.css'
import './styles/primitives.css'
import { bootstrapApplication } from '@angular/platform-browser'
import { clearDeploySkewReloadFlag } from '#client/reload-on-deploy-skew.ts'
import { clearStaleRouteChunkReloadFlag } from '#client/reload-on-stale-route-chunk.ts'
import { installStaleRouteChunkListener } from './core/deploy-skew-client.ts'
import { AppComponent } from './app.component.ts'
import { appConfig } from './app.config.ts'

installStaleRouteChunkListener()

bootstrapApplication(AppComponent, appConfig)
	.then(() => {
		clearDeploySkewReloadFlag()
		clearStaleRouteChunkReloadFlag()
	})
	.catch((error: unknown) => {
		console.error('Angular client bootstrap failed:', error)
	})
