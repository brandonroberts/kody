import * as Sentry from '@sentry/cloudflare'
import { env as moduleEnv } from 'cloudflare:workers'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { getEnv } from '#app/env.ts'
import {
	renderInternalServerErrorPage,
	retryHrefFromRequest,
} from '#app/internal-error-page.ts'
import { wasSentryReported } from '#app/sentry-reported-error.ts'
import {
	allowReplicaReads,
	beginD1ReplicaReads,
	d1FreshReadSetCookie,
	installD1ReplicaReads,
	renderWithReplicaReads,
} from '#worker/d1-replica-reads.ts'
import { runWithDeferredWork } from '#worker/deferred-work.ts'
import { runWithRequestContext } from '#worker/request-context.ts'
import {
	deploySkewBuildHeader,
	normalizeDeploySkewBuildId,
} from '#universal/deploy-skew.ts'
import { isRpcRequest } from './server/rpc.ts'

/**
 * Dev server only and opt-in. Production builds replace the condition with
 * `false`, so the binding probe never ships.
 */
const perfProbe =
	import.meta.env.DEV && import.meta.env.VITE_KODY_PERF_PROBE === '1'
		? import('./perf-probe.ts')
		: undefined

type RenderDocument = (
	request: Request,
	env: Env,
	failure?: { status: 403 | 404 | 500 },
	ctx?: Pick<ExecutionContext, 'waitUntil'>,
) => Promise<Response>

/** The same HTTP boundary is used by the origin worker and its contract tests. */
export function createHttpRequestHandler(renderDocument: RenderDocument) {
	return async function handleRequest(
		request: Request,
		env: Env,
		ctx?: Pick<ExecutionContext, 'waitUntil'>,
	) {
		const inRequest = <T>(run: () => Promise<T>) =>
			runWithDeferredWork(
				ctx ? (promise) => ctx.waitUntil(promise) : undefined,
				() => runWithRequestContext(request, run),
			)
		try {
			const bindings = getEnv(env)
			// Document code reads `env` from `cloudflare:workers`, a separate object.
			installD1ReplicaReads(bindings)
			installD1ReplicaReads(moduleEnv)
			const probe = perfProbe ? await perfProbe : undefined
			if (probe && new URL(request.url).pathname === probe.perfProbeDumpPath) {
				return probe.dumpPerfProbe()
			}
			const probeHeadersReady = probe?.startPerfProbe(request, bindings)
			setAuthSessionSecret(bindings.COOKIE_SECRET)
			const response = inRequest(async () => {
				const serverFunction = isRpcRequest(request)
				beginD1ReplicaReads(
					request,
					bindings,
					serverFunction ? 'server-function' : 'page',
				)
				const render = () =>
					renderWithReplicaReads(request, (attempt) =>
						renderDocument(attempt, bindings, undefined, ctx),
					)
				if (serverFunction) {
					if (request.method === 'GET') allowReplicaReads(request)
					const rpcResponse = await render()
					const headers = new Headers(rpcResponse.headers)
					headers.set('Cache-Control', 'private, no-store')
					const buildId = normalizeDeploySkewBuildId(
						(bindings as { APP_BUILD_SHA?: string; APP_COMMIT_SHA?: string })
							.APP_BUILD_SHA ??
							(bindings as { APP_COMMIT_SHA?: string }).APP_COMMIT_SHA,
					)
					if (buildId) headers.set(deploySkewBuildHeader, buildId)
					const freshRead = await d1FreshReadSetCookie(request, bindings)
					if (freshRead) headers.append('Set-Cookie', freshRead)
					return new Response(rpcResponse.body, {
						status: rpcResponse.status,
						statusText: rpcResponse.statusText,
						headers,
					})
				}
				const document = await render()
				const freshRead = await d1FreshReadSetCookie(request, bindings)
				// An upgraded socket has immutable headers.
				if (!freshRead || document.status === 101) return document
				const headers = new Headers(document.headers)
				headers.append('Set-Cookie', freshRead)
				return new Response(document.body, {
					status: document.status,
					statusText: document.statusText,
					headers,
				})
			})
			ctx?.waitUntil(
				response.then(
					() => undefined,
					() => undefined,
				),
			)
			const settled = await response
			probeHeadersReady?.()
			return settled
		} catch (error) {
			console.error('Native app request failed:', error)
			if (!wasSentryReported(error)) {
				try {
					Sentry.captureException(error, {
						tags: {
							surface: 'angular-app-router',
							pathname: new URL(request.url).pathname,
						},
					})
				} catch {
					/* Reporting must not prevent an error response. */
				}
			}
			// Never redispatch a failed request. It may already have committed a write.
			const response = renderInternalServerErrorPage(
				retryHrefFromRequest(request),
			)
			return request.method === 'HEAD'
				? new Response(null, {
						status: response.status,
						headers: response.headers,
					})
				: response
		}
	}
}

export const handleRequest = createHttpRequestHandler(async (...args) => {
	const { renderNativeDocument } = await import('./server.ts')
	return renderNativeDocument(...args)
})
