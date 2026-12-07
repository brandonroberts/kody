import { setAuthSessionSecret } from '#app/auth-session.ts'
import { requestIsDocsAdmin } from '#app/docs-access.ts'
import { getEnv } from '#app/env.ts'
import { loadAccessibleDocDetail } from '#app/handlers/docs.ts'
import { docHref, resolveLegacyDocSlug } from '#universal/docs-nav.ts'
import { listProviderGuides, toGuideSummary } from '#worker/guides/catalog.ts'
import { defineServerFn } from '../rpc.ts'
import { loadDocumentHead, notFound, redirect } from './_context.ts'

export const loadDoc = defineServerFn({
	id: 'docs/loadDoc',
	method: 'GET',
	input: (raw: unknown) => {
		const data = raw as { slug?: unknown; search?: unknown }
		if (
			!data ||
			typeof data.slug !== 'string' ||
			!data.slug ||
			data.slug.includes('/') ||
			data.slug.includes('.')
		) {
			notFound()
		}
		return {
			slug: data.slug,
			search: typeof data.search === 'string' ? data.search : '',
		}
	},
	handler: async (data, ctx) => {
		const alias = resolveLegacyDocSlug(data.slug)
		if (alias.slug !== data.slug) {
			ctx.responseHeaders.set('Cache-Control', 'public, max-age=3600')
			redirect({
				href: `${docHref(alias.slug)}${data.search}${alias.fragment ? `#${alias.fragment}` : ''}`,
				status: 308,
			})
		}
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		ctx.responseHeaders.set('Cache-Control', 'private, no-store')
		const detail = await loadAccessibleDocDetail(
			ctx.request,
			bindings,
			data.slug,
		)
		if (!detail) notFound()
		const { doc } = detail
		return {
			doc,
			head: loadDocumentHead(ctx, 'docDetail', docHref(doc.slug), {
				docDetail: doc,
			}),
		}
	},
})

export const loadDocsConnect = defineServerFn({
	id: 'docs/loadDocsConnect',
	method: 'GET',
	handler: async (_input, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		const data = {
			ok: true as const,
			guides: listProviderGuides().map(toGuideSummary),
		}
		return {
			data,
			isAdmin: await requestIsDocsAdmin(ctx.request, bindings),
			head: loadDocumentHead(ctx, 'docsConnect', '/docs/connect', {
				docsConnect: data,
			}),
		}
	},
})
