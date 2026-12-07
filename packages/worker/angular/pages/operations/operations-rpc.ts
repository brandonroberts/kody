import {
	createPageQuery,
	createRpcClient,
	type DirectRpcInvoker,
} from '#angular/core/index.ts'
import type { EmailMessageView } from '#universal/email-message-view.ts'
import type { ResolvedDocumentHead } from '#universal/document-head.ts'

export const credentialPresentationSearchKeys = [
	'q',
	'kind',
	'scope',
	'packageScoped',
	'locked',
] as const

export const jobsPresentationSearchKeys = ['q', 'view'] as const
export const workflowsPresentationSearchKeys = ['q', 'view'] as const
export const webhooksPresentationSearchKeys = ['q'] as const
export const valuesPresentationSearchKeys = ['q', 'scope'] as const
export const executionContextsPresentationSearchKeys = ['q', 'view'] as const
export const emailFilterSearchKeys = [
	'q',
	'view',
	'classification',
	'page',
	'pageSize',
] as const

// ---------- Credentials ----------

export type CredentialSummary = {
	id: string
	name: string
	kind?: string
	scope?: string
	description?: string | null
	allowedHosts?: ReadonlyArray<string>
	allowedPackages?: ReadonlyArray<string>
	packageScopedTo?: string | null
	locked?: boolean
	rawSigningEnabled?: boolean
	createdAt?: string | null
	updatedAt?: string | null
}

export type CredentialsPagePayload = {
	payload: {
		credentials?: ReadonlyArray<CredentialSummary>
		selected?: CredentialSummary | null
		[key: string]: unknown
	}
	head?: ResolvedDocumentHead
}

export type CredentialsPageInput = {
	orgSlug: string
	credentialId?: string
	create?: boolean
	search?: Array<[string, string]>
}

export const loadCredentialsPageRpc = createRpcClient<
	CredentialsPageInput,
	CredentialsPagePayload
>({
	id: 'credentials/loadCredentialsPage',
	method: 'GET',
})

export function makeCredentialsPageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<CredentialsPageInput, CredentialsPagePayload>(
		'loadCredentialsPage',
		({ data, signal }) =>
			loadCredentialsPageRpc({ data, signal, directInvoker }),
		{ freshAuthorization: true },
	)
}

export const credentialsPageQuery = makeCredentialsPageQuery()

// ---------- Secrets ----------

export type SecretSummary = {
	id: string
	name: string
	description?: string | null
	scope?: string
	allowedHosts?: ReadonlyArray<string>
	updatedAt?: string | null
	expiresAt?: string | null
}

export type SecretsPagePayload = {
	payload: {
		secrets?: ReadonlyArray<SecretSummary>
		selectedSecret?: SecretSummary | null
		[key: string]: unknown
	}
	head?: ResolvedDocumentHead
}

export type SecretsPageInput = {
	orgSlug: string
	selectedSecretId?: string | null
	create?: boolean
}

export const loadSecretsPageRpc = createRpcClient<
	SecretsPageInput,
	SecretsPagePayload
>({
	id: 'account/loadSecretsPage',
	method: 'GET',
})

export function makeSecretsPageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<SecretsPageInput, SecretsPagePayload>(
		'loadSecretsPage',
		({ data, signal }) => loadSecretsPageRpc({ data, signal, directInvoker }),
		{ freshAuthorization: true },
	)
}

export const secretsPageQuery = makeSecretsPageQuery()

// ---------- Email ----------

export type EmailMessageSummary = {
	id: string
	from_address?: string
	to_address?: string
	subject?: string
	received_at?: string
	classification?: string | null
	archived?: boolean
	direction?: string
	status?: string | null
}

export type EmailListInput = {
	org: string | null
	query: string
	view: EmailMessageView
	page: number
	pageSize: number
}

export type EmailListResponse =
	| { missingGrant: 'email:read' }
	| {
			messages?: ReadonlyArray<EmailMessageSummary>
			total?: number
			page?: number
			pageSize?: number
			[key: string]: unknown
	  }

export type EmailDetailResponse = {
	id: string
	from_address?: string
	to_address?: string
	subject?: string
	received_at?: string
	classification?: string | null
	archived?: boolean
	headers?: Record<string, unknown> | null
	[key: string]: unknown
} | null

export type EmailDestinationItem = {
	id: string
	email: string
	verified?: boolean
	isDefault?: boolean
	isAccountEmail?: boolean
}

export type EmailDestinationsResponse = {
	destinations?: ReadonlyArray<EmailDestinationItem>
	[key: string]: unknown
}

export const loadEmailListRpc = createRpcClient<
	EmailListInput,
	EmailListResponse
>({
	id: 'email/loadEmailList',
	method: 'GET',
})

export const loadEmailDetailRpc = createRpcClient<
	{ org: string | null; messageId: string },
	EmailDetailResponse
>({
	id: 'email/loadEmailDetail',
	method: 'GET',
})

export const loadEmailTextRpc = createRpcClient<
	{ org: string | null; messageId: string },
	string | null
>({
	id: 'email/loadEmailText',
	method: 'GET',
})

export const loadEmailUsageRpc = createRpcClient<
	{ org: string | null },
	Record<string, unknown>
>({
	id: 'email/loadEmailUsage',
	method: 'GET',
})

export const loadEmailDestinationsRpc = createRpcClient<
	void,
	EmailDestinationsResponse
>({
	id: 'email/loadEmailDestinations',
	method: 'GET',
})

export function makeEmailListQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<EmailListInput, EmailListResponse>(
		'loadEmailList',
		({ data, signal }) => loadEmailListRpc({ data, signal, directInvoker }),
		{ staleTime: 10_000 },
	)
}

export function makeEmailDetailQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<
		{ org: string | null; messageId: string | null },
		EmailDetailResponse
	>(
		'loadEmailDetail',
		({ data, signal }) =>
			data.messageId
				? loadEmailDetailRpc({
						data: { org: data.org, messageId: data.messageId },
						signal,
						directInvoker,
					})
				: Promise.resolve(null),
		{ staleTime: 10_000 },
	)
}

export function makeEmailDestinationsQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<void, EmailDestinationsResponse>(
		'loadEmailDestinations',
		({ signal }) =>
			loadEmailDestinationsRpc({ data: undefined, signal, directInvoker }),
		{ staleTime: 30_000 },
	)
}

export function makeEmailUsageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<{ org: string | null }, Record<string, unknown>>(
		'loadEmailUsage',
		({ data, signal }) => loadEmailUsageRpc({ data, signal, directInvoker }),
		{ staleTime: 30_000 },
	)
}

export const emailListQuery = makeEmailListQuery()
export const emailDetailQuery = makeEmailDetailQuery()
export const emailDestinationsQuery = makeEmailDestinationsQuery()
export const emailUsageQuery = makeEmailUsageQuery()

// ---------- Jobs ----------

export type JobSummary = {
	id: string
	name?: string
	schedule?: string | null
	status?: string
	killSwitchEnabled?: boolean
	nextRunAt?: string | null
	lastRunAt?: string | null
	packageName?: string | null
}

export type JobsPagePayload = {
	payload: {
		jobs?: ReadonlyArray<JobSummary>
		total?: number
		[key: string]: unknown
	}
	head?: ResolvedDocumentHead
}

export type JobsPageInput = {
	orgSlug: string
	page?: number
	jobId?: string
}

export const loadJobsPageRpc = createRpcClient<JobsPageInput, JobsPagePayload>({
	id: 'jobs/loadJobsPage',
	method: 'GET',
})

export const loadJobDetailRpc = createRpcClient<
	{ orgSlug: string; jobId: string },
	Record<string, unknown> | null
>({
	id: 'jobs/loadJobDetail',
	method: 'GET',
})

export const loadJobRecentRunsRpc = createRpcClient<
	{ orgSlug: string; jobId: string },
	ReadonlyArray<Record<string, unknown>>
>({
	id: 'jobs/loadJobRecentRuns',
	method: 'GET',
})

export function makeJobsPageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<JobsPageInput, JobsPagePayload>(
		'loadJobsPage',
		({ data, signal }) => loadJobsPageRpc({ data, signal, directInvoker }),
		{ staleTime: 15_000 },
	)
}

export const jobsPageQuery = makeJobsPageQuery()

// ---------- Workflows ----------

export type WorkflowSummary = {
	id: string
	name?: string
	status?: string
	startedAt?: string | null
	completedAt?: string | null
	activeRunId?: string | null
	packageName?: string | null
}

export type WorkflowsPagePayload = {
	payload: {
		workflows?: ReadonlyArray<WorkflowSummary>
		selectedWorkflow?: Record<string, unknown> | null
		[key: string]: unknown
	}
	head?: ResolvedDocumentHead
}

export type WorkflowsPageInput = {
	orgSlug: string
	refreshStatus?: boolean
	returnToWorkflowId?: string
}

export const loadWorkflowsPageRpc = createRpcClient<
	WorkflowsPageInput,
	WorkflowsPagePayload
>({
	id: 'workflows/loadWorkflowsPage',
	method: 'GET',
})

export const loadWorkflowDetailRpc = createRpcClient<
	{ orgSlug: string; workflowId: string },
	Record<string, unknown> | null
>({
	id: 'workflows/loadWorkflowDetail',
	method: 'GET',
})

export function makeWorkflowsPageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<WorkflowsPageInput, WorkflowsPagePayload>(
		'loadWorkflowsPage',
		({ data, signal }) => loadWorkflowsPageRpc({ data, signal, directInvoker }),
		{ staleTime: 15_000 },
	)
}

export const workflowsPageQuery = makeWorkflowsPageQuery()

// ---------- Webhooks ----------

export type WebhookEndpointSummary = {
	id?: string
	name: string
	packageKodyId?: string
	packageName?: string
	username?: string
	url?: string
	active?: boolean
	lastTriggeredAt?: string | null
}

export type WebhooksPagePayload = {
	payload: {
		webhooks?: ReadonlyArray<WebhookEndpointSummary>
		endpoints?: ReadonlyArray<WebhookEndpointSummary>
		[key: string]: unknown
	}
	head?: ResolvedDocumentHead
}

export const loadWebhooksPageRpc = createRpcClient<
	{ orgSlug: string },
	WebhooksPagePayload
>({
	id: 'webhooks/loadWebhooksPage',
	method: 'GET',
})

export function makeWebhooksPageQuery(directInvoker?: DirectRpcInvoker) {
	return createPageQuery<{ orgSlug: string }, WebhooksPagePayload>(
		'loadWebhooksPage',
		({ data, signal }) => loadWebhooksPageRpc({ data, signal, directInvoker }),
		{ staleTime: 60_000 },
	)
}

export const webhooksPageQuery = makeWebhooksPageQuery()

// ---------- Execution Contexts ----------

export type ExecutionContextSummary = {
	id: string
	name?: string
	hostname?: string | null
	status?: string
	optedIn?: boolean
	commandsEnabled?: boolean
	hopRecordingEnabled?: boolean
	lastSeenAt?: string | null
}

export type ExecutionChainEntry =
	| { kind: 'context'; id: string }
	| { kind: 'cloud' }

export type ExecutionContextsPagePayload = {
	payload: {
		contexts?: ReadonlyArray<ExecutionContextSummary>
		chain?: ReadonlyArray<ExecutionChainEntry>
		selected?: ExecutionContextSummary | null
		notices?: ReadonlyArray<{ id: string; message: string }>
		[key: string]: unknown
	}
	head?: ResolvedDocumentHead
}

export type ExecutionContextsPageInput = {
	orgSlug: string
	contextId?: string
	cursor?: string
	search?: Array<[string, string]>
}

export const loadExecutionContextsPageRpc = createRpcClient<
	ExecutionContextsPageInput,
	ExecutionContextsPagePayload
>({
	id: 'execution-contexts/loadExecutionContextsPage',
	method: 'GET',
})

export function makeExecutionContextsPageQuery(
	directInvoker?: DirectRpcInvoker,
) {
	return createPageQuery<
		ExecutionContextsPageInput,
		ExecutionContextsPagePayload
	>(
		'loadExecutionContextsPage',
		({ data, signal }) =>
			loadExecutionContextsPageRpc({ data, signal, directInvoker }),
		{ staleTime: 15_000 },
	)
}

export const executionContextsPageQuery = makeExecutionContextsPageQuery()
