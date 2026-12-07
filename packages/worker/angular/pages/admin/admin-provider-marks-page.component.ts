import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import { injectMutation, QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodyStackComponent,
	KodyTextareaComponent,
	KodyToolbarComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	filterMarks,
	groupMarks,
	splitAliasInput,
} from '#client/routes/admin-provider-marks-shared.ts'
import type {
	AdminProviderMark,
	AdminProviderMarksLoaderData,
} from '#universal/loader-data.ts'
import {
	createBoundAdminPageQuery,
	deleteAdminProviderMarkRpc,
	loadAdminProviderMarksRpc,
	resolveAdminAccessError,
	saveAdminProviderMarkRpc,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-provider-marks-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodyStackComponent,
		KodyTextareaComponent,
		KodyToolbarComponent,
		AdminPageHeaderComponent,
		AdminQueryErrorComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.admin-panel {
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-md, 0.75rem);
			background: var(--color-surface);
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.admin-mark-grid {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
			gap: var(--spacing-sm, 0.75rem);
		}
		.admin-mark-card {
			padding: var(--spacing-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
			display: grid;
			gap: var(--spacing-xs, 0.4rem);
		}
		.admin-mark-logo {
			width: 28px;
			height: 28px;
			object-fit: contain;
			background: var(--color-logo-well, #ffffff);
			border-radius: 0.35rem;
			padding: 3px;
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
		.admin-code {
			font-family: var(--font-mono, monospace);
			font-size: 0.8rem;
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-provider-marks-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Provider marks"
					description="Upload, alias, and remove provider brand marks shown across credentials and integrations."
				/>

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				<div class="admin-panel">
					<kody-section title="Add or update provider mark" [headingLevel]="4">
						<kody-inline gap="md" align="end">
							<kody-field label="Slug">
								<kody-input
									size="sm"
									placeholder="linear"
									[value]="slug()"
									(valueChange)="slug.set($event)"
								/>
							</kody-field>
							<kody-field label="Label">
								<kody-input
									size="sm"
									placeholder="Linear"
									[value]="label()"
									(valueChange)="label.set($event)"
								/>
							</kody-field>
							<kody-field label="Aliases">
								<kody-input
									size="sm"
									placeholder="linear.app, linearapp"
									[value]="aliases()"
									(valueChange)="aliases.set($event)"
								/>
							</kody-field>
						</kody-inline>
						<kody-field label="SVG markup (optional)">
							<kody-textarea
								[rows]="3"
								placeholder="<svg viewBox='0 0 24 24'>…</svg>"
								[value]="svgMarkup()"
								(valueChange)="svgMarkup.set($event)"
							/>
						</kody-field>
						<kody-inline gap="sm">
							<kody-button
								variant="primary"
								size="sm"
								[disabled]="!slug().trim() || !label().trim()"
								[pending]="saveMutation.isPending()"
								(clicked)="saveMark()"
							>
								Save mark
							</kody-button>
						</kody-inline>
					</kody-section>
				</div>

				<kody-toolbar [count]="filteredMarks().length + ' marks'">
					<div kodyToolbarSearch>
						<kody-input
							type="search"
							size="sm"
							placeholder="Search slug, label, or alias…"
							ariaLabel="Search provider marks"
							[value]="searchQuery()"
							(valueChange)="searchQuery.set($event)"
						/>
					</div>
				</kody-toolbar>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading provider marks" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load provider marks."
						(retry)="query.refetch()"
					/>
				} @else {
					@for (group of groupedMarks(); track group.key) {
						<div class="admin-panel">
							<kody-section [title]="group.key" [headingLevel]="4">
								<div class="admin-mark-grid">
									@for (mark of group.marks; track mark.slug) {
										<div class="admin-mark-card">
											<kody-inline justify="between" gap="sm">
												<kody-inline gap="xs">
													@if (mark.logoPath) {
														<img
															class="admin-mark-logo"
															[src]="mark.logoPath"
															[alt]="mark.label"
														/>
													}
													<kody-stack gap="xs">
														<strong>{{ mark.label }}</strong>
														<code class="admin-code">{{ mark.slug }}</code>
													</kody-stack>
												</kody-inline>
												<kody-button
													variant="ghost"
													size="xs"
													[pending]="deleteMutation.isPending()"
													(clicked)="deleteMark(mark.slug)"
												>
													Delete
												</kody-button>
											</kody-inline>
											<kody-inline gap="xs">
												@for (alias of mark.aliases; track alias) {
													<kody-badge tone="neutral">{{ alias }}</kody-badge>
												}
											</kody-inline>
										</div>
									}
								</div>
							</kody-section>
						</div>
					} @empty {
						<div class="admin-panel">
							<p class="admin-muted">No provider marks found.</p>
						</div>
					}
				}
			}
		</kody-stack>
	`,
})
export class AdminProviderMarksPageComponent {
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly searchQuery = signal('')
	protected readonly slug = signal('')
	protected readonly label = signal('')
	protected readonly aliases = signal('')
	protected readonly svgMarkup = signal('')
	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		void,
		AdminPageEnvelope<AdminProviderMarksLoaderData>
	>('loadAdminProviderMarks', loadAdminProviderMarksRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, undefined),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly marks = computed<Array<AdminProviderMark>>(() => {
		const data = this.query.data()
		if (!data || data.forbidden) return []
		return data.payload.marks
	})

	protected readonly filteredMarks = computed(() =>
		filterMarks(this.marks(), this.searchQuery()),
	)

	protected readonly groupedMarks = computed(() =>
		groupMarks(this.filteredMarks()),
	)

	protected readonly saveMutation = injectMutation(() => ({
		mutationFn: (input: {
			slug: string
			label: string
			aliases: Array<string>
			svgMarkup?: string
		}) =>
			this.rpc.call<typeof input, { ok: true }>(
				saveAdminProviderMarkRpc.id,
				saveAdminProviderMarkRpc.method,
				input,
			),
		onSuccess: (_res, vars) => {
			this.slug.set('')
			this.label.set('')
			this.aliases.set('')
			this.svgMarkup.set('')
			this.notice.set({
				tone: 'info',
				text: `Saved provider mark "${vars.slug}".`,
			})
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminProviderMarks'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to save provider mark.',
			})
		},
	}))

	protected readonly deleteMutation = injectMutation(() => ({
		mutationFn: (slug: string) =>
			this.rpc.call<{ slug: string }, { ok: true }>(
				deleteAdminProviderMarkRpc.id,
				deleteAdminProviderMarkRpc.method,
				{ slug },
			),
		onSuccess: (_res, slug) => {
			this.notice.set({
				tone: 'info',
				text: `Deleted provider mark "${slug}".`,
			})
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminProviderMarks'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to delete provider mark.',
			})
		},
	}))

	constructor() {
		effect(() => {
			const data = this.query.data()
			if (data && 'head' in data && data.head) {
				this.head.applyHead(data.head)
			} else {
				this.head.applyHead({
					title: 'Provider Marks | Admin | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected saveMark(): void {
		const slug = this.slug().trim()
		const label = this.label().trim()
		if (!slug || !label) return
		this.saveMutation.mutate({
			slug,
			label,
			aliases: splitAliasInput(this.aliases()),
			...(this.svgMarkup().trim()
				? { svgMarkup: this.svgMarkup().trim() }
				: {}),
		})
	}

	protected deleteMark(slug: string): void {
		this.deleteMutation.mutate(slug)
	}
}
