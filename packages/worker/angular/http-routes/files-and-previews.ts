import { z } from 'zod'
import {
	defaultFileAssetSettings,
	fileAssetPolicy,
	inlineFileType,
	parseFileRange,
	signedAssetRouteToken,
} from '#universal/file-assets.ts'
import { detectFileMediaType } from '#universal/file-viewers.ts'
import { fileIdSchema } from '#universal/files.ts'
import {
	htmlPreviewBootstrap,
	htmlPreviewCsp,
	htmlPreviewPermissions,
} from '#universal/html-preview.ts'
import {
	officePreviewHtml,
	officePreviewPermissions,
	officePreviewPolicy,
} from '#universal/office-preview.ts'
import {
	getAuthSessionExpiresAtMs,
	readParsedAuthSession,
} from '#app/auth-session.ts'
import { websiteCapabilityContext } from '#app/website-capability.ts'
import { fileCollaborationEnabled } from '#worker/files/feature.ts'
import {
	connectFileCollaboration,
	getFileAsset,
} from '#worker/files/service.ts'
import {
	decodeSegment,
	type HttpRouteContext,
	methodNotAllowed,
	resolveWebsiteReadContext,
} from './types.ts'

const sharedFileScopeSchema = z.object({
	orgSlug: z.string().regex(/^[a-zA-Z0-9_-]+$/),
	rootId: fileIdSchema,
	token: z.string().regex(/^[a-f0-9]{64}$/),
	itemId: fileIdSchema,
})

const signedAssetPayloadSchema = z.object({
	expiresAt: z.number().int(),
	revisionId: fileIdSchema,
})

async function handleFileAsset(
	request: Request,
	env: Env,
	url: URL,
	params: { orgSlug: string; fileId: string },
): Promise<Response> {
	const id = fileIdSchema.safeParse(params.fileId)
	const revision = fileIdSchema
		.optional()
		.safeParse(url.searchParams.get('revision') ?? undefined)
	if (
		!id.success ||
		!revision.success ||
		!/^[a-zA-Z0-9_-]+$/.test(params.orgSlug)
	) {
		return new Response('Not found', { status: 404 })
	}
	try {
		const context = await resolveWebsiteReadContext(request, env, {
			scope: { orgSlug: params.orgSlug, requireMembership: false },
		})
		if (!(await fileCollaborationEnabled(context.env, context.user.request))) {
			return new Response('File unavailable', {
				status: 404,
				headers: { 'Cache-Control': 'private, no-store' },
			})
		}
		const ctx = websiteCapabilityContext(context)
		const {
			file,
			revision: current,
			range,
			object,
		} = await getFileAsset(
			ctx,
			id.data,
			revision.data,
			request.headers.get('Range'),
			request.method === 'HEAD',
		)
		const type = detectFileMediaType(file.name, file.mediaType)
		const headers = new Headers({
			'Content-Type': type,
			'Cache-Control': 'private, no-store',
			'Accept-Ranges': 'bytes',
			'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': fileAssetPolicy(type),
			'X-Frame-Options': 'SAMEORIGIN',
			'X-Kody-File-Asset': '1',
			'Referrer-Policy': 'no-referrer',
		})
		if (context.setCookie) headers.append('Set-Cookie', context.setCookie)
		headers.set(
			'Content-Disposition',
			`${url.searchParams.get('download') === 'true' || !inlineFileType(type) ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.name).replaceAll("'", '%27')}`,
		)
		if (range === false) {
			headers.set('Content-Range', `bytes */${current.bytes}`)
			return new Response(null, { status: 416, headers })
		}
		const length = range ? range.length : current.bytes
		headers.set('Content-Length', String(length))
		if (range) {
			headers.set(
				'Content-Range',
				`bytes ${range.offset}-${range.offset + range.length - 1}/${current.bytes}`,
			)
		}
		const body = request.method === 'HEAD' ? null : object!.body
		return new Response(body, { status: range ? 206 : 200, headers })
	} catch {
		return new Response('File unavailable', {
			status: 404,
			headers: { 'Cache-Control': 'private, no-store' },
		})
	}
}

async function resolveSignedAsset(
	env: Env,
	params: z.infer<typeof sharedFileScopeSchema>,
	signature: string | null,
) {
	if (
		!signature ||
		signature.length > 512 ||
		params.rootId !== params.itemId ||
		env.FILES_COLLABORATION_ENABLED === 'false'
	) {
		throw new Error('File unavailable.')
	}
	const [
		{ getOrgBySlug, isOrgActive },
		{ ownerIdFromStored },
		{ openSignedAsset },
		{ fileStoreRpc },
		{ fileLinkEnabled },
		{ loadFileAncestors },
	] = await Promise.all([
		import('#worker/orgs/repo.ts'),
		import('@kody-internal/shared/owner-person-ids.ts'),
		import('#worker/files/public-links.ts'),
		import('#worker/files/client.ts'),
		import('#worker/files/feature.ts'),
		import('#worker/files/tree-access.ts'),
	])
	const org = await getOrgBySlug(env.APP_DB, params.orgSlug)
	if (
		!org ||
		!(await isOrgActive(env.APP_DB, org.id)) ||
		!(await fileLinkEnabled(env, org.id))
	) {
		throw new Error('File unavailable.')
	}
	const ownerId = ownerIdFromStored(org.id)
	const payload = signedAssetPayloadSchema.parse(
		JSON.parse(await openSignedAsset(env, ownerId, params.itemId, signature)),
	)
	if (payload.expiresAt <= Date.now()) throw new Error('File unavailable.')
	const store = fileStoreRpc(env, ownerId)
	const ancestors = await loadFileAncestors(
		(id) => store.metadata(ownerId, id),
		params.itemId,
	)
	const file = ancestors.get(params.itemId)
	if (!file || [...ancestors.values()].some((ancestor) => ancestor.trashedAt)) {
		throw new Error('File unavailable.')
	}
	const revision = await store.revision(ownerId, file.id, payload.revisionId)
	if (!revision) throw new Error('File unavailable.')
	return {
		ownerId,
		file: { ...file, revisionId: revision.id, revisions: [revision] },
	}
}

async function handlePublicFileAsset(
	request: Request,
	env: Env,
	url: URL,
	params: { orgSlug: string; rootId: string; token: string; itemId: string },
): Promise<Response> {
	const parsed = sharedFileScopeSchema.safeParse(params)
	if (!parsed.success) return new Response('Not found', { status: 404 })
	const [
		{ publicFileScope },
		{ fileBlobKey },
		{ fileObjectReader },
		{ fileStoreRpc },
	] = await Promise.all([
		import('#worker/files/public-links.ts'),
		import('#worker/files/object-keys.ts'),
		import('#worker/files/object-storage.ts'),
		import('#worker/files/client.ts'),
	])
	try {
		const query = url.searchParams
		const signed = params.token === signedAssetRouteToken
		const publicAsset = !signed && query.get('asset') === '1'
		const result = signed
			? await resolveSignedAsset(env, parsed.data, query.get('signature'))
			: await publicFileScope(
					env,
					params.orgSlug,
					params.rootId,
					params.token,
					params.itemId,
				)
		const file = result.file
		const revision = file.revisions.find(
			(candidate) => candidate.id === file.revisionId,
		)
		if (!revision) throw new Error('Not found')
		const range = parseFileRange(request.headers.get('Range'), revision.bytes)
		const type = detectFileMediaType(file.name, file.mediaType)
		const settings =
			signed || publicAsset
				? ((await fileStoreRpc(env, result.ownerId).assetSettings(
						result.ownerId,
						file.id,
					)) ?? defaultFileAssetSettings)
				: defaultFileAssetSettings
		const headers = new Headers({
			'Content-Type': type,
			'Cache-Control': 'private, no-store',
			'Referrer-Policy': 'no-referrer',
			'X-Content-Type-Options': 'nosniff',
			'Content-Security-Policy': fileAssetPolicy(type),
			'X-Kody-File-Asset': '1',
			'Accept-Ranges': 'bytes',
		})
		const download =
			query.get('download') === 'true' ||
			settings.disposition === 'attachment' ||
			!inlineFileType(type)
		headers.set(
			'Content-Disposition',
			`${download ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
		)
		if (range === false) {
			headers.set('Content-Range', `bytes */${revision.bytes}`)
			return new Response(null, { status: 416, headers })
		}
		if (range) {
			headers.set(
				'Content-Range',
				`bytes ${range.offset}-${range.offset + range.length - 1}/${revision.bytes}`,
			)
		}
		headers.set('Content-Length', String(range ? range.length : revision.bytes))
		const object =
			request.method === 'HEAD'
				? null
				: await fileObjectReader(env, result.ownerId).get(
						fileBlobKey(result.ownerId, file.id, revision.id),
						range ? { range } : undefined,
					)
		if (request.method !== 'HEAD' && !object) throw new Error('Not found')
		if (signed || publicAsset) {
			headers.set('Access-Control-Allow-Origin', '*')
			headers.set(
				'Access-Control-Expose-Headers',
				'Accept-Ranges, Content-Disposition, Content-Range',
			)
		}
		if (publicAsset) {
			headers.set('Cache-Control', settings.cacheControl)
		}
		return new Response(object?.body ?? null, {
			status: range ? 206 : 200,
			headers,
		})
	} catch {
		return new Response('Shared file unavailable.', {
			status: 404,
			headers: { 'Cache-Control': 'private, no-store' },
		})
	}
}

async function handleFileCollaboration(
	request: Request,
	env: Env,
	url: URL,
	params: { orgSlug: string; fileId: string },
): Promise<Response> {
	if (
		request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
		request.headers.get('Origin') !== url.origin
	) {
		return new Response('Invalid connection', { status: 403 })
	}
	const parsed = z
		.object({
			orgSlug: z.string().regex(/^[a-zA-Z0-9_-]+$/),
			fileId: fileIdSchema,
			sessionId: fileIdSchema,
		})
		.safeParse({ ...params, sessionId: url.searchParams.get('session') })
	if (!parsed.success) return new Response('Not found', { status: 404 })
	try {
		const context = await resolveWebsiteReadContext(request, env, {
			scope: { orgSlug: params.orgSlug, requireMembership: false },
		})
		const parsedSession = await readParsedAuthSession(request)
		if (!parsedSession?.issuedAt) throw new Error('Session expired.')
		return await connectFileCollaboration(
			websiteCapabilityContext(context),
			params.fileId,
			parsed.data.sessionId,
			{
				issuedAt: parsedSession.issuedAt,
				expiresAt: getAuthSessionExpiresAtMs({
					rememberMe: parsedSession.session.rememberMe,
					issuedAt: parsedSession.issuedAt,
				}),
			},
		)
	} catch {
		return new Response('File unavailable', {
			status: 403,
			headers: { 'Cache-Control': 'private, no-store' },
		})
	}
}

function handleOfficePreview(
	request: Request,
	url: URL,
	params: { orgSlug: string; kind: string },
): Response {
	const script = url.searchParams.get('script') ?? ''
	const match =
		/^(?:\/(?:__start|__ng)\/[a-f0-9]{40})?\/office-viewers\/(docx|xlsx|pptx)-[a-f0-9]{12}\.js$/.exec(
			script,
		)
	if (
		!match ||
		match[1] !== params.kind ||
		!/^[a-zA-Z0-9_-]+$/.test(params.orgSlug)
	) {
		return new Response('Not found', { status: 404 })
	}
	const body =
		request.method === 'HEAD' ? null : officePreviewHtml(url.origin, script)
	return new Response(body, {
		headers: {
			'Content-Type': 'text/html; charset=utf-8',
			'Content-Security-Policy': officePreviewPolicy(url.origin, script),
			'Permissions-Policy': officePreviewPermissions,
			'Cache-Control': 'private, no-store',
			'Referrer-Policy': 'no-referrer',
			'X-Content-Type-Options': 'nosniff',
			'X-Kody-Office-Preview': '1',
		},
	})
}

function handleHtmlPreview(
	request: Request,
	url: URL,
	params: { orgSlug: string },
): Response {
	if (!/^[a-zA-Z0-9_-]+$/.test(params.orgSlug)) {
		return new Response('Not found', { status: 404 })
	}
	const body =
		request.method === 'HEAD' ? null : htmlPreviewBootstrap(url.origin)
	return new Response(body, {
		headers: {
			'Content-Type': 'text/html; charset=utf-8',
			'Cache-Control': 'private, no-store',
			'Content-Security-Policy': htmlPreviewCsp,
			'Permissions-Policy': htmlPreviewPermissions,
			'Referrer-Policy': 'no-referrer',
			'X-Content-Type-Options': 'nosniff',
			'X-Kody-Isolated-Preview': '1',
		},
	})
}

export async function dispatchFilesAndPreviewsRoute({
	request,
	env,
	url,
}: HttpRouteContext): Promise<Response | null> {
	const pathname = url.pathname
	const method = request.method.toUpperCase()

	// /file-assets/:orgSlug/:fileId
	const fileAssetMatch = /^\/file-assets\/([^/]+)\/([^/]+)$/.exec(pathname)
	if (fileAssetMatch) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		const orgSlug = decodeSegment(fileAssetMatch[1]!)
		const fileId = decodeSegment(fileAssetMatch[2]!)
		if (!orgSlug || !fileId) return new Response('Not found', { status: 404 })
		return handleFileAsset(request, env, url, { orgSlug, fileId })
	}

	// /shared-file-assets/:orgSlug/:rootId/:token/:itemId
	const sharedAssetMatch =
		/^\/shared-file-assets\/([^/]+)\/([^/]+)\/([^/]+)\/([^/]+)$/.exec(pathname)
	if (sharedAssetMatch) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		const orgSlug = decodeSegment(sharedAssetMatch[1]!)
		const rootId = decodeSegment(sharedAssetMatch[2]!)
		const token = decodeSegment(sharedAssetMatch[3]!)
		const itemId = decodeSegment(sharedAssetMatch[4]!)
		if (!orgSlug || !rootId || !token || !itemId) {
			return new Response('Not found', { status: 404 })
		}
		return handlePublicFileAsset(request, env, url, {
			orgSlug,
			rootId,
			token,
			itemId,
		})
	}

	// /file-session/:orgSlug/:fileId (101 WebSocket upgrade)
	const fileSessionMatch = /^\/file-session\/([^/]+)\/([^/]+)$/.exec(pathname)
	if (fileSessionMatch) {
		if (method !== 'GET') return methodNotAllowed(['GET'], request)
		const orgSlug = decodeSegment(fileSessionMatch[1]!)
		const fileId = decodeSegment(fileSessionMatch[2]!)
		if (!orgSlug || !fileId) return new Response('Not found', { status: 404 })
		return handleFileCollaboration(request, env, url, { orgSlug, fileId })
	}

	// /office-preview/:orgSlug/:kind
	const officePreviewMatch = /^\/office-preview\/([^/]+)\/([^/]+)$/.exec(
		pathname,
	)
	if (officePreviewMatch) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		const orgSlug = decodeSegment(officePreviewMatch[1]!)
		const kind = decodeSegment(officePreviewMatch[2]!)
		if (!orgSlug || !kind) return new Response('Not found', { status: 404 })
		return handleOfficePreview(request, url, { orgSlug, kind })
	}

	// /html-preview/:orgSlug
	const htmlPreviewMatch = /^\/html-preview\/([^/]+)$/.exec(pathname)
	if (htmlPreviewMatch) {
		if (method !== 'GET' && method !== 'HEAD') {
			return methodNotAllowed(['GET', 'HEAD'], request)
		}
		const orgSlug = decodeSegment(htmlPreviewMatch[1]!)
		if (!orgSlug) return new Response('Not found', { status: 404 })
		return handleHtmlPreview(request, url, { orgSlug })
	}

	return null
}
