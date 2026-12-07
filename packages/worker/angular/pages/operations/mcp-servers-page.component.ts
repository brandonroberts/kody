import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import { toSignal } from '@angular/core/rxjs-interop'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodySectionComponent,
	KodyStackComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectRpcCaller,
	navigatePresentationParams,
} from '#angular/core/index.ts'

@Component({
	selector: 'kody-mcp-servers-page',
	standalone: true,
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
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
							type="search"
							placeholder="Search MCP servers…"
							[ariaLabel]="
								isCreateMode() ? 'Search servers' : 'Search credentials'
							"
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

				@if (isCreateMode()) {
					<div class="ops-card" data-testid="mcp-server-create-form">
						<form (submit)="submitAddServer($event)" novalidate>
							<kody-stack gap="md">
								<h2 style="margin: 0">Add MCP server</h2>
								@if (formError(); as err) {
									<kody-alert tone="error" role="alert">{{ err }}</kody-alert>
								}
								<kody-field label="Name">
									<kody-input
										name="name"
										[value]="serverName()"
										(valueChange)="serverName.set($event)"
										[required]="true"
										[disabled]="submitting()"
									/>
								</kody-field>
								<kody-field label="Server URL">
									<kody-input
										type="url"
										name="url"
										[value]="serverUrl()"
										(valueChange)="serverUrl.set($event)"
										[required]="true"
										[disabled]="submitting()"
									/>
								</kody-field>
								<kody-inline gap="sm">
									<kody-button
										type="submit"
										variant="primary"
										size="sm"
										[pending]="submitting()"
										pendingLabel="Adding…"
										[disabled]="submitting()"
									>
										Add server
									</kody-button>
								</kody-inline>
							</kody-stack>
						</form>
					</div>
				}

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
	private readonly rpc = injectRpcCaller()

	private readonly queryParams = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})
	private readonly routeParams = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})
	private readonly routeData = toSignal(this.route.data, {
		initialValue: this.route.snapshot.data,
	})

	readonly orgSlug = computed(
		() => this.scope().orgSlug ?? this.routeParams().get('orgSlug') ?? '',
	)
	readonly isCreateMode = computed(
		() => this.routeData()?.['createMode'] === true,
	)
	readonly searchFilter = computed(() => this.queryParams().get('q') ?? '')
	readonly selectedServerId = computed(
		() => this.routeParams().get('serverId') ?? null,
	)

	readonly serverName = signal('')
	readonly serverUrl = signal('')
	readonly submitting = signal(false)
	readonly formError = signal<string | null>(null)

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

	async submitAddServer(event: Event): Promise<void> {
		event.preventDefault()
		if (this.submitting()) return
		const name = this.serverName().trim()
		const url = this.serverUrl().trim()
		if (!name || !url) {
			this.formError.set('Name and server URL are required.')
			return
		}
		this.submitting.set(true)
		this.formError.set(null)
		try {
			const res = await this.rpc.call<
				{ orgSlug: string; name: string; url: string },
				{ selectedServerId?: string }
			>('credentials/addMcpServer', 'POST', {
				orgSlug: this.orgSlug(),
				name,
				url,
			})
			if (res?.selectedServerId) {
				await this.router.navigateByUrl(
					`/@${encodeURIComponent(this.orgSlug())}/-/mcp-servers/${encodeURIComponent(res.selectedServerId)}`,
				)
			}
		} catch (error) {
			this.formError.set(
				error instanceof Error ? error.message : 'Unable to add server.',
			)
		} finally {
			this.submitting.set(false)
		}
	}
}
