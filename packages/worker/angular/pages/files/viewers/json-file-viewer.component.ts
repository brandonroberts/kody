import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
	signal,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
	KodyInlineComponent,
} from '#angular/components/index.ts'
import type { CommentAnchor } from '#universal/file-collaboration.ts'
import {
	describeJson,
	jsonSourceLines,
	type JsonNode,
} from '#universal/json-preview.ts'

type TreeRow = {
	node: JsonNode
	depth: number
	pointer: string
	expandable: boolean
	expanded: boolean
}

function escapeJsonPointerSegment(segment: string): string {
	return segment.replaceAll('~', '~0').replaceAll('/', '~1')
}

function buildVisibleJsonTreeRows(
	rootValue: unknown,
	expandedPointers: ReadonlySet<string>,
	maxRows = 500,
): Array<TreeRow> {
	const rows: Array<TreeRow> = []

	const visit = (
		name: string,
		value: unknown,
		pointer: string,
		depth: number,
	) => {
		if (rows.length >= maxRows) return
		const node = describeJson(pointer || '/', name, value)
		const expandable =
			(node.kind === 'object' || node.kind === 'array') && node.count > 0
		const expanded = expandable && expandedPointers.has(pointer)
		rows.push({ node, depth, pointer, expandable, expanded })

		if (!expanded || value === null || typeof value !== 'object') return

		if (Array.isArray(value)) {
			for (let index = 0; index < value.length; index += 1) {
				if (rows.length >= maxRows) break
				visit(`[${index}]`, value[index], `${pointer}/${index}`, depth + 1)
			}
		} else {
			for (const [key, entryValue] of Object.entries(
				value as Record<string, unknown>,
			)) {
				if (rows.length >= maxRows) break
				visit(
					key,
					entryValue,
					`${pointer}/${escapeJsonPointerSegment(key)}`,
					depth + 1,
				)
			}
		}
	}

	visit('root', rootValue, '', 0)
	return rows
}

@Component({
	selector: 'kody-json-file-viewer',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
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
		.json-toolbar {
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
		.json-surface {
			flex: 1;
			min-height: 18rem;
			max-height: 68vh;
			overflow: auto;
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
			font-family: var(--font-mono, monospace);
			font-size: 0.8125rem;
			line-height: 1.55;
		}
		.json-lines {
			padding: var(--spacing-sm, 0.75rem) 0;
		}
		.json-line {
			display: grid;
			grid-template-columns: 3.5rem minmax(0, 1fr);
			gap: var(--spacing-sm, 0.75rem);
			padding: 0 var(--spacing-md, 1rem);
		}
		.json-line-num {
			color: var(--color-text-muted);
			text-align: right;
			user-select: none;
		}
		.json-line-text {
			white-space: pre-wrap;
			overflow-wrap: anywhere;
		}
		.tok-key {
			color: var(--color-primary);
		}
		.tok-string {
			color: #2f855a;
		}
		.tok-number {
			color: #b7791f;
		}
		.tok-literal {
			color: #805ad5;
		}
		.json-tree {
			list-style: none;
			margin: 0;
			padding: var(--spacing-sm, 0.75rem);
			display: grid;
			gap: 0.125rem;
		}
		.json-tree-row {
			display: flex;
			align-items: center;
			gap: 0.5rem;
			padding: 0.2rem 0.5rem;
			border-radius: 0.375rem;
		}
		.json-tree-row:hover {
			background: var(--color-primary-softest);
		}
		.json-toggle {
			border: 0;
			background: transparent;
			color: var(--color-text-muted);
			cursor: pointer;
			width: 1.25rem;
			padding: 0;
			font: inherit;
		}
		.json-node-key {
			color: var(--color-primary);
			font-weight: 600;
		}
		.json-node-preview {
			color: var(--color-text);
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}
		.json-node-meta {
			color: var(--color-text-muted);
			font-size: 0.75rem;
		}
		.json-comment-btn {
			margin-left: auto;
			opacity: 0.75;
		}
	`,
	template: `
		<div class="json-toolbar">
			<kody-inline gap="xs" align="center">
				<kody-button
					size="xs"
					[variant]="mode() === 'tree' ? 'primary' : 'secondary'"
					[disabled]="parsed().error !== null"
					(clicked)="mode.set('tree')"
				>
					Tree
				</kody-button>
				<kody-button
					size="xs"
					[variant]="mode() === 'source' ? 'primary' : 'secondary'"
					(clicked)="mode.set('source')"
				>
					Formatted
				</kody-button>
				<kody-badge [tone]="parsed().error ? 'warning' : 'neutral'">
					{{
						parsed().error ? 'Invalid JSON' : sourceLines().length + ' lines'
					}}
				</kody-badge>
			</kody-inline>
			<kody-copy-text-button
				[value]="formattedSource()"
				idleLabel="Copy JSON"
				variant="secondary"
				size="sm"
			/>
		</div>

		@if (parsed().error; as errMsg) {
			<kody-alert tone="error">{{ errMsg }}</kody-alert>
		}

		<div class="json-surface" aria-label="JSON preview">
			@if (mode() === 'tree' && parsed().error === null) {
				<ul class="json-tree" role="tree">
					@for (row of treeRows(); track row.pointer) {
						<li
							class="json-tree-row"
							role="treeitem"
							[attr.aria-expanded]="row.expandable ? row.expanded : null"
							[style.padding-left.rem]="row.depth * 1.1 + 0.5"
						>
							@if (row.expandable) {
								<button
									type="button"
									class="json-toggle"
									[attr.aria-label]="
										(row.expanded ? 'Collapse ' : 'Expand ') + row.node.name
									"
									(click)="togglePointer(row.pointer)"
								>
									{{ row.expanded ? '▾' : '▸' }}
								</button>
							} @else {
								<span class="json-toggle" aria-hidden="true">·</span>
							}

							<span class="json-node-key">{{ row.node.name }}</span>
							@if (row.node.kind === 'object') {
								<span class="json-node-meta">
									{{ '{' }}{{ row.node.count }}{{ '}' }}
								</span>
							} @else if (row.node.kind === 'array') {
								<span class="json-node-meta">[{{ row.node.count }}]</span>
							} @else {
								<span class="json-node-preview">{{ row.node.preview }}</span>
							}

							@if (canComment() && revisionId()) {
								<kody-button
									size="xs"
									variant="ghost"
									buttonClass="json-comment-btn"
									(clicked)="commentOnPointer(row.pointer)"
								>
									Comment
								</kody-button>
							}
						</li>
					}
				</ul>
			} @else {
				<div class="json-lines">
					@for (line of sourceLines(); track $index) {
						<div class="json-line">
							<span class="json-line-num">
								{{ line.continuation ? '' : line.number }}
							</span>
							<span class="json-line-text">
								@for (token of line.tokens; track $index) {
									<span [class]="'tok-' + token.kind">{{ token.text }}</span>
								}
							</span>
						</div>
					}
				</div>
			}
		</div>
	`,
})
export class JsonFileViewerComponent {
	readonly content = input.required<string>()
	readonly revisionId = input<string | null>(null)
	readonly canComment = input<boolean>(false)

	readonly commentAnchorRequested = output<CommentAnchor>()

	protected readonly mode = signal<'tree' | 'source'>('tree')
	protected readonly expandedPointers = signal<ReadonlySet<string>>(
		new Set(['']),
	)

	protected readonly parsed = computed<{
		value: unknown
		error: string | null
	}>(() => {
		try {
			return { value: JSON.parse(this.content()), error: null }
		} catch (error) {
			return {
				value: null,
				error: error instanceof Error ? error.message : 'Unable to parse JSON.',
			}
		}
	})

	protected readonly formattedSource = computed(() => {
		const res = this.parsed()
		if (res.error !== null) return this.content()
		return JSON.stringify(res.value, null, 2)
	})

	protected readonly sourceLines = computed(() =>
		jsonSourceLines(this.formattedSource()),
	)

	protected readonly treeRows = computed(() => {
		const res = this.parsed()
		if (res.error !== null) return []
		return buildVisibleJsonTreeRows(res.value, this.expandedPointers())
	})

	protected togglePointer(pointer: string): void {
		this.expandedPointers.update((prev) => {
			const next = new Set(prev)
			if (next.has(pointer)) next.delete(pointer)
			else next.add(pointer)
			return next
		})
	}

	protected commentOnPointer(pointer: string): void {
		const rev = this.revisionId()
		if (!rev) return
		this.commentAnchorRequested.emit({
			kind: 'json',
			pointer,
			revisionId: rev,
		})
	}
}
