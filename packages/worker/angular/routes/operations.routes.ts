import { inject } from '@angular/core'
import { UrlSegment, type Routes, type UrlMatchResult } from '@angular/router'
import {
	createKodyPageResolver,
	DIRECT_RPC_INVOKER,
	kodyRouteAccessGuard,
} from '#angular/core/index.ts'
import {
	defaultEmailMessageView,
	isEmailMessageView,
} from '#universal/email-message-view.ts'
import {
	credentialPresentationSearchKeys,
	emailFilterSearchKeys,
	executionContextsPresentationSearchKeys,
	jobsPresentationSearchKeys,
	makeCredentialsPageQuery,
	makeEmailDestinationsQuery,
	makeEmailDetailQuery,
	makeEmailListQuery,
	makeEmailUsageQuery,
	makeExecutionContextsPageQuery,
	makeJobsPageQuery,
	makeSecretsPageQuery,
	makeWebhooksPageQuery,
	makeWorkflowsPageQuery,
	valuesPresentationSearchKeys,
	webhooksPresentationSearchKeys,
	workflowsPresentationSearchKeys,
} from '#angular/pages/operations/operations-rpc.ts'

/**
 * Matches `/@<orgSlug>/-/...` and exposes `orgSlug` without the leading `@`
 * as a route param. When none of `operationsRoutes`' children match the
 * remaining segments (e.g. `/@acme/-/overview`), Angular Router cleanly
 * backtracks to sibling route groups (`workspaceRoutes`, `filesRoutes`).
 */
export function matchOrgOperationsPrefix(
	segments: Array<UrlSegment>,
): UrlMatchResult | null {
	if (segments.length < 3) return null
	const handle = segments[0]!.path
	if (!handle.startsWith('@') || handle.length < 2) return null
	if (segments[1]!.path !== '-') return null
	const slug = handle.slice(1)
	if (!/^[a-zA-Z0-9_-]+$/.test(slug)) return null
	return {
		consumed: segments.slice(0, 2),
		posParams: { orgSlug: new UrlSegment(slug, {}) },
	}
}

const credentialsResolver = createKodyPageResolver({
	query: ({ route, actorKey, orgScope }) => {
		const invoker = inject(DIRECT_RPC_INVOKER, { optional: true }) ?? undefined
		const orgSlug = orgScope?.orgSlug ?? String(route.params['orgSlug'] ?? '')
		const credentialId = route.params['credentialId']
			? String(route.params['credentialId'])
			: undefined
		return makeCredentialsPageQuery(invoker)(actorKey, {
			orgSlug,
			credentialId,
		})
	},
})

const secretsResolver = createKodyPageResolver({
	query: ({ route, actorKey, orgScope }) => {
		const invoker = inject(DIRECT_RPC_INVOKER, { optional: true }) ?? undefined
		const orgSlug = orgScope?.orgSlug ?? String(route.params['orgSlug'] ?? '')
		return makeSecretsPageQuery(invoker)(actorKey, {
			orgSlug,
			selectedSecretId: route.queryParams['selected']
				? String(route.queryParams['selected'])
				: null,
		})
	},
})

const emailResolver = createKodyPageResolver({
	query: ({ route, actorKey, orgScope }) => {
		const invoker = inject(DIRECT_RPC_INVOKER, { optional: true }) ?? undefined
		const orgSlug = orgScope?.orgSlug ?? String(route.params['orgSlug'] ?? '')
		const rawView = route.queryParams['view']
		const view = isEmailMessageView(rawView) ? rawView : defaultEmailMessageView
		const pageRaw = Number.parseInt(
			String(route.queryParams['page'] ?? '1'),
			10,
		)
		return makeEmailListQuery(invoker)(actorKey, {
			org: orgSlug || null,
			query: String(route.queryParams['q'] ?? ''),
			view,
			page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1,
			pageSize: 25,
		})
	},
	sections: ({ route, actorKey, orgScope }) => {
		const invoker = inject(DIRECT_RPC_INVOKER, { optional: true }) ?? undefined
		const orgSlug = orgScope?.orgSlug ?? String(route.params['orgSlug'] ?? '')
		const messageId =
			(route.params['messageId'] ? String(route.params['messageId']) : null) ??
			(route.queryParams['selected']
				? String(route.queryParams['selected'])
				: null)
		return [
			makeEmailDetailQuery(invoker)(actorKey, {
				org: orgSlug || null,
				messageId,
			}),
			makeEmailDestinationsQuery(invoker)(actorKey, undefined),
			makeEmailUsageQuery(invoker)(actorKey, { org: orgSlug || null }),
		]
	},
})

const jobsResolver = createKodyPageResolver({
	query: ({ route, actorKey, orgScope }) => {
		const invoker = inject(DIRECT_RPC_INVOKER, { optional: true }) ?? undefined
		const orgSlug = orgScope?.orgSlug ?? String(route.params['orgSlug'] ?? '')
		const pageRaw = Number.parseInt(
			String(route.queryParams['page'] ?? '1'),
			10,
		)
		return makeJobsPageQuery(invoker)(actorKey, {
			orgSlug,
			page: Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1,
			jobId: route.params['jobId'] ? String(route.params['jobId']) : undefined,
		})
	},
})

const workflowsResolver = createKodyPageResolver({
	query: ({ route, actorKey, orgScope }) => {
		const invoker = inject(DIRECT_RPC_INVOKER, { optional: true }) ?? undefined
		const orgSlug = orgScope?.orgSlug ?? String(route.params['orgSlug'] ?? '')
		return makeWorkflowsPageQuery(invoker)(actorKey, {
			orgSlug,
			returnToWorkflowId: route.params['workflowId']
				? String(route.params['workflowId'])
				: undefined,
		})
	},
})

const webhooksResolver = createKodyPageResolver({
	query: ({ route, actorKey, orgScope }) => {
		const invoker = inject(DIRECT_RPC_INVOKER, { optional: true }) ?? undefined
		const orgSlug = orgScope?.orgSlug ?? String(route.params['orgSlug'] ?? '')
		return makeWebhooksPageQuery(invoker)(actorKey, { orgSlug })
	},
})

const executionContextsResolver = createKodyPageResolver({
	query: ({ route, actorKey, orgScope }) => {
		const invoker = inject(DIRECT_RPC_INVOKER, { optional: true }) ?? undefined
		const orgSlug = orgScope?.orgSlug ?? String(route.params['orgSlug'] ?? '')
		return makeExecutionContextsPageQuery(invoker)(actorKey, {
			orgSlug,
			contextId: route.params['contextId']
				? String(route.params['contextId'])
				: undefined,
			cursor: route.queryParams['cursor']
				? String(route.queryParams['cursor'])
				: undefined,
		})
	},
})

const loadCredentialsComponent = () =>
	import('#angular/pages/operations/credentials-page.component.ts').then(
		(m) => m.CredentialsPageComponent,
	)

const loadSecretsComponent = () =>
	import('#angular/pages/operations/secrets-page.component.ts').then(
		(m) => m.SecretsPageComponent,
	)

const loadSecretProvidersComponent = () =>
	import('#angular/pages/operations/secret-providers-page.component.ts').then(
		(m) => m.SecretProvidersPageComponent,
	)

const loadIntegrationsComponent = () =>
	import('#angular/pages/operations/integrations-page.component.ts').then(
		(m) => m.IntegrationsPageComponent,
	)

const loadMcpServersComponent = () =>
	import('#angular/pages/operations/mcp-servers-page.component.ts').then(
		(m) => m.McpServersPageComponent,
	)

const loadEmailComponent = () =>
	import('#angular/pages/operations/email-page.component.ts').then(
		(m) => m.EmailPageComponent,
	)

const loadJobsComponent = () =>
	import('#angular/pages/operations/jobs-page.component.ts').then(
		(m) => m.JobsPageComponent,
	)

const loadWorkflowsComponent = () =>
	import('#angular/pages/operations/workflows-page.component.ts').then(
		(m) => m.WorkflowsPageComponent,
	)

const loadWebhooksComponent = () =>
	import('#angular/pages/operations/webhooks-page.component.ts').then(
		(m) => m.WebhooksPageComponent,
	)

const loadExecutionContextsComponent = () =>
	import('#angular/pages/operations/execution-contexts-page.component.ts').then(
		(m) => m.ExecutionContextsPageComponent,
	)

const loadValuesComponent = () =>
	import('#angular/pages/operations/values-page.component.ts').then(
		(m) => m.ValuesPageComponent,
	)

const loadOperationsLayoutComponent = () =>
	import('#angular/pages/operations/operations-layout.component.ts').then(
		(m) => m.OperationsLayoutComponent,
	)

export const operationsRoutes: Routes = [
	{
		matcher: matchOrgOperationsPrefix,
		loadComponent: loadOperationsLayoutComponent,
		children: [
			// Credentials
			{
				path: 'credentials',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: credentialsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'credentials' },
					presentationSearchKeys: credentialPresentationSearchKeys,
				},
				loadComponent: loadCredentialsComponent,
			},
			{
				path: 'credentials/new',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: credentialsResolver },
				data: {
					hasPageResolver: true,
					createMode: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'credentials' },
					presentationSearchKeys: credentialPresentationSearchKeys,
				},
				loadComponent: loadCredentialsComponent,
			},
			{
				path: 'credentials/:credentialId',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: credentialsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'credentials' },
					presentationSearchKeys: credentialPresentationSearchKeys,
				},
				loadComponent: loadCredentialsComponent,
			},
			{
				path: 'credentials/:credentialId/local-reads',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: credentialsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'credentials' },
				},
				loadComponent: loadCredentialsComponent,
			},

			// Org-scoped secret host approval landing
			{
				path: 'connect/secrets',
				canActivate: [kodyRouteAccessGuard],
				data: {
					routeId: 'org-connect-secrets',
					connectKind: 'secrets',
					sessionVerification: 'required',
					orgScope: { section: 'secrets' },
				},
				loadComponent: () =>
					import('#angular/pages/auth/connect-pages.component.ts').then(
						(m) => m.ConnectPageComponent,
					),
			},

			// Secrets
			{
				path: 'secrets',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: secretsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'secrets' },
					presentationSearchKeys: ['q'],
				},
				loadComponent: loadSecretsComponent,
			},
			{
				path: 'secrets/new',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: secretsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'secrets' },
				},
				loadComponent: loadSecretsComponent,
			},
			{
				path: 'secrets/approve',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: secretsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'secrets' },
				},
				loadComponent: loadSecretsComponent,
			},

			// Secret providers
			{
				path: 'secret-providers',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'secret-providers' },
				},
				loadComponent: loadSecretProvidersComponent,
			},
			{
				path: 'secret-providers/approve',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'secret-providers' },
				},
				loadComponent: loadSecretProvidersComponent,
			},

			// Integrations
			{
				path: 'integrations',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'integrations' },
					presentationSearchKeys: ['q'],
				},
				loadComponent: loadIntegrationsComponent,
			},
			{
				path: 'integrations/approve',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'integrations' },
				},
				loadComponent: loadIntegrationsComponent,
			},
			{
				path: 'integrations/apps/:appSlug',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'integrations' },
				},
				loadComponent: loadIntegrationsComponent,
			},
			{
				path: 'integrations/:integrationName',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'integrations' },
				},
				loadComponent: loadIntegrationsComponent,
			},

			// MCP Servers
			{
				path: 'mcp-servers',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'mcp-servers' },
					presentationSearchKeys: ['q'],
				},
				loadComponent: loadMcpServersComponent,
			},
			{
				path: 'mcp-servers/new',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'mcp-servers' },
				},
				loadComponent: loadMcpServersComponent,
			},
			{
				path: 'mcp-servers/:serverId',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'mcp-servers' },
				},
				loadComponent: loadMcpServersComponent,
			},
			{
				path: 'mcp-servers/:serverId/authorize',
				canActivate: [kodyRouteAccessGuard],
				data: {
					sessionVerification: 'page-data',
					orgScope: { section: 'mcp-servers' },
				},
				loadComponent: loadMcpServersComponent,
			},

			// Email
			{
				path: 'email',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: emailResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'email' },
					filterSearchKeys: emailFilterSearchKeys,
				},
				loadComponent: loadEmailComponent,
			},
			{
				path: 'email/:messageId',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: emailResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'email' },
					filterSearchKeys: emailFilterSearchKeys,
				},
				loadComponent: loadEmailComponent,
			},

			// Jobs
			{
				path: 'jobs',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: jobsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'jobs' },
					presentationSearchKeys: jobsPresentationSearchKeys,
				},
				loadComponent: loadJobsComponent,
			},
			{
				path: 'jobs/:jobId',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: jobsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'jobs' },
					presentationSearchKeys: jobsPresentationSearchKeys,
				},
				loadComponent: loadJobsComponent,
			},

			// Workflows
			{
				path: 'workflows',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: workflowsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'workflows' },
					presentationSearchKeys: workflowsPresentationSearchKeys,
				},
				loadComponent: loadWorkflowsComponent,
			},
			{
				path: 'workflows/:workflowId',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: workflowsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'workflows' },
					presentationSearchKeys: workflowsPresentationSearchKeys,
				},
				loadComponent: loadWorkflowsComponent,
			},

			// Webhooks
			{
				path: 'webhooks',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: webhooksResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'webhooks' },
					presentationSearchKeys: webhooksPresentationSearchKeys,
				},
				loadComponent: loadWebhooksComponent,
			},

			// Execution Contexts
			{
				path: 'execution-contexts',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: executionContextsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'execution-contexts' },
					presentationSearchKeys: executionContextsPresentationSearchKeys,
				},
				loadComponent: loadExecutionContextsComponent,
			},
			{
				path: 'execution-contexts/:contextId',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: executionContextsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'execution-contexts' },
					presentationSearchKeys: executionContextsPresentationSearchKeys,
				},
				loadComponent: loadExecutionContextsComponent,
			},

			// Values
			{
				path: 'values',
				canActivate: [kodyRouteAccessGuard],
				resolve: { page: credentialsResolver },
				data: {
					hasPageResolver: true,
					sessionVerification: 'page-data',
					orgScope: { section: 'credentials' },
					presentationSearchKeys: valuesPresentationSearchKeys,
				},
				loadComponent: loadValuesComponent,
			},
		],
	},
]
