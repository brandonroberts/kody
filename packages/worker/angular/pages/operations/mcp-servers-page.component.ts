import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodySectionComponent,
	KodyStackComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	navigatePresentationParams,
} from '#angular/core/index.ts'

@Component({
	selector: 'kody-mcp-servers-page',
	standalone: true,
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodySectionComponent,
		KodyStackComponent,
		KodyToolbarComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.ops-card {
			padding: var(--space-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="mcp-servers-page">
			<kody-section
				title="MCP servers"
				description="Connect external Model Context Protocol servers so your agents and packages can invoke their tools through Kody."
			>
				<kody-toolbar>
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Filter MCP servers…"
							ariaLabel="Filter MCP servers"
							[value]="searchFilter()"
							(valueChange)="updateSearch($event)"
						/>
					</div>
					<div kodyToolbarControls>
						<kody-button
							variant="primary"
							size="sm"
							[href]="'/@' + orgSlug() + '/-/mcp-servers/new'"
						>
							Add MCP server
						</kody-button>
					</div>
				</kody-toolbar>

				<div class="ops-card">
					<kody-stack gap="sm">
						<kody-inline justify="between">
							<strong>Connected MCP servers</strong>
							<kody-badge tone="accent">@{{ orgSlug() }}</kody-badge>
						</kody-inline>
						@if (selectedServerId(); as serverId) {
							<p>
								Selected server: <strong>{{ serverId }}</strong>
							</p>
						}
					</kody-stack>
				</div>
			</kody-section>
		</kody-stack>
	`,
})
export class McpServersPageComponent {
	private readonly router = inject(Router)
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly head = inject(DocumentHeadService)

	private readonly queryParams = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})
	private readonly routeParams = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	readonly orgSlug = computed(
		() => this.scope().orgSlug ?? this.routeParams().get('orgSlug') ?? '',
	)
	readonly searchFilter = computed(() => this.queryParams().get('q') ?? '')
	readonly selectedServerId = computed(
		() => this.routeParams().get('serverId') ?? null,
	)

	constructor() {
		effect(() => {
			this.head.applyHead({ title: `MCP servers — @${this.orgSlug()} | Kody` })
		})
	}

	updateSearch(value: string): void {
		void navigatePresentationParams(this.router, this.route, {
			q: value || null,
		})
	}
}
