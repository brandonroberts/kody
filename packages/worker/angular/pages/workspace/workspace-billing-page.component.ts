import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute } from '@angular/router'
import { toast } from '#client/toast.ts'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyInputDirective,
	KodyLoadingIndicatorComponent,
	KodyPageSectionComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	orgBillingCheckoutQuery,
	orgBillingMovePlanQuery,
	orgBillingQuery,
	orgBillingReferralsQuery,
	orgBillingSuccessQuery,
	type BillingReferralsResponse,
} from './workspace-rpc.ts'

function formatMinorCurrency(
	amountMinor: number,
	currency: string | null | undefined = 'usd',
): string {
	const code = (currency || 'usd').toUpperCase()
	try {
		return new Intl.NumberFormat('en-US', {
			style: 'currency',
			currency: code,
			minimumFractionDigits: 2,
			maximumFractionDigits: 2,
		}).format(amountMinor / 100)
	} catch {
		return `$${(amountMinor / 100).toFixed(2)}`
	}
}

/**
 * Org Billing (`/@<orgSlug>/-/billing`), Checkout Link
 * (`/@<orgSlug>/-/billing/checkout`), Move Plan
 * (`/@<orgSlug>/-/billing/move-plan`), and Checkout Completion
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
		KodyInputDirective,
		KodyLoadingIndicatorComponent,
		KodyPageSectionComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (activeError(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-billing-page">
				@if (isCheckoutView()) {
					<header class="kody-page-header">
						<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
						<h1 class="kody-page-title">Check out Pro</h1>
					</header>
					@if (checkoutQuery.isPending()) {
						<kody-loading-indicator label="Loading checkout" />
					} @else if (checkoutPayload(); as decision) {
						@if (decision.ok) {
							<section class="kody-card" data-testid="billing-checkout-card">
								<kody-stack gap="md">
									<p class="kody-description">
										Workspace: <strong>@{{ decision.org.slug }}</strong> ·
										Billing cycle:
										<strong>{{
											decision.interval === 'year' ? 'Annual' : 'Monthly'
										}}</strong>
									</p>
									@if (decision.offer?.message; as offerMsg) {
										<kody-alert tone="info" role="status">
											{{ offerMsg }}
										</kody-alert>
									}
									@if (decision.codeNote; as codeNote) {
										<kody-alert tone="info" role="status">
											{{ codeNote }}
										</kody-alert>
									}
									<kody-inline gap="sm">
										<kody-button
											type="button"
											variant="primary"
											size="sm"
											[pending]="busy()"
											pendingLabel="Opening Stripe..."
											(clicked)="continueCheckoutFromLink(decision.interval)"
										>
											Continue to Stripe
										</kody-button>
										<kody-button
											[href]="'/@' + orgSlug() + '/-/billing'"
											variant="secondary"
											size="sm"
										>
											Back to billing
										</kody-button>
									</kody-inline>
								</kody-stack>
							</section>
						} @else {
							<section class="kody-card">
								<kody-alert tone="error" role="alert">
									{{ decision.reason }}
								</kody-alert>
								<kody-button
									[href]="'/@' + orgSlug() + '/-/billing'"
									variant="secondary"
									size="sm"
								>
									View billing
								</kody-button>
							</section>
						}
					}
				} @else if (isSuccessView()) {
					<header class="kody-page-header">
						<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
						<h1 class="kody-page-title">
							{{ successPayload()?.planTransfer ? 'Plan moved' : 'You’re in' }}
						</h1>
					</header>
					@if (successQuery.isPending()) {
						<kody-loading-indicator label="Confirming checkout" />
					} @else {
						<section class="kody-card" data-testid="billing-success-card">
							<kody-stack gap="md">
								<kody-alert tone="info" role="status">
									@if (successPayload()?.planTransfer) {
										Your Pro plan move completed for @{{ orgSlug() }}.
									} @else {
										Your subscription checkout completed. Your workspace plan is
										now active.
									}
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
							</kody-stack>
						</section>
					}
				} @else if (isMovePlanView()) {
					<header class="kody-page-header">
						<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
						<h1 class="kody-page-title">Move plan</h1>
					</header>
					@if (movePlanQuery.isPending()) {
						<kody-loading-indicator label="Loading plan transfer" />
					} @else if (movePlanPayload(); as moveData) {
						<kody-stack gap="md" data-testid="billing-move-plan">
							@if (moveData.notice; as noticeMsg) {
								<kody-alert tone="info" role="status">{{
									noticeMsg
								}}</kody-alert>
							}
							@if (moveData.transfer; as transfer) {
								<section class="kody-card">
									<kody-stack gap="sm">
										@if (
											transfer.status === 'completed' && transfer.targetSlug
										) {
											<h2 class="kody-card-title">
												Pro now lives in @{{ transfer.targetSlug }}
											</h2>
											<p class="kody-description">
												Your Pro subscription has moved from @{{
													transfer.sourceSlug ?? orgSlug()
												}}
												to @{{ transfer.targetSlug }}.
											</p>
										} @else {
											<h2 class="kody-card-title">
												Plan transfer ({{ transfer.status }})
											</h2>
											@if (transfer.errorMessage; as transferErr) {
												<kody-alert tone="error" role="alert">
													{{ transferErr }}
												</kody-alert>
											}
										}
										<kody-inline gap="sm">
											<kody-button
												[href]="'/@' + orgSlug() + '/-/billing'"
												variant="secondary"
												size="sm"
											>
												Back to billing
											</kody-button>
										</kody-inline>
									</kody-stack>
								</section>
							} @else {
								@if (moveData.blocked; as blocked) {
									<kody-alert tone="error" role="alert">
										{{ blocked.message }}
									</kody-alert>
								}
								<section class="kody-card">
									<kody-stack gap="sm">
										<h2 class="kody-card-title">Choose a destination</h2>
										@if (moveData.targets.length === 0) {
											<p class="kody-description">
												No other organizations you own are available.
											</p>
										} @else {
											<kody-stack gap="xs">
												@for (target of moveData.targets; track target.slug) {
													<kody-site-link
														[href]="
															'/@' +
															orgSlug() +
															'/-/billing/move-plan?to=' +
															encodeSegment(target.slug)
														"
														linkClass="kody-text-link kody-text-link--primary"
													>
														{{ target.displayName || target.slug }} (@{{
															target.slug
														}})
													</kody-site-link>
												}
											</kody-stack>
										}
									</kody-stack>
								</section>

								@if (moveData.preview; as preview) {
									<section class="kody-card" data-testid="move-plan-preview">
										<kody-stack gap="md">
											<h2 class="kody-card-title">Review the move</h2>
											<div class="kody-detail-grid">
												<div class="kody-detail-item">
													<span class="kody-detail-label">From</span>
													<span class="kody-detail-value"
														>@{{ preview.source.slug }}</span
													>
												</div>
												<div class="kody-detail-item">
													<span class="kody-detail-label">To</span>
													<span class="kody-detail-value"
														>@{{ preview.target.slug }}</span
													>
												</div>
												<div class="kody-detail-item">
													<span class="kody-detail-label"
														>Remaining prepaid value</span
													>
													<strong class="kody-detail-value">{{
														formatMoney(
															preview.credit.amountMinor,
															preview.credit.currency
														)
													}}</strong>
												</div>
												<div class="kody-detail-item">
													<span class="kody-detail-label">Due today</span>
													<strong class="kody-detail-value">{{
														formatMoney(
															preview.target.dueTodayMinor,
															preview.credit.currency
														)
													}}</strong>
												</div>
											</div>

											<label class="kody-inline kody-inline--sm">
												<input
													type="checkbox"
													[checked]="moveConfirmed()"
													(change)="
														moveConfirmed.set($any($event.target).checked)
													"
												/>
												<span>
													I understand @{{ preview.source.slug }} will move to
													Free and @{{ preview.target.slug }} will take over the
													Pro plan.
												</span>
											</label>

											<kody-inline gap="sm">
												<kody-button
													type="button"
													variant="primary"
													size="sm"
													[disabled]="!moveConfirmed() || busy()"
													[pending]="busy()"
													pendingLabel="Starting checkout..."
													(clicked)="
														confirmMovePlan(
															preview.target.slug,
															preview.target.interval
														)
													"
												>
													Continue to checkout for @{{ preview.target.slug }}
												</kody-button>
											</kody-inline>
										</kody-stack>
									</section>
								}
							}
						</kody-stack>
					}
				} @else {
					<header class="kody-page-header">
						<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
						<kody-inline justify="between" gap="md">
							<h1 class="kody-page-title">Billing</h1>
							<kody-button
								[href]="'/@' + orgSlug() + '/-/usage'"
								variant="secondary"
								size="sm"
							>
								Usage & credits
							</kody-button>
						</kody-inline>
					</header>

					@if (billingQuery.isPending()) {
						<kody-loading-indicator label="Loading billing" />
					} @else {
						@if (payload()?.error; as errMsg) {
							<kody-alert tone="error" role="alert">{{ errMsg }}</kody-alert>
						}
						@if (payload()?.notice; as noticeMsg) {
							<kody-alert tone="info" role="status">{{ noticeMsg }}</kody-alert>
						}

						<section class="kody-card">
							<kody-inline justify="between" gap="sm">
								<h2 class="kody-card-title">Current plan</h2>
								<kody-badge tone="accent">
									{{ planLabel() }}
								</kody-badge>
							</kody-inline>
							<div class="kody-detail-grid">
								<div class="kody-detail-item">
									<span class="kody-detail-label">Status</span>
									<span class="kody-detail-value">{{
										payload()?.subscriptionStatus ?? 'Active'
									}}</span>
								</div>
								@if (payload()?.stripeInterval; as interval) {
									<div class="kody-detail-item">
										<span class="kody-detail-label">Billing cycle</span>
										<span class="kody-detail-value">{{ interval }}</span>
									</div>
								}
								@if (payload()?.cancelAt; as periodEnd) {
									<div class="kody-detail-item">
										<span class="kody-detail-label">Cancels at</span>
										<span class="kody-detail-value">{{ periodEnd }}</span>
									</div>
								}
							</div>

							<kody-inline gap="sm">
								@if (hasPaidSubscription()) {
									<kody-button
										type="button"
										variant="secondary"
										size="sm"
										[disabled]="true"
									>
										Current plan
									</kody-button>
									<kody-button
										type="button"
										variant="primary"
										size="sm"
										[pending]="busy()"
										pendingLabel="Opening portal..."
										(clicked)="openPortal()"
									>
										Manage subscription
									</kody-button>
									<kody-site-link
										[href]="'/@' + orgSlug() + '/-/billing/move-plan'"
										linkClass="kody-text-link kody-text-link--primary"
									>
										Move this plan to another organization
									</kody-site-link>
								} @else {
									<kody-button
										type="button"
										variant="primary"
										size="sm"
										[pending]="busy()"
										pendingLabel="Starting checkout..."
										(clicked)="upgrade('month')"
									>
										Subscribe monthly
									</kody-button>
									<kody-button
										type="button"
										variant="secondary"
										size="sm"
										[disabled]="busy()"
										(clicked)="upgrade('year')"
									>
										Subscribe yearly
									</kody-button>
								}
							</kody-inline>
						</section>

						<kody-page-section
							label="Referrals"
							[query]="referralsSectionQuery()"
							[loadWhenVisible]="true"
							minBlockSize="8rem"
							[placeholderTemplate]="referralsPlaceholderTpl"
							[contentTemplate]="referralsTpl"
						/>

						<ng-template #referralsPlaceholderTpl>
							<section class="kody-card">
								<h2 class="kody-card-title">Refer a friend</h2>
							</section>
						</ng-template>

						<ng-template #referralsTpl let-referralProgram>
							@if (asReferral(referralProgram); as referral) {
								<section class="kody-card">
									<kody-stack gap="sm">
										<h2 class="kody-card-title">Refer a friend</h2>
										<div class="kody-field">
											<label for="referral-share-url" class="kody-field-label">
												Your referral link
											</label>
											<input
												id="referral-share-url"
												kodyInput
												type="text"
												readonly
												[value]="referral.shareUrl"
											/>
										</div>
									</kody-stack>
								</section>
							}
						</ng-template>
					}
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

	private readonly queryParams = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})
	private readonly routeData = toSignal(this.route.data, {
		initialValue: this.route.snapshot.data,
	})

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)
	protected readonly isCheckoutView = computed(
		() => this.routeData()?.['billingCheckout'] === true,
	)
	protected readonly isSuccessView = computed(
		() => this.routeData()?.['billingSuccess'] === true,
	)
	protected readonly isMovePlanView = computed(
		() => this.routeData()?.['movePlan'] === true,
	)
	protected readonly isOverviewView = computed(
		() =>
			!this.isCheckoutView() && !this.isSuccessView() && !this.isMovePlanView(),
	)

	protected readonly busy = signal<boolean>(false)
	protected readonly moveConfirmed = signal<boolean>(false)
	private readonly pendingTransferId =
		typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
			? crypto.randomUUID()
			: `tr_${Date.now()}`

	protected readonly formatMoney = formatMinorCurrency

	protected encodeSegment(value: string): string {
		return encodeURIComponent(value)
	}

	protected readonly referralsSectionQuery = computed(() =>
		orgBillingReferralsQuery(this.actorKey(), {
			orgSlug: this.orgSlug(),
		}),
	)

	protected asReferral(value: unknown): BillingReferralsResponse {
		if (!value || typeof value !== 'object' || !('shareUrl' in value)) {
			return null
		}
		return value as BillingReferralsResponse
	}

	protected readonly billingQuery = injectPageQuery(() => {
		const qp = this.queryParams()
		return {
			...orgBillingQuery(this.actorKey(), {
				orgSlug: this.orgSlug(),
				billing: qp.get('billing'),
				error: qp.get('error'),
				code: qp.get('code'),
			}),
			enabled: this.isOverviewView(),
		}
	})

	protected readonly checkoutQuery = injectPageQuery(() => {
		const qp = this.queryParams()
		return {
			...orgBillingCheckoutQuery(this.actorKey(), {
				orgSlug: this.orgSlug(),
				plan: qp.get('plan'),
				interval: qp.get('interval'),
				promoCode: qp.get('promoCode') ?? qp.get('code'),
			}),
			enabled: this.isCheckoutView(),
		}
	})

	protected readonly successQuery = injectPageQuery(() => {
		const qp = this.queryParams()
		return {
			...orgBillingSuccessQuery(this.actorKey(), {
				orgSlug: this.orgSlug(),
				sessionId: qp.get('session_id'),
			}),
			enabled: this.isSuccessView(),
		}
	})

	protected readonly movePlanQuery = injectPageQuery(() => {
		const qp = this.queryParams()
		return {
			...orgBillingMovePlanQuery(this.actorKey(), {
				orgSlug: this.orgSlug(),
				to: qp.get('to'),
				interval: qp.get('interval'),
				billing: qp.get('billing'),
				transferId: qp.get('transferId'),
			}),
			enabled: this.isMovePlanView(),
		}
	})

	protected readonly payload = computed(() => this.billingQuery.data()?.payload)
	protected readonly checkoutPayload = computed(
		() => this.checkoutQuery.data()?.payload,
	)
	protected readonly successPayload = computed(
		() => this.successQuery.data()?.payload,
	)
	protected readonly movePlanPayload = computed(
		() => this.movePlanQuery.data()?.payload,
	)

	protected readonly activeError = computed(() => {
		if (this.isCheckoutView()) return this.checkoutQuery.error()
		if (this.isSuccessView()) return this.successQuery.error()
		if (this.isMovePlanView()) return this.movePlanQuery.error()
		return this.billingQuery.error()
	})

	protected readonly hasPaidSubscription = computed(() => {
		const data = this.payload()
		if (!data) return false
		return Boolean(
			data.stripePlan && data.stripePlan !== 'free' && !data.temporaryProEndsAt,
		)
	})

	protected readonly planLabel = computed(() => {
		const plan = this.payload()?.effectivePlan
		if (!plan || plan === 'free') return 'Free'
		if (plan === 'standard') return 'Pro'
		return plan
	})

	constructor() {
		effect(() => {
			this.queryParams().get('to')
			this.moveConfirmed.set(false)
		})
		effect(() => {
			const title = this.isCheckoutView()
				? `Check out Pro · @${this.orgSlug()} | Kody`
				: this.isSuccessView()
					? `Billing confirmed · @${this.orgSlug()} | Kody`
					: this.isMovePlanView()
						? `Move plan · @${this.orgSlug()} | Kody`
						: `Billing · @${this.orgSlug()} | Kody`
			this.headService.applyHead({ title })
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

	protected async continueCheckoutFromLink(
		interval: 'month' | 'year',
	): Promise<void> {
		if (this.busy()) return
		this.busy.set(true)
		try {
			const res = await this.rpc.call<
				{ orgSlug: string; interval: 'month' | 'year' },
				{ url?: string }
			>('billing/startCheckoutFromLink', 'POST', {
				orgSlug: this.orgSlug(),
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

	protected async confirmMovePlan(
		targetSlug: string,
		interval: 'month' | 'year',
	): Promise<void> {
		if (this.busy() || !this.moveConfirmed()) return
		this.busy.set(true)
		try {
			const res = await this.rpc.call<
				{
					sourceOrgSlug: string
					targetSlug: string
					interval: 'month' | 'year'
					transferId: string
				},
				{ checkoutUrl?: string | null; status?: string }
			>('billing/startPlanTransfer', 'POST', {
				sourceOrgSlug: this.orgSlug(),
				targetSlug,
				interval,
				transferId: this.pendingTransferId,
			})
			if (res?.checkoutUrl && typeof window !== 'undefined') {
				window.location.assign(res.checkoutUrl)
			}
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : 'Could not start plan move.',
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
