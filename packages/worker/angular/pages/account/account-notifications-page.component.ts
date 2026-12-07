import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import { QueryClient } from '@tanstack/angular-query'
import {
	KodyAlertComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodySectionComponent,
	KodyStackComponent,
	KodySwitchComponent,
} from '#angular/components/index.ts'
import {
	createPageQuery,
	DocumentHeadService,
	injectPageQuery,
	injectRpcCaller,
	readDocumentActorKey,
} from '#angular/core/index.ts'
import { extractErrorMessage } from '../auth/auth-rpc.ts'
import {
	AccountNavComponent,
	type NotificationsPageResponse,
} from './account-rpc.ts'

@Component({
	selector: 'kody-account-notifications-page',
	imports: [
		AccountNavComponent,
		KodyAlertComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodySectionComponent,
		KodyStackComponent,
		KodySwitchComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
		}
		.account-shell {
			max-width: 52rem;
			margin: var(--space-xl, 2rem) auto;
			padding: 0 var(--space-md, 1rem);
		}
		.account-card {
			padding: var(--space-lg, 1.25rem);
			border: 1px solid var(--color-border);
			border-radius: var(--radius-lg, 0.75rem);
			background: var(--color-surface);
		}
		.kind-row {
			padding: var(--space-sm, 0.625rem) 0;
			border-top: 1px solid var(--color-border);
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
		<main id="main" tabindex="-1" class="account-shell">
			<kody-stack gap="lg">
				<h1 class="page-title">Notifications</h1>
				<kody-account-nav activePath="/account/notifications" />

				@if (notificationsQuery.isPending()) {
					<kody-loading-indicator label="Loading notification preferences..." />
				} @else if (notificationsQuery.isError()) {
					<kody-alert tone="error" role="alert">
						{{ extractErr(notificationsQuery.error()) }}
					</kody-alert>
				} @else {
					@if (error()) {
						<kody-alert tone="error" role="alert">{{ error() }}</kody-alert>
					}

					@for (category of categories(); track category.id) {
						<section class="account-card">
							<kody-section
								[title]="category.label"
								[description]="category.description"
							>
								<kody-switch
									kodySectionActions
									[checked]="category.enabled"
									[disabled]="busyKey() === 'cat:' + category.id"
									[ariaLabel]="'Toggle ' + category.label"
									(checkedChange)="toggleCategory(category.id, $event)"
								/>

								<kody-stack gap="xs">
									@for (item of category.kinds; track item.kind) {
										<div class="kind-row">
											<kody-inline justify="between" gap="sm">
												<kody-stack gap="xs">
													<strong>{{ item.label }}</strong>
													@if (item.description) {
														<p class="muted">{{ item.description }}</p>
													}
												</kody-stack>
												<kody-inline gap="md">
													@for (
														channel of channelEntries(item.channels);
														track channel.key
													) {
														<kody-inline gap="xs">
															<span class="muted">{{ channel.key }}</span>
															<kody-switch
																[checked]="channel.enabled"
																[disabled]="
																	busyKey() === item.kind + ':' + channel.key
																"
																[ariaLabel]="item.label + ' via ' + channel.key"
																(checkedChange)="
																	togglePreference(
																		item.kind,
																		channel.key,
																		$event
																	)
																"
															/>
														</kody-inline>
													}
												</kody-inline>
											</kody-inline>
										</div>
									}
								</kody-stack>
							</kody-section>
						</section>
					}

					@if (pushDevices().length > 0) {
						<section class="account-card">
							<kody-section
								title="Browser push devices"
								description="Enable or pause push notifications on registered browsers."
							>
								<kody-stack gap="sm">
									@for (device of pushDevices(); track device.id) {
										<kody-inline justify="between" gap="sm">
											<span>{{ device.label || device.id }}</span>
											<kody-switch
												[checked]="device.enabled"
												[disabled]="busyKey() === 'device:' + device.id"
												[ariaLabel]="
													'Toggle push for ' + (device.label || device.id)
												"
												(checkedChange)="toggleDevice(device.id, $event)"
											/>
										</kody-inline>
									}
								</kody-stack>
							</kody-section>
						</section>
					}
				}
			</kody-stack>
		</main>
	`,
})
export class AccountNotificationsPageComponent {
	private readonly head = inject(DocumentHeadService)
	private readonly queryClient = inject(QueryClient)
	private readonly rpc = injectRpcCaller()

	protected readonly busyKey = signal<string | null>(null)
	protected readonly error = signal<string | null>(null)

	private readonly actorKey = this.safeActorKey()
	private readonly loadNotificationsFn = this.rpc.bind<
		Record<string, never>,
		NotificationsPageResponse
	>({
		id: 'account/loadNotificationsPage',
		method: 'GET',
	})
	private readonly pageQuery = createPageQuery(
		'loadNotificationsPage',
		this.loadNotificationsFn,
	)

	protected readonly notificationsQuery = injectPageQuery(() =>
		this.pageQuery(this.actorKey, {}),
	)
	protected readonly categories = computed(
		() => this.notificationsQuery.data()?.payload?.categories ?? [],
	)
	protected readonly pushDevices = computed(
		() => this.notificationsQuery.data()?.payload?.pushDevices ?? [],
	)

	constructor() {
		this.head.applyHead({
			title: 'Notifications | Kody',
			robots: 'noindex, nofollow',
		})
	}

	private safeActorKey(): string | null {
		try {
			return readDocumentActorKey()
		} catch {
			return null
		}
	}

	protected extractErr(err: unknown): string {
		return extractErrorMessage(err, 'Unable to load notification preferences.')
	}

	protected channelEntries(channels: Record<string, boolean>) {
		return Object.entries(channels).map(([key, enabled]) => ({ key, enabled }))
	}

	private async refresh(): Promise<void> {
		await this.queryClient.invalidateQueries({
			queryKey: ['page', this.actorKey, 'loadNotificationsPage'],
		})
	}

	protected async toggleCategory(
		categoryId: string,
		enabled: boolean,
	): Promise<void> {
		this.busyKey.set(`cat:${categoryId}`)
		this.error.set(null)
		try {
			await this.rpc.call('account/setNotificationCategory', 'POST', {
				categoryId,
				enabled,
			})
			await this.refresh()
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not update category.'))
		} finally {
			this.busyKey.set(null)
		}
	}

	protected async togglePreference(
		kind: string,
		channel: string,
		enabled: boolean,
	): Promise<void> {
		this.busyKey.set(`${kind}:${channel}`)
		this.error.set(null)
		try {
			await this.rpc.call('account/setNotificationPreference', 'POST', {
				kind,
				channel,
				enabled,
			})
			await this.refresh()
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not update preference.'))
		} finally {
			this.busyKey.set(null)
		}
	}

	protected async toggleDevice(id: string, enabled: boolean): Promise<void> {
		this.busyKey.set(`device:${id}`)
		this.error.set(null)
		try {
			await this.rpc.call('account/setBrowserPushDevice', 'POST', {
				id,
				enabled,
			})
			await this.refresh()
		} catch (err) {
			this.error.set(extractErrorMessage(err, 'Could not update push device.'))
		} finally {
			this.busyKey.set(null)
		}
	}
}
