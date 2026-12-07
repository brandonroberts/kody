import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import {
	KodyBadgeComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyPageSectionComponent,
	KodyRouteErrorPageComponent,
	KodyStackComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
} from '#angular/core/index.ts'
import { orgCustomDomainsQuery, orgSettingsQuery } from './workspace-rpc.ts'

/**
 * Org Settings page (`/@<orgSlug>/-/settings`), including a progressive
 * `PageSection` for custom domains when the user has `org:write`.
 */
@Component({
	selector: 'kody-workspace-settings-page',
	imports: [
		KodyBadgeComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyPageSectionComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (settingsQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-settings-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<h1 class="kody-page-title">Settings</h1>
					<p class="kody-page-description">
						Organization profile, visibility, and custom domain configuration.
					</p>
				</header>

				@if (settingsQuery.isPending()) {
					<kody-loading-indicator label="Loading settings" />
				} @else {
					<section class="kody-card">
						<kody-inline justify="between" gap="sm">
							<h2 class="kody-card-title">
								{{ org()?.displayName ?? '@' + orgSlug() }}
							</h2>
							<kody-badge
								[tone]="
									org()?.profileVisibility === 'public' ? 'accent' : 'neutral'
								"
							>
								{{ org()?.profileVisibility ?? 'private' }}
							</kody-badge>
						</kody-inline>
						<div class="kody-detail-grid">
							<div class="kody-detail-item">
								<span class="kody-detail-label">Handle</span>
								<span class="kody-detail-value"
									>@{{ org()?.slug ?? orgSlug() }}</span
								>
							</div>
							<div class="kody-detail-item">
								<span class="kody-detail-label">Workspace type</span>
								<span class="kody-detail-value">
									{{ org()?.personal ? 'Personal' : 'Organization' }}
								</span>
							</div>
						</div>
						@if (org()?.description; as desc) {
							<p class="kody-description">{{ desc }}</p>
						}
					</section>

					@if (canManageDomains()) {
						<kody-page-section
							label="Custom domains"
							[query]="customDomainsSection()"
							[loadWhenVisible]="true"
							minBlockSize="8rem"
							[contentTemplate]="domainsTpl"
						/>
					}
				}

				<ng-template #domainsTpl let-domainsData>
					<section class="kody-card">
						<h2 class="kody-card-title">Custom domains</h2>
						<p class="kody-description">
							{{
								domainsData
									? 'Custom domain configuration loaded.'
									: 'No custom domains configured.'
							}}
						</p>
					</section>
				</ng-template>
			</kody-stack>
		}
	`,
})
export class WorkspaceSettingsPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly settingsQuery = injectPageQuery(() =>
		orgSettingsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	protected readonly org = computed(() => this.settingsQuery.data()?.org)
	protected readonly canManageDomains = computed(
		() =>
			this.settingsQuery.data()?.canManageDomains === true ||
			this.settingsQuery.data()?.canEdit === true,
	)

	protected readonly customDomainsSection = computed(() =>
		orgCustomDomainsQuery(this.actorKey(), { slug: this.orgSlug() }),
	)

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Settings · @${this.orgSlug()} | Kody`,
			})
		})
	}
}
