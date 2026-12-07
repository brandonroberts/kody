import { z } from 'zod'
import {
	loadAccountCredentialsData,
	loadCredentialPackageChoices,
} from '#app/account-credentials-data.ts'
import { setCredentialHosts } from '#app/credential-host-mutation.ts'
import { setCredentialPlacement } from '#app/credential-placement-mutation.ts'
import { setCredentialRawSigning } from '#app/credential-raw-signing.ts'
import { renameCredentialFromWebsite } from '#app/credential-rename-mutation.ts'
import { requireOperationResult } from '#app/operation-result.ts'
import { loadPackageMappingScopeForViewer } from '#app/package-credentials-access.ts'
import { loadPackagePage } from '#app/package-page.ts'
import {
	parseCredentialApprovalQuery,
	parseCredentialCreateQuery,
} from '#universal/credential-contracts.ts'
import { credentialFillPlacementViewSchema } from '#universal/credential-fill-placement.ts'
import {
	credentialProposalSchema,
	packageCredentialChangesSchema,
} from '#universal/credential-mutations.ts'
import type { AccountCredentialsResponse } from '#universal/credentials-list.ts'
import { routes } from '#universal/routes.ts'
import {
	approveCredentialProposal,
	resolveCredentialApproval,
} from '#worker/credentials/credential-approval.ts'
import { defineServerFn } from '../rpc.ts'
import {
	loadDocumentHead,
	loadPersonalCollection,
	loadScopedCollection,
	notFound,
	redirect,
	withWebsiteMutation,
} from './_context.ts'

const orgSlugSchema = z.string().regex(/^[a-zA-Z0-9_-]+$/)
const segmentSchema = z
	.string()
	.min(1)
	.refine((value) => !/[\\/]/.test(value) && value !== '.' && value !== '..')
const searchEntriesSchema = z
	.array(z.tuple([z.string(), z.string()]))
	.default([])

export const loadCredentialsPage = defineServerFn({
	id: 'credentials/loadCredentialsPage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		credentialId: segmentSchema.optional(),
		create: z.boolean().default(false),
		search: searchEntriesSchema,
	}),
	handler: async (data, ctx) => {
		const pathname =
			routes.orgCredentials.href({ orgSlug: data.orgSlug }) +
			(data.create
				? '/new'
				: data.credentialId
					? `/${encodeURIComponent(data.credentialId)}`
					: '')
		const params = new URLSearchParams(data.search)
		const creation = data.create ? parseCredentialCreateQuery(params) : null
		const search = params.size ? `?${params}` : ''
		const { bindings, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'credentials',
			returnTo: pathname + search,
		})
		const payload: AccountCredentialsResponse =
			await loadAccountCredentialsData({
				env: bindings,
				user,
				selectedId: data.create ? null : (data.credentialId ?? null),
				listPackageLabelsOnly: !data.create && !data.credentialId,
				creationPackageLabelIds: creation
					? [
							...creation.allowedPackages,
							...(creation.packageScopedTo ? [creation.packageScopedTo] : []),
						]
					: undefined,
			})
		return {
			payload,
			head: loadDocumentHead(
				ctx,
				data.create ? 'orgCredentialNew' : 'orgCredentials',
				pathname,
				undefined,
				search,
			),
		}
	},
})

export const loadCredentialsPackageChoices = defineServerFn({
	id: 'credentials/loadCredentialsPackageChoices',
	method: 'GET',
	input: z.object({ orgSlug: orgSlugSchema }),
	handler: async (data, ctx) => {
		const { bindings, user } = await loadScopedCollection(ctx, {
			orgSlug: data.orgSlug,
			section: 'credentials',
			returnTo: routes.orgCredentials.href(data),
		})
		return loadCredentialPackageChoices({ env: bindings, user })
	},
})

export const loadCredentialApprovalPage = defineServerFn({
	id: 'credentials/loadCredentialApprovalPage',
	method: 'GET',
	input: z.object({
		orgSlug: orgSlugSchema,
		kodyId: segmentSchema,
		proposal: searchEntriesSchema,
	}),
	handler: async (data, ctx) => {
		const pathname =
			routes.communityPackage.href({
				username: data.orgSlug,
				kodyId: data.kodyId,
			}) + '/approve-credentials'
		const params = new URLSearchParams(data.proposal)
		const search = params.size ? `?${params}` : ''
		const { bindings, request, user } = await loadPersonalCollection(
			ctx,
			pathname + search,
		)
		const page = await loadPackagePage({
			view: 'tab',
			env: bindings,
			request,
			username: data.orgSlug,
			kodyId: data.kodyId,
		})
		if (page.kind === 'redirect') {
			redirect({
				href: `${page.to}/approve-credentials${search}`,
				status: 302,
			})
		}
		const scope = await loadPackageMappingScopeForViewer({
			env: bindings,
			request,
			user,
			username: data.orgSlug,
			kodyId: data.kodyId,
		})
		if (!scope) notFound()
		const { view } = await resolveCredentialApproval(
			scope,
			parseCredentialApprovalQuery(params),
		)
		return {
			payload: { ok: true as const, view },
			head: loadDocumentHead(
				ctx,
				'communityPackageApproveCredentials',
				pathname,
				undefined,
				search,
			),
		}
	},
})

export const approvePackageCredentials = defineServerFn({
	id: 'credentials/approvePackageCredentials',
	method: 'POST',
	input: z.object({
		username: z.string().min(1),
		kodyId: z.string().min(1),
		proposal: credentialProposalSchema,
		proposalId: z.string().trim().min(1).nullish(),
		fingerprint: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ env, request, user }) => {
			const scope = await loadPackageMappingScopeForViewer({
				env,
				request,
				user,
				username: data.username,
				kodyId: data.kodyId,
			})
			if (!scope) notFound('Package not found.')
			const outcome = await approveCredentialProposal({
				scope,
				proposal: data.proposal,
				fingerprint: data.fingerprint,
				proposalId: data.proposalId,
			})
			return {
				ok: outcome.status === 'approved',
				status: outcome.status,
				view: outcome.view,
			}
		}),
})

export const savePackageCredentialMappings = defineServerFn({
	id: 'credentials/savePackageCredentialMappings',
	method: 'POST',
	input: packageCredentialChangesSchema.safeExtend({
		username: z.string().min(1),
		kodyId: z.string().min(1),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(ctx, {}, async ({ env, request, user }) => {
			const scope = await loadPackageMappingScopeForViewer({
				env,
				request,
				user,
				username: data.username,
				kodyId: data.kodyId,
			})
			if (!scope) notFound('Package not found.')
			const { mutatePackageCredentialMappings } =
				await import('#app/handlers/package-credentials.ts')
			return (
				await mutatePackageCredentialMappings({
					scope,
					includePickerChoices: false,
					body: { changes: data.changes, enablements: data.enablements },
				})
			).data
		}),
})

export const saveCredentialHosts = defineServerFn({
	id: 'credentials/saveCredentialHosts',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		credentialId: z.string().min(1),
		hosts: z.array(z.string()),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async ({ env, user }) =>
				requireOperationResult(
					await setCredentialHosts({ env, user, body: data }),
				),
		),
})

export const renameCredential = defineServerFn({
	id: 'credentials/renameCredential',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		credentialId: z.string().min(1),
		name: z.string().trim().min(1).max(100),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async ({ env, user }) =>
				requireOperationResult(
					await renameCredentialFromWebsite({
						env,
						user,
						credentialId: data.credentialId,
						name: data.name,
					}),
				),
		),
})

export const saveCredentialPlacement = defineServerFn({
	id: 'credentials/saveCredentialPlacement',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		credentialId: z.string().min(1),
		placement: credentialFillPlacementViewSchema.nullable(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async ({ env, user }) =>
				requireOperationResult(
					await setCredentialPlacement({
						env,
						user,
						body: {
							credentialId: data.credentialId,
							placement: data.placement,
						},
					}),
				),
		),
})

export const saveCredentialRawSigning = defineServerFn({
	id: 'credentials/saveCredentialRawSigning',
	method: 'POST',
	input: z.object({
		orgSlug: orgSlugSchema,
		credentialId: segmentSchema.max(200),
		enabled: z.boolean(),
	}),
	handler: async (data, ctx) =>
		withWebsiteMutation(
			ctx,
			{ scope: { orgSlug: data.orgSlug } },
			async ({ env, user }) =>
				requireOperationResult(
					await setCredentialRawSigning({
						env,
						user,
						credentialId: data.credentialId,
						enabled: data.enabled,
					}),
				),
		),
})
