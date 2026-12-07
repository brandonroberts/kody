import { listRegisteredServerFns } from '../rpc.ts'

// Side-effect imports register every domain server function via `defineServerFn`.
export * from './account.ts'
export * from './admin.ts'
export * from './auth.ts'
export * from './billing.ts'
export * from './blog.ts'
export * from './community.ts'
export * from './credentials.ts'
export * from './docs.ts'
export * from './email.ts'
export * from './execution-contexts.ts'
export * from './files.ts'
export * from './jobs.ts'
export * from './oauth.ts'
export * from './org-management.ts'
export * from './packages.ts'
export * from './profiles.ts'
export * from './public-pages.ts'
export * from './repos.ts'
export * from './shell.ts'
export * from './webhooks.ts'
export * from './workflows.ts'

export {
	accountReturnLocation,
	appendSetCookies,
	loadDocumentHead,
	loadOrgManagementContext,
	loadPersonalCollection,
	loadScopedCollection,
	notFound,
	publicAuthContext,
	publicUsernameCheckContext,
	publishAuthResult,
	readAdminPageContext,
	redirect,
	resolveWebsiteContext,
	WebsiteAuthenticationError,
	withAdminMutation,
	withWebsiteMutation,
	withWebsiteRead,
} from './_context.ts'

/**
 * Ensures all website RPC server functions are loaded and registered in `rpc.ts`,
 * returning the list of registered RPC function IDs.
 */
export function registerAllServerFns(): ReadonlyArray<string> {
	return listRegisteredServerFns()
}
