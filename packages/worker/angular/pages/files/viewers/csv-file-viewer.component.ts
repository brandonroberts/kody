import {
	ChangeDetectionStrategy,
	Component,
	computed,
	input,
	output,
} from '@angular/core'
import { KodyAlertComponent } from '#angular/components/index.ts'
import { parseCsvPreview } from '#universal/csv-preview.ts'
import type { CommentAnchor } from '#universal/file-collaboration.ts'

@Component({
	selector: 'kody-csv-file-viewer',
	imports: [KodyAlertComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: flex;
			flex-direction: column;
			flex: 1;
			min-height: 0;
		}
		.csv-wrap {
			overflow: auto;
			max-height: 68vh;
			border: 1px solid var(--color-border);
			border-radius: 0.75rem;
			background: var(--color-surface);
		}
		.csv-table {
			width: 100%;
			border-collapse: collapse;
			font-size: 0.8125rem;
		}
		.csv-table th,
		.csv-table td {
			text-align: left;
			padding: 0.45rem 0.75rem;
			border-bottom: 1px solid var(--color-border-subtle);
			white-space: pre-wrap;
			vertical-align: top;
		}
		.csv-table th {
			position: sticky;
			top: 0;
			z-index: 1;
			background: var(--color-background);
			font-weight: 600;
		}
		.csv-table tbody tr:hover {
			background: var(--color-primary-softest);
		}
		.csv-cell-btn {
			all: unset;
			display: block;
			width: 100%;
			cursor: pointer;
		}
		.csv-raw {
			margin: 0;
			padding: var(--spacing-md, 1rem);
			font-family: var(--font-mono, monospace);
			font-size: 0.8125rem;
			white-space: pre-wrap;
			overflow-wrap: anywhere;
		}
	`,
	template: `
		@if (rows() === null) {
			<div class="csv-wrap">
				<pre class="csv-raw">{{ content() }}</pre>
			</div>
		} @else if (headerRow().length === 0) {
			<kody-alert tone="info">This CSV file is empty.</kody-alert>
		} @else {
			<div class="csv-wrap">
				<table class="csv-table" aria-label="CSV preview">
					<thead>
						<tr>
							@for (cell of headerRow(); track $index) {
								<th
									scope="col"
									[attr.data-csv-row]="0"
									[attr.data-csv-column]="$index"
								>
									@if (canComment() && revisionId()) {
										<button
											type="button"
											class="csv-cell-btn"
											(click)="commentOnCell(0, $index)"
										>
											{{ cell }}
										</button>
									} @else {
										{{ cell }}
									}
								</th>
							}
						</tr>
					</thead>
					<tbody>
						@for (row of bodyRows(); track rowIdx; let rowIdx = $index) {
							<tr>
								@for (cell of row; track colIdx; let colIdx = $index) {
									<td
										[attr.data-csv-row]="rowIdx + 1"
										[attr.data-csv-column]="colIdx"
									>
										@if (canComment() && revisionId()) {
											<button
												type="button"
												class="csv-cell-btn"
												(click)="commentOnCell(rowIdx + 1, colIdx)"
											>
												{{ cell }}
											</button>
										} @else {
											{{ cell }}
										}
									</td>
								}
							</tr>
						}
					</tbody>
				</table>
			</div>
		}
	`,
})
export class CsvFileViewerComponent {
	readonly content = input.required<string>()
	readonly revisionId = input<string | null>(null)
	readonly canComment = input<boolean>(false)

	readonly commentAnchorRequested = output<CommentAnchor>()

	protected readonly rows = computed(() => parseCsvPreview(this.content()))
	protected readonly headerRow = computed(() => this.rows()?.[0] ?? [])
	protected readonly bodyRows = computed(() => this.rows()?.slice(1) ?? [])

	protected commentOnCell(row: number, column: number): void {
		const rev = this.revisionId()
		if (!rev) return
		this.commentAnchorRequested.emit({
			kind: 'csv',
			row,
			column,
			revisionId: rev,
		})
	}
}
