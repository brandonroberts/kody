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
	KodySiteLinkComponent,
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
import type { AdminReservedUsernamesLoaderData } from '#universal/loader-data.ts'
import {
	createBoundAdminPageQuery,
	loadAdminReservedUsernamesRpc,
	releaseAdminUsernamesRpc,
	reserveAdminUsernamesRpc,
	resolveAdminAccessError,
	type AdminPageEnvelope,
} from './admin-rpc.ts'
import {
	AdminPageHeaderComponent,
	AdminQueryErrorComponent,
	formatAdminDate,
} from './admin-shared.ts'

export function parseReservedUsernamesInput(raw: string): Array<string> {
	return Array.from(
		new Set(
			raw
				.split(/[\s,]+/)
				.map((part) => part.trim().toLowerCase().replace(/^@/, ''))
				.filter((part) => part.length > 0),
		),
	)
}

@Component({
	selector: 'kody-admin-reserved-usernames-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodySiteLinkComponent,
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
		.admin-chip-grid {
			display: flex;
			flex-wrap: wrap;
			gap: var(--spacing-xs, 0.5rem);
		}
		.admin-chip {
			display: inline-flex;
			align-items: center;
			gap: var(--spacing-xs, 0.35rem);
			padding: 0.25rem 0.6rem;
			border: 1px solid var(--color-border);
			border-radius: 999px;
			font-family: var(--font-mono, monospace);
			font-size: 0.8rem;
		}
		.admin-muted {
			margin: 0;
			font-size: 0.85rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		<kody-stack gap="lg" data-testid="admin-reserved-usernames-page">
			@if (forbiddenError(); as denied) {
				<kody-admin-query-error [forbiddenError]="denied" />
			} @else {
				<kody-admin-page-header
					title="Reserved usernames"
					description="Reserve protected handles and inspect built-in reservations or conflicts with existing accounts."
				/>

				<kody-toolbar [count]="filteredCountLabel()">
					<div kodyToolbarSearch>
						<kody-input
							type="search"
							size="sm"
							placeholder="Filter reserved usernames…"
							ariaLabel="Filter reserved usernames"
							[value]="searchQuery()"
							(valueChange)="searchQuery.set($event)"
						/>
					</div>
				</kody-toolbar>

				@if (notice(); as msg) {
					<kody-alert [tone]="msg.tone" role="status">{{
						msg.text
					}}</kody-alert>
				}

				<div class="admin-panel">
					<kody-section
						title="Reserve or release usernames"
						description="Enter one or more handles separated by commas, spaces, or newlines."
						[headingLevel]="4"
					>
						<kody-field label="Handles">
							<kody-textarea
								[rows]="3"
								placeholder="support, security, billing"
								[value]="usernamesInput()"
								(valueChange)="usernamesInput.set($event)"
							/>
						</kody-field>
						<kody-inline gap="sm">
							<kody-button
								variant="primary"
								size="sm"
								[disabled]="parsedHandles().length === 0"
								[pending]="reserveMutation.isPending()"
								(clicked)="reserve()"
							>
								Reserve ({{ parsedHandles().length }})
							</kody-button>
							<kody-button
								variant="secondary"
								size="sm"
								[disabled]="parsedHandles().length === 0"
								[pending]="releaseMutation.isPending()"
								(clicked)="release()"
							>
								Release ({{ parsedHandles().length }})
							</kody-button>
						</kody-inline>
					</kody-section>
				</div>

				@if (query.isPending()) {
					<kody-loading-indicator label="Loading reserved usernames" />
				} @else if (query.isError() && !forbiddenError()) {
					<kody-admin-query-error
						[error]="query.error()"
						fallbackMessage="Unable to load reserved usernames."
						(retry)="query.refetch()"
					/>
				} @else if (payload(); as data) {
					@if (data.updatedAt) {
						<p class="admin-muted">
							Last updated {{ formatDate(data.updatedAt) }}
							@if (data.updatedBy) {
								by {{ data.updatedBy }}
							}
						</p>
					}

					@if (data.conflicts.length > 0) {
						<div class="admin-panel">
							<kody-section
								title="Existing account conflicts"
								[headingLevel]="4"
							>
								<kody-stack gap="xs">
									@for (conflict of data.conflicts; track conflict.username) {
										<kody-inline justify="between" gap="sm">
											<kody-site-link
												[href]="'/admin/users/' + conflict.stableUserId"
											>
												@{{ conflict.username }}
											</kody-site-link>
											<kody-badge tone="warning">Conflict</kody-badge>
										</kody-inline>
									}
								</kody-stack>
							</kody-section>
						</div>
					}

					<div class="admin-panel">
						<kody-section
							title="Custom reservations"
							[description]="
								filteredAdded().length + ' custom reserved handles'
							"
							[headingLevel]="4"
						>
							@if (filteredAdded().length === 0) {
								<p class="admin-muted">No custom reserved handles match.</p>
							} @else {
								<div class="admin-chip-grid">
									@for (handle of filteredAdded(); track handle) {
										<span class="admin-chip">
											@{{ handle }}
											<kody-button
												variant="ghost"
												size="xs"
												[pending]="releaseMutation.isPending()"
												(clicked)="releaseSingle(handle)"
											>
												Release
											</kody-button>
										</span>
									}
								</div>
							}
						</kody-section>
					</div>

					<div class="admin-panel">
						<kody-section
							title="Built-in reservations"
							[description]="filteredBuiltIn().length + ' built-in handles'"
							[headingLevel]="4"
						>
							<div class="admin-chip-grid">
								@for (handle of filteredBuiltIn(); track handle) {
									<span class="admin-chip">@{{ handle }}</span>
								}
							</div>
						</kody-section>
					</div>
				}
			}
		</kody-stack>
	`,
})
export class AdminReservedUsernamesPageComponent {
	private readonly queryClient = inject(QueryClient)
	private readonly head = inject(DocumentHeadService)
	private readonly scope = injectMatchedPageScope()
	private readonly rpc = injectRpcCaller()

	protected readonly formatDate = formatAdminDate
	protected readonly searchQuery = signal('')
	protected readonly usernamesInput = signal('')
	protected readonly notice = signal<{
		tone: 'info' | 'error'
		text: string
	} | null>(null)

	private readonly pageQueryFn = createBoundAdminPageQuery<
		{ returnTo?: string },
		AdminPageEnvelope<AdminReservedUsernamesLoaderData>
	>('loadAdminReservedUsernames', loadAdminReservedUsernamesRpc, this.rpc)

	protected readonly query = injectPageQuery(() =>
		this.pageQueryFn(this.scope().actorKey, {
			returnTo: '/admin/reserved-usernames',
		}),
	)

	protected readonly forbiddenError = computed(() =>
		resolveAdminAccessError(this.query.data(), this.query.error()),
	)

	protected readonly payload =
		computed<AdminReservedUsernamesLoaderData | null>(() => {
			const data = this.query.data()
			if (!data || data.forbidden) return null
			return data.payload
		})

	protected readonly parsedHandles = computed(() =>
		parseReservedUsernamesInput(this.usernamesInput()),
	)

	protected readonly filteredAdded = computed(() => {
		const needle = this.searchQuery().trim().toLowerCase()
		const list = this.payload()?.added ?? []
		return needle
			? list.filter((item) => item.toLowerCase().includes(needle))
			: list
	})

	protected readonly filteredBuiltIn = computed(() => {
		const needle = this.searchQuery().trim().toLowerCase()
		const list = this.payload()?.builtIn ?? []
		return needle
			? list.filter((item) => item.toLowerCase().includes(needle))
			: list
	})

	protected readonly filteredCountLabel = computed(
		() =>
			`${this.filteredAdded().length + this.filteredBuiltIn().length} reserved handles`,
	)

	protected readonly reserveMutation = injectMutation(() => ({
		mutationFn: (usernames: Array<string>) =>
			this.rpc.call<
				{ usernames: Array<string> },
				AdminReservedUsernamesLoaderData
			>(reserveAdminUsernamesRpc.id, reserveAdminUsernamesRpc.method, {
				usernames,
			}),
		onSuccess: (_res, usernames) => {
			this.usernamesInput.set('')
			this.notice.set({
				tone: 'info',
				text: `Reserved ${usernames.length} username(s).`,
			})
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminReservedUsernames'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to reserve usernames.',
			})
		},
	}))

	protected readonly releaseMutation = injectMutation(() => ({
		mutationFn: (usernames: Array<string>) =>
			this.rpc.call<
				{ usernames: Array<string> },
				AdminReservedUsernamesLoaderData
			>(releaseAdminUsernamesRpc.id, releaseAdminUsernamesRpc.method, {
				usernames,
			}),
		onSuccess: (_res, usernames) => {
			this.usernamesInput.set('')
			this.notice.set({
				tone: 'info',
				text: `Released ${usernames.length} username(s).`,
			})
			void this.queryClient.invalidateQueries({
				queryKey: ['page', this.scope().actorKey, 'loadAdminReservedUsernames'],
			})
		},
		onError: (err) => {
			this.notice.set({
				tone: 'error',
				text: err.message || 'Unable to release usernames.',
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
					title: 'Reserved Usernames | Admin | Kody',
					robots: 'noindex, nofollow',
				})
			}
		})
	}

	protected reserve(): void {
		const handles = this.parsedHandles()
		if (handles.length === 0) return
		this.reserveMutation.mutate(handles)
	}

	protected release(): void {
		const handles = this.parsedHandles()
		if (handles.length === 0) return
		this.releaseMutation.mutate(handles)
	}

	protected releaseSingle(handle: string): void {
		this.releaseMutation.mutate([handle])
	}
}
