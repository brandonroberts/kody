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
	KodySelectComponent,
	KodyStackComponent,
	KodySwitchComponent,
	KodyTextareaComponent,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
	injectRpcCaller,
} from '#angular/core/index.ts'
import {
	archiveAdminBannerRpc,
	createAdminBannerRpc,
	createBoundAdminPageQuery,
	loadAdminBannersRpc,
	resolveAdminAccessError,
	toggleAdminBannerRpc,
	type AdminBannerItem,
	type AdminBannersLoaderData,
	type AdminBannerTone,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminDate,
} from './admin-shared.ts'

@Component({
	selector: 'kody-admin-banners-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySelectComponent,
		KodyStackComponent,
		KodySwitchComponent,
		KodyTextareaComponent,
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
		.admin-banner-row {
			padding: var(--spacing-md, 1rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-sm, 0.5rem);
			display: grid;
			gap: var(--spacing-xs, 0.5rem);
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-banners-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="System banners"
					description="Create, toggle, and archive global announcement banners displayed across Kody."
				>
					<kody-inline kodyAdminHeaderActions gap="xs">
						<kody-switch
							[checked]="includeArchived()"
							ariaLabel="Show archived banners"
							(checkedChange)="includeArchived.set($event)"
						/>
						<span class="admin-muted">Show archived</span>
					</kody-inline>
				</kody-admin-page-header>

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				<div class="admin-panel">
					<kody-section title="Create system banner" [headingLevel]="4">
						<kody-stack gap="sm">
							<kody-inline gap="md" align="end">
								<kody-field label="Title">
									<kody-input
										size="sm"
										placeholder="Scheduled maintenance window"
										[value]="title()"
										(valueChange)="title.set($event)"
									/>
								</kody-field>
								<kody-field label="Tone">
									<kody-select
										size="sm"
										[value]="tone()"
										(valueChange)="setTone($event)"
									>
										<option value="info">Info</option>
										<option value="success">Success</option>
										<option value="warning">Warning</option>
										<option value="danger">Danger</option>
									</kody-select>
								</kody-field>
							</kody-inline>
							<kody-field label="Message body">
								<kody-textarea
									[rows]="3"
									placeholder="Banner copy shown to signed-in users…"
									[value]="body()"
									(valueChange)="body.set($event)"
								/>
							</kody-field>
							<kody-inline gap="md" align="end">
								<kody-field label="CTA label (optional)">
									<kody-input
										size="sm"
										placeholder="Read status"
										[value]="ctaLabel()"
										(valueChange)="ctaLabel.set($event)"
									/>
								</kody-field>
								<kody-field label="CTA link (optional)">
									<kody-input
										size="sm"
										placeholder="/docs/changelog"
										[value]="ctaHref()"
										(valueChange)="ctaHref.set($event)"
									/>
								</kody-field>
								<kody-button
									variant="primary"
									size="sm"
									[disabled]="!title().trim() || !body().trim()"
									[pending]="createMutation.isPending()"
									(clicked)="createBanner()"
								>
									Create banner
								</kody-button>
							</kody-inline>
						</kody-stack>
					</kody-section>
				</div>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading system banners" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load system banners."
						(retry)="query.refetch()"
					/>
				} @else {
					<div class="admin-panel">
						@if (banners().length === 0) {
							<p class="admin-muted">No system banners configured.</p>
						} @else {
							<kody-stack gap="sm">
								@for (banner of banners(); track banner.id) {
									<article class="admin-banner-row">
										<kody-inline justify="between" gap="sm">
											<kody-inline gap="xs">
												<strong>{{ banner.title }}</strong>
												<kody-badge [tone]="badgeTone(banner.tone)">
													{{ banner.tone }}
												</kody-badge>
												@if (banner.archivedAt) {
													<kody-badge tone="neutral">Archived</kody-badge>
												} @else if (banner.enabled) {
													<kody-badge tone="accent">Live</kody-badge>
												} @else {
													<kody-badge tone="neutral">Disabled</kody-badge>
												}
											</kody-inline>
											@if (!banner.archivedAt) {
												<kody-inline gap="sm">
													<kody-switch
														[checked]="banner.enabled"
														[disabled]="toggleMutation.isPending()"
														[ariaLabel]="'Toggle banner ' + banner.title"
														(checkedChange)="toggleBanner(banner, $event)"
													/>
													<kody-button
														variant="danger"
														size="xs"
														[pending]="archiveMutation.isPending()"
														(clicked)="archiveBanner(banner.id)"
													>
														Archive
													</kody-button>
												</kody-inline>
											}
										</kody-inline>
										<p style="margin: 0">{{ banner.body }}</p>
										<p class="admin-muted">
											Updated {{ formatDate(banner.updatedAt) }}
										</p>
									</article>
								}
							</kody-stack>
						}
					</div>
				}
			}
		</kody-stack>
	`,
})
export class AdminBannersPageComponent {
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly formatDate = formatAdminDate
	protected readonly includeArchived = signal(false)
	protected readonly title = signal('')
	protected readonly body = signal('')
	protected readonly tone = signal<AdminBannerTone>('info')
	protected readonly ctaLabel = signal('')
	protected readonly ctaHref = signal('')
	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		{ includeArchived?: boolean },
		AdminPageEnvelope<AdminBannersLoaderData>
	>('loadAdminBanners', loadAdminBannersRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, {
			includeArchived: this.includeArchived(),
		}),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly banners = computed<ReadonlyArray<AdminBannerItem>>(() => {
		const data = this.query.data()
		if (!data || data.forbidden) return []
		return data.payload.banners
	})

	protected readonly createMutation = injectMutation(() => ({
		mutationFn: (input: {
			title: string
			body: string
			tone: AdminBannerTone
			ctaLabel?: string | null
			ctaHref?: string | null
			enabled: boolean
		}) =>
			this.rpc.call<typeof input, { ok: true; banner: AdminBannerItem }>(
				createAdminBannerRpc.id,
				createAdminBannerRpc.method,
				input,
			),
		onSuccess: () => {
			this.title.set('')
			this.body.set('')
			this.ctaLabel.set('')
			this.ctaHref.set('')
			this.notice.set({ tone: 'info', text: 'Banner created.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminBanners'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to create banner.',
			})
		},
	}))

	protected readonly toggleMutation = injectMutation(() => ({
		mutationFn: (input: { id: string; enabled: boolean }) =>
			this.rpc.call<typeof input, { ok: true; banner: AdminBannerItem }>(
				toggleAdminBannerRpc.id,
				toggleAdminBannerRpc.method,
				input,
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Banner visibility updated.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminBanners'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to toggle banner.',
			})
		},
	}))

	protected readonly archiveMutation = injectMutation(() => ({
		mutationFn: (id: string) =>
			this.rpc.call<{ id: string }, { ok: true; banner: AdminBannerItem }>(
				archiveAdminBannerRpc.id,
				archiveAdminBannerRpc.method,
				{ id },
			),
		onSuccess: () => {
			this.notice.set({ tone: 'info', text: 'Banner archived.' })
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminBanners'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to archive banner.',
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
					title: 'System Banners | Admin | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected setTone(value: string): void {
		const next: AdminBannerTone =
			value === 'warning' || value === 'danger' || value === 'success'
				? value
				: 'info'
		this.tone.set(next)
	}

	protected badgeTone(
		tone: AdminBannerTone,
	): 'neutral' | 'accent' | 'warning' | 'danger' {
		if (tone === 'danger') return 'danger'
		if (tone === 'warning') return 'warning'
		if (tone === 'success') return 'accent'
		return 'neutral'
	}

	protected createBanner(): void {
		const title = this.title().trim()
		const body = this.body().trim()
		if (!title || !body) return
		this.createMutation.mutate({
			title,
			body,
			tone: this.tone(),
			ctaLabel: this.ctaLabel().trim() || null,
			ctaHref: this.ctaHref().trim() || null,
			enabled: true,
		})
	}

	protected toggleBanner(banner: AdminBannerItem, enabled: boolean): void {
		this.toggleMutation.mutate({ id: banner.id, enabled })
	}

	protected archiveBanner(id: string): void {
		this.archiveMutation.mutate(id)
	}
}
