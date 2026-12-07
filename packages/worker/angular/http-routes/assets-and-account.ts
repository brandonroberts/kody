import {
	loadAccountMemoriesExport,
	readAccountMemoriesIncludeDeleted,
} from '#app/account-memories-data.ts'
import { readAuthenticatedAppUser } from '#app/authenticated-user.ts'
import { createAccountExportHandler } from '#app/handlers/account-export.ts'
import { createAccountMcpServersOauthCallbackHandler } from '#app/handlers/account-mcp-servers.ts'
import { createAccountPackagesApiHandler } from '#app/handlers/account-packages.ts'
import { createAccountRepoIconHandler } from '#app/handlers/account-repo-icon.ts'
import { handleAdminClientVersions } from '#app/handlers/admin-client-versions.ts'
import { createCommunityDetailOgImageHandler } from '#app/handlers/community-detail.ts'
import { createCommunityIconHandler } from '#app/handlers/community-icon.ts'
import { createCommunityPackageIconHandler } from '#app/handlers/community-package-icon.ts'
import { createIntegrationLogoHandler } from '#app/handlers/integration-logo.ts'
import { createMcpServerLogoHandler } from '#app/handlers/mcp-server-logo.ts'
import { createOrgAvatarHandler } from '#app/handlers/org-avatar.ts'
import {
	createCommunityDetailRawHandler,
	createCommunityPackageRawHandler,
} from '#app/handlers/package-files-raw.ts'
import {
	createCommunityDetailAssetHandler,
	createCommunityPackageAssetHandler,
} from '#app/handlers/package-readme-assets.ts'
import { createProfileAvatarHandler } from '#app/handlers/profile-avatar.ts'
import { createProfileOgImageHandler } from '#app/handlers/profile.ts'
import { createProviderMarkLogoHandler } from '#app/handlers/provider-mark-logo.ts'
import { orgSectionDenial } from '#app/org-request-binding.ts'
import { buildMemoriesExportFilename } from '#universal/memory-export.ts'
import { readOrgSlugFromUrl } from '#universal/org-binding/url.ts'
import { jsonResponse } from '#worker/json-response.ts'
import { loadOrgBindingForSlug } from '#worker/orgs/repo.ts'
import { deriveRequestContext } from '#worker/request-context/request-context.ts'
import {
	decodeSegment,
	decodeSplat,
	type HttpRouteContext,
	methodNotAllowed,
	stripHeadBody,
} from './types.ts'

async function runGetOrHead(
	request: Request,
	run: () => Promise<Response> | Response,
) {
	const method = request.method.toUpperCase()
	if (method !== 'GET' && method !== 'HEAD') {
		return methodNotAllowed(['GET', 'HEAD'], request)
	}
	return stripHeadBody(request, await run())
}

/** Download scope is explicit, never inferred from Referer or a page match. */
export async function handleAccountMemoriesExport(
	request: Request,
	env: Env,
): Promise<Response> {
	const user = await readAuthenticatedAppUser(request, env, {
		resourceRequest: new Request(new URL('/', request.url)),
	})
	if (!user) return jsonResponse({ ok: false, error: 'Unauthorized.' }, 401)
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return jsonResponse({ ok: false, error: 'Method not allowed.' }, 405)
	}
	const url = new URL(request.url)
	let scopedUser = user
	if (url.searchParams.has('org')) {
		const slug = readOrgSlugFromUrl(url)
		const binding = slug
			? await loadOrgBindingForSlug(env.APP_DB, user.mcpUser.userId, slug)
			: null
		if (!binding || orgSectionDenial(binding, 'memories')) {
			return jsonResponse(
				{ ok: false, error: 'Organization unavailable.' },
				404,
			)
		}
		scopedUser = {
			...user,
			request: deriveRequestContext({
				user: user.mcpUser,
				source: { kind: 'session' },
				orgBinding: binding,
			}),
		}
	}
	const payload = await loadAccountMemoriesExport({
		env,
		user: scopedUser,
		includeDeleted: readAccountMemoriesIncludeDeleted(request.url),
	})
	return new Response(
		request.method === 'HEAD' ? null : JSON.stringify(payload, null, 2),
		{
			status: 200,
			headers: {
				'Cache-Control': 'no-store',
				'Content-Disposition': `attachment; filename="${buildMemoriesExportFilename()}"`,
				'Content-Type': 'application/json; charset=utf-8',
			},
		},
	)
}

export async function dispatchAssetsAndAccountRoute({
	request,
	env,
	url,
}: HttpRouteContext): Promise<Response | null> {
	const pathname = url.pathname
	const method = request.method.toUpperCase()

	// Exact account / admin retained endpoints
	switch (pathname) {
		case '/account/export.json':
			return runGetOrHead(request, () =>
				createAccountExportHandler(env)({ request }),
			)
		case '/account/memories-export.json':
			return handleAccountMemoriesExport(request, env)
		case '/account/packages.json':
			if (method !== 'GET' && method !== 'HEAD' && method !== 'POST') {
				return methodNotAllowed(['GET', 'HEAD', 'POST'], request)
			}
			return stripHeadBody(
				request,
				await createAccountPackagesApiHandler(env)({ request }),
			)
		case '/account/mcp-servers/oauth/callback':
			return runGetOrHead(request, () =>
				createAccountMcpServersOauthCallbackHandler(env)({ request }),
			)
		case '/admin/insights/client-versions.json':
			return runGetOrHead(request, () =>
				handleAdminClientVersions(request, env),
			)
	}

	// /account/mcp-servers/logos/:serverId
	const mcpLogoMatch = /^\/account\/mcp-servers\/logos\/([^/]+)$/.exec(pathname)
	if (mcpLogoMatch) {
		const serverId = decodeSegment(mcpLogoMatch[1]!)
		if (!serverId) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createMcpServerLogoHandler(env)({ request, params: { serverId } }),
		)
	}

	// /account/repos/:repoId/icon/:iconCommit
	const repoIconMatch = /^\/account\/repos\/([^/]+)\/icon\/([^/]+)$/.exec(
		pathname,
	)
	if (repoIconMatch) {
		const repoId = decodeSegment(repoIconMatch[1]!)
		const iconCommit = decodeSegment(repoIconMatch[2]!)
		if (!repoId || !iconCommit)
			return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createAccountRepoIconHandler(env)({
				request,
				params: { repoId, iconCommit },
			}),
		)
	}

	// /community/:listingId/raw(/*relativePath)
	const communityRawMatch = /^\/community\/([^/]+)\/raw(?:\/(.*))?$/.exec(
		pathname,
	)
	if (communityRawMatch) {
		const listingId = decodeSegment(communityRawMatch[1]!)
		const relativePath = decodeSplat(communityRawMatch[2] ?? '')
		if (!listingId || relativePath === null) {
			return new Response('Not found', { status: 404 })
		}
		return runGetOrHead(request, () =>
			createCommunityDetailRawHandler(env)({
				request,
				params: { listingId, relativePath },
			}),
		)
	}

	// /community/:listingId/assets(/*relativePath)
	const communityAssetMatch = /^\/community\/([^/]+)\/assets(?:\/(.*))?$/.exec(
		pathname,
	)
	if (communityAssetMatch) {
		const listingId = decodeSegment(communityAssetMatch[1]!)
		const relativePath = decodeSplat(communityAssetMatch[2] ?? '')
		if (!listingId || relativePath === null) {
			return new Response('Not found', { status: 404 })
		}
		return runGetOrHead(request, () =>
			createCommunityDetailAssetHandler(env)({
				params: { listingId, relativePath },
			}),
		)
	}

	// /community/:listingId/icon/:iconCommit
	const communityIconMatch = /^\/community\/([^/]+)\/icon\/([^/]+)$/.exec(
		pathname,
	)
	if (communityIconMatch) {
		const listingId = decodeSegment(communityIconMatch[1]!)
		const iconCommit = decodeSegment(communityIconMatch[2]!)
		if (!listingId || !iconCommit) {
			return new Response('Not found', { status: 404 })
		}
		return runGetOrHead(request, () =>
			createCommunityIconHandler(env)({
				request,
				params: { listingId, iconCommit },
			}),
		)
	}

	// /community/:listingId/og.png
	const communityOgMatch = /^\/community\/([^/]+)\/og\.png$/.exec(pathname)
	if (communityOgMatch) {
		const listingId = decodeSegment(communityOgMatch[1]!)
		if (!listingId) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createCommunityDetailOgImageHandler(env)({
				request,
				params: { listingId },
			}),
		)
	}

	// /@:username/:kodyId/raw/:ref(/*relativePath)
	const pkgRawMatch = /^\/@([^/]+)\/([^/]+)\/raw\/([^/]+)(?:\/(.*))?$/.exec(
		pathname,
	)
	if (pkgRawMatch) {
		const username = decodeSegment(pkgRawMatch[1]!)
		const kodyId = decodeSegment(pkgRawMatch[2]!)
		const ref = decodeSegment(pkgRawMatch[3]!)
		const relativePath = decodeSplat(pkgRawMatch[4] ?? '')
		if (!username || !kodyId || !ref || relativePath === null) {
			return new Response('Not found', { status: 404 })
		}
		return runGetOrHead(request, () =>
			createCommunityPackageRawHandler(env)({
				request,
				params: { username, kodyId, ref, relativePath },
			}),
		)
	}

	// /@:username/:kodyId/assets(/*relativePath)
	const pkgAssetMatch = /^\/@([^/]+)\/([^/]+)\/assets(?:\/(.*))?$/.exec(
		pathname,
	)
	if (pkgAssetMatch) {
		const username = decodeSegment(pkgAssetMatch[1]!)
		const kodyId = decodeSegment(pkgAssetMatch[2]!)
		const relativePath = decodeSplat(pkgAssetMatch[3] ?? '')
		if (!username || !kodyId || relativePath === null) {
			return new Response('Not found', { status: 404 })
		}
		return runGetOrHead(request, () =>
			createCommunityPackageAssetHandler(env)({
				request,
				params: { username, kodyId, relativePath },
			}),
		)
	}

	// /@:username/:kodyId/icon/:iconCommit
	const pkgIconMatch = /^\/@([^/]+)\/([^/]+)\/icon\/([^/]+)$/.exec(pathname)
	if (pkgIconMatch) {
		const username = decodeSegment(pkgIconMatch[1]!)
		const kodyId = decodeSegment(pkgIconMatch[2]!)
		const iconCommit = decodeSegment(pkgIconMatch[3]!)
		if (!username || !kodyId || !iconCommit) {
			return new Response('Not found', { status: 404 })
		}
		return runGetOrHead(request, () =>
			createCommunityPackageIconHandler(env)({
				request,
				params: { username, kodyId, iconCommit },
			}),
		)
	}

	// /integrations/logos/:integrationSlug
	const integrationLogoMatch = /^\/integrations\/logos\/([^/]+)$/.exec(pathname)
	if (integrationLogoMatch) {
		const integrationSlug = decodeSegment(integrationLogoMatch[1]!)
		if (!integrationSlug) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createIntegrationLogoHandler(env)({
				request,
				params: { integrationSlug },
			}),
		)
	}

	// /integrations/provider-marks/:slug
	const providerMarkMatch = /^\/integrations\/provider-marks\/([^/]+)$/.exec(
		pathname,
	)
	if (providerMarkMatch) {
		const slug = decodeSegment(providerMarkMatch[1]!)
		if (!slug) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createProviderMarkLogoHandler(env)({ params: { slug } }),
		)
	}

	// /orgs/:orgSlug/avatar/:hash.:ext
	const orgAvatarMatch = /^\/orgs\/([^/]+)\/avatar\/([^/]+)$/.exec(pathname)
	if (orgAvatarMatch) {
		const orgSlug = decodeSegment(orgAvatarMatch[1]!)
		const file = decodeSegment(orgAvatarMatch[2]!)
		if (!orgSlug || !file) return new Response(null, { status: 404 })
		const fileMatch = /^(.+)\.([^.]+)$/.exec(file)
		if (!fileMatch) return new Response(null, { status: 404 })
		return runGetOrHead(request, () =>
			createOrgAvatarHandler(env)({
				request,
				params: { orgSlug, hash: fileMatch[1]!, ext: fileMatch[2]! },
			}),
		)
	}

	// /profiles/:username/avatar/:hash.:ext
	const profileAvatarMatch = /^\/profiles\/([^/]+)\/avatar\/([^/]+)$/.exec(
		pathname,
	)
	if (profileAvatarMatch) {
		const username = decodeSegment(profileAvatarMatch[1]!)
		const file = decodeSegment(profileAvatarMatch[2]!)
		if (!username || !file) return new Response(null, { status: 404 })
		const fileMatch = /^(.+)\.([^.]+)$/.exec(file)
		if (!fileMatch) return new Response(null, { status: 404 })
		return runGetOrHead(request, () =>
			createProfileAvatarHandler(env)({
				request,
				params: { username, hash: fileMatch[1]!, ext: fileMatch[2]! },
			}),
		)
	}

	// /profiles/:username/og.png
	const profileOgMatch = /^\/profiles\/([^/]+)\/og\.png$/.exec(pathname)
	if (profileOgMatch) {
		const username = decodeSegment(profileOgMatch[1]!)
		if (!username) return new Response('Not found', { status: 404 })
		return runGetOrHead(request, () =>
			createProfileOgImageHandler(env)({ request, params: { username } }),
		)
	}

	return null
}
