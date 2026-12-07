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
	KodyInlineComponent,
	KodySectionComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
} from '#angular/core/index.ts'

@Component({
	selector: 'kody-secret-providers-page',
	standalone: true,
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodySectionComponent,
		KodyStackComponent,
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
		<kody-stack gap="lg" data-testid="secret-providers-page">
			<kody-section
				title="Secret providers"
				description="Connect external vaults such as 1Password or AWS Secrets Manager to bind credentials without duplicating raw secret values."
			>
				<div class="ops-card">
					<kody-stack gap="sm">
						<kody-inline justify="between">
							<strong>Organization scope</strong>
							<kody-badge tone="accent">@{{ orgSlug() }}</kody-badge>
						</kody-inline>
						<p>
							Configure vault bindings and approve provider access requests for
							packages in this organization.
						</p>
						<kody-inline gap="sm">
							<kody-button
								variant="primary"
								size="sm"
								[href]="'/@' + orgSlug() + '/-/credentials'"
							>
								View credentials
							</kody-button>
						</kody-inline>
					</kody-stack>
				</div>
			</kody-section>
		</kody-stack>
	`,
})
export class SecretProvidersPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly scope = injectMatchedPageScope()
	private readonly head = inject(DocumentHeadService)

	private readonly routeParams = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})

	readonly orgSlug = computed(
		() => this.scope().orgSlug ?? this.routeParams().get('orgSlug') ?? '',
	)

	constructor() {
		effect(() => {
			this.head.applyHead({
				title: `Secret providers — @${this.orgSlug()} | Kody`,
			})
		})
	}
}
