import { DOCUMENT, isPlatformBrowser } from '@angular/common'
import {
	ApplicationRef,
	ChangeDetectionStrategy,
	Component,
	DestroyRef,
	effect,
	inject,
	PLATFORM_ID,
	signal,
} from '@angular/core'
import {
	NavigationCancel,
	NavigationEnd,
	NavigationError,
	NavigationStart,
	Router,
} from '@angular/router'

type ProgressPhase = 'hidden' | 'loading' | 'complete' | 'fading'

function pathnameOf(url: string): string {
	try {
		return new URL(url || '/', 'https://kody.local').pathname
	} catch {
		return '/'
	}
}

/**
 * Browser-only navigation feedback matching Kody's route-pending contract:
 * 1. Top progress bar (`[data-navigation-progress] > div`) appears after 500ms
 *    of pending route navigation with `@starting-style` `transform` + `opacity`
 *    CSS transitions (styled in `public/styles.css`) and holds briefly on
 *    completion before fading out.
 * 2. Page dimming (`html[data-route-pending=""]`, dimming `main#main` to
 *    `opacity: 0.6`) activates after 1000ms of pending navigation and holds for
 *    at least 300ms once shown so rapid arrivals never flicker.
 */
@Component({
	selector: 'kody-app-browser-effects',
	standalone: true,
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (phase() !== 'hidden') {
			<div aria-hidden="true" data-navigation-progress="">
				<div
					[class.kody-nav-progress-bar--complete]="phase() === 'complete'"
					[class.kody-nav-progress-bar--fading]="phase() === 'fading'"
				></div>
			</div>
		}
		<span role="status" class="kody-visually-hidden">{{
			faded() ? 'Loading' : ''
		}}</span>
	`,
})
export class KodyAppBrowserEffectsComponent {
	private readonly router = inject(Router)
	private readonly doc = inject(DOCUMENT)
	private readonly appRef = inject(ApplicationRef)
	private readonly platformId = inject(PLATFORM_ID)
	private readonly destroyRef = inject(DestroyRef)

	private readonly pending = signal(false)
	protected readonly phase = signal<ProgressPhase>('hidden')
	protected readonly faded = signal(false)

	private progressShownAt: number | null = null
	private fadeShownAt = 0

	constructor() {
		if (!isPlatformBrowser(this.platformId)) return

		let committedPath = pathnameOf(this.router.url)

		const navSub = this.router.events.subscribe((event) => {
			if (event instanceof NavigationStart) {
				const nextPath = pathnameOf(event.url)
				// Ignore same-pathname query-only updates (e.g. `?view=cards` settling).
				if (nextPath !== committedPath) {
					this.pending.set(true)
				}
				return
			}
			if (event instanceof NavigationEnd) {
				committedPath = pathnameOf(event.urlAfterRedirects)
				this.pending.set(false)
				// Flush newly activated route views via microtask so paused-clock tests
				// (where requestAnimationFrame is halted) still observe rendered content.
				queueMicrotask(() => {
					if (!this.appRef.destroyed) {
						this.appRef.tick()
					}
				})
				return
			}
			if (
				event instanceof NavigationCancel ||
				event instanceof NavigationError
			) {
				this.pending.set(false)
			}
		})
		this.destroyRef.onDestroy(() => navSub.unsubscribe())

		// Progress bar state machine (500ms delay, 200ms min display, 200ms complete, 200ms fade)
		effect((onCleanup) => {
			const isPending = this.pending()
			const timeouts: Array<ReturnType<typeof setTimeout>> = []
			const after = (delay: number, callback: () => void) => {
				timeouts.push(setTimeout(callback, delay))
			}
			const show = () => {
				this.progressShownAt ??= Date.now()
				this.phase.set('loading')
			}
			if (isPending) {
				if (this.progressShownAt === null) {
					after(500, show)
				} else {
					show()
				}
			} else if (this.progressShownAt !== null) {
				const remaining = Math.max(0, 200 - (Date.now() - this.progressShownAt))
				after(remaining, () => {
					this.phase.set('complete')
					after(200, () => {
						this.phase.set('fading')
						after(200, () => {
							this.progressShownAt = null
							this.phase.set('hidden')
						})
					})
				})
			}
			onCleanup(() => {
				for (const id of timeouts) clearTimeout(id)
			})
		})

		// Spin-delay dimming state machine (1000ms delay, 300ms minDuration)
		effect((onCleanup) => {
			const isPending = this.pending()
			const isFaded = this.faded()
			if (isPending === isFaded) return
			const delay = isPending
				? 1_000
				: Math.max(0, 300 - (Date.now() - this.fadeShownAt))
			const timeout = setTimeout(() => {
				if (isPending) {
					this.fadeShownAt = Date.now()
				}
				this.faded.set(isPending)
			}, delay)
			onCleanup(() => clearTimeout(timeout))
		})

		// Sync `html[data-route-pending=""]` attribute
		effect((onCleanup) => {
			if (!this.faded()) return
			this.doc.documentElement.setAttribute('data-route-pending', '')
			onCleanup(() => {
				this.doc.documentElement.removeAttribute('data-route-pending')
			})
		})
	}
}
