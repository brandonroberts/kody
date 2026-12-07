import { ChangeDetectionStrategy, Component, input } from '@angular/core'
import { KodyCommandTriggerComponent } from '#angular/commands/index.ts'
import {
	KodyInlineComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import { KodyIntentPreloadDirective } from '#angular/core/index.ts'

export type AccountProfilePayload = {
	username?: string
	email?: string
	emailVerified?: boolean
	pendingEmail?: string | null
	displayName?: string | null
	bio?: string | null
	avatarUrl?: string | null
	profileVisibility?: 'public' | 'private'
	hasPassword?: boolean
	formerEmails?: ReadonlyArray<{
		id: string
		email: string
		claimed?: boolean
	}>
}

export type AccountConnectionsPayload = {
	providers?: ReadonlyArray<{
		provider: string
		connected: boolean
		accountLabel?: string | null
	}>
	oauthClients?: ReadonlyArray<{
		id: string
		name: string
		createdAt?: string
		lastUsedAt?: string | null
	}>
	packageApps?: ReadonlyArray<{
		id: string
		name: string
		ownerUsername?: string
		kodyId?: string
	}>
}

export type AccountPageResponse = {
	payloads: {
		accountProfile?: AccountProfilePayload
		accountConnections?: AccountConnectionsPayload | null
	}
}

export type PasskeyItem = {
	id: string
	name: string | null
	createdAt?: string
	lastUsedAt?: string | null
	deviceType?: string | null
	backedUp?: boolean
}

export type PasskeysSecurityResponse = {
	page: 'passkeys'
	payload: {
		passkeys?: ReadonlyArray<PasskeyItem>
	}
}

export type TwoFactorSecurityResponse = {
	page: 'two-factor'
	payload: {
		enabled?: boolean
		pending?: boolean
		secret?: string | null
		otpauthUrl?: string | null
		recoveryCodesRemaining?: number
	}
}

export type NotificationsPageResponse = {
	payload: {
		categories?: ReadonlyArray<{
			id: string
			label: string
			description?: string
			enabled: boolean
			kinds: ReadonlyArray<{
				kind: string
				label: string
				description?: string
				channels: Record<string, boolean>
			}>
		}>
		pushDevices?: ReadonlyArray<{
			id: string
			label?: string | null
			enabled: boolean
			createdAt?: string
		}>
	}
}

export type OrganizationItem = {
	id?: string
	slug: string
	displayName?: string | null
	personal?: boolean
	role?: string | null
	deletedAt?: string | null
}

export type OrganizationsPageResponse = {
	organizations?: ReadonlyArray<OrganizationItem>
	deletedOrganizations?: ReadonlyArray<OrganizationItem>
	pendingInvites?: ReadonlyArray<{
		id: string
		orgSlug: string
		orgDisplayName?: string | null
		role?: string
		token?: string
	}>
}

export type DeleteConfirmationResponse = {
	hasUsablePassword: boolean
}

const ACCOUNT_TABS = [
	{ href: '/account', label: 'Profile' },
	{ href: '/account/security', label: 'Security' },
	{ href: '/account/two-factor', label: 'Two-factor' },
	{ href: '/account/passkeys', label: 'Passkeys' },
	{ href: '/account/notifications', label: 'Notifications' },
	{ href: '/account/organizations', label: 'Organizations' },
	{ href: '/account/connected-apps', label: 'Connected apps' },
	{ href: '/account/experiments', label: 'Experiments' },
	{ href: '/account/data', label: 'Data & export' },
	{ href: '/account/delete', label: 'Delete account' },
] as const

@Component({
	selector: 'kody-account-nav',
	imports: [
		KodyCommandTriggerComponent,
		KodyInlineComponent,
		KodyIntentPreloadDirective,
		KodySiteLinkComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
		}
		.account-nav {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-sm, 0.5rem);
			padding-bottom: var(--space-sm, 0.5rem);
			border-bottom: 1px solid var(--color-border);
		}
		.account-tab {
			display: inline-flex;
			align-items: center;
			padding: var(--space-xs, 0.25rem) var(--space-sm, 0.625rem);
			border-radius: var(--radius-sm, 0.375rem);
			font-size: var(--font-size-sm, 0.875rem);
			color: var(--color-text-muted);
			text-decoration: none;
		}
		.account-tab--active {
			color: var(--color-text);
			background: var(--color-surface);
			font-weight: 600;
		}
	`,
	template: `
		<nav class="account-nav" aria-label="Account sections">
			<kody-inline gap="xs">
				@for (tab of tabs; track tab.href) {
					<kody-site-link
						[href]="tab.href"
						[kodyPreload]="tab.href"
						[ariaCurrent]="activePath() === tab.href ? 'page' : undefined"
						[linkClass]="
							activePath() === tab.href
								? 'account-tab account-tab--active'
								: 'account-tab'
						"
					>
						{{ tab.label }}
					</kody-site-link>
				}
			</kody-inline>
			<kody-command-trigger />
		</nav>
	`,
})
export class AccountNavComponent {
	protected readonly tabs = ACCOUNT_TABS
	readonly activePath = input.required<string>()
}
