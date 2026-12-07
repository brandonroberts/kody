import {
	isPlatformBrowser,
	isPlatformServer,
	NgTemplateOutlet,
} from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	type ElementRef,
	inject,
	input,
	PLATFORM_ID,
	signal,
	viewChild,
	type TemplateRef,
} from '@angular/core'
import {
	injectQuery,
	type CreateQueryOptions,
	type QueryKey,
} from '@tanstack/angular-query'
import { isPermissionDeniedError } from '#universal/permission-denied.ts'
import { KodyButtonComponent } from './button.component.ts'

export type PageSectionContentContext<TData> = {
	$implicit: TData
	data: TData
}

function isAccessRejectedError(error: unknown): boolean {
	if (!error) return false
	if (isPermissionDeniedError(error)) return true
	if (typeof error === 'object' && error !== null) {
		const status = (error as { status?: unknown }).status
		if (status === 401 || status === 403 || status === 404) return true
		const name = (error as { name?: unknown }).name
		if (name === 'RpcRedirectError' || name === 'NotFoundError') return true
	}
	return false
}

/**
 * Progressive / streaming page section backed by `@tanstack/angular-query`.
 * Reserves `minBlockSize` to keep CLS <= 0.01, supports deferred visibility
 * loading via `IntersectionObserver`, renders an accessible retry error box
 * on client failures, and suppresses rendering on 403/404/redirect errors.
 */
@Component({
	selector: 'kody-page-section',
	imports: [NgTemplateOutlet, KodyButtonComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		@if (shouldRenderWrapper()) {
			<div
				#sectionHost
				[attr.id]="id() ?? null"
				class="kody-page-section"
				[style.min-block-size]="minBlockSize()"
				[attr.aria-busy]="showPlaceholder() ? 'true' : null"
				[attr.data-page-section]="label()"
			>
				@if (showPlaceholder()) {
					@if (placeholderTemplate(); as ph) {
						<ng-container [ngTemplateOutlet]="ph" />
					} @else {
						<ng-content select="[kodyPageSectionPlaceholder]" />
					}
				} @else if (showError()) {
					<section
						class="kody-page-section-error"
						[attr.aria-label]="label() + ' error'"
						role="alert"
					>
						<p>{{ label() }} could not load.</p>
						<kody-button
							type="button"
							variant="ghost"
							size="xs"
							[disabled]="queryResult.isFetching()"
							(clicked)="retry()"
						>
							Try again
						</kody-button>
					</section>
				} @else if (resolvedData(); as value) {
					@if (contentTemplate(); as tpl) {
						<ng-container
							[ngTemplateOutlet]="tpl"
							[ngTemplateOutletContext]="{ $implicit: value, data: value }"
						/>
					} @else {
						<ng-content />
					}
				}
			</div>
		}
	`,
})
export class KodyPageSectionComponent<
	TData = unknown,
	TKey extends QueryKey = QueryKey,
> {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly sectionHost =
		viewChild<ElementRef<HTMLDivElement>>('sectionHost')

	readonly query =
		input.required<CreateQueryOptions<TData, Error, TData, TKey>>()
	readonly label = input.required<string>()
	readonly id = input<string | undefined>(undefined)
	readonly minBlockSize = input<string>('0px')
	readonly loadWhenVisible = input<boolean>(false)
	readonly placeholderTemplate = input<TemplateRef<unknown> | undefined>(
		undefined,
	)
	readonly contentTemplate = input<
		TemplateRef<PageSectionContentContext<TData>> | undefined
	>(undefined)

	private readonly hasBeenVisible = signal<boolean>(false)

	private readonly shouldLoad = computed(
		() => !this.loadWhenVisible() || this.hasBeenVisible(),
	)

	protected readonly queryResult = injectQuery(() => {
		const opts = this.query()
		const allow = this.shouldLoad()
		return {
			...opts,
			enabled: allow ? (opts.enabled ?? true) : false,
			retry: false,
			retryOnMount: false,
		}
	})

	private readonly isServer = isPlatformServer(this.platformId)

	protected readonly serverError = computed(
		() => this.isServer && this.queryResult.error() !== null,
	)

	protected readonly accessRejected = computed(() =>
		isAccessRejectedError(this.queryResult.error()),
	)

	protected readonly showPlaceholder = computed(
		() => this.queryResult.isPending() || this.serverError(),
	)

	protected readonly showError = computed(
		() =>
			!this.isServer &&
			this.queryResult.error() !== null &&
			!this.accessRejected(),
	)

	protected readonly resolvedData = computed<TData | undefined>(() => {
		if (this.serverError() || this.accessRejected()) return undefined
		return this.queryResult.data()
	})

	protected readonly shouldRenderWrapper = computed(
		() =>
			this.showPlaceholder() ||
			this.showError() ||
			this.resolvedData() !== undefined,
	)

	constructor() {
		effect((onCleanup) => {
			if (!isPlatformBrowser(this.platformId)) return
			if (!this.loadWhenVisible() || this.hasBeenVisible()) return
			const node = this.sectionHost()?.nativeElement
			if (!node) return
			if (typeof IntersectionObserver === 'undefined') {
				this.hasBeenVisible.set(true)
				return
			}
			const observer = new IntersectionObserver(([entry]) => {
				if (entry?.isIntersecting) {
					this.hasBeenVisible.set(true)
					observer.disconnect()
				}
			})
			observer.observe(node)
			onCleanup(() => observer.disconnect())
		})
	}

	protected retry(): void {
		void this.queryResult.refetch()
	}
}
