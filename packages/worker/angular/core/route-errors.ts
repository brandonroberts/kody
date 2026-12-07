/**
 * Structured route-level outcomes (404 Not Found, Redirects, 403 Permission
 * Denied, 503 Service Unavailable, 500 Internal Error) shared across RPC
 * clients, Query loaders, Router guards/resolvers, and error boundaries.
 */

import { isPermissionDeniedError } from '#universal/permission-denied.ts'

export const routeNotFoundErrorName = 'RouteNotFoundError'
export const routeRedirectErrorName = 'RouteRedirectError'
export const serviceUnavailableErrorName = 'ServiceUnavailableError'

export class RouteNotFoundError extends Error {
	readonly status = 404
	readonly isNotFound = true
	readonly data: unknown

	constructor(
		message = 'Not found',
		options?: { data?: unknown; cause?: unknown },
	) {
		super(message, { cause: options?.cause })
		this.name = routeNotFoundErrorName
		this.data = options?.data
	}
}

export type RouteRedirectOptions = {
	href: string
	status?: number
	replace?: boolean
	reloadDocument?: boolean
}

export class RouteRedirectError extends Error {
	readonly status: number
	readonly href: string
	readonly replace: boolean
	readonly reloadDocument: boolean
	readonly options: RouteRedirectOptions

	constructor(options: RouteRedirectOptions) {
		super(`Redirect to ${options.href}`)
		this.name = routeRedirectErrorName
		this.href = options.href
		this.status = options.status ?? 302
		this.replace = options.replace ?? false
		this.reloadDocument = options.reloadDocument ?? false
		this.options = {
			href: this.href,
			status: this.status,
			replace: this.replace,
			reloadDocument: this.reloadDocument,
		}
	}
}

export class ServiceUnavailableError extends Error {
	readonly status = 503

	constructor(
		message = 'Service temporarily unavailable',
		options?: { cause?: unknown },
	) {
		super(message, { cause: options?.cause })
		this.name = serviceUnavailableErrorName
	}
}

export function routeNotFound(options?: {
	message?: string
	data?: unknown
	cause?: unknown
}): RouteNotFoundError {
	return new RouteNotFoundError(options?.message, {
		data: options?.data,
		cause: options?.cause,
	})
}

export function routeRedirect(
	options: RouteRedirectOptions,
): RouteRedirectError {
	return new RouteRedirectError(options)
}

export function isRouteNotFoundError(
	error: unknown,
): error is RouteNotFoundError {
	if (error instanceof RouteNotFoundError) return true
	if (typeof error !== 'object' || error === null) return false
	if ('name' in error && error.name === routeNotFoundErrorName) return true
	if ('isNotFound' in error && error.isNotFound === true) return true
	if ('status' in error && error.status === 404 && error instanceof Error) {
		return true
	}
	return false
}

export function isRouteRedirectError(
	error: unknown,
): error is RouteRedirectError {
	if (error instanceof RouteRedirectError) return true
	if (typeof error !== 'object' || error === null) return false
	if (
		'name' in error &&
		error.name === routeRedirectErrorName &&
		'href' in error
	) {
		return typeof error.href === 'string'
	}
	return false
}

export function isServiceUnavailableError(
	error: unknown,
): error is ServiceUnavailableError {
	if (error instanceof ServiceUnavailableError) return true
	if (typeof error !== 'object' || error === null) return false
	if ('name' in error && error.name === serviceUnavailableErrorName) return true
	if ('status' in error && error.status === 503 && error instanceof Error) {
		return true
	}
	return false
}

export type ClassifiedRouteError =
	| { kind: 'not-found'; status: 404; error: unknown }
	| { kind: 'permission-denied'; status: 403; error: Error }
	| {
			kind: 'redirect'
			status: number
			redirect: RouteRedirectOptions
			error: unknown
	  }
	| { kind: 'service-unavailable'; status: 503; error: unknown }
	| { kind: 'internal'; status: 500; error: unknown }

/** Distinguish 403, 404, redirect, 503, and 500 outcomes consistently across SSR and client. */
export function classifyRouteError(error: unknown): ClassifiedRouteError {
	if (isRouteRedirectError(error)) {
		return {
			kind: 'redirect',
			status: error.status,
			redirect: error.options,
			error,
		}
	}
	if (isRouteNotFoundError(error)) {
		return { kind: 'not-found', status: 404, error }
	}
	if (isPermissionDeniedError(error)) {
		return { kind: 'permission-denied', status: 403, error }
	}
	if (isServiceUnavailableError(error)) {
		return { kind: 'service-unavailable', status: 503, error }
	}
	return { kind: 'internal', status: 500, error }
}
