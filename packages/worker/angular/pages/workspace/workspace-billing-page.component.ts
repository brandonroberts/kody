import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import { toast } from '#client/toast.ts'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import { orgBillingQuery } from './workspace-rpc.ts'

/**
 * Org Billing (`/@<orgSlug>/-/billing`) and Checkout Completion
 * (`/@<orgSlug>/-/billing/success`, with `preload: false` on its route so
 * hover never consumes a checkout completion session).
 */
@Component({
	selector: 'kody-workspace-billing-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (billingQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-billing-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<kody-inline justify="between" gap="md">
						<h1 class="kody-page-title">
							{{ isSuccessView() ? 'Billing confirmed' : 'Billing' }}
						</h1>
						<kody-button
							[href]="'/@' + orgSlug() + '/-/usage'"
							variant="secondary"
							size="sm"
						>
							Usage & credits
						</kody-button>
					</kody-inline>
				</header>

				@if (isSuccessView()) {
					<section class="kody-card" data-testid="billing-success-card">
						<kody-alert tone="info" role="status">
							Your subscription checkout completed. Your workspace plan is now
							active.
						</kody-alert>
						<kody-inline gap="sm">
							<kody-button
								[href]="'/@' + orgSlug() + '/-/billing'"
								variant="primary"
								size="sm"
							>
								View billing details
							</kody-button>
							<kody-button
								[href]="'/@' + orgSlug() + '/-/overview'"
								variant="secondary"
								size="sm"
							>
								Return to overview
							</kody-button>
						</kody-inline>
					</section>
				} @else if (billingQuery.isPending()) {
					<kody-loading-indicator label="Loading billing" />
				} @else {
					@if (payload()?.billingError; as errMsg) {
						<kody-alert tone="error" role="alert">{{ errMsg }}</kody-alert>
					}
					@if (payload()?.promoNotice?.message; as promoMsg) {
						<kody-alert
							[tone]="payload()?.promoNotice?.ok ? 'info' : 'error'"
							role="status"
						>
							{{ promoMsg }}
						</kody-alert>
					}

					<section class="kody-card">
						<kody-inline justify="between" gap="sm">
							<h2 class="kody-card-title">Current plan</h2>
							<kody-badge tone="accent">
								{{ payload()?.plan ?? 'Free' }}
							</kody-badge>
						</kody-inline>
						<div class="kody-detail-grid">
							<div class="kody-detail-item">
								<span class="kody-detail-label">Status</span>
								<span class="kody-detail-value">{{
									payload()?.status ?? 'Active'
								}}</span>
							</div>
							@if (payload()?.interval; as interval) {
								<div class="kody-detail-item">
									<span class="kody-detail-label">Billing cycle</span>
									<span class="kody-detail-value">{{ interval }}</span>
								</div>
							}
							@if (payload()?.currentPeriodEnd; as periodEnd) {
								<div class="kody-detail-item">
									<span class="kody-detail-label">Current period ends</span>
									<span class="kody-detail-value">{{ periodEnd }}</span>
								</div>
							}
						</div>

						<kody-inline gap="sm">
							@if (payload()?.hasBillingPortal) {
								<kody-button
									type="button"
									variant="primary"
									size="sm"
									[pending]="busy()"
									pendingLabel="Opening portal..."
									(clicked)="openPortal()"
								>
									Manage in Stripe portal
								</kody-button>
							} @else {
								<kody-button
									type="button"
									variant="primary"
									size="sm"
									[pending]="busy()"
									pendingLabel="Starting checkout..."
									(clicked)="upgrade('month')"
								>
									Upgrade to Pro (Monthly)
								</kody-button>
								<kody-button
									type="button"
									variant="secondary"
									size="sm"
									[disabled]="busy()"
									(clicked)="upgrade('year')"
								>
									Upgrade to Pro (Annual)
								</kody-button>
							}
						</kody-inline>
					</section>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceBillingPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)
	protected readonly isSuccessView = computed(
		() => this.route.snapshot.data?.['billingSuccess'] === true,
	)

	protected readonly busy = signal<boolean>(false)

	protected readonly billingQuery = injectPageQuery(() => {
		const qp = this.route.snapshot.queryParamMap
		return orgBillingQuery(this.actorKey(), {
			orgSlug: this.orgSlug(),
			billing: qp.get('billing'),
			error: qp.get('error'),
			code: qp.get('code'),
		})
	})

	protected readonly payload = computed(() => this.billingQuery.data()?.payload)

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: this.isSuccessView()
					? `Billing confirmed · @${this.orgSlug()} | Kody`
					: `Billing · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected async upgrade(interval: 'month' | 'year'): Promise<void> {
		if (this.busy()) return
		this.busy.set(true)
		try {
			const res = await this.rpc.call<
				{ orgSlug: string; plan: 'pro'; interval: 'month' | 'year' },
				{ url?: string }
			>('billing/startCheckout', 'POST', {
				orgSlug: this.orgSlug(),
				plan: 'pro',
				interval,
			})
			if (res?.url && typeof window !== 'undefined') {
				window.location.assign(res.url)
			}
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Could not start checkout.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected async openPortal(): Promise<void> {
		if (this.busy()) return
		this.busy.set(true)
		try {
			const res = await this.rpc.call<{ orgSlug: string }, { url?: string }>(
				'billing/openBillingPortal',
				'POST',
				{ orgSlug: this.orgSlug() },
			)
			if (res?.url && typeof window !== 'undefined') {
				window.location.assign(res.url)
			}
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: 'Could not open billing portal.',
			)
		} finally {
			this.busy.set(false)
		}
	}
}
