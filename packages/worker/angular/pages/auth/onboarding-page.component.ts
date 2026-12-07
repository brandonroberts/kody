import { isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	PLATFORM_ID,
	signal,
} from '@angular/core'
import { ActivatedRoute } from '@angular/router'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyCodeBlockComponent,
	KodyInlineComponent,
	KodySectionComponent,
	KodySiteLinkComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import { DocumentHeadService, injectRpcCaller } from '#angular/core/index.ts'

type OnboardingBannerPayload = {
	needsOnboarding: boolean
	checklist?: {
		items?: ReadonlyArray<{
			id: string
			title: string
			completed: boolean
			href?: string
		}>
	}
} | null

const ONBOARDING_AGENTS = [
	{
		id: 'claude-code',
		label: 'Claude Code',
		command: 'claude mcp add --transport http kody https://kody.codes/mcp',
	},
	{
		id: 'cursor',
		label: 'Cursor',
		command: 'npx -y @kodycodes/cli connect cursor',
	},
	{
		id: 'codex',
		label: 'Codex',
		command: 'codex mcp add kody --url https://kody.codes/mcp',
	},
	{
		id: 'vscode',
		label: 'VS Code',
		command: 'npx -y @kodycodes/cli connect vscode',
	},
] as const

const ONBOARDING_SERVICES = [
	{ id: 'github', label: 'GitHub', description: 'Repos, PRs, and issues' },
	{
		id: 'google',
		label: 'Google Workspace',
		description: 'Gmail, Calendar, and Drive',
	},
	{ id: 'slack', label: 'Slack', description: 'Channels and messages' },
	{ id: 'notion', label: 'Notion', description: 'Pages and databases' },
] as const

@Component({
	selector: 'kody-onboarding-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyCodeBlockComponent,
		KodyInlineComponent,
		KodySectionComponent,
		KodySiteLinkComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
		}
		.onboarding-shell {
			max-width: 48rem;
			margin: var(--space-xl, 2rem) auto;
			padding: 0 var(--space-md, 1rem);
		}
		.onboarding-card {
			padding: var(--space-xl, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-lg, 0.75rem);
			background: var(--color-surface);
		}
		.onboarding-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
			gap: var(--space-md, 1rem);
		}
		.choice-card {
			padding: var(--space-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.5rem);
			background: var(--color-canvas);
		}
		.page-title {
			margin: 0;
			font-size: var(--font-size-2xl, 1.75rem);
			font-weight: 700;
		}
		.muted {
			margin: 0;
			color: var(--color-text-muted);
			font-size: var(--font-size-sm, 0.875rem);
		}
	`,
	template: `
		<main id="main" tabindex="-1" class="onboarding-shell">
			<kody-stack gap="lg">
				<kody-stack gap="xs">
					<kody-inline gap="sm" justify="between">
						<kody-badge tone="accent">Step {{ step() }} of 3</kody-badge>
						<kody-site-link href="/account">Skip to account</kody-site-link>
					</kody-inline>
					<h1 class="page-title">Get started with Kody</h1>
					<p class="muted">
						Connect your AI agent, authorize your tools, and run your first
						workspace workflow.
					</p>
				</kody-stack>

				<kody-inline gap="sm">
					<kody-button
						href="/onboarding/step-1"
						[variant]="step() === 1 ? 'primary' : 'secondary'"
						size="sm"
					>
						1. Connect agent
					</kody-button>
					<kody-button
						href="/onboarding/step-2"
						[variant]="step() === 2 ? 'primary' : 'secondary'"
						size="sm"
					>
						2. Connect service
					</kody-button>
					<kody-button
						href="/onboarding/step-3"
						[variant]="step() === 3 ? 'primary' : 'secondary'"
						size="sm"
					>
						3. Run first prompt
					</kody-button>
				</kody-inline>

				<section class="onboarding-card">
					@if (step() === 1) {
						<kody-section
							title="Connect your AI agent"
							description="Pick your client to copy the MCP connection command."
						>
							<div
								class="onboarding-grid"
								data-testid="onboarding-agent-picker"
							>
								@for (agent of agents; track agent.id) {
									<div class="choice-card">
										<kody-stack gap="sm">
											<strong>{{ agent.label }}</strong>
											<kody-button
												[href]="'/onboarding/step-1/' + agent.id"
												[variant]="
													selectedAgent() === agent.id ? 'primary' : 'secondary'
												"
												size="sm"
											>
												{{
													selectedAgent() === agent.id ? 'Selected' : 'Choose'
												}}
											</kody-button>
										</kody-stack>
									</div>
								}
							</div>

							@if (activeAgent(); as current) {
								<kody-stack gap="sm">
									<p class="muted">
										Run this in your terminal to connect {{ current.label }}:
									</p>
									<kody-copy-code-block
										[code]="current.command"
										language="bash"
									/>
								</kody-stack>
							}

							<kody-inline justify="end" gap="sm">
								<kody-button
									href="/onboarding/step-2"
									variant="primary"
									size="md"
								>
									Next: Connect a service
								</kody-button>
							</kody-inline>
						</kody-section>
					} @else if (step() === 2) {
						<kody-section
							title="Connect a service"
							description="Give your agent scoped access to an external provider."
						>
							<div class="onboarding-grid">
								@for (service of services; track service.id) {
									<div class="choice-card">
										<kody-stack gap="xs">
											<strong>{{ service.label }}</strong>
											<p class="muted">{{ service.description }}</p>
											<kody-button
												[href]="'/connect/oauth?provider=' + service.id"
												[variant]="
													selectedService() === service.id
														? 'primary'
														: 'secondary'
												"
												size="sm"
											>
												Connect {{ service.label }}
											</kody-button>
										</kody-stack>
									</div>
								}
							</div>
							<kody-inline justify="between" gap="sm">
								<kody-button
									href="/onboarding/step-1"
									variant="secondary"
									size="md"
								>
									Back
								</kody-button>
								<kody-button
									href="/onboarding/step-3"
									variant="primary"
									size="md"
								>
									Next: First prompt
								</kody-button>
							</kody-inline>
						</kody-section>
					} @else {
						<kody-section
							title="Try your first Kody prompt"
							description="Ask your connected agent to inspect your workspace and save its first memory."
						>
							<kody-copy-code-block
								code="Use Kody to inspect my workspace and create a welcome memory with today's date."
								language="text"
							/>
							<kody-inline justify="between" gap="sm">
								<kody-button
									href="/onboarding/step-2"
									variant="secondary"
									size="md"
								>
									Back
								</kody-button>
								<kody-button
									href="/account/organizations"
									variant="primary"
									size="md"
								>
									Open workspace
								</kody-button>
							</kody-inline>
						</kody-section>
					}
				</section>

				@if (checklist().length > 0) {
					<section class="onboarding-card">
						<kody-section title="Onboarding checklist">
							<kody-stack gap="xs">
								@for (item of checklist(); track item.id) {
									<kody-inline justify="between" gap="sm">
										<span>{{ item.title }}</span>
										<kody-badge [tone]="item.completed ? 'accent' : 'neutral'">
											{{ item.completed ? 'Done' : 'Pending' }}
										</kody-badge>
									</kody-inline>
								}
							</kody-stack>
						</kody-section>
					</section>
				}
			</kody-stack>
		</main>
	`,
})
export class OnboardingPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly head = inject(DocumentHeadService)
	private readonly rpc = injectRpcCaller()
	private readonly platformId = inject(PLATFORM_ID)

	protected readonly agents = ONBOARDING_AGENTS
	protected readonly services = ONBOARDING_SERVICES
	protected readonly step = signal<1 | 2 | 3>(1)
	protected readonly selectedAgent = signal<string>('claude-code')
	protected readonly selectedService = signal<string | null>(null)
	protected readonly checklist = signal<
		ReadonlyArray<{
			id: string
			title: string
			completed: boolean
			href?: string
		}>
	>([])

	protected readonly activeAgent = computed(
		() =>
			this.agents.find((a) => a.id === this.selectedAgent()) ?? this.agents[0],
	)

	constructor() {
		const routeStep =
			(this.route.snapshot.data['step'] as 1 | 2 | 3 | undefined) ?? 1
		this.step.set(routeStep)
		const agentParam = this.route.snapshot.paramMap.get('agent')
		if (agentParam) this.selectedAgent.set(agentParam)
		const serviceParam = this.route.snapshot.paramMap.get('service')
		if (serviceParam) this.selectedService.set(serviceParam)

		this.head.applyRouteHeadKey('onboarding', {
			pathname: `/onboarding/step-${routeStep}`,
		})
		if (isPlatformBrowser(this.platformId)) {
			void this.loadChecklist()
		}
	}

	private async loadChecklist(): Promise<void> {
		try {
			const res = await this.rpc.call<undefined, OnboardingBannerPayload>(
				'account/loadAccountOnboardingBanner',
				'GET',
				undefined,
			)
			if (res?.checklist?.items) {
				this.checklist.set(res.checklist.items)
			}
		} catch {
			// Signed-out or unverified visitors still see the static onboarding steps.
		}
	}
}
