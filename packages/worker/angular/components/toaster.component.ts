import { isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	DestroyRef,
	inject,
	PLATFORM_ID,
	signal,
} from '@angular/core'
import {
	listToasts,
	subscribeToasts,
	toast,
	type ToastRecord,
} from '#client/toast.ts'
import { KodyButtonComponent } from './button.component.ts'

/**
 * Global toast notification host reading from `#client/toast.ts`.
 * Errors announce with `role="alert"` (`aria-live="assertive"`);
 * info/success announce with `role="status"` (`aria-live="polite"`).
 */
@Component({
	selector: 'kody-toaster',
	imports: [KodyButtonComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (toasts().length > 0) {
			<ol data-testid="toaster" aria-label="Notifications" class="kody-toaster">
				@for (item of toasts(); track item.id) {
					<li class="kody-toast-item">
						<div
							[attr.role]="item.tone === 'error' ? 'alert' : 'status'"
							[attr.aria-live]="item.tone === 'error' ? 'assertive' : 'polite'"
							aria-atomic="true"
							data-testid="toast"
							[attr.data-toast-tone]="item.tone"
							[class]="'kody-toast-card kody-toast-card--' + item.tone"
						>
							<div class="kody-toast-copy">
								<p class="kody-toast-message">{{ item.message }}</p>
								@if (item.description; as description) {
									<p class="kody-toast-description">{{ description }}</p>
								}
							</div>
							@if (item.action; as action) {
								<kody-button
									type="button"
									testId="toast-action"
									variant="primary"
									(clicked)="action.onClick()"
								>
									{{ action.label }}
								</kody-button>
							}
							@if (item.dismissible) {
								<kody-button
									type="button"
									ariaLabel="Dismiss notification"
									testId="toast-dismiss"
									variant="secondary"
									buttonClass="kody-toast-dismiss"
									(clicked)="dismiss(item.id)"
								>
									×
								</kody-button>
							}
						</div>
					</li>
				}
			</ol>
		}
	`,
})
export class KodyToasterComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly destroyRef = inject(DestroyRef)

	protected readonly toasts = signal<ReadonlyArray<ToastRecord>>([])

	constructor() {
		if (!isPlatformBrowser(this.platformId)) return
		this.toasts.set(listToasts())
		const unsubscribe = subscribeToasts(() => {
			this.toasts.set([...listToasts()])
		})
		this.destroyRef.onDestroy(unsubscribe)
	}

	protected dismiss(id: string): void {
		toast.dismiss(id)
	}
}
