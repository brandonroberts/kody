import { InjectionToken } from '@angular/core'

export type KodySsrResponseState = {
	status: number
	redirectTo?: { href: string; status: number }
	headers: Headers
	errors: Array<unknown>
}

export const KODY_RESPONSE_STATE = new InjectionToken<KodySsrResponseState>(
	'KODY_RESPONSE_STATE',
)
