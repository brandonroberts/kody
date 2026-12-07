import { _IdGenerator } from '@angular/cdk/a11y'
import { NgTemplateOutlet } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	output,
	signal,
	type TemplateRef,
} from '@angular/core'
import {
	columnFilteringFeature,
	columnVisibilityFeature,
	createFilteredRowModel,
	createPaginatedRowModel,
	createSortedRowModel,
	filterFn_includesString,
	globalFilteringFeature,
	injectTable,
	rowPaginationFeature,
	rowSelectionFeature,
	rowSortingFeature,
	sortFn_basic,
	sortFn_text,
	tableFeatures,
	type ColumnDef,
	type RowSelectionState,
	type SortingState,
} from '@tanstack/angular-table'
import { KodyButtonComponent } from './button.component.ts'
import { KodyCheckboxComponent } from './choice-controls.component.ts'
import { KodySiteLinkComponent } from './site-link.component.ts'

export type RecordTableColumn = {
	key: string
	label: string
	sortable?: boolean
	sortType?: 'number'
	searchable?: boolean
	hideable?: boolean
	align?: 'end'
	primary?: boolean
}

export type RecordTableRow = {
	id: string
	href?: string
	selectionLabel?: string
	values?: Record<string, string | number | boolean | null>
	cells: Record<string, string | number | null | undefined>
}

export type RecordTableCreateRow = {
	href?: string
	label: string
}

export type RecordTableCellTemplateContext = {
	$implicit: RecordTableRow
	row: RecordTableRow
	column: RecordTableColumn
	value: string | number | null | undefined
}

export type RecordTableRecordTemplateContext = {
	$implicit: RecordTableRow | null
	selectedId: string | null
}

const RECORD_TABLE_CREATE_ID = '__new__'

const recordTableFeatures = tableFeatures({
	columnFilteringFeature,
	globalFilteringFeature,
	rowSortingFeature,
	rowPaginationFeature,
	columnVisibilityFeature,
	rowSelectionFeature,
	filteredRowModel: createFilteredRowModel(),
	sortedRowModel: createSortedRowModel(),
	paginatedRowModel: createPaginatedRowModel(),
	filterFns: { includesString: filterFn_includesString },
	sortFns: { text: sortFn_text, basic: sortFn_basic },
})

/**
 * Shared sortable, selectable, expandable list/detail RecordTable backed by
 * `@tanstack/angular-table` v9. Supports `expand`, `pane`, and `none` modes,
 * optional narrow-screen stacked card toggle, and custom cell/record templates.
 */
@Component({
	selector: 'kody-record-table',
	imports: [
		NgTemplateOutlet,
		KodyButtonComponent,
		KodyCheckboxComponent,
		KodySiteLinkComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
			min-width: 0;
		}
	`,
	template: `
		<section class="kody-record-table-shell" [attr.aria-label]="ariaLabel()">
			<div
				class="kody-record-table-pane"
				[class.kody-record-table-pane--plain]="surface() === 'plain'"
			>
				@if (showToolbar()) {
					<div class="kody-record-table-toolbar">
						<ng-content select="[kodyRecordTableToolbar]" />
						@if (stackWhenNarrow()) {
							<kody-button
								type="button"
								variant="ghost"
								size="xs"
								[ariaPressed]="stacked()"
								(clicked)="stacked.set(!stacked())"
							>
								{{ stacked() ? 'Table view' : 'Card view' }}
							</kody-button>
						}
						@if (countLabel(); as countText) {
							<p
								class="kody-record-table-count"
								[attr.data-busy]="busy() ? '' : null"
							>
								{{ countText }}
							</p>
						}
					</div>
				}

				@if (modelRows().length === 0) {
					<div class="kody-record-table-empty">
						<p style="margin: 0">{{ emptyLabel() }}</p>
						<ng-content select="[kodyRecordTableEmpty]" />
					</div>
				} @else {
					<div
						class="kody-record-table-scroller"
						[class.kody-record-table--stacked]="stacked()"
						[style.max-height]="mode() !== 'expand' ? scrollHeight() : null"
					>
						<table
							class="kody-record-table"
							[attr.aria-label]="ariaLabel()"
							[style.min-width]="!stacked() ? tableMinWidth() : null"
						>
							<thead>
								<tr>
									@if (selectableRows()) {
										<th scope="col" style="width: 2.75rem">
											<kody-checkbox
												ariaLabel="Select all rows"
												[checked]="allSelectedState()"
												(checkedChange)="toggleAllRows($event)"
											/>
										</th>
									}
									@for (column of columns(); track column.key) {
										<th
											scope="col"
											[class.kody-record-table-numeric]="column.align === 'end'"
											[attr.aria-sort]="columnAriaSort(column.key)"
										>
											@if (column.sortable !== false && enableSorting()) {
												<button
													type="button"
													class="kody-record-table-sort-btn"
													(click)="toggleSort(column.key)"
												>
													<span>{{ column.label }}</span>
													<span aria-hidden="true">{{
														sortArrow(column.key)
													}}</span>
												</button>
											} @else {
												{{ column.label }}
											}
										</th>
									}
								</tr>
							</thead>
							<tbody>
								@for (row of modelRows(); track row.id) {
									<tr
										class="kody-record-table-row"
										[attr.data-selected]="isSelected(row.id) ? 'true' : null"
										[attr.data-record-focus]="
											isSelected(row.id) ? 'true' : null
										"
									>
										@if (selectableRows()) {
											<td>
												<kody-checkbox
													[ariaLabel]="
														row.selectionLabel ?? 'Select row ' + row.id
													"
													[checked]="!!rowSelection()[row.id]"
													(checkedChange)="toggleRow(row.id, $event)"
												/>
											</td>
										}
										@for (column of columns(); track column.key) {
											<td
												[attr.data-label]="column.label"
												[attr.data-primary]="column.primary ? 'true' : null"
												[class.kody-record-table-numeric]="
													column.align === 'end'
												"
											>
												@if (column.primary && row.href) {
													<kody-site-link
														[href]="row.href"
														linkClass="kody-record-table-row-link"
														[ariaCurrent]="
															isSelected(row.id) ? 'true' : undefined
														"
														[ariaExpanded]="
															mode() === 'expand'
																? isExpanded(row.id)
																	? 'true'
																	: 'false'
																: undefined
														"
														[ariaControls]="
															isExpanded(row.id)
																? recordRowId(row.id)
																: undefined
														"
														(clicked)="onRowLinkClick($event, row.id)"
													>
														@if (cellTemplate(); as tpl) {
															<ng-container
																[ngTemplateOutlet]="tpl"
																[ngTemplateOutletContext]="{
																	$implicit: row,
																	row: row,
																	column: column,
																	value: row.cells[column.key],
																}"
															/>
														} @else {
															{{ row.cells[column.key] ?? '' }}
														}
													</kody-site-link>
												} @else if (cellTemplate(); as tpl) {
													<ng-container
														[ngTemplateOutlet]="tpl"
														[ngTemplateOutletContext]="{
															$implicit: row,
															row: row,
															column: column,
															value: row.cells[column.key],
														}"
													/>
												} @else {
													{{ row.cells[column.key] ?? '' }}
												}
											</td>
										}
									</tr>
									@if (isExpanded(row.id)) {
										<tr
											data-record-row=""
											class="kody-record-table-record-row"
											[id]="recordRowId(row.id)"
										>
											<td [attr.colspan]="colSpan()">
												<div class="kody-record-table-body">
													@if (recordTemplate(); as rTpl) {
														<ng-container
															[ngTemplateOutlet]="rTpl"
															[ngTemplateOutletContext]="{
																$implicit: row,
																selectedId: effectiveSelectedId(),
															}"
														/>
													} @else {
														<ng-container
															[ngTemplateOutlet]="projectedRecordSlot"
														/>
													}
												</div>
											</td>
										</tr>
									}
								}
							</tbody>
						</table>
					</div>
				}

				@if (hasFooter()) {
					<div class="kody-record-table-footer">
						<ng-content select="[kodyRecordTableFooter]" />
					</div>
				}
			</div>

			@if (showRecordBelowPane()) {
				<div class="kody-record-table-pane" data-record-focus="true">
					<div class="kody-record-table-body">
						@if (recordTemplate(); as rTpl) {
							<ng-container
								[ngTemplateOutlet]="rTpl"
								[ngTemplateOutletContext]="{
									$implicit: selectedRow(),
									selectedId: effectiveSelectedId(),
								}"
							/>
						} @else {
							<ng-container [ngTemplateOutlet]="projectedRecordSlot" />
						}
					</div>
				</div>
			}
			<ng-template #projectedRecordSlot>
				<ng-content select="[kodyRecordTableRecord]" />
			</ng-template>
		</section>
	`,
})
export class KodyRecordTableComponent {
	private readonly idGenerator = inject(_IdGenerator)
	private readonly baseId = this.idGenerator.getId('kody-rt-')

	readonly ariaLabel = input.required<string>()
	readonly mode = input<'expand' | 'pane' | 'none'>('expand')
	readonly surface = input<'card' | 'plain'>('card')
	readonly columns = input.required<ReadonlyArray<RecordTableColumn>>()
	readonly rows = input.required<ReadonlyArray<RecordTableRow>>()
	readonly selectedId = input<string | null | undefined>(undefined)
	readonly createRow = input<RecordTableCreateRow | undefined>(undefined)
	readonly countLabel = input<string | undefined>(undefined)
	readonly busy = input<boolean>(false)
	readonly emptyLabel = input<string>('No records found.')
	readonly scrollHeight = input<string>('22rem')
	readonly stackWhenNarrow = input<boolean>(false)
	readonly enableSorting = input<boolean>(true)
	readonly selectableRows = input<boolean>(false)
	readonly showToolbar = input<boolean>(true)
	readonly hasFooter = input<boolean>(false)
	readonly hasRecord = input<boolean>(false)
	readonly cellTemplate = input<
		TemplateRef<RecordTableCellTemplateContext> | undefined
	>(undefined)
	readonly recordTemplate = input<
		TemplateRef<RecordTableRecordTemplateContext> | undefined
	>(undefined)

	readonly navigated = output<string>()
	readonly selectionChange = output<RowSelectionState>()
	readonly sortingChange = output<SortingState>()

	protected readonly stacked = signal<boolean>(false)
	protected readonly sorting = signal<SortingState>([])
	protected readonly rowSelection = signal<RowSelectionState>({})

	protected readonly resolvedData = computed(() => {
		const create = this.createRow()
		const baseRows = this.rows()
		if (!create) {
			return {
				rows: [...baseRows],
				selectedId: this.selectedId() ?? null,
			}
		}
		const cols = this.columns()
		const primary = cols.find((c) => c.primary) ?? cols[0]
		const synthetic: RecordTableRow = {
			id: RECORD_TABLE_CREATE_ID,
			href: create.href,
			cells: primary ? { [primary.key]: create.label } : {},
		}
		return {
			rows: [synthetic, ...baseRows],
			selectedId: RECORD_TABLE_CREATE_ID,
		}
	})

	protected readonly effectiveSelectedId = computed(
		() => this.resolvedData().selectedId,
	)

	private readonly columnDefs = computed<
		Array<ColumnDef<typeof recordTableFeatures, RecordTableRow>>
	>(() =>
		this.columns().map((col) => ({
			id: col.key,
			accessorFn: (row) =>
				row.values?.[col.key] ??
				(typeof row.cells[col.key] === 'string' ||
				typeof row.cells[col.key] === 'number'
					? row.cells[col.key]
					: ''),
			enableSorting: this.enableSorting() && col.sortable !== false,
			sortFn: col.sortType === 'number' ? 'basic' : 'auto',
		})),
	)

	private readonly table = injectTable<
		typeof recordTableFeatures,
		RecordTableRow
	>(() => ({
		features: recordTableFeatures,
		data: this.resolvedData().rows,
		columns: this.columnDefs(),
		getRowId: (row) => row.id,
		state: {
			sorting: this.sorting(),
			rowSelection: this.rowSelection(),
		},
		onSortingChange: (updater) => {
			const next =
				typeof updater === 'function' ? updater(this.sorting()) : updater
			this.sorting.set(next)
			this.sortingChange.emit(next)
		},
		onRowSelectionChange: (updater) => {
			const next =
				typeof updater === 'function' ? updater(this.rowSelection()) : updater
			this.rowSelection.set(next)
			this.selectionChange.emit(next)
		},
	}))

	protected readonly modelRows = computed(() =>
		this.table.getRowModel().rows.map((r) => r.original),
	)

	protected readonly colSpan = computed(
		() => this.columns().length + (this.selectableRows() ? 1 : 0),
	)

	protected readonly tableMinWidth = computed(
		() => `${Math.max(24, this.columns().length * 10)}rem`,
	)

	protected readonly selectedRow = computed(() => {
		const id = this.effectiveSelectedId()
		if (!id) return null
		return this.modelRows().find((r) => r.id === id) ?? null
	})

	protected readonly showRecordBelowPane = computed(() => {
		if (!this.hasRecord() && !this.recordTemplate()) return false
		const m = this.mode()
		if (m === 'pane') return this.effectiveSelectedId() !== null
		if (m === 'expand') {
			return this.effectiveSelectedId() !== null && this.selectedRow() === null
		}
		return false
	})

	protected readonly allSelectedState = computed<boolean | 'mixed'>(() => {
		const rows = this.modelRows()
		if (rows.length === 0) return false
		const sel = this.rowSelection()
		const count = rows.filter((r) => Boolean(sel[r.id])).length
		if (count === 0) return false
		if (count === rows.length) return true
		return 'mixed'
	})

	protected isSelected(rowId: string): boolean {
		return this.mode() !== 'none' && this.effectiveSelectedId() === rowId
	}

	protected isExpanded(rowId: string): boolean {
		return (
			this.mode() === 'expand' &&
			(this.hasRecord() || Boolean(this.recordTemplate())) &&
			this.effectiveSelectedId() === rowId
		)
	}

	protected recordRowId(rowId: string): string {
		return `${this.baseId}-record-${rowId}`
	}

	protected columnAriaSort(key: string): 'ascending' | 'descending' | null {
		const entry = this.sorting().find((s) => s.id === key)
		if (!entry) return null
		return entry.desc ? 'descending' : 'ascending'
	}

	protected sortArrow(key: string): string {
		const entry = this.sorting().find((s) => s.id === key)
		if (!entry) return '↕'
		return entry.desc ? '↓' : '↑'
	}

	protected toggleSort(key: string): void {
		const current = this.sorting()
		const existing = current.find((s) => s.id === key)
		let next: SortingState
		if (!existing) {
			next = [{ id: key, desc: false }]
		} else if (!existing.desc) {
			next = [{ id: key, desc: true }]
		} else {
			next = []
		}
		this.sorting.set(next)
		this.sortingChange.emit(next)
	}

	protected toggleRow(rowId: string, checked: boolean): void {
		const next = { ...this.rowSelection() }
		if (checked) next[rowId] = true
		else delete next[rowId]
		this.rowSelection.set(next)
		this.selectionChange.emit(next)
	}

	protected toggleAllRows(checked: boolean): void {
		const next: RowSelectionState = {}
		if (checked) {
			for (const row of this.modelRows()) {
				next[row.id] = true
			}
		}
		this.rowSelection.set(next)
		this.selectionChange.emit(next)
	}

	protected onRowLinkClick(event: MouseEvent, rowId: string): void {
		if (
			event.button !== 0 ||
			event.metaKey ||
			event.ctrlKey ||
			event.altKey ||
			event.shiftKey ||
			event.defaultPrevented
		) {
			return
		}
		this.navigated.emit(rowId)
	}
}
