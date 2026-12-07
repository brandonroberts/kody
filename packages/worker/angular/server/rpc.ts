import * as Sentry from '@sentry/cloudflare'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { getEnv } from '#app/env.ts'
import { loadResolvedRequestAuth } from '#app/request-auth-cache.ts'
import { wasSentryReported } from '#app/sentry-reported-error.ts'
import { allowReplicaReads } from '#worker/d1-replica-reads.ts'
import {
	deploySkewBuildHeader,
	normalizeDeploySkewBuildId,
} from '#universal/deploy-skew.ts'
import {
	isPermissionDeniedError,
	PermissionDeniedError,
	toPermissionDeniedPayload,
} from '#universal/permission-denied.ts'

export { PermissionDeniedError }

export const RPC_BASE_PATH = '/_rpc'
export const DOCUMENT_ACTOR_META_NAME = 'kody-document-actor'
export const DOCUMENT_ACTOR_HEADER = 'x-kody-document-actor'
export const DOCUMENT_DESTINATION_HEADER = 'x-kody-document-destination'
export const RPC_REDIRECT_HEADER = 'X-Kody-Rpc-Redirect'
export const RPC_PROTOCOL_HEADER = 'x-kody-rpc'

export type RpcMethod = 'GET' | 'POST'

export type RpcValidator<TInput> = {
	parse(value: unknown): TInput
}

export type RpcHandlerContext = {
	request: Request
	env: Env
	responseHeaders: Headers
	allowReplicaReads: () => void
}

export type ServerFnDefinition<TInput = void, TOutput = unknown> = {
	id: string
	method: RpcMethod
	input?: RpcValidator<TInput> | ((raw: unknown) => TInput)
	/**
	 * Opt-in D1 replica reads for POST handlers that only read.
	 * GET handlers automatically opt into D1 replica reads.
	 */
	replicaReads?: boolean
	/**
	 * Skip X-Kody-Document-Actor verification for endpoints that explicitly
	 * operate outside a bound document session.
	 */
	skipDocumentActorCheck?: boolean
	handler: (input: TInput, ctx: RpcHandlerContext) => Promise<TOutput> | TOutput
}

export type ServerFnHandle<TInput = void, TOutput = unknown> = {
	readonly id: string
	readonly method: RpcMethod
	readonly definition: ServerFnDefinition<TInput, TOutput>
	invoke(
		input: TInput,
		ctx: { request: Request; env: Env; responseHeaders?: Headers },
	): Promise<TOutput>
}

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

export class RpcError extends Error {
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

export class RpcRedirectError extends Error {
	readonly redirect: RpcRedirectPayload

	constructor(input: {
		href: string
		status?: number
		reloadDocument?: boolean
		replace?: boolean
	}) {
		super(`RPC redirect to ${input.href}`)
		this.name = 'RpcRedirectError'
		this.redirect = {
			href: input.href,
			status: input.status ?? 302,
			reloadDocument: input.reloadDocument ?? false,
			replace: input.replace ?? false,
		}
	}
}

export function isRpcRedirectError(error: unknown): error is RpcRedirectError {
	return (
		error instanceof RpcRedirectError ||
		(error instanceof Error &&
			error.name === 'RpcRedirectError' &&
			'redirect' in error)
	)
}

export function deserializeRpcError(payload: SerializedRpcError): Error {
	if (
		payload.name === 'PermissionDeniedError' ||
		payload.code === 'PERMISSION_DENIED'
	) {
		return new PermissionDeniedError(payload.message, {
			permission: payload.permission ?? null,
		})
	}
	return new RpcError(payload.message, {
		status: payload.status,
		code: payload.code,
		data: payload.data,
	})
}

export function isRpcRequest(request: Request): boolean {
	const { pathname } = new URL(request.url)
	return pathname === RPC_BASE_PATH || pathname.startsWith(`${RPC_BASE_PATH}/`)
}

type RegisteredServerFn = ServerFnDefinition<never, unknown>

const serverFnRegistry = new Map<string, RegisteredServerFn>()

export function registerServerFn<TInput = void, TOutput = unknown>(
	fnOrDef:
		| ServerFnDefinition<TInput, TOutput>
		| ServerFnHandle<TInput, TOutput>,
): ServerFnDefinition<TInput, TOutput> {
	const def = 'definition' in fnOrDef ? fnOrDef.definition : fnOrDef
	if (!def.id || def.id.startsWith('/') || def.id.endsWith('/')) {
		throw new Error(`Invalid server function id: "${def.id}"`)
	}
	serverFnRegistry.set(def.id, def as unknown as RegisteredServerFn)
	return def
}

export function getRegisteredServerFn(
	id: string,
): RegisteredServerFn | undefined {
	return serverFnRegistry.get(id)
}

export function listRegisteredServerFns(): ReadonlyArray<string> {
	return Array.from(serverFnRegistry.keys())
}

export function clearServerFnRegistry(): void {
	serverFnRegistry.clear()
}

export function defineServerFn<TInput = void, TOutput = unknown>(
	definition: ServerFnDefinition<TInput, TOutput>,
): ServerFnHandle<TInput, TOutput> {
	registerServerFn(definition)
	return {
		id: definition.id,
		method: definition.method,
		definition,
		invoke(input, ctx) {
			return invokeServerFnDirect(definition, input, ctx)
		},
	}
}

function validateInput<TInput>(
	definition: ServerFnDefinition<TInput, unknown>,
	raw: unknown,
): TInput {
	if (!definition.input) return raw as TInput
	try {
		if (typeof definition.input === 'function') {
			return definition.input(raw)
		}
		return definition.input.parse(raw)
	} catch (error) {
		const message = error instanceof Error ? error.message : 'Invalid RPC input'
		throw new RpcError(message, {
			status: 400,
			code: 'INVALID_INPUT',
			cause: error,
		})
	}
}

export function parseDocumentActor(value: string): string | null {
	let actor: unknown
	try {
		actor = JSON.parse(value)
	} catch {
		throw new RpcError('Invalid document identity', {
			status: 400,
			code: 'INVALID_DOCUMENT_ACTOR',
		})
	}
	if (actor !== null && (typeof actor !== 'string' || !actor)) {
		throw new RpcError('Invalid document identity', {
			status: 400,
			code: 'INVALID_DOCUMENT_ACTOR',
		})
	}
	return actor
}

export function verifyDocumentActor(input: {
	headers: Headers
	actor: string | null
	requestUrl: string
}): void {
	const expected = input.headers.get(DOCUMENT_ACTOR_HEADER)
	if (expected === null) return
	const actor = parseDocumentActor(expected)
	const destination = input.headers.get(DOCUMENT_DESTINATION_HEADER)
	if (
		!destination ||
		!destination.startsWith('/') ||
		destination.startsWith('//') ||
		// oxlint-disable-next-line eslint/no-control-regex -- Intentionally reject ASCII control characters and spaces in destination paths.
		/[\\\u0000-\u0020\u007f]/.test(destination) ||
		new URL(destination, input.requestUrl).origin !==
			new URL(input.requestUrl).origin
	) {
		throw new RpcError('Invalid document destination', {
			status: 400,
			code: 'INVALID_DOCUMENT_DESTINATION',
		})
	}
	if (actor !== input.actor) {
		throw new RpcRedirectError({
			href: destination,
			status: 302,
			reloadDocument: true,
			replace: true,
		})
	}
}

function verifyRpcCsrf(request: Request): void {
	const url = new URL(request.url)
	const secFetchSite = request.headers
		.get('Sec-Fetch-Site')
		?.trim()
		.toLowerCase()
	const origin = request.headers.get('Origin')?.trim()

	if (secFetchSite) {
		const allowed =
			request.method === 'GET' ? ['same-origin', 'none'] : ['same-origin']
		if (!allowed.includes(secFetchSite)) {
			throw new RpcError('Cross-origin RPC request rejected', {
				status: 403,
				code: 'CSRF_REJECTED',
			})
		}
	}

	if (origin) {
		if (origin !== url.origin) {
			throw new RpcError('Cross-origin RPC request rejected', {
				status: 403,
				code: 'CSRF_REJECTED',
			})
		}
		return
	}

	if (request.method !== 'GET' && !secFetchSite) {
		// Require explicit same-origin proof on state-changing RPC calls.
		const hasRpcMarker = request.headers.get(RPC_PROTOCOL_HEADER) === '1'
		if (!hasRpcMarker) {
			throw new RpcError('Missing origin metadata on RPC request', {
				status: 403,
				code: 'CSRF_REJECTED',
			})
		}
	}
}

function stampRpcHeaders(headers: Headers, env: Env): void {
	headers.set('Content-Type', 'application/json; charset=utf-8')
	headers.set('Cache-Control', 'private, no-store')
	const vary = headers.get('Vary')
	if (!vary || !vary.toLowerCase().includes('cookie')) {
		headers.append('Vary', 'Cookie')
	}
	const buildId = normalizeDeploySkewBuildId(
		(env as { APP_BUILD_SHA?: string; APP_COMMIT_SHA?: string })
			.APP_BUILD_SHA ?? (env as { APP_COMMIT_SHA?: string }).APP_COMMIT_SHA,
	)
	if (buildId) {
		headers.set(deploySkewBuildHeader, buildId)
	}
}

function jsonRpcResponse(
	body: RpcResponseEnvelope,
	status: number,
	headers: Headers,
	env: Env,
): Response {
	stampRpcHeaders(headers, env)
	return new Response(JSON.stringify(body), { status, headers })
}

async function readRpcRawInput(
	request: Request,
	method: RpcMethod,
): Promise<unknown> {
	if (method === 'GET') {
		const encoded = new URL(request.url).searchParams.get('input')
		if (encoded === null || encoded === '') return undefined
		try {
			return JSON.parse(encoded)
		} catch (error) {
			throw new RpcError('Malformed JSON in input query parameter', {
				status: 400,
				code: 'INVALID_JSON',
				cause: error,
			})
		}
	}
	const text = await request.text()
	if (!text.trim()) return undefined
	let parsed: unknown
	try {
		parsed = JSON.parse(text)
	} catch (error) {
		throw new RpcError('Malformed JSON in RPC request body', {
			status: 400,
			code: 'INVALID_JSON',
			cause: error,
		})
	}
	if (
		typeof parsed === 'object' &&
		parsed !== null &&
		!Array.isArray(parsed) &&
		'input' in parsed
	) {
		return (parsed as { input: unknown }).input
	}
	return parsed
}

/**
 * Direct in-process invocation used by Angular SSR resolvers/loaders.
 * Skips HTTP transport & CSRF headers while preserving input validation,
 * D1 replica-read opt-in, and typed errors/redirects.
 */
export async function invokeServerFnDirect<TInput = void, TOutput = unknown>(
	fnOrId:
		| string
		| ServerFnDefinition<TInput, TOutput>
		| ServerFnHandle<TInput, TOutput>,
	input: TInput,
	ctx: { request: Request; env: Env; responseHeaders?: Headers },
): Promise<TOutput> {
	const definition =
		typeof fnOrId === 'string'
			? getRegisteredServerFn(fnOrId)
			: 'definition' in fnOrId
				? fnOrId.definition
				: fnOrId
	if (!definition) {
		throw new RpcError(`Unknown server function: ${String(fnOrId)}`, {
			status: 404,
			code: 'RPC_NOT_FOUND',
		})
	}
	const responseHeaders = ctx.responseHeaders ?? new Headers()
	if (definition.method === 'GET' || definition.replicaReads) {
		allowReplicaReads(ctx.request)
	}
	const fn = definition as RegisteredServerFn
	const validated = validateInput(fn, input)
	return (await fn.handler(validated, {
		request: ctx.request,
		env: ctx.env,
		responseHeaders,
		allowReplicaReads: () => allowReplicaReads(ctx.request),
	})) as TOutput
}

/**
 * HTTP dispatcher for `/_rpc/:id`.
 * Enforces CSRF, method matching, X-Kody-Document-Actor verification,
 * Zod/custom input validation, D1 replica reads, PermissionDeniedError
 * serialization, X-Kody-Build, and `Cache-Control: private, no-store`.
 */
export async function dispatchRpcRequest(
	request: Request,
	env: Env,
): Promise<Response> {
	const responseHeaders = new Headers()
	const bindings = getEnv(env)
	try {
		verifyRpcCsrf(request)

		const url = new URL(request.url)
		const rawId = url.pathname.slice(`${RPC_BASE_PATH}/`.length)
		if (!rawId) {
			throw new RpcError('Missing server function id', {
				status: 404,
				code: 'RPC_NOT_FOUND',
			})
		}
		let id: string
		try {
			id = decodeURIComponent(rawId)
		} catch {
			throw new RpcError('Invalid server function id encoding', {
				status: 400,
				code: 'INVALID_RPC_ID',
			})
		}

		const definition = getRegisteredServerFn(id)
		if (!definition) {
			throw new RpcError(`Unknown server function: ${id}`, {
				status: 404,
				code: 'RPC_NOT_FOUND',
			})
		}

		const method = request.method.toUpperCase()
		if (method !== definition.method) {
			responseHeaders.set('Allow', definition.method)
			throw new RpcError(`Method ${method} not allowed for RPC "${id}"`, {
				status: 405,
				code: 'METHOD_NOT_ALLOWED',
			})
		}

		if (
			!definition.skipDocumentActorCheck &&
			request.headers.has(DOCUMENT_ACTOR_HEADER)
		) {
			setAuthSessionSecret(bindings.COOKIE_SECRET)
			const { user } = await loadResolvedRequestAuth(request, bindings)
			verifyDocumentActor({
				headers: request.headers,
				requestUrl: request.url,
				actor:
					user && !user.accountSuspended && !user.accountDeleting
						? user.mcpUser.userId
						: null,
			})
		}

		if (definition.method === 'GET' || definition.replicaReads) {
			allowReplicaReads(request)
		}

		const rawInput = await readRpcRawInput(request, definition.method)
		const validated = validateInput(definition, rawInput)

		const data = await definition.handler(validated, {
			request,
			env: bindings,
			responseHeaders,
			allowReplicaReads: () => allowReplicaReads(request),
		})

		return jsonRpcResponse({ ok: true, data }, 200, responseHeaders, bindings)
	} catch (error) {
		if (isRpcRedirectError(error)) {
			responseHeaders.set(RPC_REDIRECT_HEADER, '1')
			return jsonRpcResponse(
				{ ok: false, redirect: error.redirect },
				200,
				responseHeaders,
				bindings,
			)
		}

		if (error instanceof Response) {
			const location = error.headers.get('Location')
			if (error.status >= 300 && error.status < 400 && location) {
				responseHeaders.set(RPC_REDIRECT_HEADER, '1')
				return jsonRpcResponse(
					{
						ok: false,
						redirect: {
							href: location,
							status: error.status,
							reloadDocument: false,
							replace: false,
						},
					},
					200,
					responseHeaders,
					bindings,
				)
			}
			const headers = new Headers(error.headers)
			stampRpcHeaders(headers, bindings)
			return new Response(error.body, {
				status: error.status,
				statusText: error.statusText,
				headers,
			})
		}

		if (isPermissionDeniedError(error)) {
			const payload = toPermissionDeniedPayload(error)
			return jsonRpcResponse(
				{
					ok: false,
					error: {
						name: 'PermissionDeniedError',
						code: 'PERMISSION_DENIED',
						status: 403,
						message: payload.message,
						permission: payload.permission,
					},
				},
				403,
				responseHeaders,
				bindings,
			)
		}

		if (error instanceof RpcError) {
			return jsonRpcResponse(
				{
					ok: false,
					error: {
						name: error.name,
						code: error.code,
						status: error.status,
						message: error.message,
						...(error.data !== undefined ? { data: error.data } : {}),
					},
				},
				error.status,
				responseHeaders,
				bindings,
			)
		}

		if (!wasSentryReported(error)) {
			try {
				Sentry.captureException(error, {
					tags: {
						surface: 'angular-rpc',
						pathname: new URL(request.url).pathname,
					},
				})
			} catch {
				/* Reporting must not prevent an error response. */
			}
		}

		return jsonRpcResponse(
			{
				ok: false,
				error: {
					name: 'RpcError',
					code: 'INTERNAL_ERROR',
					status: 500,
					message: 'Internal server error',
				},
			},
			500,
			responseHeaders,
			bindings,
		)
	}
}
