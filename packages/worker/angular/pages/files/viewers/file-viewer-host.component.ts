import officeViewerScripts from 'virtual:kody-office-viewers'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyInlineComponent,
} from '#angular/components/index.ts'
import { fileAssetUrl } from '#universal/file-assets.ts'
import type { CommentAnchor } from '#universal/file-collaboration.ts'
import { CodeFileViewerComponent } from './code-file-viewer.component.ts'
import { CsvFileViewerComponent } from './csv-file-viewer.component.ts'
import { JsonFileViewerComponent } from './json-file-viewer.component.ts'
import { MarkdownFileViewerComponent } from './markdown-file-viewer.component.ts'
import { MediaFileViewerComponent } from './media-file-viewer.component.ts'
import {
	HtmlSandboxViewerComponent,
	OfficeSandboxViewerComponent,
} from './sandbox-preview-viewer.component.ts'
import {
	resolveFileViewerDescriptor,
	withDownloadParam,
} from './viewer-routing.ts'
import { ZipFileViewerComponent } from './zip-file-viewer.component.ts'

@Component({
	selector: 'kody-file-viewer-host',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		CodeFileViewerComponent,
		CsvFileViewerComponent,
		HtmlSandboxViewerComponent,
		JsonFileViewerComponent,
		MarkdownFileViewerComponent,
		MediaFileViewerComponent,
		OfficeSandboxViewerComponent,
		ZipFileViewerComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-height: 0;
		}
		.unsupported-box {
			padding: var(--spacing-lg, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
			display: grid;
			gap: var(--spacing-md, 1rem);
			justify-items: start;
		}
	`,
	template: `
		@switch (descriptor().kind) {
			@case ('markdown') {
				<kody-markdown-file-viewer [content]="content() ?? ''" />
			}
			@case ('json') {
				<kody-json-file-viewer
					[content]="content()"
					[src]="assetSrc()"
					[downloadUrl]="downloadSrc()"
					[inline]="inline()"
					[revisionId]="revisionId()"
					[canComment]="canComment()"
					(commentAnchorRequested)="commentAnchorRequested.emit($event)"
				/>
			}
			@case ('csv') {
				<kody-csv-file-viewer
					[content]="content() ?? ''"
					[revisionId]="revisionId()"
					[canComment]="canComment()"
					(commentAnchorRequested)="commentAnchorRequested.emit($event)"
				/>
			}
			@case ('code') {
				<kody-code-file-viewer
					[content]="content() ?? ''"
					[language]="descriptor().language"
				/>
			}
			@case ('html') {
				<kody-html-sandbox-viewer
					[orgSlug]="orgSlug()"
					[content]="content() ?? ''"
					[inline]="inline()"
				/>
			}
			@case ('image') {
				<kody-media-file-viewer
					kind="image"
					[src]="assetSrc()"
					[downloadUrl]="downloadSrc()"
					[name]="name()"
					[revisionId]="revisionId()"
					[inline]="inline()"
					[canComment]="canComment()"
					(commentAnchorRequested)="commentAnchorRequested.emit($event)"
				/>
			}
			@case ('video') {
				<kody-media-file-viewer
					kind="video"
					[src]="assetSrc()"
					[downloadUrl]="downloadSrc()"
					[name]="name()"
					[revisionId]="revisionId()"
					[inline]="inline()"
					[canComment]="canComment()"
					(commentAnchorRequested)="commentAnchorRequested.emit($event)"
				/>
			}
			@case ('audio') {
				<kody-media-file-viewer
					kind="audio"
					[src]="assetSrc()"
					[downloadUrl]="downloadSrc()"
					[name]="name()"
					[revisionId]="revisionId()"
					[inline]="inline()"
					[canComment]="canComment()"
					(commentAnchorRequested)="commentAnchorRequested.emit($event)"
				/>
			}
			@case ('pdf') {
				<kody-media-file-viewer
					kind="pdf"
					[src]="assetSrc()"
					[downloadUrl]="downloadSrc()"
					[name]="name()"
					[revisionId]="revisionId()"
					[inline]="inline()"
					[canComment]="canComment()"
				/>
			}
			@case ('zip') {
				<kody-zip-file-viewer
					[src]="assetSrc()"
					[downloadUrl]="downloadSrc()"
				/>
			}
			@case ('docx') {
				<kody-office-sandbox-viewer
					kind="docx"
					[orgSlug]="orgSlug()"
					[src]="assetSrc()"
					[downloadUrl]="downloadSrc()"
					[scriptPath]="officeScripts.docx"
					[name]="name()"
					[inline]="inline()"
				/>
			}
			@case ('xlsx') {
				<kody-office-sandbox-viewer
					kind="xlsx"
					[orgSlug]="orgSlug()"
					[src]="assetSrc()"
					[downloadUrl]="downloadSrc()"
					[scriptPath]="officeScripts.xlsx"
					[name]="name()"
					[inline]="inline()"
				/>
			}
			@case ('pptx') {
				<kody-office-sandbox-viewer
					kind="pptx"
					[orgSlug]="orgSlug()"
					[src]="assetSrc()"
					[downloadUrl]="downloadSrc()"
					[scriptPath]="officeScripts.pptx"
					[name]="name()"
					[inline]="inline()"
				/>
			}
			@default {
				<div class="unsupported-box">
					<kody-alert tone="info">
						Preview is not available for {{ name() }} ({{
							descriptor().detectedMediaType
						}}).
					</kody-alert>
					<kody-inline gap="sm">
						<kody-button
							variant="primary"
							size="sm"
							[href]="downloadSrc()"
							[reloadDocument]="true"
						>
							Download file
						</kody-button>
					</kody-inline>
				</div>
			}
		}
	`,
})
export class FileViewerHostComponent {
	protected readonly officeScripts = officeViewerScripts

	readonly orgSlug = input.required<string>()
	readonly fileId = input.required<string>()
	readonly revisionId = input<string | null>(null)
	readonly name = input.required<string>()
	readonly mediaType = input.required<string>()
	readonly encoding = input<'utf8' | 'base64' | undefined>(undefined)
	readonly content = input<string | undefined>(undefined)
	readonly assetUrl = input<string | null>(null)
	readonly inline = input<boolean>(false)
	readonly canComment = input<boolean>(false)

	readonly commentAnchorRequested = output<CommentAnchor>()

	protected readonly descriptor = computed(() =>
		resolveFileViewerDescriptor(this.name(), this.mediaType(), this.encoding()),
	)

	protected readonly assetSrc = computed(
		() =>
			this.assetUrl() ??
			fileAssetUrl(this.orgSlug(), this.fileId(), this.revisionId()),
	)

	protected readonly downloadSrc = computed(() => {
		const override = this.assetUrl()
		return override
			? withDownloadParam(override)
			: fileAssetUrl(this.orgSlug(), this.fileId(), this.revisionId(), true)
	})
}
