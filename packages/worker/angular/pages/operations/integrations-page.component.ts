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
	selector: 'kody-integrations-page',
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
		<kody-stack gap="lg" data-testid="integrations-page">
			<kody-section
				title="Integrations"
				description="Manage OAuth apps and third-party provider connections authorized for packages in this workspace."
			>
				<kody-toolbar>
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Filter integrations…"
							ariaLabel="Filter integrations"
							[value]="searchFilter()"
							(valueChange)="updateSearch($event)"
						/>
					</div>
				</kody-toolbar>
				<div class="ops-card">
					<kody-stack gap="sm">
						<kody-inline justify="between">
							<strong>Workspace integrations</strong>
							<kody-badge tone="accent">@{{ orgSlug() }}</kody-badge>
						</kody-inline>
						@if (selectedIntegration(); as name) {
							<p>
								Inspecting integration: <strong>{{ name }}</strong>
							</p>
						}
						<kody-inline gap="sm">
							<kody-button
								variant="secondary"
								size="sm"
								[href]="'/@' + orgSlug() + '/-/credentials'"
							>
								Manage credentials
							</kody-button>
							<kody-button variant="ghost" size="sm" href="/docs/connect">
								Connection guides
							</kody-button>
						</kody-inline>
					</kody-stack>
				</div>
			</kody-section>
		</kody-stack>
	`,
})
export class IntegrationsPageComponent {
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
	readonly selectedIntegration = computed(
		() =>
			this.routeParams().get('integrationName') ??
			this.routeParams().get('appSlug') ??
			null,
	)

	constructor() {
		effect(() => {
			this.head.applyHead({ title: `Integrations — @${this.orgSlug()} | Kody` })
		})
	}

	updateSearch(value: string): void {
		void navigatePresentationParams(this.router, this.route, {
			q: value || null,
		})
	}
}
