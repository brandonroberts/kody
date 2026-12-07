import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	DOCUMENT,
	inject,
} from '@angular/core'
import { RouterOutlet } from '@angular/router'
import {
	KodyCommandMenuComponent,
	KodyShortcutsDialogComponent,
} from './commands/index.ts'

@Component({
	selector: 'app-root',
	standalone: true,
	imports: [
		RouterOutlet,
		KodyCommandMenuComponent,
		KodyShortcutsDialogComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<div data-app-frame>
			<a href="#main" class="kody-skip-link">Skip to content</a>
			<router-outlet />
			@defer (on idle) {
				<kody-command-menu />
				<kody-shortcuts-dialog />
			}
		</div>
	`,
	styles: `
		.kody-skip-link {
			position: absolute;
			width: 1px;
			height: 1px;
			padding: 0;
			margin: -1px;
			overflow: hidden;
			clip: rect(0, 0, 0, 0);
			white-space: nowrap;
			border: 0;
		}
		.kody-skip-link:focus {
			position: fixed;
			top: 0.75rem;
			left: 0.75rem;
			z-index: 1000;
			width: auto;
			height: auto;
			margin: 0;
			padding: 0.5rem 0.875rem;
			overflow: visible;
			clip: auto;
			white-space: normal;
			border-radius: var(--radius-md, 0.5rem);
			background: var(--color-surface, #111827);
			color: var(--color-text, #f9fafb);
			outline: 2px solid var(--color-primary, #10b981);
			outline-offset: 2px;
		}
	`,
})
export class AppComponent {
	private readonly doc = inject(DOCUMENT)

	constructor() {
		afterNextRender(() => {
			if (this.doc.documentElement) {
				this.doc.documentElement.dataset['hydrated'] = 'true'
			}
		})
	}
}
