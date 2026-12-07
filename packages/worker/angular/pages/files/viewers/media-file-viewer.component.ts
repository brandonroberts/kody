import {
	ChangeDetectionStrategy,
	Component,
	computed,
	type ElementRef,
	inject,
	input,
	output,
	signal,
	viewChild,
} from '@angular/core'
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyIconComponent,
	KodyInlineComponent,
} from '#angular/components/index.ts'
import { videoTime, type CommentAnchor } from '#universal/file-collaboration.ts'
import { isSafeSameOriginPreviewPath } from './viewer-routing.ts'

@Component({
	selector: 'kody-media-file-viewer',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-height: 0;
			gap: var(--spacing-sm, 0.5rem);
		}
		.media-toolbar {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-sm, 0.5rem);
			padding: var(--spacing-xs, 0.375rem) var(--spacing-sm, 0.75rem);
			border: 1px solid var(--color-border);
			border-radius: 0.5rem;
			background: var(--color-surface);
		}
		.media-stage {
			position: relative;
			flex: 1;
			min-height: 22rem;
			display: grid;
			place-items: center;
			overflow: auto;
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-background);
		}
		.media-stage--inline {
			min-height: 16rem;
		}
		.media-image {
			display: block;
			max-width: 100%;
			max-height: 70vh;
			object-fit: contain;
			transform-origin: center center;
			transition: transform 140ms ease;
			cursor: crosshair;
		}
		.media-video {
			display: block;
			width: 100%;
			max-height: 70vh;
			background: #111;
			border-radius: 0.5rem;
		}
		.media-audio-wrap {
			width: min(100%, 38rem);
			padding: var(--spacing-lg, 1.5rem);
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.media-audio {
			width: 100%;
		}
		.media-pdf {
			display: block;
			width: 100%;
			min-height: 36rem;
			height: 100%;
			border: 0;
			background: #ffffff;
			border-radius: 0.5rem;
		}
		.media-caption {
			font-size: 0.8rem;
			color: var(--color-text-muted);
		}
	`,
	template: `
		@if (loadError()) {
			<kody-alert tone="error">
				Could not load preview for {{ name() }}.
				<kody-button
					size="xs"
					variant="secondary"
					[href]="downloadUrl()"
					[reloadDocument]="true"
				>
					Download
				</kody-button>
			</kody-alert>
		} @else if (kind() === 'image') {
			<div class="media-toolbar">
				<kody-inline gap="xs" align="center">
					<kody-button
						size="xs"
						variant="secondary"
						ariaLabel="Zoom out"
						(clicked)="adjustZoom(-0.25)"
					>
						−
					</kody-button>
					<span class="media-caption">{{ zoomPercent() }}%</span>
					<kody-button
						size="xs"
						variant="secondary"
						ariaLabel="Zoom in"
						(clicked)="adjustZoom(0.25)"
					>
						+
					</kody-button>
					<kody-button size="xs" variant="ghost" (clicked)="resetZoom()">
						Fit
					</kody-button>
				</kody-inline>
				<kody-inline gap="xs" align="center">
					<kody-button
						size="xs"
						variant="secondary"
						(clicked)="toggleFullscreen()"
					>
						Fullscreen
					</kody-button>
					<kody-button
						size="xs"
						variant="secondary"
						[href]="downloadUrl()"
						[reloadDocument]="true"
					>
						Download
					</kody-button>
				</kody-inline>
			</div>

			<div #stageEl class="media-stage" [class.media-stage--inline]="inline()">
				<img
					class="media-image"
					[src]="src()"
					[alt]="name()"
					[style.transform]="'scale(' + zoom() + ')'"
					(click)="onImageClick($event)"
					(error)="loadError.set(true)"
				/>
			</div>
		} @else if (kind() === 'video') {
			<div class="media-toolbar">
				<span class="media-caption">
					{{ name() }} · {{ formattedCurrentTime() }}
				</span>
				<kody-inline gap="xs" align="center">
					@if (canComment()) {
						<kody-button
							size="xs"
							variant="secondary"
							(clicked)="commentAtTimestamp('video')"
						>
							<kody-icon name="message" size="14px" />
							Comment at {{ formattedCurrentTime() }}
						</kody-button>
					}
					<kody-button
						size="xs"
						variant="secondary"
						[href]="downloadUrl()"
						[reloadDocument]="true"
					>
						Download
					</kody-button>
				</kody-inline>
			</div>
			<div class="media-stage" [class.media-stage--inline]="inline()">
				<video
					#videoEl
					class="media-video"
					[src]="src()"
					[attr.aria-label]="name()"
					controls
					playsinline
					preload="metadata"
					(timeupdate)="onMediaTimeUpdate(videoEl.currentTime)"
					(error)="loadError.set(true)"
				></video>
			</div>
		} @else if (kind() === 'audio') {
			<div class="media-stage" [class.media-stage--inline]="inline()">
				<div class="media-audio-wrap">
					<kody-inline justify="between" align="center" gap="sm">
						<strong>{{ name() }}</strong>
						<span class="media-caption">{{ formattedCurrentTime() }}</span>
					</kody-inline>
					<audio
						#audioEl
						class="media-audio"
						[src]="src()"
						[attr.aria-label]="name()"
						controls
						preload="metadata"
						(timeupdate)="onMediaTimeUpdate(audioEl.currentTime)"
						(error)="loadError.set(true)"
					></audio>
					<kody-inline gap="xs" align="center">
						@if (canComment()) {
							<kody-button
								size="xs"
								variant="secondary"
								(clicked)="commentAtTimestamp('audio')"
							>
								<kody-icon name="message" size="14px" />
								Comment at {{ formattedCurrentTime() }}
							</kody-button>
						}
						<kody-button
							size="xs"
							variant="secondary"
							[href]="downloadUrl()"
							[reloadDocument]="true"
						>
							Download
						</kody-button>
					</kody-inline>
				</div>
			</div>
		} @else if (kind() === 'pdf') {
			@if (safePdfUrl(); as pdfUrl) {
				<iframe
					class="media-pdf"
					[title]="name()"
					[src]="pdfUrl"
					referrerpolicy="no-referrer"
				></iframe>
			} @else {
				<kody-alert tone="error">
					PDF preview URL failed same-origin validation.
				</kody-alert>
			}
		}
	`,
})
export class MediaFileViewerComponent {
	private readonly sanitizer = inject(DomSanitizer)

	readonly kind = input.required<'image' | 'video' | 'audio' | 'pdf'>()
	readonly src = input.required<string>()
	readonly downloadUrl = input.required<string>()
	readonly name = input.required<string>()
	readonly revisionId = input<string | null>(null)
	readonly inline = input<boolean>(false)
	readonly canComment = input<boolean>(false)

	readonly commentAnchorRequested = output<CommentAnchor>()

	private readonly stageEl = viewChild<ElementRef<HTMLElement>>('stageEl')

	protected readonly loadError = signal(false)
	protected readonly zoom = signal(1)
	protected readonly currentTimeMs = signal(0)

	protected readonly zoomPercent = computed(() => Math.round(this.zoom() * 100))
	protected readonly formattedCurrentTime = computed(() =>
		videoTime(this.currentTimeMs(), false),
	)

	protected readonly safePdfUrl = computed<SafeResourceUrl | null>(() => {
		if (this.kind() !== 'pdf') return null
		const candidate = `${this.src()}#toolbar=1`
		if (!isSafeSameOriginPreviewPath(candidate)) return null
		return this.sanitizer.bypassSecurityTrustResourceUrl(candidate)
	})

	protected adjustZoom(delta: number): void {
		this.zoom.update((value) =>
			Math.min(4, Math.max(0.25, Number((value + delta).toFixed(2)))),
		)
	}

	protected resetZoom(): void {
		this.zoom.set(1)
	}

	protected toggleFullscreen(): void {
		const el = this.stageEl()?.nativeElement
		if (!el || typeof document === 'undefined') return
		if (document.fullscreenElement === el) {
			void document.exitFullscreen()
		} else {
			void el.requestFullscreen?.()
		}
	}

	protected onMediaTimeUpdate(seconds: number): void {
		if (!Number.isFinite(seconds) || seconds < 0) return
		this.currentTimeMs.set(Math.round(seconds * 1000))
	}

	protected commentAtTimestamp(mediaKind: 'video' | 'audio'): void {
		const timeMs = this.currentTimeMs()
		if (mediaKind === 'audio') {
			const rev = this.revisionId()
			if (rev) {
				this.commentAnchorRequested.emit({
					kind: 'audio',
					timeMs,
					revisionId: rev,
				})
				return
			}
		}
		this.commentAnchorRequested.emit({ kind: 'video', timeMs })
	}

	protected onImageClick(event: MouseEvent): void {
		if (!this.canComment()) return
		const rev = this.revisionId()
		if (!rev) return
		const target = event.currentTarget as HTMLImageElement | null
		if (!target) return
		const rect = target.getBoundingClientRect()
		if (rect.width <= 0 || rect.height <= 0) return
		const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
		const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
		this.commentAnchorRequested.emit({
			kind: 'image',
			x: Number(x.toFixed(4)),
			y: Number(y.toFixed(4)),
			revisionId: rev,
		})
	}
}
