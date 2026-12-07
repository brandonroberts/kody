import type { z } from 'zod'
import {
	createPageQuery,
	createRpcClient,
	type DirectRpcInvoker,
	type injectRpcCaller,
	type RpcClientFn,
} from '#angular/core/index.ts'

export type BoundRpcCaller = ReturnType<typeof injectRpcCaller>

/** Invoke a typed `RpcClientFn` through an injected Angular RPC caller without losing `TInput`/`TOutput`. */
export function callFilesRpc<TInput, TOutput>(
	rpc: BoundRpcCaller,
	client: RpcClientFn<TInput, TOutput>,
	data: TInput,
	signal?: AbortSignal,
): Promise<TOutput> {
	return rpc.call<TInput, TOutput>(client.id, client.method, data, { signal })
}
import type { ResolvedDocumentHead } from '#universal/document-head.ts'
import type { FileAssetSettings } from '#universal/file-assets.ts'
import type {
	CommentCommand,
	FileComment,
	FileThread,
	RoomSnapshot,
} from '#universal/file-collaboration.ts'
import type { FilePermission } from '#universal/file-permissions.ts'
import type {
	FileStorageConfig,
	fileStorageStatusSchema,
	fileStorageUsageSchema,
} from '#universal/file-storage.ts'
import type {
	fileAccessSchema,
	fileCreateSchema,
	fileDocumentSchema,
	fileManageSchema,
	FileMetadata,
	FileRevision,
	fileWriteOutputSchema,
	fileWriteSchema,
} from '#universal/files.ts'

export type FileAccess = z.infer<typeof fileAccessSchema>
export type FileDocument = z.infer<typeof fileDocumentSchema>
export type FileListItem = FileMetadata & { access: FileAccess }
export type FileStorageUsage = z.infer<typeof fileStorageUsageSchema>
export type FileStorageStatus = z.infer<typeof fileStorageStatusSchema>
export type FileWriteOutput = z.infer<typeof fileWriteOutputSchema>
export type FileManageInput = z.infer<typeof fileManageSchema>
export type FileCreateInput = z.infer<typeof fileCreateSchema>
export type FileWriteInput = z.infer<typeof fileWriteSchema> & {
	restore_revision_id?: string
}

export type LoadFilesPageInput = {
	orgSlug: string
	fileId?: string
	includeTrash?: true
}

export type SelectedFilePreview = {
	file: FileDocument
	access: FileAccess
}

export type FilesPagePayload = {
	files: Array<FileListItem>
	trashed: Array<FileListItem>
	embeds: Array<FileDocument>
	selected: SelectedFilePreview | null
	can_create: boolean
	writes_enabled: boolean
	storage: FileStorageUsage
	canManageStorage: boolean
	personId: string
	collaborationEnabled: boolean
	orgSlug: string
	head?: ResolvedDocumentHead
}

export type ReadFilePreviewInput = {
	orgSlug: string
	fileId: string
	revisionId?: string
}

export type SaveFileInput = {
	orgSlug: string
	input: FileWriteInput | FileCreateInput
}

export type ManageWorkspaceFileInput = {
	orgSlug: string
	input: FileManageInput
}

export type ReadFileRevisionInput = {
	orgSlug: string
	fileId: string
	revisionId: string
}

export type ReadFileHistoryInput = {
	orgSlug: string
	fileId: string
}

export type FileHistoryPayload = {
	revisions: Array<FileRevision>
	nextCursor?: string | null
}

// ---------- Core RPCs matching #angular/server/handlers/files.ts ----------

export const loadFilesPageRpc = createRpcClient<
	LoadFilesPageInput,
	FilesPagePayload
>({
	id: 'files/loadFilesPage',
	method: 'GET',
})

export const readFilePreviewRpc = createRpcClient<
	ReadFilePreviewInput,
	SelectedFilePreview
>({
	id: 'files/readFilePreview',
	method: 'GET',
})

export const saveFileRpc = createRpcClient<SaveFileInput, FileWriteOutput>({
	id: 'files/saveFile',
	method: 'POST',
})

export const manageWorkspaceFileRpc = createRpcClient<
	ManageWorkspaceFileInput,
	{ ok?: boolean; file?: FileMetadata }
>({
	id: 'files/manageWorkspaceFile',
	method: 'POST',
})

export const readFileRevisionRpc = createRpcClient<
	ReadFileRevisionInput,
	SelectedFilePreview
>({
	id: 'files/readFileRevision',
	method: 'GET',
})

export const readFileHistoryRpc = createRpcClient<
	ReadFileHistoryInput,
	FileHistoryPayload
>({
	id: 'files/readFileHistory',
	method: 'GET',
})

// ---------- Collaboration & Comments RPCs ----------

export type ReadFileCollaborationInput = {
	orgSlug: string
	fileId: string
	cursor?: string
}

export type SendFileCommentInput = {
	orgSlug: string
	fileId: string
	command: CommentCommand
}

export type SendFileCommentOutput = {
	sequence: number
	replayed: boolean
	threads: Array<FileThread>
	comments: Array<FileComment>
	nextCursor: string | null
	commentCursors: Record<string, string | null>
}

export type ReadFileThreadCommentsInput = {
	orgSlug: string
	fileId: string
	threadId: string
	cursor?: string
}

export type ReadFileThreadCommentsOutput = {
	comments: Array<FileComment>
	nextCursor: string | null
}

export const readFileCollaborationRpc = createRpcClient<
	ReadFileCollaborationInput,
	RoomSnapshot
>({
	id: 'files/readFileCollaboration',
	method: 'GET',
})

export const sendFileCommentRpc = createRpcClient<
	SendFileCommentInput,
	SendFileCommentOutput
>({
	id: 'files/sendFileComment',
	method: 'POST',
})

export const readFileThreadCommentsRpc = createRpcClient<
	ReadFileThreadCommentsInput,
	ReadFileThreadCommentsOutput
>({
	id: 'files/readFileThreadComments',
	method: 'GET',
})

// ---------- Permissions, Sharing, Invites & Storage RPCs ----------

export type FileCollaboratorGrant = {
	id: string
	subjectType: 'org' | 'team' | 'user'
	subjectId: string
	kind: 'org' | 'team' | 'member' | 'outside'
	label: string
	secondaryLabel?: string | null
	preset: 'read' | 'contribute' | 'manage' | 'use' | null
	permissions: Array<FilePermission>
}

export type PendingFileInvitation = {
	id: string
	inviteeEmail: string | null
	inviteeUsername: string | null
	preset: string | null
	expiresAt: string
}

export type FilePermissionsPayload = {
	file: FileMetadata
	access: {
		read: boolean
		write: boolean
		comment: boolean
		manage: boolean
	}
	direct: {
		collaborators: Array<FileCollaboratorGrant>
		candidates?: Array<{
			subjectType: 'org' | 'team' | 'user'
			subjectId: string
			label: string
			secondaryLabel?: string | null
		}>
	} | null
	ancestors: Array<{
		id: string
		name: string
		restricted: boolean
		grants: Array<FileCollaboratorGrant>
	}>
	invites: Array<PendingFileInvitation>
	publicLink?: {
		enabled: boolean
		url: string | null
	} | null
	publicVia?: { id: string; name: string } | null
	assetSettings?: FileAssetSettings | null
	isPersonalOrg?: boolean
}

export type ChangeFileCollaboratorInput = {
	orgSlug: string
	fileId: string
	subjectType: 'org' | 'team' | 'user'
	subjectId: string
	action: 'set' | 'remove'
	preset?: 'read' | 'contribute' | 'manage'
	permissions?: Array<FilePermission>
}

export type ShareFileInput = {
	orgSlug: string
	fileId: string
	recipient: string
	preset: 'read' | 'contribute' | 'manage'
}

export type ShareFileOutput = {
	ok: boolean
	inviteUrl?: string | null
	message?: string
}

export type RevokeFileInvitationInput = {
	orgSlug: string
	fileId: string
	inviteId: string
}

export type SetFilePublicLinkInput = {
	orgSlug: string
	fileId: string
	enabled: boolean
}

export type SetFilePublicLinkOutput = {
	enabled: boolean
	url: string | null
}

export type ConfigureFileAssetInput = {
	orgSlug: string
	fileId: string
	settings: FileAssetSettings
}

export type CreateSignedFileAssetInput = {
	orgSlug: string
	fileId: string
	ttlSeconds?: number
}

export type CreateSignedFileAssetOutput = {
	url: string
	expiresAt: string
}

export const readFilePermissionsRpc = createRpcClient<
	{ orgSlug: string; fileId: string },
	FilePermissionsPayload
>({
	id: 'files/readFilePermissions',
	method: 'GET',
})

export const changeFileCollaboratorRpc = createRpcClient<
	ChangeFileCollaboratorInput,
	{ ok: boolean }
>({
	id: 'files/changeFileCollaborator',
	method: 'POST',
})

export const shareFileRpc = createRpcClient<ShareFileInput, ShareFileOutput>({
	id: 'files/shareFile',
	method: 'POST',
})

export const revokeFileInvitationRpc = createRpcClient<
	RevokeFileInvitationInput,
	{ ok: boolean }
>({
	id: 'files/revokeFileInvitation',
	method: 'POST',
})

export const setFilePublicLinkRpc = createRpcClient<
	SetFilePublicLinkInput,
	SetFilePublicLinkOutput
>({
	id: 'files/setFilePublicLink',
	method: 'POST',
})

export const configureFileAssetRpc = createRpcClient<
	ConfigureFileAssetInput,
	FileAssetSettings
>({
	id: 'files/configureFileAsset',
	method: 'POST',
})

export const createSignedFileAssetRpc = createRpcClient<
	CreateSignedFileAssetInput,
	CreateSignedFileAssetOutput
>({
	id: 'files/createSignedFileAsset',
	method: 'POST',
})

// ---------- Storage Settings RPCs ----------

export const readFileStorageRpc = createRpcClient<
	{ orgSlug: string },
	FileStorageStatus
>({
	id: 'files/readFileStorage',
	method: 'GET',
})

export const readFileStorageCredentialsRpc = createRpcClient<
	{ orgSlug: string },
	Array<string>
>({
	id: 'files/readFileStorageCredentials',
	method: 'GET',
})

export const setFileStorageRpc = createRpcClient<
	{ orgSlug: string; configuration: FileStorageConfig | null },
	FileStorageStatus
>({
	id: 'files/setFileStorage',
	method: 'POST',
})

// ---------- Invite Acceptance & Public Shared Files RPCs ----------

export type FileInvitationOffer =
	| {
			ok: true
			name: string
			orgSlug: string
			preset: 'read' | 'contribute' | 'manage' | string
			accepted: boolean
			href: string
	  }
	| {
			ok: false
			message: string
	  }

export type AcceptFileInvitationOutput =
	| { ok: true; href: string }
	| { ok: false; message: string }

export const loadFileInvitationRpc = createRpcClient<
	{ token: string },
	FileInvitationOffer
>({
	id: 'files/loadFileInvitation',
	method: 'GET',
})

export const acceptFileInvitationRpc = createRpcClient<
	{ token: string },
	AcceptFileInvitationOutput
>({
	id: 'files/acceptFileInvitation',
	method: 'POST',
})

export type PublicFileItem = {
	id: string
	name: string
	mediaType: string
	parentId?: string
	encoding?: 'utf8' | 'base64'
	content?: string
}

export type LoadPublicFileInput = {
	orgSlug: string
	rootId: string
	token: string
	itemId?: string
}

export type LoadPublicFileOutput =
	| {
			ok: true
			file: {
				id: string
				name: string
				mediaType: string
				parentId?: string
				encoding?: 'utf8' | 'base64'
				content: string
			}
			files: Array<PublicFileItem>
	  }
	| {
			ok: false
	  }

export const loadPublicFileRpc = createRpcClient<
	LoadPublicFileInput,
	LoadPublicFileOutput
>({
	id: 'files/loadPublicFile',
	method: 'GET',
	skipDocumentActor: true,
})

export type PublicFileCopyScope = {
	orgSlug: string
	rootId: string
	token: string
	itemId: string
}

export type PreparePublicFileCopyOutput = {
	ticket: string
	count: number
	name: string
	destination: string
	fileId: string
}

export type CopyPublicFileStepInput = {
	ticket: string
	index: number
}

export type CopyPublicFileStepOutput = {
	ok: true
}

export type WebsiteSessionSummary = {
	username?: string
} | null

export const preparePublicFileCopyRpc = createRpcClient<
	PublicFileCopyScope,
	PreparePublicFileCopyOutput
>({
	id: 'files/preparePublicFileCopy',
	method: 'POST',
})

export const copyPublicFileStepRpc = createRpcClient<
	CopyPublicFileStepInput,
	CopyPublicFileStepOutput
>({
	id: 'files/copyPublicFileStep',
	method: 'POST',
})

export const readWebsiteSessionInfoRpc = createRpcClient<
	void,
	WebsiteSessionSummary
>({
	id: 'shell/readWebsiteSessionInfo',
	method: 'GET',
})

// ---------- Page Queries ----------

export function makeFilesPageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<LoadFilesPageInput, FilesPagePayload>(
		'loadFilesPage',
		({ data, signal }) => loadFilesPageRpc({ data, signal, directInvoker }),
		{ freshAuthorization: true },
	)
}

export const filesPageQuery = makeFilesPageQuery()

export function makeFilePreviewQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<ReadFilePreviewInput, SelectedFilePreview>(
		'readFilePreview',
		({ data, signal }) => readFilePreviewRpc({ data, signal, directInvoker }),
		{ freshAuthorization: true },
	)
}

export const filePreviewQuery = makeFilePreviewQuery()

export function makeFileHistoryQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<ReadFileHistoryInput, FileHistoryPayload>(
		'readFileHistory',
		({ data, signal }) => readFileHistoryRpc({ data, signal, directInvoker }),
	)
}

export const fileHistoryQuery = makeFileHistoryQuery()

export function makeFilePermissionsQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<
		{ orgSlug: string; fileId: string },
		FilePermissionsPayload
	>(
		'readFilePermissions',
		({ data, signal }) =>
			readFilePermissionsRpc({ data, signal, directInvoker }),
		{ freshAuthorization: true },
	)
}

export const filePermissionsQuery = makeFilePermissionsQuery()

export function makeFileStorageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<{ orgSlug: string }, FileStorageStatus>(
		'readFileStorage',
		({ data, signal }) => readFileStorageRpc({ data, signal, directInvoker }),
	)
}

export const fileStorageQuery = makeFileStorageQuery()

export function makeFileInvitationQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<{ token: string }, FileInvitationOffer>(
		'loadFileInvitation',
		({ data, signal }) =>
			loadFileInvitationRpc({ data, signal, directInvoker }),
		{ staleTime: 0 },
	)
}

export const fileInvitationQuery = makeFileInvitationQuery()

export function makePublicFileQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<LoadPublicFileInput, LoadPublicFileOutput>(
		'loadPublicFile',
		({ data, signal }) => loadPublicFileRpc({ data, signal, directInvoker }),
		{ staleTime: 0 },
	)
}

export const publicFileQuery = makePublicFileQuery()
