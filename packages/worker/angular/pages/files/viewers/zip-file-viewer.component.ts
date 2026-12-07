import { isPlatformBrowser } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	input,
	PLATFORM_ID,
	signal,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyLoadingIndicatorComponent,
} from '#angular/components/index.ts'
import { zipDirectory } from '#universal/zip-directory.ts'
import { formatFileSize } from '../file-collection.store.ts'

type ZipEntry = ReturnType<typeof zipDirectory>[number]
type ZipDisplayRow = {
	name: string
	folder: boolean
	bytes: number
}

@Component({
	selector: 'kody-zip-file-viewer',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyLoadingIndicatorComponent,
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
		.zip-nav {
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
		.zip-list {
			list-style: none;
			margin: 0;
			padding: 0;
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
			overflow: hidden;
		}
		.zip-row {
			display: flex;
			align-items: center;
			justify-content: space-between;
			gap: var(--spacing-sm, 0.75rem);
			padding: 0.5rem 0.875rem;
			border-bottom: 1px solid var(--color-border-subtle);
			font-size: 0.875rem;
		}
		.zip-row:last-child {
			border-bottom: 0;
		}
		.zip-folder-btn {
			all: unset;
			display: inline-flex;
			align-items: center;
			gap: 0.5rem;
			cursor: pointer;
			font-weight: 500;
			color: var(--color-text);
		}
		.zip-folder-btn:hover {
			color: var(--color-primary);
		}
		.zip-size {
			font-size: 0.75rem;
			color: var(--color-text-muted);
			font-variant-numeric: tabular-nums;
		}
	`,
	template: `
		@if (errorMessage(); as err) {
			<kody-alert tone="error">
				{{ err }}
				<kody-button
					size="xs"
					variant="secondary"
					[href]="downloadUrl()"
					[reloadDocument]="true"
				>
					Download ZIP
				</kody-button>
			</kody-alert>
		} @else if (loading()) {
			<kody-loading-indicator label="Reading archive…" />
		} @else {
			<nav class="zip-nav" aria-label="Archive folders">
				<kody-inline gap="xs" align="center">
					<kody-button
						size="xs"
						variant="secondary"
						[disabled]="!currentFolder()"
						ariaLabel="Up one level"
						(clicked)="goUp()"
					>
						<kody-icon name="chevron-up" size="14px" />
					</kody-button>
					<kody-button
						size="xs"
						[variant]="!currentFolder() ? 'primary' : 'ghost'"
						(clicked)="currentFolder.set('')"
					>
						Archive
					</kody-button>
					@for (part of folderParts(); track $index) {
						<kody-icon name="chevron-right" size="12px" />
						<kody-button
							size="xs"
							[variant]="
								$index === folderParts().length - 1 ? 'primary' : 'ghost'
							"
							(clicked)="navigateToDepth($index)"
						>
							{{ part }}
						</kody-button>
					}
				</kody-inline>
				<kody-button
					size="xs"
					variant="secondary"
					[href]="downloadUrl()"
					[reloadDocument]="true"
				>
					Download ZIP
				</kody-button>
			</nav>

			@if (rows().length === 0) {
				<kody-alert tone="info">This archive folder is empty.</kody-alert>
			} @else {
				<ul class="zip-list" aria-label="Archive entries">
					@for (row of rows(); track row.name) {
						<li class="zip-row">
							@if (row.folder) {
								<button
									type="button"
									class="zip-folder-btn"
									(click)="openFolder(row.name)"
								>
									<kody-icon name="folder" size="15px" />
									{{ row.name }}
								</button>
							} @else {
								<kody-inline gap="xs" align="center">
									<kody-icon name="file" size="15px" />
									<span>{{ row.name }}</span>
								</kody-inline>
							}
							<span class="zip-size">{{ formatSize(row.bytes) }}</span>
						</li>
					}
				</ul>
			}
		}
	`,
})
export class ZipFileViewerComponent {
	private readonly platformId = inject(PLATFORM_ID)

	readonly src = input.required<string>()
	readonly downloadUrl = input.required<string>()

	protected readonly loading = signal(true)
	protected readonly errorMessage = signal('')
	protected readonly entries = signal<ReadonlyArray<ZipEntry>>([])
	protected readonly currentFolder = signal('')

	protected readonly folderParts = computed(() =>
		this.currentFolder().split('/').filter(Boolean),
	)

	protected readonly rows = computed<Array<ZipDisplayRow>>(() => {
		const prefix = this.currentFolder()
		const grouped = new Map<string, ZipDisplayRow>()
		for (const entry of this.entries()) {
			if (!entry.name.startsWith(prefix)) continue
			const tail = entry.name.slice(prefix.length)
			if (!tail) continue
			const slashIndex = tail.indexOf('/')
			const isFolder = slashIndex >= 0
			const name = isFolder ? tail.slice(0, slashIndex + 1) : tail
			const key = (isFolder ? 'd:' : 'f:') + name
			const existing = grouped.get(key)
			if (existing) existing.bytes += entry.bytes
			else grouped.set(key, { name, folder: isFolder, bytes: entry.bytes })
		}
		return Array.from(grouped.values()).sort((a, b) => {
			if (a.folder !== b.folder) return a.folder ? -1 : 1
			return a.name.localeCompare(b.name, undefined, {
				sensitivity: 'base',
				numeric: true,
			})
		})
	})

	constructor() {
		effect((onCleanup) => {
			const assetSrc = this.src()
			if (!isPlatformBrowser(this.platformId)) {
				this.loading.set(false)
				return
			}
			const controller = new AbortController()
			this.loading.set(true)
			this.errorMessage.set('')
			this.currentFolder.set('')

			void fetch(assetSrc, { signal: controller.signal })
				.then(async (response) => {
					if (!response.ok) {
						throw new Error('Could not load this archive.')
					}
					const files = zipDirectory(await response.arrayBuffer())
					if (!controller.signal.aborted) {
						this.entries.set(files)
						this.loading.set(false)
					}
				})
				.catch((cause: unknown) => {
					if (controller.signal.aborted) return
					this.errorMessage.set(
						cause instanceof Error
							? cause.message
							: 'Could not read this archive.',
					)
					this.loading.set(false)
				})

			onCleanup(() => controller.abort())
		})
	}

	protected openFolder(folderName: string): void {
		this.currentFolder.update((prev) => `${prev}${folderName}`)
	}

	protected goUp(): void {
		const parts = this.folderParts()
		this.currentFolder.set(
			parts.slice(0, -1).join('/') + (parts.length > 1 ? '/' : ''),
		)
	}

	protected navigateToDepth(index: number): void {
		const parts = this.folderParts()
		this.currentFolder.set(`${parts.slice(0, index + 1).join('/')}/`)
	}

	protected formatSize(bytes: number): string {
		return formatFileSize(bytes)
	}
}
