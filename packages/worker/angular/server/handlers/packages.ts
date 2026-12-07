import { z } from 'zod'
import {
	lockAccountPackage,
	unlockAccountPackage,
} from '#app/account-package-publish-lock.ts'
import { setAuthSessionSecret } from '#app/auth-session.ts'
import { getEnv } from '#app/env.ts'
import {
	loadAccessiblePackageFilesData,
	loadCommunityPackageFilesData,
} from '#app/package-files-data.ts'
import { createMcpCallerContext } from '#mcp/context.ts'
import {
	listCatalogSkills,
	loadCallerSkillsCatalog,
} from '#mcp/skills/skills-catalog.ts'
import { defineServerFn } from '../rpc.ts'
import {
	loadDocumentHead,
	loadScopedCollection,
	notFound,
	withWebsiteMutation,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)

export const loadPackageFiles = defineServerFn({
	id: 'packages/loadPackageFiles',
	method: 'GET',
	input: z.union([
		z.object({
			listingId: z.string().min(1),
			selectedPath: z.string().default(''),
			ref: z.string().optional(),
		}),
		z.object({
			username: z.string().min(1),
			kodyId: z.string().min(1),
			filePath: z.string().optional(),
			selectedPath: z.string().optional(),
			ref: z.string().optional(),
		}),
	]),
	handler: async (data, ctx) => {
		const bindings = getEnv(ctx.env)
		setAuthSessionSecret(bindings.COOKIE_SECRET)
		const result =
			'listingId' in data
				? await loadCommunityPackageFilesData({
						env: bindings,
						request: ctx.request,
						listingId: data.listingId,
						selectedPath: data.selectedPath,
						ref: data.ref,
					})
				: await loadAccessiblePackageFilesData({
						env: bindings,
						request: ctx.request,
						username: data.username,
						kodyId: data.kodyId,
						selectedPath: data.selectedPath ?? data.filePath ?? '',
						ref: data.ref,
					})
		if (!result) notFound()
		return result
	},
})

export const lockPackage = defineServerFn({
	id: 'packages/lockPackage',
	method: 'POST',
	input: z.object({ packageId: z.string().trim().min(1) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await lockAccountPackage({ ...context, ...data })
			return result.data
		}),
})

export const unlockPackage = defineServerFn({
	id: 'packages/unlockPackage',
	method: 'POST',
	input: z.object({ packageId: z.string().trim().min(1) }),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const result = await unlockAccountPackage({ ...context, ...data })
			return result.data
		}),
})

export const setPackageVisibility = defineServerFn({
	id: 'packages/setPackageVisibility',
	method: 'POST',
	input: z.object({
		packageId: z.string().trim().min(1),
		visibility: z.enum(['private', 'public']),
		confirmName: z.string().default(''),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const { setAccountPackageVisibility } =
				await import('#app/account-package-visibility.ts')
			const result = await setAccountPackageVisibility({
				...context,
				...data,
			})
			return result.data
		}),
})

export const deletePackage = defineServerFn({
	id: 'packages/deletePackage',
	method: 'POST',
	input: z.object({
		packageId: z.string().trim().min(1),
		confirmName: z.string().default(''),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async (context) => {
			const { deleteAccountPackage } =
				await import('#app/account-package-delete.ts')
			const result = await deleteAccountPackage({ ...context, ...data })
			return result.data
		}),
})

export const loadSkillsPage = defineServerFn({
	id: 'packages/loadSkillsPage',
	method: 'GET',
	input: z.object({ orgSlug: orgSlugSchema }),
	handler: async (data, ctx) => {
		const pathname = `/@${data.orgSlug}/-/skills`
		const { bindings, request, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'skills',
			returnTo: pathname,
		})
		const callerContext = {
			...createMcpCallerContext({
				baseUrl: new URL(request.url).origin,
				user: user.mcpUser,
				source: { kind: 'session' },
			}),
			request: user.request,
		}
		const catalog = await loadCallerSkillsCatalog({
			env: bindings,
			callerContext,
			failOnError: true,
		})
		const skills = listCatalogSkills(catalog).map(
			({ package: pkg, skill }) => ({
				uri: skill.uri,
				name: skill.name,
				description: skill.frontmatter.description,
				packageName: pkg.index.kodyId,
				packageId: pkg.packageId,
				commit: pkg.index.publishedCommit,
				files: skill.resources.map((file) => ({
					uri: file.uri,
					path: file.relativePath,
					size: file.size,
				})),
			}),
		)
		return {
			skills,
			head: loadDocumentHead(ctx, 'orgPackages', pathname),
		}
	},
})
