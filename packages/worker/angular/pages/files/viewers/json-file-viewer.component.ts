import { isPlatformBrowser } from '@angular/common'
import {
	afterRenderEffect,
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	type ElementRef,
	inject,
	input,
	output,
	PLATFORM_ID,
	signal,
	untracked,
	viewChild,
} from '@angular/core'
import {
	defaultRangeExtractor,
	injectVirtualizer,
} from '@tanstack/angular-virtual'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyLoadingIndicatorComponent,
} from '#angular/components/index.ts'
import type { CommentAnchor } from '#universal/file-collaboration.ts'
import {
	describeJson,
	jsonSourceLines,
	type JsonLine,
	type JsonNode,
} from '#universal/json-preview.ts'

const BATCH_SIZE = 500
const ROW_HEIGHT_PX = 26

const SYNTAX_COLORS = {
	key: 'light-dark(#7b2480, #d9a5e8)',
	string: 'light-dark(#176a44, #91cfa6)',
	number: 'light-dark(#155e9c, #89bafa)',
	literal: 'light-dark(#9c3b1b, #f0aa82)',
	plain: 'var(--color-text)',
} as const

type JsonTreeRow =
	| {
			more: false
			node: JsonNode
			depth: number
			parent: string | undefined
			expanded: boolean
	  }
	| {
			more: true
			node: JsonNode
			depth: number
			parent: string
			remaining: number
	  }

function escapeJsonPointerSegment(segment: string): string {
	return segment.replaceAll('~', '~0').replaceAll('/', '~1')
}

@Component({
	selector: 'kody-json-file-viewer',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyLoadingIndicatorComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-width: 0;
			min-height: 0;
			overflow: hidden;
		}
		.json-viewer {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-width: 0;
			min-height: 0;
			overflow: hidden;
			background: var(--color-background);
		}
		.json-viewer--inline {
			min-height: 280px;
			height: 420px;
		}
		.json-toolbar {
			display: flex;
			align-items: center;
			gap: var(--spacing-xs, 0.25rem);
			flex-wrap: wrap;
			flex-shrink: 0;
			padding: var(--spacing-xs, 0.375rem) var(--spacing-md, 1rem);
			border-bottom: 1px solid var(--color-border-subtle);
		}
		.json-toolbar-spacer {
			flex: 1;
		}
		.json-invalid-alert {
			font-size: 0.75rem;
			margin: var(--spacing-sm, 0.5rem) var(--spacing-md, 1rem);
			padding: var(--spacing-sm, 0.5rem);
			border: 1px solid var(--color-border);
			border-radius: 0.375rem;
			color: var(--color-danger);
			overflow-wrap: anywhere;
		}
		.json-scroll {
			flex: 1;
			min-height: 0;
			overflow: auto;
			font-family: var(
				--font-mono,
				ui-monospace,
				SFMono-Regular,
				Menlo,
				monospace
			);
			font-size: 12px;
			line-height: 26px;
		}
		.json-scroll[hidden] {
			display: none;
		}
		.json-virtual-canvas {
			position: relative;
			min-width: 100%;
			width: max-content;
		}
		.json-line {
			position: absolute;
			top: 0;
			height: 26px;
			white-space: pre;
			padding-right: var(--spacing-md, 1rem);
		}
		.json-line-num {
			display: inline-block;
			width: 56px;
			text-align: right;
			padding-right: var(--spacing-md, 1rem);
			color: var(--color-text-muted);
			user-select: none;
			box-sizing: border-box;
		}
		.json-tree-row {
			position: absolute;
			top: 0;
			height: 26px;
			padding-right: var(--spacing-md, 1rem);
			min-width: 100%;
			box-sizing: border-box;
			white-space: pre;
			outline: none;
		}
		.json-tree-row--expandable {
			cursor: pointer;
		}
		.json-tree-row:hover {
			background: var(--color-border-subtle);
		}
		.json-tree-row:focus-visible {
			background: var(--color-primary-soft, var(--color-primary-softest));
		}
		.json-chevron {
			display: inline-block;
			width: 18px;
			color: var(--color-text-muted);
		}
		.json-node-meta {
			color: var(--color-text-muted);
		}
		.json-more-wrap {
			position: absolute;
			top: 0;
			height: 26px;
			display: inline-flex;
			align-items: center;
		}
		.json-comment-btn {
			margin-left: var(--spacing-sm, 0.5rem);
			opacity: 0.75;
		}
	`,
	template: `
		@if (loadError(); as err) {
			<kody-alert tone="error">
				{{ err }}
				@if (downloadUrl(); as dl) {
					<kody-button
						size="xs"
						variant="secondary"
						[href]="dl"
						[reloadDocument]="true"
					>
						Download JSON
					</kody-button>
				}
			</kody-alert>
		} @else {
			<section
				aria-label="JSON viewer"
				class="json-viewer"
				[class.json-viewer--inline]="inline()"
			>
				@if (!lines()) {
					<kody-loading-indicator label="Loading JSON" />
				} @else {
					<div class="json-toolbar">
						<kody-button
							size="xs"
							[variant]="mode() === 'tree' ? 'primary' : 'secondary'"
							[ariaPressed]="mode() === 'tree'"
							[disabled]="!!invalidError()"
							(clicked)="selectMode('tree')"
						>
							Tree
						</kody-button>
						<kody-button
							size="xs"
							[variant]="mode() === 'raw' ? 'primary' : 'secondary'"
							[ariaPressed]="mode() === 'raw'"
							(clicked)="selectMode('raw')"
						>
							Raw
						</kody-button>
						<span class="json-toolbar-spacer"></span>
						@if (downloadUrl(); as dl) {
							<kody-button
								size="xs"
								variant="secondary"
								[href]="dl"
								[download]="true"
								[reloadDocument]="true"
							>
								Download
							</kody-button>
						}
					</div>

					@if (invalidError(); as invalidMsg) {
						<p role="alert" class="json-invalid-alert">
							Invalid JSON: {{ invalidMsg }}
						</p>
					}
				}

				<div
					#scrollRoot
					class="json-scroll"
					[hidden]="!lines()"
					[attr.role]="lines() ? (mode() === 'tree' ? 'tree' : 'region') : null"
					[attr.aria-label]="
						lines() ? (mode() === 'tree' ? 'JSON tree' : 'JSON source') : null
					"
					[attr.tabindex]="lines() && mode() === 'raw' ? 0 : null"
				>
					@if (lines(); as sourceLines) {
						<div
							class="json-virtual-canvas"
							[style.height.px]="virtualizer.getTotalSize()"
						>
							@if (mode() === 'raw') {
								@for (item of virtualizer.getVirtualItems(); track item.key) {
									@if (sourceLines[item.index]; as line) {
										<div
											class="json-line"
											[attr.data-json-line]="item.index"
											[style.transform]="'translateY(' + item.start + 'px)'"
										>
											<span class="json-line-num" aria-hidden="true">{{
												line.continuation ? '↳' : line.number
											}}</span
											><code>
												@for (token of line.tokens; track $index) {
													<span [style.color]="syntaxColor(token.kind)">{{
														token.text
													}}</span>
												}
											</code>
										</div>
									}
								}
							} @else {
								@for (item of virtualizer.getVirtualItems(); track item.key) {
									@if (rows()[item.index]; as row) {
										@if (row.more) {
											<div
												class="json-more-wrap"
												[style.transform]="'translateY(' + item.start + 'px)'"
												[style.left.px]="row.depth * 18 + 12"
											>
												<kody-button
													variant="secondary"
													size="xs"
													(clicked)="loadMore(row.node.id)"
												>
													Load next {{ row.remaining }}
												</kody-button>
											</div>
										} @else {
											<div
												class="json-tree-row"
												[class.json-tree-row--expandable]="row.node.count > 0"
												[attr.data-json-path]="row.node.id"
												role="treeitem"
												[attr.aria-level]="row.depth + 1"
												[attr.aria-expanded]="
													row.node.count ? row.expanded : null
												"
												[attr.aria-selected]="focusedPath() === row.node.id"
												[attr.tabindex]="focusedPath() === row.node.id ? 0 : -1"
												[style.transform]="'translateY(' + item.start + 'px)'"
												[style.padding-left.px]="12 + row.depth * 18"
												(focus)="focusedPath.set(row.node.id)"
												(click)="onRowClick(row)"
												(keydown)="onTreeKeyDown($event, item.index, row)"
											>
												<span class="json-chevron" aria-hidden="true">{{
													row.node.count ? (row.expanded ? '⌄' : '›') : ''
												}}</span
												><span [style.color]="syntaxColors.key">{{
													row.node.name
												}}</span
												><span>: </span>
												@if (
													row.node.kind === 'object' ||
													row.node.kind === 'array'
												) {
													<span class="json-node-meta">{{
														row.node.kind === 'array'
															? '[' + row.node.count + ']'
															: '{' + row.node.count + '}'
													}}</span>
												} @else {
													<span [style.color]="valueColor(row.node.kind)">{{
														row.node.preview
													}}</span>
												}
												@if (canComment() && revisionId()) {
													<kody-button
														size="xs"
														variant="ghost"
														buttonClass="json-comment-btn"
														(clicked)="onCommentClick($event, row.node.id)"
														>Comment</kody-button
													>
												}
											</div>
										}
									}
								}
							}
						</div>
					}
				</div>
			</section>
		}
	`,
})
export class JsonFileViewerComponent {
	private readonly platformId = inject(PLATFORM_ID)
	private readonly scrollRoot =
		viewChild<ElementRef<HTMLDivElement>>('scrollRoot')

	readonly content = input<string | undefined>(undefined)
	readonly src = input<string | undefined>(undefined)
	readonly downloadUrl = input<string | undefined>(undefined)
	readonly inline = input<boolean>(false)
	readonly revisionId = input<string | null>(null)
	readonly canComment = input<boolean>(false)

	readonly commentAnchorRequested = output<CommentAnchor>()

	protected readonly syntaxColors = SYNTAX_COLORS
	protected readonly mode = signal<'tree' | 'raw'>('tree')
	protected readonly lines = signal<Array<JsonLine> | null>(null)
	protected readonly rootNode = signal<JsonNode | null>(null)
	protected readonly loadError = signal('')
	protected readonly invalidError = signal('')
	protected readonly expanded = signal<ReadonlySet<string>>(new Set(['']))
	protected readonly childrenMap = signal<
		ReadonlyMap<string, ReadonlyArray<JsonNode>>
	>(new Map())
	protected readonly focusedPath = signal('')

	private readonly valuesMap = new Map<string, unknown>()
	private readonly keysMap = new Map<string, Array<string>>()
	private pendingFocusPath: string | null = null

	protected readonly rows = computed<Array<JsonTreeRow>>(() => {
		const root = this.rootNode()
		if (!root) return []
		const expandedSet = this.expanded()
		const childrenByParent = this.childrenMap()
		const result: Array<JsonTreeRow> = []

		const visit = (node: JsonNode, depth: number, parent?: string) => {
			const isExpanded = expandedSet.has(node.id)
			result.push({
				more: false,
				node,
				depth,
				parent,
				expanded: isExpanded,
			})
			if (!isExpanded) return
			const loaded = childrenByParent.get(node.id) ?? []
			for (const child of loaded) {
				visit(child, depth + 1, node.id)
			}
			if (loaded.length < node.count) {
				result.push({
					more: true,
					node,
					depth: depth + 1,
					parent: node.id,
					remaining: Math.min(BATCH_SIZE, node.count - loaded.length),
				})
			}
		}

		visit(root, 0)
		return result
	})

	private readonly focusedIndex = computed(() => {
		const target = this.focusedPath()
		return this.rows().findIndex((row) => !row.more && row.node.id === target)
	})

	protected readonly virtualizer = injectVirtualizer(() => {
		const currentMode = this.mode()
		const currentLines = this.lines()
		const currentRows = this.rows()
		const fIndex = this.focusedIndex()
		const count =
			currentMode === 'raw' ? (currentLines?.length ?? 0) : currentRows.length
		return {
			scrollElement: this.scrollRoot(),
			count,
			estimateSize: () => ROW_HEIGHT_PX,
			overscan: 8,
			initialRect: { width: 800, height: 600 },
			getItemKey: (index: number) => {
				if (currentMode === 'raw') return `raw:${index}`
				const row = currentRows[index]
				if (!row) return `tree:${index}`
				return `${row.more ? 'more' : 'node'}:${row.node.id}`
			},
			rangeExtractor: (range) => {
				const indexes = defaultRangeExtractor(range)
				if (currentMode === 'tree' && fIndex >= 0 && fIndex < count) {
					indexes.push(fIndex)
				}
				return [...new Set(indexes)].sort((a, b) => a - b)
			},
		}
	})

	constructor() {
		effect((onCleanup) => {
			const rawContent = this.content()
			const assetSrc = this.src()

			if (rawContent !== undefined && (rawContent !== '' || !assetSrc)) {
				untracked(() => this.applySource(rawContent))
				return
			}

			if (!assetSrc) {
				untracked(() => this.applySource(''))
				return
			}

			if (!isPlatformBrowser(this.platformId)) {
				untracked(() => {
					this.lines.set(null)
					this.rootNode.set(null)
					this.loadError.set('')
					this.invalidError.set('')
				})
				return
			}

			const controller = new AbortController()
			untracked(() => {
				this.lines.set(null)
				this.rootNode.set(null)
				this.loadError.set('')
				this.invalidError.set('')
			})

			const resolvedUrl = new URL(assetSrc, window.location.href).href
			void fetch(resolvedUrl, { signal: controller.signal })
				.then(async (response) => {
					if (!response.ok) {
						throw new Error('Could not load JSON.')
					}
					const text = await response.text()
					if (!controller.signal.aborted) {
						this.applySource(text)
					}
				})
				.catch((cause: unknown) => {
					if (controller.signal.aborted) return
					this.loadError.set(
						cause instanceof Error ? cause.message : 'Could not read JSON.',
					)
				})

			onCleanup(() => controller.abort())
		})

		afterRenderEffect(() => {
			// Re-run whenever rendered virtual items or focused path change.
			this.virtualizer.getVirtualItems()
			this.focusedPath()
			const pending = this.pendingFocusPath
			if (!pending || !isPlatformBrowser(this.platformId)) return
			const target =
				this.scrollRoot()?.nativeElement.querySelector<HTMLElement>(
					`[data-json-path="${CSS.escape(pending)}"]`,
				)
			if (target) {
				this.pendingFocusPath = null
				target.focus({ preventScroll: true })
			}
		})
	}

	protected syntaxColor(
		kind: 'key' | 'string' | 'number' | 'literal' | 'plain',
	): string {
		return SYNTAX_COLORS[kind]
	}

	protected valueColor(kind: string): string {
		if (kind === 'string') return SYNTAX_COLORS.string
		if (kind === 'number') return SYNTAX_COLORS.number
		return SYNTAX_COLORS.literal
	}

	protected selectMode(nextMode: 'tree' | 'raw'): void {
		if (nextMode === 'tree' && this.invalidError()) return
		this.mode.set(nextMode)
		this.scrollRoot()?.nativeElement.scrollTo({ top: 0, left: 0 })
	}

	protected onRowClick(row: Extract<JsonTreeRow, { more: false }>): void {
		this.focusedPath.set(row.node.id)
		this.toggleNode(row.node)
	}

	protected onCommentClick(event: MouseEvent, pointer: string): void {
		event.stopPropagation()
		const rev = this.revisionId()
		if (!rev) return
		this.commentAnchorRequested.emit({
			kind: 'json',
			pointer,
			revisionId: rev,
		})
	}

	protected loadMore(parentId: string): void {
		const offset = this.childrenMap().get(parentId)?.length ?? 0
		this.loadChildrenBatch(parentId, offset, true)
	}

	protected onTreeKeyDown(
		event: KeyboardEvent,
		rowIndex: number,
		row: Extract<JsonTreeRow, { more: false }>,
	): void {
		if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) {
			return
		}
		if (
			![
				'ArrowUp',
				'ArrowDown',
				'ArrowLeft',
				'ArrowRight',
				'Home',
				'End',
				'Enter',
				' ',
			].includes(event.key)
		) {
			return
		}
		event.preventDefault()
		event.stopPropagation()

		const allRows = this.rows()
		const open = row.expanded

		if (event.key === 'Enter' || event.key === ' ') {
			this.toggleNode(row.node)
			return
		}

		if (event.key === 'ArrowRight') {
			if (!open) {
				this.toggleNode(row.node)
			} else if (allRows[rowIndex + 1]?.parent === row.node.id) {
				this.focusRow(rowIndex + 1)
			}
			return
		}

		if (event.key === 'ArrowLeft') {
			if (open && row.node.count > 0) {
				this.toggleNode(row.node)
			} else if (row.parent !== undefined) {
				const parentIndex = allRows.findIndex(
					(candidate) => !candidate.more && candidate.node.id === row.parent,
				)
				if (parentIndex >= 0) this.focusRow(parentIndex)
			}
			return
		}

		let nextIndex =
			event.key === 'Home'
				? 0
				: event.key === 'End'
					? allRows.length - 1
					: rowIndex + (event.key === 'ArrowDown' ? 1 : -1)
		const step = event.key === 'ArrowUp' || event.key === 'End' ? -1 : 1
		while (allRows[nextIndex]?.more) {
			nextIndex += step
		}
		this.focusRow(nextIndex)
	}

	private applySource(source: string): void {
		this.valuesMap.clear()
		this.keysMap.clear()
		this.pendingFocusPath = null
		this.loadError.set('')
		this.childrenMap.set(new Map())
		this.expanded.set(new Set(['']))
		this.focusedPath.set('')

		const parsedLines = jsonSourceLines(source)
		this.lines.set(parsedLines)

		try {
			const value: unknown = JSON.parse(source)
			this.valuesMap.set('', value)
			const root = describeJson('', '$', value)
			this.rootNode.set(root)
			this.invalidError.set('')
			this.mode.set('tree')
			if (root.count > 0) {
				this.loadChildrenBatch('', 0, false)
			}
		} catch (cause) {
			this.rootNode.set(null)
			this.invalidError.set(
				cause instanceof Error ? cause.message : 'Invalid JSON.',
			)
			this.mode.set('raw')
		}
	}

	private toggleNode(node: JsonNode): void {
		if (!node.count) return
		const currentlyExpanded = this.expanded().has(node.id)
		this.expanded.update((prev) => {
			const next = new Set(prev)
			if (next.has(node.id)) next.delete(node.id)
			else next.add(node.id)
			return next
		})
		if (!currentlyExpanded && !this.childrenMap().has(node.id)) {
			this.loadChildrenBatch(node.id, 0, false)
		}
	}

	private loadChildrenBatch(
		parentId: string,
		offset: number,
		focusFirstNew: boolean,
	): void {
		const value = this.valuesMap.get(parentId)
		if (value === null || typeof value !== 'object') return

		const isArray = Array.isArray(value)
		let names = this.keysMap.get(parentId)
		if (!isArray && !names) {
			names = Object.keys(value)
			this.keysMap.set(parentId, names)
		}

		const total = isArray ? value.length : names!.length
		const end = Math.min(total, offset + BATCH_SIZE)
		const batch: Array<JsonNode> = []

		for (let index = offset; index < end; index += 1) {
			const name = isArray ? String(index) : names![index]!
			const id = `${parentId}/${escapeJsonPointerSegment(name)}`
			const child = (value as Record<string, unknown>)[name]
			this.valuesMap.set(id, child)
			batch.push(describeJson(id, name, child))
		}

		this.childrenMap.update((prev) => {
			const next = new Map(prev)
			const existing = offset > 0 ? (prev.get(parentId) ?? []) : []
			next.set(parentId, [...existing, ...batch])
			return next
		})

		if (focusFirstNew && batch[0]) {
			const firstId = batch[0].id
			this.pendingFocusPath = firstId
			this.focusedPath.set(firstId)
		}
	}

	private focusRow(index: number): void {
		const row = this.rows()[index]
		if (!row || row.more) return
		this.pendingFocusPath = row.node.id
		this.focusedPath.set(row.node.id)
		this.virtualizer.scrollToIndex(index, { align: 'auto' })
		if (!isPlatformBrowser(this.platformId)) return
		const target = this.scrollRoot()?.nativeElement.querySelector<HTMLElement>(
			`[data-json-path="${CSS.escape(row.node.id)}"]`,
		)
		if (target) {
			this.pendingFocusPath = null
			target.focus({ preventScroll: true })
		}
	}
}
