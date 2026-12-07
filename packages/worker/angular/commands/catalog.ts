import type { OrgRole } from '@kody-internal/shared/request-context.ts'
import {
	accountRailGroups,
	workspaceHomeHref,
	workspaceRailGroups,
} from '#client/routes/account-rail.ts'
import type { SessionInfo } from '#client/session.ts'
import { docHref, docsNav } from '#universal/docs-nav.ts'
import { routes } from '#universal/routes.ts'
import type { Command } from './model.ts'

export type CommandSessionOrganization = {
	slug: string
	displayName?: string | null
	personal?: boolean
	role?: OrgRole | null
}

/** Minimal session shape accepted by `commandCatalog` (compatible with both `SessionInfo` and `ShellData['session']`). */
export type CommandSessionLike = {
	username?: string | null
	roles?: ReadonlyArray<string>
	featureFlags?: Record<string, boolean>
	organizations?: ReadonlyArray<CommandSessionOrganization>
}

export function commandCatalog(
	session: SessionInfo | CommandSessionLike | null,
	slug: string | undefined,
	pathname: string,
): Array<Command> {
	const commands: Array<Command> = [
		['Documentation', '/docs', 'help guides'],
		['Community', '/community', 'discover packages install'],
		['Pricing', '/pricing', 'plans'],
		['Blog', '/blog', 'news'],
	].map(([title, href, keywords]) => ({
		id: href!,
		title: title!,
		href: href!,
		keywords,
		kind: 'page' as const,
		icon: 'book' as const,
	}))

	const roles = session?.roles ?? []
	const isAdmin = roles.includes('admin')

	for (const section of docsNav) {
		if (section.adminOnly && !isAdmin) continue
		for (const item of section.items) {
			commands.push({
				id: `guide:${item.slug}`,
				title: item.label,
				subtitle: `Docs · ${section.label}`,
				keywords: item.slug,
				href: docHref(item.slug),
				kind: 'guide',
				icon: 'book',
			})
		}
	}

	if (!session) return commands

	const organizations = session.organizations ?? []
	const org = organizations.find((item) => item.slug === slug)
	const groups = [
		...accountRailGroups(),
		...(org
			? workspaceRailGroups({
					orgSlug: org.slug,
					personal: Boolean(org.personal),
					role: org.role ?? null,
					profileUsername: session.username ?? '',
					executionContexts: Boolean(
						session.featureFlags?.['execution-contexts'],
					),
				})
			: []),
	]

	for (const group of groups) {
		for (const item of group.items) {
			commands.push({
				id: item.href,
				title: item.label,
				subtitle: new URL(item.href, 'https://kody.local').pathname.startsWith(
					'/@',
				)
					? `@${slug}`
					: 'Your account',
				keywords: item.description,
				href: item.href,
				kind: 'page',
				icon: item.icon,
				context:
					pathname === item.href ||
					(item.id !== 'public-profile' &&
						pathname.startsWith(`${item.href}/`)),
			})
			for (const tab of item.tabs ?? []) {
				if (tab.href !== item.href) {
					commands.push({
						id: tab.href,
						title: tab.label,
						subtitle: `@${slug}`,
						href: tab.href,
						kind: 'page',
						icon: item.icon,
					})
				}
			}
		}
	}

	for (const workspace of organizations) {
		commands.push({
			id: `workspace:${workspace.slug}`,
			title: workspace.displayName || workspace.slug,
			subtitle: `Switch to @${workspace.slug}`,
			keywords: 'switch workspace organization account',
			href: workspaceHomeHref({
				slug: workspace.slug,
				personal: Boolean(workspace.personal),
				role: workspace.role ?? null,
			}),
			kind: 'workspace',
			icon: 'users',
		})
	}

	commands.push({
		id: 'new-org',
		title: 'Create organization',
		href: '/account/organizations/new',
		kind: 'action',
		icon: 'plus',
	})

	if (
		org?.role === 'owner' ||
		org?.role === 'admin' ||
		org?.role === 'member'
	) {
		commands.push(
			{
				id: `new-repo:${slug}`,
				title: 'Create repository',
				subtitle: `@${slug}`,
				keywords: 'new package code',
				href: routes.orgRepositoryNew.href({ orgSlug: org.slug }),
				kind: 'action',
				icon: 'plus',
				context: pathname.includes('/repositories'),
			},
			{
				id: `new-credential:${slug}`,
				title: 'Add credential',
				subtitle: `@${slug}`,
				keywords: 'new secret key oauth mcp connection',
				href: routes.orgCredentialNew.href({ orgSlug: org.slug }),
				kind: 'action',
				icon: 'key',
				context: pathname.includes('/credentials'),
			},
		)
	}

	if (isAdmin) {
		commands.push({
			id: 'admin',
			title: 'Admin',
			href: '/admin/users',
			kind: 'page',
			icon: 'shield',
		})
	}

	return [...new Map(commands.map((command) => [command.id, command])).values()]
}
