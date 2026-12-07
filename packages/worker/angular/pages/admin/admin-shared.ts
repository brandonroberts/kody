import {
	ChangeDetectionStrategy,
	Component,
	input,
	output,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyRouteErrorPageComponent,
	KodyStackComponent,
	type IconName,
} from '#angular/components/index.ts'
import type { PermissionDeniedError } from '#universal/permission-denied.ts'
import type { OrgRole } from '@kody-internal/shared/request-context.ts'

export type AdminNavSection = {
	readonly id: string
	readonly href: string
	readonly label: string
	readonly description: string
	readonly icon: IconName
}

export const ADMIN_NAV_ITEMS: ReadonlyArray<AdminNavSection> = [
	{
		id: 'overview',
		href: '/admin',
		label: 'Overview',
		description: 'Admin console directory and quick navigation.',
		icon: 'home',
	},
	{
		id: 'users',
		href: '/admin/users',
		label: 'Users',
		description: 'Inspect accounts, roles, suspension, limits, and deletions.',
		icon: 'users',
	},
	{
		id: 'orgs',
		href: '/admin/orgs',
		label: 'Organizations',
		description: 'Browse organizations, seats, plans, wallets, and quotas.',
		icon: 'briefcase',
	},
	{
		id: 'insights',
		href: '/admin/insights',
		label: 'Insights',
		description:
			'Signups, usage, launch signals, client versions, and sessions.',
		icon: 'pie-chart',
	},
	{
		id: 'feature-flags',
		href: '/admin/feature-flags',
		label: 'Feature flags',
		description: 'Global rollout switches, metrics, and user/org overrides.',
		icon: 'flag',
	},
	{
		id: 'roles',
		href: '/admin/roles',
		label: 'Roles',
		description: 'RBAC role permissions and user role assignments.',
		icon: 'shield',
	},
	{
		id: 'reserved-usernames',
		href: '/admin/reserved-usernames',
		label: 'Reserved usernames',
		description: 'Manage built-in and custom handle reservations.',
		icon: 'user-cross',
	},
	{
		id: 'banners',
		href: '/admin/banners',
		label: 'Banners',
		description: 'Create, toggle, and archive global system banners.',
		icon: 'announcement',
	},
	{
		id: 'platform-integrations',
		href: '/admin/platform-integrations',
		label: 'Platform integrations',
		description: 'Manage built-in OAuth apps, scopes, and visibility.',
		icon: 'globe',
	},
	{
		id: 'starter-templates',
		href: '/admin/starter-templates',
		label: 'Starter templates',
		description: 'Curate and order starter app templates.',
		icon: 'box',
	},
	{
		id: 'provider-marks',
		href: '/admin/provider-marks',
		label: 'Provider marks',
		description: 'Manage provider brand marks and aliases.',
		icon: 'photo',
	},
	{
		id: 'codemods',
		href: '/admin/codemods',
		label: 'Codemods',
		description: 'Run fleet scans, dry-runs, applies, and reverts.',
		icon: 'code',
	},
	{
		id: 'community-reports',
		href: '/admin/community-reports',
		label: 'Community reports',
		description: 'Moderate reported community listings.',
		icon: 'warning-triangle',
	},
	{
		id: 'platform-feedback',
		href: '/admin/platform-feedback',
		label: 'Platform feedback',
		description: 'Triage user friction, bugs, and suggestions.',
		icon: 'message',
	},
	{
		id: 'system-email',
		href: '/admin/system-email',
		label: 'System email',
		description: 'Inspect system inbox messages and send test emails.',
		icon: 'inbox',
	},
] as const

export function resolveAdminNavSection(pathname: string): string {
	const normalized = pathname.replace(/\/+$/, '') || '/admin'
	if (normalized === '/admin') return 'overview'
	if (normalized.startsWith('/admin/account-deletions')) return 'users'
	const match = normalized.match(/^\/admin\/([^/?#]+)/)
	const segment = match?.[1]
	if (!segment) return 'overview'
	const found = ADMIN_NAV_ITEMS.find((item) => item.id === segment)
	return found ? found.id : 'overview'
}

export function formatAdminDate(value: string | null | undefined): string {
	if (!value) return '—'
	const parsed = Date.parse(value)
	if (Number.isNaN(parsed)) return value
	return new Date(parsed).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
}

export function formatAdminCurrencyMicroUsd(
	microUsd: number | null | undefined,
): string {
	if (microUsd === null || microUsd === undefined) return '—'
	const usd = microUsd / 1_000_000
	return new Intl.NumberFormat('en-US', {
		style: 'currency',
		currency: 'USD',
		maximumFractionDigits: 2,
	}).format(usd)
}

export function formatAdminPlanLabel(plan: string): string {
	if (!plan) return 'Free'
	return plan.charAt(0).toUpperCase() + plan.slice(1)
}

export function formatAdminOrgRole(role: OrgRole): string {
	switch (role) {
		case 'owner':
			return 'Owner'
		case 'admin':
			return 'Admin'
		case 'billing':
			return 'Billing'
		default:
			return 'Member'
	}
}

export function formatAdminBytes(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`
	return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

/**
 * Shared header for Admin Console views with title, description, and optional
 * right-aligned action buttons.
 */
@Component({
	selector: 'kody-admin-page-header',
	imports: [KodyInlineComponent, KodyStackComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.admin-header {
			display: flex;
			flex-wrap: wrap;
			align-items: flex-start;
			justify-content: space-between;
			gap: var(--spacing-md, 1rem);
			padding-bottom: var(--spacing-md, 1rem);
			border-bottom: 1px solid var(--color-border);
		}
		.admin-header-title {
			margin: 0;
			font-size: clamp(1.35rem, 2.5vw, 1.75rem);
			line-height: 1.2;
		}
		.admin-header-desc {
			margin: 0;
			color: var(--color-text-muted);
			max-width: 56rem;
		}
	`,
	template: `
		<header class="admin-header">
			<kody-stack gap="xs">
				<h1 class="admin-header-title">{{ title() }}</h1>
				@if (description(); as desc) {
					<p class="admin-header-desc">{{ desc }}</p>
				}
			</kody-stack>
			<kody-inline gap="sm">
				<ng-content select="[kodyAdminHeaderActions]" />
			</kody-inline>
		</header>
	`,
})
export class AdminPageHeaderComponent {
	readonly title = input.required<string>()
	readonly description = input<string | undefined>(undefined)
}

/**
 * Shared error boundary view for Admin RPC queries:
 * - Renders `<kody-route-error-page>` when `forbiddenError` is present (403).
 * - Renders a recoverable `<kody-alert tone="error">` with a Retry button for
 *   non-403 failures or unavailable extended handlers.
 */
@Component({
	selector: 'kody-admin-query-error',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (forbiddenError(); as denied) {
			<kody-route-error-page [error]="denied" />
		} @else if (error(); as err) {
			<kody-alert tone="error" role="alert">
				<kody-stack gap="sm">
					<span>{{ err.message || fallbackMessage() }}</span>
					<kody-inline gap="sm">
						<kody-button variant="secondary" size="xs" (clicked)="retry.emit()">
							Retry
						</kody-button>
					</kody-inline>
				</kody-stack>
			</kody-alert>
		}
	`,
})
export class AdminQueryErrorComponent {
	readonly forbiddenError = input<PermissionDeniedError | null>(null)
	readonly error = input<Error | null>(null)
	readonly fallbackMessage = input<string>('Unable to load admin data.')

	readonly retry = output<void>()
}
