import { ChangeDetectionStrategy, Component, Directive } from '@angular/core'

/**
 * Attribute directive applying Kody's shared zero-specificity data table
 * styling directly to a native `<table>`.
 */
@Directive({
	selector: 'table[kodyTable]',
	host: {
		class: 'kody-table',
	},
})
export class KodyTableDirective {}

/**
 * Wrapper component rendering a native `<table class="kody-table">`.
 * Compose with native `<caption>`, `<thead>`, `<tbody>`, `<tr>`, `<th scope>`,
 * and `<td>` children.
 */
@Component({
	selector: 'kody-table',
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: block;
			min-width: 0;
			overflow-x: auto;
		}
	`,
	template: `
		<table class="kody-table">
			<ng-content />
		</table>
	`,
})
export class KodyTableComponent {}
