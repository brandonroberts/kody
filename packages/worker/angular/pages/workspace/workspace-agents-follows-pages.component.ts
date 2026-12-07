import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
	KodyInlineComponent,
	KodyNotFoundPageComponent,
	KodySectionComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	KODY_RESPONSE_STATE,
} from '#angular/core/index.ts'
import {
	accountConnectionAgentIds,
	isAccountConnectionAgent,
} from '#universal/account-connections.ts'
import {
	onboardingAgentLabel,
	type McpClientKind,
} from '#universal/onboarding-mcp-clients.ts'

@Component({
	selector: 'kody-workspace-agents-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
		KodyInlineComponent,
		KodyNotFoundPageComponent,
		KodySectionComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (isUnknownAgent()) {
			<kody-not-found-page />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-agents-page">
				@if (isNew() || selectedAgent()) {
					<div>
						<a
							[href]="'/@' + orgSlug() + '/-/agents'"
							data-testid="account-connections-back"
							class="kody-text-link kody-text-link--muted"
						>
							← Back to agents
						</a>
					</div>
				}

				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<kody-inline justify="between" gap="md">
						<h1 class="kody-page-title">{{ headingTitle() }}</h1>
						<kody-badge tone="accent">@{{ orgSlug() }}</kody-badge>
					</kody-inline>
				</header>

				@if (selectedAgent(); as agent) {
					<kody-section
						[title]="'Connect ' + agentLabel(agent)"
						description="Add this workspace MCP endpoint to your agent configuration and complete OAuth sign-in."
					>
						<div class="kody-card">
							<kody-stack gap="sm">
								<div aria-label="MCP URL">
									<code>{{ mcpUrl() }}</code>
								</div>
								<kody-inline gap="sm">
									<kody-copy-text-button
										[value]="mcpUrl()"
										idleLabel="Copy MCP URL"
										copiedLabel="Copied"
										variant="secondary"
										size="sm"
									/>
									<kody-button
										variant="primary"
										size="sm"
										[href]="'/onboarding/step-1/' + agent"
									>
										Open setup guide
									</kody-button>
								</kody-inline>
							</kody-stack>
						</div>
					</kody-section>
				} @else if (isNew()) {
					<kody-section
						title="Add a new MCP client or agent"
						description="Choose your agent to view step-by-step connection instructions."
					>
						<div class="kody-card">
							<kody-stack gap="sm">
								<kody-inline gap="sm">
									@for (agentId of agentIds; track agentId) {
										<kody-site-link
											[href]="'/@' + orgSlug() + '/-/agents/new/' + agentId"
											linkClass="kody-btn kody-btn--secondary kody-btn--sm"
										>
											{{ agentLabel(agentId) }}
										</kody-site-link>
									}
								</kody-inline>
								<div aria-label="MCP URL">
									<code>{{ mcpUrl() }}</code>
								</div>
							</kody-stack>
						</div>
					</kody-section>
				} @else {
					<section aria-label="Connected agents">
						<kody-section
							title="Agents & MCP clients"
							description="Connect AI coding agents to this workspace over MCP and manage their access."
						>
							<div class="kody-card">
								<kody-stack gap="sm">
									<p>
										Review connected MCP clients and connect additional agents
										to this workspace.
									</p>
									<div aria-label="MCP URL">
										<code>{{ mcpUrl() }}</code>
									</div>
									<kody-inline gap="sm">
										<a
											[href]="'/@' + orgSlug() + '/-/agents/new'"
											data-testid="account-connections-add"
											class="kody-btn kody-btn--primary kody-btn--sm"
										>
											Connect an agent
										</a>
										<kody-button
											variant="secondary"
											size="sm"
											[href]="'/@' + orgSlug() + '/-/mcp-servers'"
										>
											MCP servers
										</kody-button>
										<kody-button
											variant="ghost"
											size="sm"
											href="/account/connected-apps"
										>
											Connected apps
										</kody-button>
									</kody-inline>
								</kody-stack>
							</div>
						</kody-section>
					</section>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceAgentsPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly head = inject(DocumentHeadService)
	private readonly responseState = inject(KODY_RESPONSE_STATE, {
		optional: true,
	})

	protected readonly agentIds = accountConnectionAgentIds

	private readonly routeData = toSignal(this.route.data, {
		initialValue: this.route.snapshot.data,
	})
	private readonly routeParams = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly orgSlug = computed(
		() => this.scope().orgSlug ?? this.routeParams().get('orgSlug') ?? '',
	)
	protected readonly agentView = computed(
		() =>
			(this.routeData()['agentView'] as 'list' | 'new' | 'new-agent') ?? 'list',
	)
	protected readonly isNew = computed(() => this.agentView() === 'new')
	protected readonly rawAgentParam = computed(
		() => this.routeParams().get('agent') ?? null,
	)
	protected readonly selectedAgent = computed<McpClientKind | null>(() => {
		const raw = this.rawAgentParam()
		return raw && isAccountConnectionAgent(raw) ? raw : null
	})
	protected readonly isUnknownAgent = computed(
		() =>
			this.agentView() === 'new-agent' &&
			this.rawAgentParam() !== null &&
			this.selectedAgent() === null,
	)
	protected readonly headingTitle = computed(() => {
		const agent = this.selectedAgent()
		if (agent) return `Connect ${this.agentLabel(agent)}`
		if (this.isNew()) return 'Connect an agent'
		return 'Agents'
	})
	protected readonly mcpUrl = computed(() => {
		const origin = this.head.readCanonicalOrigin() ?? 'https://kody.codes'
		return `${origin.replace(/\/$/, '')}/mcp`
	})

	constructor() {
		effect(() => {
			if (this.isUnknownAgent()) {
				if (this.responseState && this.responseState.status === 200) {
					this.responseState.status = 404
				}
				this.head.applyHead({ title: 'Not found | Kody' })
				return
			}
			this.head.applyHead({
				title: `${this.headingTitle()} — @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected agentLabel(agent: McpClientKind): string {
		return onboardingAgentLabel(agent)
	}
}

@Component({
	selector: 'kody-workspace-follows-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodySectionComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<kody-stack gap="lg" data-testid="workspace-follows-page">
			<header class="kody-page-header">
				<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
				<kody-inline justify="between" gap="md">
					<h1 class="kody-page-title">Follows</h1>
					<kody-badge tone="accent">@{{ orgSlug() }}</kody-badge>
				</kody-inline>
			</header>

			<kody-section
				title="Followed creators & packages"
				description="Discover and follow published packages and creators across the Kody community."
			>
				<div class="kody-card">
					<kody-stack gap="sm">
						<p>Browse the community catalog to follow creators and packages.</p>
						<kody-inline gap="sm">
							<kody-button variant="primary" size="sm" href="/community">
								Explore community
							</kody-button>
							<kody-button
								variant="secondary"
								size="sm"
								[href]="'/@' + orgSlug() + '/-/overview'"
							>
								Back to overview
							</kody-button>
						</kody-inline>
					</kody-stack>
				</div>
			</kody-section>
		</kody-stack>
	`,
})
export class WorkspaceFollowsPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly head = inject(DocumentHeadService)

	private readonly routeParams = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	protected readonly orgSlug = computed(
		() => this.scope().orgSlug ?? this.routeParams().get('orgSlug') ?? '',
	)

	constructor() {
		effect(() => {
			this.head.applyHead({ title: `Follows — @${this.orgSlug()} | Kody` })
		})
	}
}
