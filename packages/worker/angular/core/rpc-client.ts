/**
 * Typed RPC client matching `#angular/server/rpc.ts` (`/_rpc/:id`).
 *
 * - On SSR: invokes server functions directly in-process via `DIRECT_RPC_INVOKER`
 *   (or `ServerRpcInvoker` token) with ZERO loopback fetch and ZERO server-only
 *   static imports in client bundles.
 * - On the browser: sends `GET /_rpc/:id?input=...` or `POST /_rpc/:id` with
 *   `x-kody-rpc: 1`, `X-Kody-Document-Actor`, and `X-Kody-Document-Destination`
 *   headers through `fetchWithDeploySkewCheck`.
 * - Deserializes `PermissionDeniedError`, `RouteNotFoundError`,
 *   `ServiceUnavailableError`, `RouteRedirectError`, and `RpcClientError`.
 */

import { inject, InjectionToken, PLATFORM_ID } from '@angular/core'
import { isPlatformServer } from '@angular/common'
import { PermissionDeniedError } from '#universal/permission-denied.ts'
import { fetchWithDeploySkewCheck } from './deploy-skew-client.ts'
import {
	RouteNotFoundError,
	RouteRedirectError,
	ServiceUnavailableError,
} from './route-errors.ts'
import {
	documentActorHeader,
	documentDestinationHeader,
	readDocumentActor,
} from './session-identity.ts'

export type RpcMethod = 'GET' | 'POST'

export type SerializedRpcError = {
	name: string
	code: string
	status: number
	message: string
	permission?: string | null
	data?: unknown
}

export type RpcRedirectPayload = {
	href: string
	status: number
	reloadDocument: boolean
	replace: boolean
}

export type RpcResponseEnvelope<T = unknown> =
	| { ok: true; data: T }
	| { ok: false; redirect: RpcRedirectPayload }
	| { ok: false; error: SerializedRpcError }

export const RPC_BASE_PATH = '/_rpc'
export const RPC_REDIRECT_HEADER = 'X-Kody-Rpc-Redirect'
export const RPC_PROTOCOL_HEADER = 'x-kody-rpc'

export type DirectRpcInvoker = <TInput = unknown, TOutput = unknown>(
	id: string,
	input: TInput,
) => Promise<TOutput>

/**
 * Provided by the server app config (`app.config.server.ts` / `server.ts`) so
 * SSR resolvers and loaders invoke `#angular/server/rpc.ts` handlers directly
 * in-process via `invokeServerFnDirect` without any loopback `fetch`.
 */
export const DIRECT_RPC_INVOKER = new InjectionToken<DirectRpcInvoker>(
	'KODY_DIRECT_RPC_INVOKER',
)

/**
 * Optional provider returning the current or pending destination path
 * (`pathname + search + hash`) for the `X-Kody-Document-Destination` header.
 */
export const RPC_DESTINATION_PROVIDER = new InjectionToken<() => string>(
	'KODY_RPC_DESTINATION_PROVIDER',
)

export class RpcClientError extends Error {
	readonly status: number
	readonly code: string
	readonly data?: unknown

	constructor(
		message: string,
		options?: {
			status?: number
			code?: string
			data?: unknown
			cause?: unknown
		},
	) {
		super(message, { cause: options?.cause })
		this.name = 'RpcError'
		this.status = options?.status ?? 500
		this.code = options?.code ?? 'RPC_ERROR'
		this.data = options?.data
	}
}

export type RpcCallOptions = {
	signal?: AbortSignal
	/** Override `X-Kody-Document-Destination` (defaults to current/pending location). */
	destination?: string
	/** Skip attaching `X-Kody-Document-Actor` / `X-Kody-Document-Destination`. */
	skipDocumentActor?: boolean
	/** Custom fetch implementation (primarily for tests). */
	fetch?: typeof fetch
	/** Direct in-process invoker override (primarily for SSR/tests). */
	directInvoker?: DirectRpcInvoker
	/** Custom document for reading `<meta name="kody:actor">` (primarily for tests). */
	document?: Pick<Document, 'querySelector'> | null
}

/** Normalize errors thrown by direct SSR invocation or wire deserialization. */
export function normalizeRpcThrownError(error: unknown): Error {
	if (error instanceof RouteRedirectError) return error
	if (
		typeof error === 'object' &&
		error !== null &&
		'name' in error &&
		error.name === 'RpcRedirectError' &&
		'redirect' in error &&
		typeof error.redirect === 'object' &&
		error.redirect !== null
	) {
		const redirect = error.redirect as RpcRedirectPayload
		return new RouteRedirectError({
			href: redirect.href,
			status: redirect.status,
			reloadDocument: redirect.reloadDocument,
			replace: redirect.replace,
		})
	}
	if (error instanceof PermissionDeniedError) return error
	if (error instanceof RouteNotFoundError) return error
	if (error instanceof ServiceUnavailableError) return error
	if (
		error instanceof Error &&
		'status' in error &&
		typeof error.status === 'number'
	) {
		if (error.status === 404) {
			return new RouteNotFoundError(error.message, {
				data: 'data' in error ? error.data : undefined,
				cause: error,
			})
		}
		if (error.status === 503) {
			return new ServiceUnavailableError(error.message, { cause: error })
		}
	}
	return error instanceof Error ? error : new Error(String(error))
}

/** Reconstruct typed client errors from an RPC error envelope. */
export function deserializeClientRpcError(payload: SerializedRpcError): Error {
	if (
		payload.name === 'PermissionDeniedError' ||
		payload.code === 'PERMISSION_DENIED' ||
		payload.status === 403
	) {
		if (
			payload.name === 'PermissionDeniedError' ||
			payload.code === 'PERMISSION_DENIED'
		) {
			return new PermissionDeniedError(payload.message, {
				permission: payload.permission ?? null,
			})
		}
	}
	if (payload.status === 404 || payload.code === 'NOT_FOUND') {
		return new RouteNotFoundError(payload.message, { data: payload.data })
	}
	if (payload.status === 503 || payload.code === 'SERVICE_UNAVAILABLE') {
		return new ServiceUnavailableError(payload.message)
	}
	return new RpcClientError(payload.message, {
		status: payload.status,
		code: payload.code,
		data: payload.data,
	})
}

let pendingDestination: string | null = null
let serverDirectRpcInvokerResolver: (() => DirectRpcInvoker | null) | null =
	null

/**
 * Register a server-only per-request resolver (e.g. backed by `AsyncLocalStorage`
 * in `angular/server.ts`) so `callRpc` and `createRpcClient` invoked outside
 * Angular's synchronous DI context (such as TanStack Query `queryFn`s) still
 * execute handlers directly in-process during SSR with zero loopback fetch.
 */
export function setServerDirectRpcInvokerResolver(
	resolver: (() => DirectRpcInvoker | null) | null,
): void {
	serverDirectRpcInvokerResolver = resolver
}

/** Track the active destination href while an Angular Router navigation is in flight. */
export function setRpcNavigationDestination(href: string | null): void {
	pendingDestination = href
}

/** Read the current browser destination (`pathname + search + hash`). */
export function currentRpcDestination(): string {
	if (pendingDestination) return pendingDestination
	if (typeof window !== 'undefined' && window.location) {
		return `${window.location.pathname}${window.location.search}${window.location.hash}`
	}
	return '/'
}

/**
 * Low-level RPC invocation matching `#angular/server/rpc.ts` (`/_rpc/:id`).
 * Uses `options.directInvoker` or the server-registered per-request resolver
 * in-process during SSR (zero loopback fetch), otherwise uses browser `fetch`
 * wrapped by `fetchWithDeploySkewCheck`.
 */
export async function callRpc<TInput = void, TOutput = unknown>(
	id: string,
	method: RpcMethod,
	input: TInput,
	options: RpcCallOptions = {},
): Promise<TOutput> {
	const directInvoker =
		options.directInvoker ?? serverDirectRpcInvokerResolver?.() ?? null
	if (directInvoker) {
		try {
			return await directInvoker<TInput, TOutput>(id, input)
		} catch (error) {
			throw normalizeRpcThrownError(error)
		}
	}

	const encodedId = encodeURIComponent(id)
	let url = `${RPC_BASE_PATH}/${encodedId}`
	const headers = new Headers()
	headers.set('Accept', 'application/json')
	headers.set(RPC_PROTOCOL_HEADER, '1')

	if (
		!options.skipDocumentActor &&
		(options.document !== undefined
			? options.document
			: typeof document !== 'undefined')
	) {
		const actor = readDocumentActor(options.document)
		const destination = options.destination ?? currentRpcDestination()
		headers.set(documentActorHeader, actor)
		headers.set(documentDestinationHeader, destination)
	}

	const init: RequestInit = {
		method,
		headers,
		credentials: 'same-origin',
		signal: options.signal,
	}

	if (method === 'GET') {
		if (input !== undefined) {
			url = `${url}?input=${encodeURIComponent(JSON.stringify(input))}`
		}
	} else {
		headers.set('Content-Type', 'application/json')
		init.body = JSON.stringify(input === undefined ? {} : { input })
	}

	const response = await fetchWithDeploySkewCheck(
		url,
		init,
		options.fetch ?? fetch,
	)

	let envelope: RpcResponseEnvelope<TOutput>
	try {
		envelope = (await response.json()) as RpcResponseEnvelope<TOutput>
	} catch (error) {
		if (!response.ok) {
			throw new RpcClientError(
				`RPC "${id}" failed with status ${response.status}`,
				{
					status: response.status,
					code: 'INVALID_RESPONSE',
					cause: error,
				},
			)
		}
		throw new RpcClientError(`RPC "${id}" returned invalid JSON`, {
			status: response.status,
			code: 'INVALID_RESPONSE',
			cause: error,
		})
	}

	if (envelope.ok) {
		return envelope.data
	}

	if ('redirect' in envelope) {
		throw new RouteRedirectError({
			href: envelope.redirect.href,
			status: envelope.redirect.status,
			reloadDocument: envelope.redirect.reloadDocument,
			replace: envelope.redirect.replace,
		})
	}

	throw deserializeClientRpcError(envelope.error)
}

export type RpcClientFn<TInput = void, TOutput = unknown> = {
	readonly id: string
	readonly method: RpcMethod
	(options: {
		data: TInput
		signal?: AbortSignal
		destination?: string
		skipDocumentActor?: boolean
		directInvoker?: DirectRpcInvoker
		fetch?: typeof fetch
		document?: Pick<Document, 'querySelector'> | null
	}): Promise<TOutput>
}

/**
 * Create a typed client caller for a server function registered on `/_rpc/:id`.
 * Compatible with `createPageQuery`'s `({ data, signal }) => Promise<TData>` signature.
 *
 * When invoked inside an Angular injection context during SSR, it automatically
 * resolves `DIRECT_RPC_INVOKER` so no loopback `fetch` is ever performed.
 */
export function createRpcClient<TInput = void, TOutput = unknown>(descriptor: {
	id: string
	method: RpcMethod
	skipDocumentActor?: boolean
}): RpcClientFn<TInput, TOutput> {
	const caller = (options: {
		data: TInput
		signal?: AbortSignal
		destination?: string
		skipDocumentActor?: boolean
		directInvoker?: DirectRpcInvoker
		fetch?: typeof fetch
		document?: Pick<Document, 'querySelector'> | null
	}): Promise<TOutput> => {
		return callRpc<TInput, TOutput>(
			descriptor.id,
			descriptor.method,
			options.data,
			{
				signal: options.signal,
				destination: options.destination,
				skipDocumentActor:
					options.skipDocumentActor ?? descriptor.skipDocumentActor,
				directInvoker: options.directInvoker,
				fetch: options.fetch,
				document: options.document,
			},
		)
	}
	return Object.assign(caller, {
		id: descriptor.id,
		method: descriptor.method,
	})
}

/**
 * Inject an RPC caller bound to the current Angular injector's `DIRECT_RPC_INVOKER`
 * (on SSR) and `RPC_DESTINATION_PROVIDER` (on browser).
 */
export function injectRpcCaller() {
	const platformId = inject(PLATFORM_ID)
	const directInvoker = inject(DIRECT_RPC_INVOKER, { optional: true })
	const destinationProvider = inject(RPC_DESTINATION_PROVIDER, {
		optional: true,
	})
	const isServer = isPlatformServer(platformId)

	return {
		isServer,
		call<TInput = void, TOutput = unknown>(
			id: string,
			method: RpcMethod,
			input: TInput,
			options: Omit<RpcCallOptions, 'directInvoker'> = {},
		): Promise<TOutput> {
			const resolvedInvoker = isServer
				? (directInvoker ?? serverDirectRpcInvokerResolver?.() ?? undefined)
				: undefined
			if (isServer && !resolvedInvoker) {
				throw new RpcClientError(
					`DIRECT_RPC_INVOKER is not provided during SSR for RPC "${id}"`,
					{ status: 500, code: 'MISSING_SSR_INVOKER' },
				)
			}
			return callRpc<TInput, TOutput>(id, method, input, {
				...options,
				destination: options.destination ?? destinationProvider?.(),
				directInvoker: resolvedInvoker,
			})
		},
		bind<TInput = void, TOutput = unknown>(descriptor: {
			id: string
			method: RpcMethod
			skipDocumentActor?: boolean
		}) {
			return (options: { data: TInput; signal?: AbortSignal }) =>
				callRpc<TInput, TOutput>(
					descriptor.id,
					descriptor.method,
					options.data,
					{
						signal: options.signal,
						skipDocumentActor: descriptor.skipDocumentActor,
						destination: destinationProvider?.(),
						directInvoker: isServer
							? (directInvoker ??
								serverDirectRpcInvokerResolver?.() ??
								undefined)
							: undefined,
					},
				)
		},
	}
}
