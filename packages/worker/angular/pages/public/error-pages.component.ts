import { ChangeDetectionStrategy, Component } from '@angular/core'
import {
	KodyInternalErrorPageComponent,
	KodyNotFoundPageComponent,
} from '#angular/components/index.ts'
import { applyStaticPublicHead, injectSsrResponseState } from './public-rpc.ts'

/** Dedicated `/404` page that sets HTTP 404 on SSR. */
@Component({
	selector: 'kody-public-not-found-page',
	imports: [KodyNotFoundPageComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `<kody-not-found-page />`,
})
export class PublicNotFoundPageComponent {
	constructor() {
		injectSsrResponseState().setStatus(404)
		applyStaticPublicHead('notFoundPage', '/404', {
			robots: 'noindex, nofollow',
		})
	}
}

/** Dedicated `/500` page that sets HTTP 500 on SSR. */
@Component({
	selector: 'kody-public-internal-error-page',
	imports: [KodyInternalErrorPageComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `<kody-internal-error-page />`,
})
export class PublicInternalErrorPageComponent {
	constructor() {
		injectSsrResponseState().setStatus(500)
		applyStaticPublicHead('internalErrorPage', '/500', {
			robots: 'noindex, nofollow',
		})
	}
}
