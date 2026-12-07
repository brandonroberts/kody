import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import {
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
} from '#angular/core/index.ts'
import { orgWaitingWorkflowsQuery } from './workspace-rpc.ts'

/**
 * Org Waiting queue (`/@<orgSlug>/-/waiting`): surfaces workflows and agent
 * actions currently waiting for approval, input, or external completion.
 */
@Component({
	selector: 'kody-workspace-waiting-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (waitingQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-waiting-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<h1 class="kody-page-title">Waiting</h1>
					<p class="kody-page-description">
						Approvals, paused workflows, and agent runs waiting on you.
					</p>
				</header>

				@if (waitingQuery.isPending()) {
					<kody-loading-indicator label="Loading waiting items" />
				} @else if (items().length === 0) {
					<section class="kody-card" data-testid="waiting-item-first-use">
						<h2 class="kody-card-title">All clear</h2>
						<p class="kody-description">
							Nothing is currently waiting for action in @{{ orgSlug() }}.
						</p>
						<kody-inline gap="sm">
							<kody-button
								[href]="'/@' + orgSlug() + '/-/workflows'"
								variant="secondary"
								size="sm"
							>
								View workflows
							</kody-button>
							<kody-button
								[href]="'/@' + orgSlug() + '/-/activity'"
								variant="ghost"
								size="sm"
							>
								View activity
							</kody-button>
						</kody-inline>
					</section>
				} @else {
					<kody-stack gap="sm">
						@for (item of items(); track item.id) {
							<article class="kody-card">
								<kody-inline justify="between" gap="sm">
									<strong>{{ item.title }}</strong>
									<kody-badge tone="warning">{{ item.status }}</kody-badge>
								</kody-inline>
								<kody-inline gap="sm">
									<kody-button
										[href]="'/@' + orgSlug() + '/-/workflows/' + item.id"
										variant="primary"
										size="xs"
									>
										Review
									</kody-button>
								</kody-inline>
							</article>
						}
					</kody-stack>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceWaitingPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly waitingQuery = injectPageQuery(() =>
		orgWaitingWorkflowsQuery(this.actorKey(), {
			orgSlug: this.orgSlug(),
			status: 'waiting',
		}),
	)

	protected readonly items = computed(() => {
		const runs = this.waitingQuery.data()?.payload?.runs ?? []
		return runs.map((run, index) => ({
			id: String(run['id'] ?? index),
			title: String(
				run['name'] ?? run['workflowName'] ?? run['id'] ?? 'Workflow',
			),
			status: String(run['status'] ?? 'waiting'),
		}))
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Waiting · @${this.orgSlug()} | Kody`,
			})
		})
	}
}
