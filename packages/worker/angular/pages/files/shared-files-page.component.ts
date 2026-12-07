import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute } from '@angular/router'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
	KodyRouteErrorPageComponent,
	KodySiteLinkComponent,
} from '#angular/components/index.ts'
import { DocumentHeadService, injectPageQuery } from '#angular/core/index.ts'
import {
	readWorkspacePage,
	workspaceDirectoryMediaType,
	workspacePageMediaType,
} from '#universal/workspace-page.ts'
import { publicFileQuery, type PublicFileItem } from './files-rpc.ts'
import { FileViewerHostComponent } from './viewers/file-viewer-host.component.ts'

@Component({
	selector: 'kody-shared-files-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
		KodyRouteErrorPageComponent,
		KodySiteLinkComponent,
		FileViewerHostComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.shared-shell {
			max-width: var(--layout-max-extended, 72rem);
			margin: 0 auto;
			padding: var(--spacing-xl, 1.5rem) var(--page-gutter, 1.25rem);
			display: grid;
			gap: var(--spacing-md, 1rem);
		}
		.shared-header {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-sm, 0.75rem);
			padding-bottom: var(--spacing-md, 1rem);
			border-bottom: 1px solid var(--color-border);
		}
		.shared-title {
			margin: 0;
			font-size: 1.5rem;
			font-weight: 700;
		}
		.shared-grid {
			display: grid;
			grid-template-columns: minmax(0, 1fr);
			gap: var(--spacing-md, 1rem);
		}
		@media (min-width: 56rem) {
			.shared-grid--with-nav {
				grid-template-columns: 16rem minmax(0, 1fr);
				align-items: start;
			}
		}
		.shared-nav {
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
			padding: var(--spacing-sm, 0.75rem);
		}
		.shared-nav-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: 0.25rem;
		}
		.shared-page-prose {
			padding: var(--spacing-lg, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
			display: grid;
			gap: var(--spacing-sm, 0.75rem);
			line-height: 1.65;
		}
		.shared-block-code {
			margin: 0;
			padding: var(--spacing-sm, 0.75rem);
			border-radius: 0.5rem;
			background: var(--color-background);
			font-family: var(--font-mono, monospace);
			font-size: 0.84rem;
			overflow-x: auto;
		}
	`,
	template: `
		<main class="shared-shell" data-testid="shared-files-page">
			@if (fileQuery.error(); as error) {
				<kody-route-error-page [error]="error" />
			} @else if (fileQuery.isPending() && !result()) {
				<kody-loading-indicator label="Loading shared file…" />
			} @else if (result(); as res) {
				@if (!res.ok) {
					<kody-alert tone="error">
						This shared file link is unavailable or has been revoked.
					</kody-alert>
				} @else {
					<header class="shared-header">
						<kody-inline gap="sm" align="center">
							<h1 class="shared-title">{{ res.file.name }}</h1>
							<kody-badge tone="neutral"
								>Shared by &#64;{{ orgSlug() }}</kody-badge
							>
						</kody-inline>
						<kody-button
							size="sm"
							variant="secondary"
							[href]="downloadAssetUrl(res.file.id)"
							[reloadDocument]="true"
						>
							Download
						</kody-button>
					</header>

					<div
						class="shared-grid"
						[class.shared-grid--with-nav]="res.files.length > 1"
					>
						@if (res.files.length > 1) {
							<nav class="shared-nav" aria-label="Shared folder contents">
								<ul class="shared-nav-list">
									@for (item of res.files; track item.id) {
										<li>
											<kody-site-link
												[href]="itemHref(item)"
												[ariaCurrent]="
													item.id === res.file.id ? 'page' : undefined
												"
											>
												<kody-inline gap="xs" align="center">
													<kody-icon
														[name]="
															isDirectory(item.mediaType) ? 'folder' : 'file'
														"
														size="14px"
													/>
													<span>{{ item.name }}</span>
												</kody-inline>
											</kody-site-link>
										</li>
									}
								</ul>
							</nav>
						}

						<section aria-label="Shared file content">
							@if (isDirectory(res.file.mediaType)) {
								<kody-alert tone="info">
									Select a file from the shared folder to view it.
								</kody-alert>
							} @else if (isWorkspacePage(res.file.mediaType)) {
								<article class="shared-page-prose">
									@for (block of parsedPageBlocks(); track block.id) {
										@if (block.kind === 'heading') {
											<h2>{{ block.text }}</h2>
										} @else if (
											block.kind === 'code' || block.kind === 'mermaid'
										) {
											<pre class="shared-block-code">{{ block.text }}</pre>
										} @else if (
											block.kind === 'quote' || block.kind === 'callout'
										) {
											<blockquote>{{ block.text }}</blockquote>
										} @else if (
											block.kind === 'paragraph' ||
											block.kind === 'bullet' ||
											block.kind === 'numbered' ||
											block.kind === 'task'
										) {
											<p>{{ block.text }}</p>
										}
									}
								</article>
							} @else {
								<kody-file-viewer-host
									[orgSlug]="orgSlug()"
									[fileId]="res.file.id"
									[revisionId]="null"
									[name]="res.file.name"
									[mediaType]="res.file.mediaType"
									[encoding]="res.file.encoding"
									[content]="res.file.content"
									[assetUrl]="sharedAssetUrl(res.file.id)"
									[canComment]="false"
								/>
							}
						</section>
					</div>
				}
			}
		</main>
	`,
})
export class SharedFilesPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly headService = inject(DocumentHeadService)

	private readonly paramMap = toSignal(this.route.paramMap, {
		initialValue: this.route.snapshot.paramMap,
	})
	private readonly queryParamMap = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly orgSlug = computed(
		() => this.paramMap().get('orgSlug') ?? '',
	)
	protected readonly rootId = computed(
		() => this.paramMap().get('rootId') ?? '',
	)
	protected readonly token = computed(() => this.paramMap().get('token') ?? '')
	protected readonly itemId = computed(
		() => this.queryParamMap().get('item') ?? undefined,
	)

	protected readonly fileQuery = injectPageQuery(() =>
		publicFileQuery(null, {
			orgSlug: this.orgSlug(),
			rootId: this.rootId(),
			token: this.token(),
			...(this.itemId() ? { itemId: this.itemId() } : {}),
		}),
	)

	protected readonly result = computed(() => this.fileQuery.data() ?? null)

	protected readonly parsedPageBlocks = computed(() => {
		const res = this.result()
		if (!res || !res.ok || res.file.mediaType !== workspacePageMediaType) {
			return []
		}
		return readWorkspacePage(res.file.content)?.blocks ?? []
	})

	constructor() {
		effect(() => {
			const res = this.result()
			const title =
				res && res.ok ? `${res.file.name} | Shared file` : 'Shared file | Kody'
			this.headService.applyHead({
				title,
				robots: 'noindex, nofollow',
			})
		})
	}

	protected isDirectory(mediaType: string): boolean {
		return mediaType === workspaceDirectoryMediaType
	}

	protected isWorkspacePage(mediaType: string): boolean {
		return mediaType === workspacePageMediaType
	}

	protected sharedAssetUrl(fileId: string): string {
		return `/shared-file-assets/${encodeURIComponent(this.orgSlug())}/${encodeURIComponent(this.rootId())}/${encodeURIComponent(this.token())}/${encodeURIComponent(fileId)}`
	}

	protected downloadAssetUrl(fileId: string): string {
		return `${this.sharedAssetUrl(fileId)}?download=true`
	}

	protected itemHref(item: PublicFileItem): string {
		return `/shared-files/${encodeURIComponent(this.orgSlug())}/${encodeURIComponent(this.rootId())}/${encodeURIComponent(this.token())}?item=${encodeURIComponent(item.id)}`
	}
}
