import { z } from 'zod'
import {
	createWebsiteRepository,
	loadDefaultRepositoryOwner,
	loadRepositoryCreateOptions,
} from '#app/handlers/repository-create.ts'
import {
	loadOrgRepositoriesData,
	loadOrgRepositoryCounts as loadOrgRepositoryCountsData,
} from '#app/org-repositories-data.ts'
import { orgSectionDenial } from '#app/org-request-binding.ts'
import { routes } from '#universal/routes.ts'
import { defineServerFn } from '../rpc.ts'
import {
	loadDocumentHead,
	loadOrgManagementContext,
	loadScopedCollection,
	notFound,
	withWebsiteMutation,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)

export const loadOrgRepositories = defineServerFn({
	id: 'repos/loadOrgRepositories',
	method: 'GET',
	input: z.object({
		slug: orgSlugSchema,
		query: z.string().default(''),
		limit: z.number().int().positive().max(100).optional(),
		includeSignifierCounts: z.boolean().optional(),
	}),
	handler: async (data, ctx) => {
		const input = await loadOrgManagementContext(ctx, data.slug, 'repositories')
		if (orgSectionDenial(input.binding, 'repositories')) notFound()
		return loadOrgRepositoriesData({
			...input,
			query: data.query,
			limit: data.limit,
			includeSignifierCounts: data.includeSignifierCounts,
		})
	},
})

export const loadOrgRepositoryCounts = defineServerFn({
	id: 'repos/loadOrgRepositoryCounts',
	method: 'GET',
	input: z.object({
		slug: orgSlugSchema,
		packageSlugs: z.array(z.string().min(1).max(200)).min(1).max(48),
	}),
	handler: async (data, ctx) => {
		const input = await loadOrgManagementContext(ctx, data.slug, 'repositories')
		if (orgSectionDenial(input.binding, 'repositories')) notFound()
		return loadOrgRepositoryCountsData({
			...input,
			packageSlugs: data.packageSlugs,
		})
	},
})

export const loadRepositoryCreatePage = defineServerFn({
	id: 'repos/loadRepositoryCreatePage',
	method: 'GET',
	input: z.object({ orgSlug: orgSlugSchema }),
	handler: async (data, ctx) => {
		const pathname = routes.orgRepositoryNew.href({ orgSlug: data.orgSlug })
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'repositories',
			returnTo: pathname,
		})
		const owner = await loadDefaultRepositoryOwner({
			env: bindings,
			request,
			user,
		})
		return {
			owner,
			head: loadDocumentHead(ctx, 'orgRepositoryNew', pathname),
		}
	},
})

export const loadRepositoryOwners = defineServerFn({
	id: 'repos/loadRepositoryOwners',
	method: 'GET',
	input: z.object({ orgSlug: orgSlugSchema }),
	handler: async (data, ctx) => {
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'repositories',
			returnTo: routes.orgRepositoryNew.href({ orgSlug: data.orgSlug }),
		})
		return loadRepositoryCreateOptions({ env: bindings, request, user })
	},
})

export const createRepository = defineServerFn({
	id: 'repos/createRepository',
	method: 'POST',
	input: z.object({
		ownerSlug: orgSlugSchema,
		name: z.string().trim().min(1).max(100),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) =>
			createWebsiteRepository({
				...context,
				ownerSlug: data.ownerSlug,
				name: data.name,
			}),
		),
})
