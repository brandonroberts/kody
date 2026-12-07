import { ChangeDetectionStrategy, Component, computed } from '@angular/core'
import {
	KodyButtonComponent,
	KodySiteLinkComponent,
	KodyTableComponent,
} from '#angular/components/index.ts'
import {
	injectPageQuery,
	injectShellQuery,
	KodyIntentPreloadDirective,
} from '#angular/core/index.ts'
import { docHref } from '#universal/docs-nav.ts'
import { orgBillingPath } from '#universal/org-pages.ts'
import {
	formatDurableObjectRowsRead,
	formatMinJobInterval,
	weeklyComputeWindowNote,
	type PlanLimits,
} from '#universal/plans.ts'
import {
	pricingLimitColumns,
	type PricingLimitColumn,
} from '#universal/pricing-limits.ts'
import { publicSignupPrimaryCta } from '#universal/public-signup-copy.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

type LimitRow = {
	label: string
	key: keyof PlanLimits
	format?: (value: number) => string
	chargedPastInclude?: true
}

type LimitGroup = {
	title: string
	note?: string
	rows: ReadonlyArray<LimitRow>
}

const countFormat = new Intl.NumberFormat('en-US')
const sizeFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

function formatLimitBytes(bytes: number): string {
	const units = ['B', 'KB', 'MB', 'GB']
	let value = bytes
	let unit = 0
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024
		unit += 1
	}
	return `${sizeFormat.format(value)} ${units[unit]}`
}

const LIMIT_GROUPS: ReadonlyArray<LimitGroup> = [
	{
		title: 'Packages & jobs',
		rows: [
			{ label: 'Connected repos', key: 'maxRepos' },
			{ label: 'Saved packages', key: 'maxSavedPackages' },
			{ label: 'Scheduled jobs', key: 'maxScheduledJobs' },
			{
				label: 'Fastest job interval',
				key: 'minJobIntervalMs',
				format: formatMinJobInterval,
			},
			{ label: 'Active repo sessions', key: 'maxRepoSessions' },
		],
	},
	{
		title: 'Compute',
		note: weeklyComputeWindowNote,
		rows: [
			{ label: 'Concurrent workflows', key: 'maxConcurrentWorkflows' },
			{
				label: 'Unique execute workers per day',
				key: 'maxExecuteUniqueWorkersPerDay',
			},
			{
				label: 'Unique execute workers per week',
				key: 'maxExecuteUniqueWorkersPerWeek',
			},
			{ label: 'Outbound fetches per day', key: 'maxOutboundFetchesPerDay' },
			{ label: 'Outbound fetches per week', key: 'maxOutboundFetchesPerWeek' },
			{ label: 'Job runs per day', key: 'maxJobRunsPerDay' },
			{
				label: 'Automation invocations per day',
				key: 'maxAutomationInvocationsPerDay',
			},
			{
				label: 'Worker compute per month',
				key: 'maxUniqueWorkerDaysPerMonth',
				chargedPastInclude: true,
			},
			{
				label: 'Durable Object rows read per month',
				key: 'maxDurableObjectRowsReadPerMonth',
				format: formatDurableObjectRowsRead,
				chargedPastInclude: true,
			},
		],
	},
	{
		title: 'Email',
		rows: [
			{ label: 'Sends per day', key: 'maxEmailSendsPerDay' },
			{ label: 'Receives per day', key: 'maxEmailReceivesPerDay' },
			{ label: 'Stored messages', key: 'maxStoredEmailMessages' },
			{
				label: 'Maximum message size',
				key: 'maxEmailMessageBytes',
				format: formatLimitBytes,
			},
		],
	},
	{
		title: 'Storage & secrets',
		rows: [
			{ label: 'Stored secrets', key: 'maxSecrets' },
			{
				label: 'Durable storage',
				key: 'maxStorageBytes',
				format: formatLimitBytes,
			},
		],
	},
]

/**
 * Public pricing page (`/pricing`): Free, Pro, Teams/Enterprise contact strip,
 * and honest spec-sheet limits table generated directly from `#universal/plans.ts`.
 */
@Component({
	selector: 'kody-pricing-page',
	imports: [
		KodyButtonComponent,
		KodySiteLinkComponent,
		KodyTableComponent,
		KodyIntentPreloadDirective,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-pricing {
			max-width: 52rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: clamp(2rem, 5vw, 3.5rem);
		}
		.kody-pricing-head {
			text-align: center;
			display: grid;
			gap: var(--spacing-md, 1rem);
			justify-items: center;
		}
		.kody-pricing-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2.2rem, 5.5vw, 3.3rem);
			line-height: 1.06;
			letter-spacing: -0.028em;
		}
		.kody-pricing-head em {
			font-style: normal;
			color: var(--color-primary-text);
		}
		.kody-pricing-head p {
			margin: 0;
			max-width: 38rem;
			color: var(--color-text-muted);
			font-size: 1.08rem;
			line-height: 1.55;
		}
		.kody-pricing-plans {
			display: grid;
			grid-template-columns: repeat(2, minmax(0, 1fr));
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-plan-card {
			display: grid;
			gap: var(--spacing-md, 1rem);
			padding: var(--spacing-xl, 2rem);
			align-content: space-between;
		}
		.kody-plan-card--pro {
			border: 2px solid var(--color-primary);
		}
		.kody-plan-title {
			margin: 0;
			font-family: var(--font-display);
			font-size: 1.45rem;
			font-weight: 720;
		}
		.kody-plan-price {
			margin: 0;
			font-family: var(--font-display);
			font-size: 2.6rem;
			font-weight: 760;
			letter-spacing: -0.03em;
			line-height: 1;
		}
		.kody-plan-price--pro {
			color: var(--color-primary-text);
		}
		.kody-plan-price small {
			font-size: 1rem;
			font-weight: 500;
			color: var(--color-text-muted);
		}
		.kody-plan-note {
			margin: -0.5rem 0 0;
			font-size: 0.9rem;
			color: var(--color-text-muted);
		}
		.kody-plan-copy {
			margin: 0;
			color: var(--color-text-muted);
			line-height: 1.55;
		}
		.kody-plan-teams {
			grid-column: 1 / -1;
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-md, 1rem);
			padding: var(--spacing-lg, 1.5rem) var(--spacing-xl, 2rem);
		}
		.kody-limits {
			display: grid;
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-limits-title {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(1.5rem, 3vw, 2rem);
			font-weight: 720;
		}
		.kody-limits-group {
			display: grid;
			gap: var(--spacing-sm, 0.75rem);
		}
		.kody-limits-group-title {
			margin: 0;
			font-family: var(--font-display);
			font-size: 1.15rem;
			font-weight: 680;
		}
		.kody-limits-note {
			margin: 0;
			font-size: 0.9rem;
			color: var(--color-text-muted);
		}
		@media (max-width: 720px) {
			.kody-pricing-plans {
				grid-template-columns: minmax(0, 1fr);
			}
		}
	`,
	template: `
		<section class="kody-pricing" data-testid="pricing-page">
			<header class="kody-pricing-head">
				<h1>
					Start free.<br />
					Pay when Kody <em>earns it</em>.
				</h1>
				<p>
					Your agents' cloud is a factory: it turns the work they do once into
					durable software that keeps running. Every plan is the whole factory.
					You pay for volume.
				</p>
			</header>

			<div class="kody-pricing-plans">
				<section
					aria-labelledby="plan-free"
					class="kody-surface-card kody-plan-card"
				>
					<div style="display: grid; gap: var(--spacing-sm, 0.75rem);">
						<h2 id="plan-free" class="kody-plan-title">Free</h2>
						<p class="kody-plan-price">$0</p>
						<p class="kody-plan-copy">
							The whole
							<kody-site-link
								[href]="factoryGuideHref"
								[kodyPreload]="factoryGuideHref"
								>factory</kody-site-link
							>. 5 jobs, no faster than every 15 minutes.
						</p>
					</div>
					<div>
						@if (isSignedIn()) {
							<kody-button href="/account" variant="primary" size="lg">
								Open your account
							</kody-button>
						} @else {
							<kody-button
								[href]="signedOutCta.href"
								variant="primary"
								size="lg"
							>
								{{ signedOutCta.label }}
							</kody-button>
						}
					</div>
				</section>

				<section
					aria-labelledby="plan-pro"
					class="kody-surface-card kody-plan-card kody-plan-card--pro"
				>
					<div style="display: grid; gap: var(--spacing-sm, 0.75rem);">
						<h2 id="plan-pro" class="kody-plan-title">Pro</h2>
						<p class="kody-plan-price kody-plan-price--pro">
							$12<small>/month</small>
						</p>
						<p class="kody-plan-note">or $120/year</p>
						<p class="kody-plan-copy">
							Same
							<kody-site-link
								[href]="factoryGuideHref"
								[kodyPreload]="factoryGuideHref"
								>factory</kody-site-link
							>. More room for jobs, workflows, and daily volume, with a monthly
							include. Need more? Add prepaid credits. Improved search when the
							candidate pool is ambiguous.
						</p>
					</div>
					<div>
						<kody-button [href]="proCtaHref()" variant="primary" size="lg">
							{{ isSignedIn() ? 'Manage billing' : signedOutCta.label }}
						</kody-button>
					</div>
				</section>

				<section
					aria-labelledby="plan-teams"
					class="kody-surface-card kody-plan-teams"
				>
					<div style="display: grid; gap: 0.35rem;">
						<h2 id="plan-teams" class="kody-plan-title">Teams / Enterprise</h2>
						<p class="kody-plan-copy">
							Running Kody across a team or with higher needs? Email us.
							We&rsquo;re shaping that offering and want to hear your needs.
						</p>
					</div>
					<kody-button
						href="mailto:kody@kody.codes"
						variant="secondary"
						size="lg"
					>
						Email us
					</kody-button>
				</section>
			</div>

			<section aria-labelledby="limits-title" class="kody-limits">
				<h2 id="limits-title" class="kody-limits-title">Plan limits</h2>
				@for (group of limitGroups; track group.title) {
					<div class="kody-limits-group">
						<h3 class="kody-limits-group-title">{{ group.title }}</h3>
						@if (group.note) {
							<p class="kody-limits-note">{{ group.note }}</p>
						}
						<kody-table>
							<thead>
								<tr>
									<th scope="col">Resource</th>
									@for (col of columns; track col.id) {
										<th scope="col">
											{{ col.plan }}
											<span
												style="display: block; font-weight: 400; font-size: 0.8rem; color: var(--color-text-muted);"
											>
												{{ col.price }}
											</span>
										</th>
									}
								</tr>
							</thead>
							<tbody>
								@for (row of group.rows; track row.key) {
									<tr>
										<th scope="row">{{ row.label }}</th>
										@for (col of columns; track col.id) {
											<td>{{ formatCell(col, row) }}</td>
										}
									</tr>
								}
							</tbody>
						</kody-table>
					</div>
				}
			</section>
		</section>
	`,
})
export class PricingPageComponent {
	private readonly queries = injectPublicQueries()
	private readonly shellQuery = injectShellQuery(() => ({
		actorKey: safeActorKey(),
		search: '',
		orgSlug: null,
	}))

	protected readonly pageQuery = injectPageQuery(() =>
		this.queries.loadStaticPage(safeActorKey(), '/pricing'),
	)

	protected readonly isSignedIn = computed(
		() => this.shellQuery.data()?.session != null,
	)

	protected readonly proCtaHref = computed(() => {
		const session = this.shellQuery.data()?.session
		if (!session) return this.signedOutCta.href
		const personal = session.organizations.find((org) => org.personal)
		return personal ? orgBillingPath(personal.slug) : '/account/organizations'
	})

	protected readonly signedOutCta = publicSignupPrimaryCta()
	protected readonly factoryGuideHref = docHref('kody-factory')
	protected readonly columns = pricingLimitColumns
	protected readonly limitGroups = LIMIT_GROUPS

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.pageQuery.data()?.head),
			errorSignal: this.pageQuery.error,
			fallbackKey: 'pricing',
			fallbackPathname: () => '/pricing',
		})
	}

	protected formatCell(col: PricingLimitColumn, row: LimitRow): string {
		const raw = col.limits[row.key]
		if (typeof raw !== 'number') return String(raw)
		const formatted = row.format ? row.format(raw) : countFormat.format(raw)
		if (row.chargedPastInclude && col.chargesPastInclude) {
			return `${formatted}+ (prepaid credits)`
		}
		return formatted
	}
}
