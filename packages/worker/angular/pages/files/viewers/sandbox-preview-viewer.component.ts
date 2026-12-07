import { isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	type ElementRef,
	inject,
	input,
	PLATFORM_ID,
	signal,
	viewChild,
} from '@angular/core'
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser'
import {
	KodyAlertComponent,
	KodyButtonComponent,
} from '#angular/components/index.ts'
import { htmlPreviewPath } from '#universal/html-preview.ts'
import { isSafeSameOriginPreviewPath } from './viewer-routing.ts'

/**
 * Sandboxed HTML preview component posting untrusted HTML to `/html-preview/:orgSlug`
 * inside a `sandbox="allow-scripts"` iframe. Never uses raw `[innerHTML]`.
 */
@Component({
	selector: 'kody-html-sandbox-viewer',
	imports: [KodyAlertComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-height: 0;
		}
		.html-preview-frame {
			display: block;
			width: 100%;
			min-height: 32rem;
			height: 100%;
			flex: 1;
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: #ffffff;
			box-sizing: border-box;
		}
		.html-preview-frame--inline {
			min-height: 16rem;
		}
	`,
	template: `
		@if (safeSrc(); as iframeSrc) {
			<iframe
				#frameEl
				class="html-preview-frame"
				[class.html-preview-frame--inline]="inline()"
				[src]="iframeSrc"
				title="HTML preview"
				sandbox="allow-scripts"
				referrerpolicy="no-referrer"
				(load)="postHtmlContent()"
			></iframe>
		} @else {
			<kody-alert tone="error">
				HTML preview path failed same-origin validation.
			</kody-alert>
		}
	`,
})
export class HtmlSandboxViewerComponent {
	private readonly sanitizer = inject(DomSanitizer)
	private readonly platformId = inject(PLATFORM_ID)

	readonly orgSlug = input.required<string>()
	readonly content = input.required<string>()
	readonly inline = input<boolean>(false)

	private readonly frameEl = viewChild<ElementRef<HTMLIFrameElement>>('frameEl')

	protected readonly safeSrc = computed<SafeResourceUrl | null>(() => {
		const path = htmlPreviewPath(this.orgSlug())
		if (!isSafeSameOriginPreviewPath(path)) return null
		return this.sanitizer.bypassSecurityTrustResourceUrl(path)
	})

	constructor() {
		effect(() => {
			const html = this.content()
			if (!isPlatformBrowser(this.platformId)) return
			const win = this.frameEl()?.nativeElement?.contentWindow
			if (win) {
				win.postMessage({ type: 'kody-html-preview', content: html }, '*')
			}
		})
	}

	protected postHtmlContent(): void {
		if (!isPlatformBrowser(this.platformId)) return
		const win = this.frameEl()?.nativeElement?.contentWindow
		if (win) {
			win.postMessage(
				{ type: 'kody-html-preview', content: this.content() },
				'*',
			)
		}
	}
}

/**
 * Sandboxed Office (`docx` | `xlsx` | `pptx`) viewer loading
 * `/office-preview/:orgSlug/:kind` in a `sandbox="allow-scripts"` iframe and
 * streaming binary bytes via transferable `postMessage`.
 */
@Component({
	selector: 'kody-office-sandbox-viewer',
	imports: [KodyAlertComponent, KodyButtonComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-height: 0;
		}
		.office-preview-frame {
			display: block;
			width: 100%;
			min-height: 36rem;
			height: 100%;
			flex: 1;
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-background);
		}
		.office-preview-frame--inline {
			min-height: 28rem;
		}
	`,
	template: `
		@if (previewError() || !safeSrc()) {
			<kody-alert tone="error">
				Could not render sandboxed {{ kind().toUpperCase() }} preview for
				{{ name() }}.
				<kody-button
					size="xs"
					variant="secondary"
					[href]="downloadUrl()"
					[reloadDocument]="true"
				>
					Download
				</kody-button>
			</kody-alert>
		} @else if (safeSrc(); as iframeSrc) {
			<iframe
				#frameEl
				class="office-preview-frame"
				[class.office-preview-frame--inline]="inline()"
				[title]="name()"
				[src]="iframeSrc"
				sandbox="allow-scripts"
				referrerpolicy="no-referrer"
				(load)="onFrameLoad()"
			></iframe>
		}
	`,
})
export class OfficeSandboxViewerComponent {
	private readonly sanitizer = inject(DomSanitizer)
	private readonly platformId = inject(PLATFORM_ID)
	private readonly destroyRef = inject(DestroyRef)

	readonly orgSlug = input.required<string>()
	readonly kind = input.required<'docx' | 'xlsx' | 'pptx'>()
	readonly src = input.required<string>()
	readonly downloadUrl = input.required<string>()
	readonly name = input.required<string>()
	readonly scriptPath = input<string | null>(null)
	readonly inline = input<boolean>(false)

	private readonly frameEl = viewChild<ElementRef<HTMLIFrameElement>>('frameEl')

	protected readonly previewError = signal(false)
	private frameReady = false
	private pendingBytes: ArrayBuffer | null = null

	protected readonly safeSrc = computed<SafeResourceUrl | null>(() => {
		const base = `/office-preview/${encodeURIComponent(this.orgSlug())}/${this.kind()}`
		const script = this.scriptPath()
		const candidate = script
			? `${base}?script=${encodeURIComponent(script)}`
			: base
		if (!isSafeSameOriginPreviewPath(candidate)) return null
		return this.sanitizer.bypassSecurityTrustResourceUrl(candidate)
	})

	constructor() {
		if (isPlatformBrowser(this.platformId)) {
			const handleMessage = (event: MessageEvent) => {
				const win = this.frameEl()?.nativeElement?.contentWindow
				if (
					event.source === win &&
					event.origin === 'null' &&
					event.data?.type === 'kody-office-preview-status'
				) {
					if (event.data.state === 'error') {
						this.previewError.set(true)
					} else if (event.data.state === 'ready') {
						this.frameReady = true
						this.flushBytes()
					}
				}
			}
			window.addEventListener('message', handleMessage)
			this.destroyRef.onDestroy(() => {
				window.removeEventListener('message', handleMessage)
			})
		}

		effect((onCleanup) => {
			const assetUrl = this.src()
			this.previewError.set(false)
			this.pendingBytes = null
			if (!isPlatformBrowser(this.platformId)) return

			const controller = new AbortController()
			void fetch(assetUrl, { signal: controller.signal })
				.then((response) => {
					if (!response.ok) throw new Error('File unavailable')
					return response.arrayBuffer()
				})
				.then((buffer) => {
					if (controller.signal.aborted) return
					this.pendingBytes = buffer
					this.flushBytes()
				})
				.catch(() => {
					if (!controller.signal.aborted) {
						this.previewError.set(true)
					}
				})

			onCleanup(() => {
				controller.abort()
				this.pendingBytes = null
			})
		})
	}

	protected onFrameLoad(): void {
		this.frameReady = true
		const win = this.frameEl()?.nativeElement?.contentWindow
		win?.postMessage({ type: 'kody-office-preview-probe' }, '*')
		this.flushBytes()
	}

	private flushBytes(): void {
		const win = this.frameEl()?.nativeElement?.contentWindow
		if (!this.frameReady || !this.pendingBytes || !win) return
		const buffer = this.pendingBytes
		this.pendingBytes = null
		win.postMessage({ type: 'kody-office-preview', bytes: buffer }, '*', [
			buffer,
		])
	}
}
