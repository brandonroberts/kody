import { z } from 'zod'
import {
	callCapabilityAsWebsite,
	websiteCapabilityContext,
} from '#app/website-capability.ts'
import { getStaticRegistry } from '#mcp/capabilities/registry.ts'
import { fileStorageUsageSchema } from '#universal/file-storage.ts'
import {
	fileAccessSchema,
	fileCreateSchema,
	fileDocumentSchema,
	fileIdSchema,
	fileManageSchema,
	fileMetadataSchema,
	fileWriteOutputSchema,
	fileWriteSchema,
} from '#universal/files.ts'
import { fileCollaborationEnabled } from '#worker/files/feature.ts'
import { getFile } from '#worker/files/service.ts'
import { defineServerFn } from '../rpc.ts'
import {
	loadDocumentHead,
	loadScopedCollection,
	notFound,
	withWebsiteMutation,
	withWebsiteRead,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const listSchema = z.object({
	files: z.array(fileMetadataSchema.extend({ access: fileAccessSchema })),
	can_create: z.boolean(),
	writes_enabled: z.boolean(),
	storage: fileStorageUsageSchema,
})
const getSchema = z.object({
	file: fileDocumentSchema,
	access: fileAccessSchema,
})

async function callFileCapability(
	input: Parameters<typeof websiteCapabilityContext>[0],
	name: string,
	args: Record<string, unknown>,
) {
	const capability = (await getStaticRegistry()).capabilityMap[name]
	if (!capability) throw new Error(`Missing capability ${name}`)
	return callCapabilityAsWebsite(input, capability, args)
}

async function previewFile(
	input: Parameters<typeof websiteCapabilityContext>[0],
	fileId: string,
	revisionId?: string,
) {
	if (!(await fileCollaborationEnabled(input.env, input.user.request))) {
		notFound()
	}
	return getSchema.parse(
		await getFile(websiteCapabilityContext(input), fileId, revisionId, {
			streamBinary: true,
		}),
	)
}

export const readFilePreview = defineServerFn({
	id: 'files/readFilePreview',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		fileId: fileIdSchema,
		revisionId: fileIdSchema.optional(),
	}),
	handler: async (data, ctx) =>
		withWebsiteRead(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			(context) => previewFile(context, data.fileId, data.revisionId),
		),
})

export const loadFilesPage = defineServerFn({
	id: 'files/loadFilesPage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		fileId: fileIdSchema.optional(),
		includeTrash: z.literal(true).optional(),
	}),
	handler: async (data, ctx) => {
		const path = `/@${data.orgSlug}/-/files`
		const {
			bindings: env,
			request,
			user,
		} = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'files',
			returnTo:
				path +
				(data.fileId
					? `?file=${data.fileId}`
					: data.includeTrash
						? '?trash=1'
						: ''),
		})
		if (!(await fileCollaborationEnabled(env, user.request))) notFound()
		const input = { env, request, user }
		const [files, selected] = await Promise.all([
			callFileCapability(input, 'fileList', {
				include_trash: data.includeTrash,
			}),
			data.fileId ? previewFile(input, data.fileId) : null,
		])
		const list = listSchema.parse(files)
		return {
			...list,
			canManageStorage: user.request.membership?.role === 'owner',
			personId: user.request.actor?.userId ?? user.mcpUser.userId,
			collaborationEnabled: true,
			files: list.files.filter((file) => !file.trashedAt),
			trashed: list.files.filter((file) => file.trashedAt),
			embeds: [] as Array<z.infer<typeof fileDocumentSchema>>,
			selected,
			orgSlug: data.orgSlug,
			head: loadDocumentHead(ctx, 'orgFiles', path),
		}
	},
})

export const saveFile = defineServerFn({
	id: 'files/saveFile',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		input: z.union([
			fileWriteSchema.extend({
				restore_revision_id: fileIdSchema.optional(),
			}),
			fileCreateSchema,
		]),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			async (context) => {
				let input = data.input
				if ('restore_revision_id' in input && input.restore_revision_id) {
					const source = getSchema.parse(
						await callFileCapability(context, 'fileGet', {
							file_id: input.file_id,
							revision_id: input.restore_revision_id,
						}),
					)
					input = {
						...input,
						content: source.file.content,
						encoding: source.file.encoding,
						media_type: source.file.mediaType,
					}
				}
				const capabilityName = 'file_id' in input ? 'fileWrite' : 'fileCreate'
				return fileWriteOutputSchema.parse(
					await callFileCapability(context, capabilityName, input),
				)
			},
		),
})

export const manageWorkspaceFile = defineServerFn({
	id: 'files/manageWorkspaceFile',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		input: fileManageSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			(context) => callFileCapability(context, 'fileManage', data.input),
		),
})

export const readFileRevision = defineServerFn({
	id: 'files/readFileRevision',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		fileId: fileIdSchema,
		revisionId: fileIdSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteRead(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			(context) => previewFile(context, data.fileId, data.revisionId),
		),
})

export const readFileHistory = defineServerFn({
	id: 'files/readFileHistory',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		fileId: fileIdSchema,
	}),
	handler: async (data, ctx) =>
		withWebsiteRead(
			ctx,
			{ scope: { orgSlug: data.orgSlug, requireMembership: false } },
			(context) =>
				callFileCapability(context, 'fileHistory', { file_id: data.fileId }),
		),
})
