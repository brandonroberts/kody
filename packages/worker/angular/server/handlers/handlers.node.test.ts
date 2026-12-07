import { expect, test } from 'vitest'
import { getRegisteredServerFn } from '../rpc.ts'
import { registerAllServerFns } from './index.ts'

test('Angular website RPC server handlers register across all core domains', () => {
	const ids = registerAllServerFns()
	expect(ids.length).toBeGreaterThan(70)

	const requiredIds = [
		'shell/verifySession',
		'shell/loadShell',
		'shell/loadWorkspaceInviteCount',
		'auth/loadAuthPage',
		'auth/authenticateWebsite',
		'auth/loadVerifyEmail',
		'public/loadHome',
		'public/loadStaticPage',
		'docs/loadDoc',
		'docs/loadDocsConnect',
		'blog/loadBlog',
		'blog/loadBlogPost',
		'community/loadCommunity',
		'community/loadPackage',
		'profiles/loadProfile',
		'profiles/loadProfilesPage',
		'account/loadAccountPage',
		'account/signOut',
		'account/loadSecretsPage',
		'account/revealAccountSecret',
		'org/loadOrganizations',
		'org/loadOrgOverview',
		'org/loadOrgMembers',
		'org/loadOrgSettings',
		'credentials/loadCredentialsPage',
		'credentials/saveCredentialHosts',
		'email/loadEmailList',
		'email/classifyEmailMessage',
		'packages/loadPackageFiles',
		'packages/loadSkillsPage',
		'repos/loadOrgRepositories',
		'repos/createRepository',
		'jobs/loadJobsPage',
		'jobs/runJobNow',
		'workflows/loadWorkflowsPage',
		'workflows/cancelWorkflowRun',
		'webhooks/loadWebhooksPage',
		'webhooks/mintPackageWebhook',
		'billing/loadBillingPage',
		'billing/loadUsagePage',
		'billing/startCheckout',
		'files/loadFilesPage',
		'files/saveFile',
		'execution-contexts/loadExecutionContextsPage',
		'admin/loadAdminUsers',
		'admin/loadAdminFeatureFlags',
		'oauth/loadOAuthPage',
		'oauth/submitOAuthDecision',
	]

	for (const id of requiredIds) {
		const def = getRegisteredServerFn(id)
		expect(def, `Missing registered server fn: ${id}`).toBeDefined()
	}
})
