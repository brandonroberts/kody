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
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodySelectComponent,
	KodyStackComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	navigatePresentationParams,
} from '#angular/core/index.ts'
import {
	credentialsPageQuery,
	type CredentialSummary,
} from './operations-rpc.ts'

@Component({
	selector: 'kody-values-page',
	standalone: true,
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySelectComponent,
		KodyStackComponent,
		KodyToolbarComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.ops-page {
			display: grid;
			gap: var(--space-lg, 1.5rem);
		}
		.ops-card {
			padding: var(--space-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
		}
		.ops-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--space-xs, 0.5rem);
		}
		.ops-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--space-sm, 0.75rem);
			padding: var(--space-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
		}
		.ops-meta {
			font-size: 0.875rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<div class="ops-page" data-testid="values-page">
			<kody-section
				title="Values"
				description="Scoped configuration values and credentials available across packages in this workspace."
			>
				<kody-toolbar [count]="filteredValues().length + ' values'">
					<div kodyToolbarSearch>
						<kody-input
							placeholder="Filter values…"
							ariaLabel="Filter values"
							[value]="searchFilter()"
							(valueChange)="updateFilter('q', $event)"
						/>
					</div>
					<div kodyToolbarControls>
						<kody-select
							ariaLabel="Scope filter"
							[value]="scopeFilter()"
							(valueChange)="updateFilter('scope', $event)"
						>
							<option value="">All scopes</option>
							<option value="org">Organization</option>
							<option value="personal">Personal</option>
						</kody-select>
					</div>
				</kody-toolbar>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading values" />
				} @else if (query.isError()) {
					<kody-alert tone="error">
						{{ query.error()?.message ?? 'Unable to load values.' }}
					</kody-alert>
				} @else {
					<div class="ops-card">
						@if (filteredValues().length === 0) {
							<p class="ops-meta">No values match the current filter.</p>
						} @else {
							<ul class="ops-list">
								@for (item of filteredValues(); track item.id) {
									<li class="ops-row">
										<kody-stack gap="xs">
											<strong>{{ item.name }}</strong>
											@if (item.description) {
												<span class="ops-meta">{{ item.description }}</span>
											}
										</kody-stack>
										<kody-inline gap="xs">
											@if (item.scope) {
												<kody-badge tone="neutral">{{ item.scope }}</kody-badge>
											}
											@if (item.kind) {
												<kody-badge tone="accent">{{ item.kind }}</kody-badge>
											}
										</kody-inline>
									</li>
								}
							</ul>
						}
					</div>
				}
			</kody-section>
		</div>
	`,
})
export class ValuesPageComponent {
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
	readonly scopeFilter = computed(() => this.queryParams().get('scope') ?? '')

	readonly query = injectPageQuery(() =>
		credentialsPageQuery(this.scope().actorKey, { orgSlug: this.orgSlug() }),
	)

	readonly filteredValues = computed<ReadonlyArray<CredentialSummary>>(() => {
		const raw = this.query.data()?.payload?.credentials
		const list = Array.isArray(raw) ? raw : []
		const q = this.searchFilter().trim().toLowerCase()
		const scope = this.scopeFilter()
		return list.filter((item) => {
			if (scope && item.scope !== scope) return false
			if (
				q &&
				!item.name.toLowerCase().includes(q) &&
				!(item.description ?? '').toLowerCase().includes(q)
			) {
				return false
			}
			return true
		})
	})

	constructor() {
		effect(() => {
			this.head.applyHead({ title: `Values — @${this.orgSlug()} | Kody` })
		})
	}

	updateFilter(key: string, value: string): void {
		void navigatePresentationParams(this.router, this.route, {
			[key]: value || null,
		})
	}
}
