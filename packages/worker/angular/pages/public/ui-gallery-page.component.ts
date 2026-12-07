import {
	ChangeDetectionStrategy,
	Component,
	computed,
	signal,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCheckboxComponent,
	KodyComboboxComponent,
	KodyCopyCodeBlockComponent,
	KodyCopyTextButtonComponent,
	KodyDialogActionsComponent,
	KodyDialogComponent,
	KodyFieldComponent,
	KodyIconComponent,
	KodyInlineComponent,
	KodyInputAddonComponent,
	KodyInputDirective,
	KodyInputGroupComponent,
	KodyLoadingIndicatorComponent,
	KodyMarkdownViewComponent,
	KodyMarkComponent,
	KodyMenuCheckboxItemComponent,
	KodyMenuComponent,
	KodyMenuGroupComponent,
	KodyMenuItemComponent,
	KodyMenuLinkItemComponent,
	KodyMenuSeparatorComponent,
	KodyNotFoundPageComponent,
	KodyRadioComponent,
	KodyRouteErrorPageComponent,
	KodySectionComponent,
	KodySelectDirective,
	KodyStackComponent,
	KodySwitchComponent,
	KodyTabComponent,
	KodyTableComponent,
	KodyTabListComponent,
	KodyTabPanelComponent,
	KodyTabsComponent,
	KodyTextareaDirective,
	KodyTextLinkComponent,
	KodyToolbarComponent,
	KodyTooltipComponent,
	type BadgeTone,
	type ButtonSize,
	type ButtonVariant,
	type ComboboxOption,
	type IconName,
	type TriStateChecked,
} from '#angular/components/index.ts'
import { injectPageQuery, isRouteNotFoundError } from '#angular/core/index.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

const BUTTON_VARIANTS: ReadonlyArray<ButtonVariant> = [
	'primary',
	'secondary',
	'ghost',
	'danger',
]
const BUTTON_SIZES: ReadonlyArray<ButtonSize> = ['xs', 'sm', 'md', 'lg']
const BADGE_TONES: ReadonlyArray<BadgeTone> = [
	'neutral',
	'accent',
	'warning',
	'danger',
]
const ACCENT_EDGE_SIDES = ['left', 'right', 'top', 'bottom'] as const
const ACCENT_EDGE_TONES = [
	'neutral',
	'muted',
	'accent',
	'warning',
	'danger',
] as const
const SAMPLE_ICONS: ReadonlyArray<IconName> = [
	'plus',
	'check',
	'copy',
	'menu',
	'search',
	'settings',
	'information',
	'warning-triangle',
]
const COMBOBOX_PEOPLE: ReadonlyArray<ComboboxOption> = [
	{ id: 'jane', label: 'Jane', keywords: ['jane@acme.example'] },
	{ id: 'sam', label: 'Sam', keywords: ['sam@acme.example'] },
	{ id: 'platform', label: 'Platform team' },
]

const GALLERY_TOC = [
	{ id: 'button', title: 'Button' },
	{ id: 'brand-icons', title: 'KodyMark & Icon' },
	{ id: 'layout', title: 'Stack, Inline, Section, Toolbar' },
	{ id: 'field', title: 'Field, Input, Textarea, Select' },
	{ id: 'input-group', title: 'InputGroup, InputAddon' },
	{ id: 'choice', title: 'Checkbox, Radio, Switch' },
	{ id: 'combobox', title: 'Combobox' },
	{ id: 'dialog', title: 'Dialog' },
	{ id: 'menu', title: 'Menu' },
	{ id: 'tooltip', title: 'Tooltip' },
	{ id: 'tabs', title: 'Tabs' },
	{ id: 'badge', title: 'Badge' },
	{ id: 'alert', title: 'Alert & LoadingIndicator' },
	{ id: 'accent-edge', title: 'Accent edge' },
	{ id: 'text-link', title: 'TextLink' },
	{
		id: 'code-markdown',
		title: 'CopyCodeBlock, CopyTextButton & MarkdownView',
	},
	{ id: 'table', title: 'Table' },
] as const

const SAMPLE_MARKDOWN = `## Safe AST Markdown

Supports **strong**, *emphasis*, \`inline code\`, and links like [Kody docs](/docs).

> [!NOTE]
> First-party alerts render cleanly with zero \`[innerHTML]\`.

\`\`\`ts
export function greet(name: string) {
  return \`Hello, \${name}!\`
}
\`\`\`
`

/**
 * Dev & Preview UI Gallery (`/dev/ui`).
 * Gated via `public/loadUiGallery` RPC (returns 404 in production for non-admins).
 * Renders every design-system component in all variants, sizes, and states inside
 * `[data-ui-gallery-section]` landmarks so `npm run ui:verify` can audit the system.
 */
@Component({
	selector: 'kody-ui-gallery-page',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCheckboxComponent,
		KodyComboboxComponent,
		KodyCopyCodeBlockComponent,
		KodyCopyTextButtonComponent,
		KodyDialogActionsComponent,
		KodyDialogComponent,
		KodyFieldComponent,
		KodyIconComponent,
		KodyInlineComponent,
		KodyInputAddonComponent,
		KodyInputDirective,
		KodyInputGroupComponent,
		KodyLoadingIndicatorComponent,
		KodyMarkdownViewComponent,
		KodyMarkComponent,
		KodyMenuCheckboxItemComponent,
		KodyMenuComponent,
		KodyMenuGroupComponent,
		KodyMenuItemComponent,
		KodyMenuLinkItemComponent,
		KodyMenuSeparatorComponent,
		KodyNotFoundPageComponent,
		KodyRadioComponent,
		KodyRouteErrorPageComponent,
		KodySectionComponent,
		KodySelectDirective,
		KodyStackComponent,
		KodySwitchComponent,
		KodyTabComponent,
		KodyTableComponent,
		KodyTabListComponent,
		KodyTabPanelComponent,
		KodyTabsComponent,
		KodyTextareaDirective,
		KodyTextLinkComponent,
		KodyToolbarComponent,
		KodyTooltipComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-gallery {
			display: grid;
			gap: var(--spacing-xl, 2rem);
			max-width: var(--layout-max-extended, 72rem);
			margin: 0 auto;
			padding: var(--spacing-xl, 2rem) var(--page-gutter, 1.5rem);
		}
		.kody-gallery-toc {
			display: flex;
			flex-wrap: wrap;
			gap: var(--spacing-md, 1rem);
			margin: 0;
			padding: 0;
			list-style: none;
		}
		.kody-gallery-section {
			display: grid;
			gap: var(--spacing-md, 1rem);
			padding: var(--spacing-lg, 1.5rem);
			border: 1px solid var(--color-border);
			border-radius: 1rem;
			background: var(--color-surface);
		}
		.kody-gallery-row {
			display: grid;
			grid-template-columns: minmax(7rem, max-content) 1fr;
			align-items: center;
			gap: var(--spacing-md, 1rem);
		}
		.kody-gallery-row-label {
			font-size: 0.85rem;
			font-family: var(--font-mono);
			color: var(--color-text-muted);
		}
		.kody-gallery-row-items {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--spacing-sm, 0.5rem);
		}
		.kody-gallery-field-grid {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-gallery-choice-label {
			display: inline-flex;
			align-items: center;
			gap: 0.5rem;
		}
		.kody-gallery-fieldset {
			display: flex;
			flex-wrap: wrap;
			gap: var(--spacing-md, 1rem);
			margin: 0;
			padding: 0;
			border: none;
		}
		@media (max-width: 640px) {
			.kody-gallery-row {
				grid-template-columns: 1fr;
			}
		}
	`,
	template: `
		@if (isNotFound()) {
			<kody-not-found-page />
		} @else if (galleryQuery.error(); as err) {
			<kody-route-error-page [error]="err" />
		} @else if (galleryQuery.data()) {
			<main
				id="main"
				tabindex="-1"
				class="kody-gallery"
				data-testid="ui-gallery-page"
			>
				<header style="display: grid; gap: 0.4rem;">
					<h1 style="margin: 0; font-family: var(--font-display);">
						UI gallery
					</h1>
					<p class="kody-description">
						Every shared component in every variant, size, and state. Dev and
						preview only. The color scheme follows your system setting;
						<code>npm run ui:verify</code> renders both.
					</p>
				</header>

				<nav aria-label="Components">
					<ul class="kody-gallery-toc">
						@for (item of toc; track item.id) {
							<li>
								<a [href]="'#' + item.id">{{ item.title }}</a>
							</li>
						}
					</ul>
				</nav>

				<!-- Button -->
				<section
					id="button"
					data-ui-gallery-section="button"
					aria-labelledby="button-title"
					class="kody-gallery-section"
				>
					<h2 id="button-title" style="margin: 0;">Button</h2>
					@for (variant of variants; track variant) {
						<div class="kody-gallery-row">
							<span class="kody-gallery-row-label">{{ variant }}</span>
							<div class="kody-gallery-row-items">
								@for (size of sizes; track size) {
									<kody-button type="button" [variant]="variant" [size]="size">
										{{ variant }} {{ size }}
									</kody-button>
								}
								<kody-button
									type="button"
									[variant]="variant"
									[disabled]="true"
								>
									Disabled
								</kody-button>
								<kody-button
									type="button"
									[variant]="variant"
									[iconOnly]="true"
									[ariaLabel]="'Add (' + variant + ')'"
								>
									<kody-icon name="plus" />
								</kody-button>
							</div>
						</div>
					}
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">link</span>
						<div class="kody-gallery-row-items">
							<kody-button href="/docs" variant="primary">
								Primary link
							</kody-button>
							<kody-button href="/docs" variant="secondary">
								Secondary link
							</kody-button>
						</div>
					</div>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">pending</span>
						<div class="kody-gallery-row-items">
							<kody-button
								type="button"
								[pending]="true"
								pendingLabel="Saving…"
							>
								Save
							</kody-button>
						</div>
					</div>
				</section>

				<!-- Brand & Icons -->
				<section
					id="brand-icons"
					data-ui-gallery-section="brand-icons"
					aria-labelledby="brand-icons-title"
					class="kody-gallery-section"
				>
					<h2 id="brand-icons-title" style="margin: 0;">KodyMark &amp; Icon</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">kody-mark</span>
						<div class="kody-gallery-row-items">
							<kody-mark [size]="28" variant="auto" />
							<kody-mark [size]="36" variant="solid" />
							<kody-mark [size]="36" variant="outlined" />
						</div>
					</div>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">kody-icon</span>
						<div class="kody-gallery-row-items">
							@for (icon of sampleIcons; track icon) {
								<span
									style="display: inline-flex; align-items: center; gap: 0.35rem; padding: 0.25rem 0.5rem; border: 1px solid var(--color-border-subtle); border-radius: 0.4rem;"
								>
									<kody-icon [name]="icon" size="18" />
									<code style="font-size: 0.78rem;">{{ icon }}</code>
								</span>
							}
						</div>
					</div>
				</section>

				<!-- Layout -->
				<section
					id="layout"
					data-ui-gallery-section="layout"
					aria-labelledby="layout-title"
					class="kody-gallery-section"
				>
					<h2 id="layout-title" style="margin: 0;">
						Stack, Inline, Section, Toolbar
					</h2>
					<kody-stack gap="lg">
						<div class="kody-gallery-row">
							<span class="kody-gallery-row-label">Stack</span>
							<kody-stack>
								<p style="margin: 0;">First sibling</p>
								<p style="margin: 0;">Second sibling</p>
							</kody-stack>
						</div>
						<div class="kody-gallery-row">
							<span class="kody-gallery-row-label">Inline</span>
							<kody-inline>
								<kody-button type="button">Save</kody-button>
								<kody-button type="button" variant="secondary">
									Cancel
								</kody-button>
							</kody-inline>
						</div>
						<kody-section
							title="Visitors"
							description="A titled block inside a panel."
						>
							<kody-button
								kodySectionActions
								type="button"
								size="sm"
								variant="secondary"
							>
								Export
							</kody-button>
							<kody-toolbar count="Showing 2 of 2 visitors">
								<kody-field kodyToolbarSearch label="Search visitors">
									<input
										kodyInput
										type="search"
										placeholder="Search usernames"
									/>
								</kody-field>
								<kody-button
									kodyToolbarControls
									type="button"
									ariaPressed="true"
								>
									Sort by credits
								</kody-button>
								<kody-button
									kodyToolbarControls
									type="button"
									variant="secondary"
									ariaPressed="false"
								>
									Sort by username
								</kody-button>
							</kody-toolbar>
						</kody-section>
					</kody-stack>
				</section>

				<!-- Field, Input, Textarea, Select -->
				<section
					id="field"
					data-ui-gallery-section="field"
					aria-labelledby="field-title"
					class="kody-gallery-section"
				>
					<h2 id="field-title" style="margin: 0;">
						Field, Input, Textarea, Select
					</h2>
					<div class="kody-gallery-field-grid">
						<kody-field label="Default">
							<input
								kodyInput
								name="gallery-default"
								placeholder="Placeholder"
							/>
						</kody-field>
						<kody-field
							label="With description"
							description="Help text, announced with the control."
						>
							<input kodyInput name="gallery-description" value="Some value" />
						</kody-field>
						<kody-field label="Invalid" error="Enter a valid email address.">
							<input
								kodyInput
								name="gallery-error"
								type="email"
								value="not an email"
							/>
						</kody-field>
						<kody-field label="Disabled">
							<input
								kodyInput
								name="gallery-disabled"
								value="Read only"
								disabled
							/>
						</kody-field>
						<kody-field label="Small">
							<input
								kodyInput
								size="sm"
								name="gallery-small"
								placeholder="size=sm"
							/>
						</kody-field>
						<kody-field label="Canvas background">
							<input
								kodyInput
								background="canvas"
								name="gallery-canvas"
								placeholder="background=canvas"
							/>
						</kody-field>
						<kody-field label="Textarea" description="Grows with rows.">
							<textarea kodyTextarea name="gallery-textarea" rows="3">
Multi-line text</textarea>
						</kody-field>
						<kody-field label="Select">
							<select kodySelect name="gallery-select">
								<option value="free">Free</option>
								<option value="team" selected>Team</option>
								<option value="enterprise">Enterprise</option>
							</select>
						</kody-field>
					</div>
				</section>

				<!-- InputGroup, InputAddon -->
				<section
					id="input-group"
					data-ui-gallery-section="input-group"
					aria-labelledby="input-group-title"
					class="kody-gallery-section"
				>
					<h2 id="input-group-title" style="margin: 0;">
						InputGroup, InputAddon
					</h2>
					<div class="kody-gallery-field-grid">
						<kody-field label="Handle">
							<kody-input-group>
								<kody-input-addon>kody.codes/&#64;</kody-input-addon>
								<input
									kodyInput
									name="gallery-group-default"
									value="acme-labs"
								/>
							</kody-input-group>
						</kody-field>
						<kody-field
							label="Handle with error"
							error="Use 3 to 32 characters."
						>
							<kody-input-group>
								<kody-input-addon>kody.codes/&#64;</kody-input-addon>
								<input kodyInput name="gallery-group-error" value="a" />
							</kody-input-group>
						</kody-field>
						<kody-field label="Small, canvas background">
							<kody-input-group size="sm" background="canvas">
								<kody-input-addon>&#64;jane/</kody-input-addon>
								<input
									kodyInput
									name="gallery-group-small"
									placeholder="my-project"
								/>
							</kody-input-group>
						</kody-field>
					</div>
				</section>

				<!-- Checkbox, Radio, Switch -->
				<section
					id="choice"
					data-ui-gallery-section="choice"
					aria-labelledby="choice-title"
					class="kody-gallery-section"
				>
					<h2 id="choice-title" style="margin: 0;">Checkbox, Radio, Switch</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">checkbox</span>
						<div class="kody-gallery-row-items">
							<label class="kody-gallery-choice-label">
								<kody-checkbox
									[checked]="selectAllState()"
									(checkedChange)="toggleAllChoices()"
								/>
								Select all
							</label>
							@for (checked of choiceItems(); track $index; let idx = $index) {
								<label class="kody-gallery-choice-label">
									<kody-checkbox
										[checked]="checked"
										(checkedChange)="setChoiceItem(idx, $event)"
									/>
									Item {{ idx + 1 }}
								</label>
							}
							<label class="kody-gallery-choice-label">
								<kody-checkbox [disabled]="true" />
								Disabled
							</label>
						</div>
					</div>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">radio</span>
						<fieldset class="kody-gallery-fieldset">
							<legend class="kody-visually-hidden">Plan</legend>
							<label class="kody-gallery-choice-label">
								<kody-radio
									name="gallery-plan"
									value="Free"
									[checked]="selectedPlan() === 'Free'"
									(checkedChange)="selectedPlan.set('Free')"
								/>
								Free
							</label>
							<label class="kody-gallery-choice-label">
								<kody-radio
									name="gallery-plan"
									value="Team"
									[checked]="selectedPlan() === 'Team'"
									(checkedChange)="selectedPlan.set('Team')"
								/>
								Team
							</label>
							<label class="kody-gallery-choice-label">
								<kody-radio
									name="gallery-plan"
									value="Enterprise"
									[disabled]="true"
								/>
								Enterprise
							</label>
						</fieldset>
					</div>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">switch</span>
						<div class="kody-gallery-row-items">
							<label class="kody-gallery-choice-label">
								<kody-switch
									[checked]="switchEnabled()"
									(checkedChange)="switchEnabled.set($event)"
								/>
								Email notifications
							</label>
							<kody-switch
								ariaLabel="Disabled off"
								[checked]="false"
								[disabled]="true"
							/>
							<kody-switch
								ariaLabel="Disabled on"
								[checked]="true"
								[disabled]="true"
							/>
							<kody-switch ariaLabel="Some on" checked="mixed" />
						</div>
					</div>
				</section>

				<!-- Combobox -->
				<section
					id="combobox"
					data-ui-gallery-section="combobox"
					aria-labelledby="combobox-title"
					class="kody-gallery-section"
				>
					<h2 id="combobox-title" style="margin: 0;">Combobox</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">searchable</span>
						<div style="min-width: 18rem;">
							<kody-combobox
								id="gallery-combobox"
								label="Add people"
								placeholder="Name, team, or email"
								[value]="comboboxValue()"
								[options]="comboboxOptions()"
								(valueChange)="comboboxValue.set($event)"
								(inputValueChange)="comboboxTyped.set($event)"
							/>
						</div>
					</div>
				</section>

				<!-- Dialog -->
				<section
					id="dialog"
					data-ui-gallery-section="dialog"
					aria-labelledby="dialog-title"
					class="kody-gallery-section"
				>
					<h2 id="dialog-title" style="margin: 0;">Dialog</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">open</span>
						<div class="kody-gallery-row-items">
							<kody-button
								type="button"
								variant="secondary"
								(clicked)="activeDialog.set('rename')"
							>
								Rename file
							</kody-button>
							<kody-button
								type="button"
								variant="secondary"
								(clicked)="activeDialog.set('quick')"
							>
								Quick look
							</kody-button>
							<kody-button
								type="button"
								variant="secondary"
								(clicked)="activeDialog.set('delete')"
							>
								Delete file
							</kody-button>
							<kody-button
								type="button"
								variant="secondary"
								(clicked)="activeDialog.set('side')"
							>
								Side panel
							</kody-button>
						</div>
					</div>

					<kody-dialog
						[open]="activeDialog() === 'rename'"
						title="Rename file"
						description="Names must be unique in this folder."
						(closed)="activeDialog.set(null)"
					>
						<kody-field label="Name">
							<input kodyInput name="gallery-dialog-name" value="notes.md" />
						</kody-field>
						<kody-dialog-actions>
							<kody-button
								type="button"
								variant="secondary"
								(clicked)="activeDialog.set(null)"
							>
								Cancel
							</kody-button>
							<kody-button
								type="button"
								variant="primary"
								(clicked)="activeDialog.set(null)"
							>
								Save
							</kody-button>
						</kody-dialog-actions>
					</kody-dialog>

					<kody-dialog
						[open]="activeDialog() === 'quick'"
						ariaLabel="Quick look"
						[dismissOnOutsideClick]="true"
						(closed)="activeDialog.set(null)"
					>
						<p style="margin: 0;">Click outside or press Escape to close.</p>
						<kody-dialog-actions>
							<kody-button
								type="button"
								variant="primary"
								(clicked)="activeDialog.set(null)"
							>
								Done
							</kody-button>
						</kody-dialog-actions>
					</kody-dialog>

					<kody-dialog
						[open]="activeDialog() === 'delete'"
						role="alertdialog"
						title="Delete notes.md?"
						description="This can't be undone."
						(closed)="activeDialog.set(null)"
					>
						<kody-dialog-actions>
							<kody-button
								type="button"
								variant="secondary"
								(clicked)="activeDialog.set(null)"
							>
								Cancel
							</kody-button>
							<kody-button
								type="button"
								variant="danger"
								(clicked)="activeDialog.set(null)"
							>
								Delete
							</kody-button>
						</kody-dialog-actions>
					</kody-dialog>

					<kody-dialog
						[open]="activeDialog() === 'side'"
						placement="side"
						size="md"
						title="Details"
						(closed)="activeDialog.set(null)"
					>
						<p style="margin: 0;">Slides in from the inline end.</p>
						<kody-dialog-actions>
							<kody-button
								type="button"
								variant="primary"
								(clicked)="activeDialog.set(null)"
							>
								Close
							</kody-button>
						</kody-dialog-actions>
					</kody-dialog>
				</section>

				<!-- Menu -->
				<section
					id="menu"
					data-ui-gallery-section="menu"
					aria-labelledby="menu-title"
					class="kody-gallery-section"
				>
					<h2 id="menu-title" style="margin: 0;">Menu</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">actions</span>
						<div class="kody-gallery-row-items">
							<kody-menu ariaLabel="File actions" triggerLabel="File actions">
								<kody-menu-group label="Edit">
									<kody-menu-item
										value="rename"
										(selected)="menuLast.set('Renamed.')"
									>
										Rename
									</kody-menu-item>
									<kody-menu-item
										value="duplicate"
										(selected)="menuLast.set('Duplicated.')"
									>
										Duplicate
									</kody-menu-item>
									<kody-menu-item value="move" [disabled]="true">
										Move (no other folders)
									</kody-menu-item>
								</kody-menu-group>
								<kody-menu-separator />
								<kody-menu-checkbox-item
									value="wrap"
									[checked]="menuWrap()"
									(checkedChange)="menuWrap.set($event)"
								>
									Wrap lines
								</kody-menu-checkbox-item>
								<kody-menu-link-item value="docs" href="/docs">
									Open docs
								</kody-menu-link-item>
								<kody-menu-separator />
								<kody-menu-item
									value="delete"
									tone="danger"
									(selected)="menuLast.set('Deleted.')"
								>
									Delete
								</kody-menu-item>
							</kody-menu>
							<span role="status" class="kody-description">{{
								menuLast()
							}}</span>
						</div>
					</div>
				</section>

				<!-- Tooltip -->
				<section
					id="tooltip"
					data-ui-gallery-section="tooltip"
					aria-labelledby="tooltip-title"
					class="kody-gallery-section"
				>
					<h2 id="tooltip-title" style="margin: 0;">Tooltip</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">hover or focus</span>
						<div class="kody-gallery-row-items">
							<kody-button
								type="button"
								variant="secondary"
								ariaDescribedBy="gallery-tooltip-top"
							>
								Above
								<kody-tooltip id="gallery-tooltip-top">
									Shows on hover and focus.
								</kody-tooltip>
							</kody-button>
							<kody-button
								type="button"
								variant="ghost"
								[iconOnly]="true"
								ariaLabel="Help"
								ariaDescribedBy="gallery-tooltip-bottom"
							>
								<kody-icon name="information" />
								<kody-tooltip
									id="gallery-tooltip-bottom"
									side="bottom"
									align="start"
								>
									Escape hides it until focus leaves.
								</kody-tooltip>
							</kody-button>
						</div>
					</div>
				</section>

				<!-- Tabs -->
				<section
					id="tabs"
					data-ui-gallery-section="tabs"
					aria-labelledby="tabs-title"
					class="kody-gallery-section"
				>
					<h2 id="tabs-title" style="margin: 0;">Tabs</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">segmented</span>
						<kody-tabs defaultActiveTab="html">
							<kody-tab-list ariaLabel="Email body">
								<kody-tab name="html">HTML</kody-tab>
								<kody-tab name="text">Text</kody-tab>
								<kody-tab name="source" [disabled]="true">Source</kody-tab>
							</kody-tab-list>
							<kody-tab-panel name="html">Rendered HTML body.</kody-tab-panel>
							<kody-tab-panel name="text">Plain text body.</kody-tab-panel>
							<kody-tab-panel name="source">Raw source.</kody-tab-panel>
						</kody-tabs>
					</div>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">underline</span>
						<kody-tabs variant="underline" defaultActiveTab="sharing">
							<kody-tab-list ariaLabel="File settings">
								<kody-tab name="sharing">Sharing</kody-tab>
								<kody-tab name="details">Details</kody-tab>
							</kody-tab-list>
							<kody-tab-panel name="sharing">
								People and teams with access.
							</kody-tab-panel>
							<kody-tab-panel name="details">
								Type, modified date, and location.
							</kody-tab-panel>
						</kody-tabs>
					</div>
				</section>

				<!-- Badge -->
				<section
					id="badge"
					data-ui-gallery-section="badge"
					aria-labelledby="badge-title"
					class="kody-gallery-section"
				>
					<h2 id="badge-title" style="margin: 0;">Badge</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">tones</span>
						<div class="kody-gallery-row-items">
							@for (tone of badgeTones; track tone) {
								<kody-badge [tone]="tone">{{ tone }}</kody-badge>
							}
						</div>
					</div>
				</section>

				<!-- Alert & LoadingIndicator -->
				<section
					id="alert"
					data-ui-gallery-section="alert"
					aria-labelledby="alert-title"
					class="kody-gallery-section"
				>
					<h2 id="alert-title" style="margin: 0;">
						Alert &amp; LoadingIndicator
					</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">info</span>
						<kody-alert tone="info">
							Check your email for a sign-in link.
						</kody-alert>
					</div>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">error</span>
						<kody-alert tone="error">
							That code expired. Request a new one.
						</kody-alert>
					</div>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">loading</span>
						<kody-loading-indicator
							label="Loading workspace…"
							[inline]="true"
						/>
					</div>
				</section>

				<!-- Accent Edge -->
				<section
					id="accent-edge"
					data-ui-gallery-section="accent-edge"
					aria-labelledby="accent-edge-title"
					class="kody-gallery-section"
				>
					<h2 id="accent-edge-title" style="margin: 0;">Accent edge</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">sides</span>
						<div class="kody-gallery-row-items">
							@for (side of accentSides; track side) {
								<div
									[class]="
										'kody-inset-card kody-accent-edge kody-accent-edge--accent kody-accent-edge--' +
										side
									"
								>
									{{ side }}
								</div>
							}
						</div>
					</div>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">tones</span>
						<div class="kody-gallery-row-items">
							@for (tone of accentTones; track tone) {
								<div
									[class]="
										'kody-card kody-accent-edge kody-accent-edge--lg kody-accent-edge--left kody-accent-edge--' +
										tone
									"
								>
									{{ tone }}
								</div>
							}
						</div>
					</div>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">callout</span>
						<div class="kody-accent-callout">
							Kody saves every change below at once.
						</div>
					</div>
				</section>

				<!-- TextLink -->
				<section
					id="text-link"
					data-ui-gallery-section="text-link"
					aria-labelledby="text-link-title"
					class="kody-gallery-section"
				>
					<h2 id="text-link-title" style="margin: 0;">TextLink</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">tones</span>
						<div class="kody-gallery-row-items">
							<kody-text-link href="/docs">Read the docs</kody-text-link>
							<kody-text-link tone="muted" href="/privacy">
								Privacy
							</kody-text-link>
							<p style="margin: 0;">
								Read the
								<kody-text-link tone="prose" href="/terms"
									>terms</kody-text-link
								>
								first.
							</p>
						</div>
					</div>
				</section>

				<!-- CopyCodeBlock, CopyTextButton & MarkdownView -->
				<section
					id="code-markdown"
					data-ui-gallery-section="code-markdown"
					aria-labelledby="code-markdown-title"
					class="kody-gallery-section"
				>
					<h2 id="code-markdown-title" style="margin: 0;">
						CopyCodeBlock, CopyTextButton &amp; MarkdownView
					</h2>
					<div class="kody-gallery-row">
						<span class="kody-gallery-row-label">copy button</span>
						<div class="kody-gallery-row-items">
							<kody-copy-text-button
								value="npx @kodycodes/cli login"
								idleLabel="Copy CLI command"
								copiedLabel="Copied!"
							/>
						</div>
					</div>
					<kody-copy-code-block
						code="npx @kodycodes/cli execute --local"
						lang="bash"
					/>
					<kody-markdown-view
						[markdown]="sampleMarkdown"
						linkPolicy="first-party"
						[copyCodeBlocks]="true"
						[headingIds]="true"
					/>
				</section>

				<!-- Table -->
				<section
					id="table"
					data-ui-gallery-section="table"
					aria-labelledby="table-title"
					class="kody-gallery-section"
				>
					<h2 id="table-title" style="margin: 0;">Table</h2>
					<kody-table>
						<caption>
							DNS records
						</caption>
						<thead>
							<tr>
								<th scope="col">Type</th>
								<th scope="col">Name</th>
								<th scope="col">Status</th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<td>CNAME</td>
								<td>docs</td>
								<td><kody-badge tone="accent">Active</kody-badge></td>
							</tr>
							<tr>
								<td>TXT</td>
								<td>_kody-verify</td>
								<td><kody-badge tone="warning">Pending</kody-badge></td>
							</tr>
						</tbody>
					</kody-table>
				</section>
			</main>
		} @else {
			<div style="padding: 4rem 1.5rem; max-width: 72rem; margin: 0 auto;">
				<kody-loading-indicator label="Loading UI gallery…" />
			</div>
		}
	`,
})
export class UiGalleryPageComponent {
	private readonly queries = injectPublicQueries()

	protected readonly galleryQuery = injectPageQuery(() =>
		this.queries.loadUiGallery(safeActorKey(), undefined),
	)

	protected readonly isNotFound = computed(() =>
		isRouteNotFoundError(this.galleryQuery.error()),
	)

	protected readonly toc = GALLERY_TOC
	protected readonly variants = BUTTON_VARIANTS
	protected readonly sizes = BUTTON_SIZES
	protected readonly badgeTones = BADGE_TONES
	protected readonly accentSides = ACCENT_EDGE_SIDES
	protected readonly accentTones = ACCENT_EDGE_TONES
	protected readonly sampleIcons = SAMPLE_ICONS
	protected readonly sampleMarkdown = SAMPLE_MARKDOWN

	protected readonly choiceItems = signal<ReadonlyArray<boolean>>([true, false])
	protected readonly selectAllState = computed<TriStateChecked>(() => {
		const items = this.choiceItems()
		if (items.every(Boolean)) return true
		if (items.some(Boolean)) return 'mixed'
		return false
	})
	protected readonly selectedPlan = signal<'Free' | 'Team'>('Team')
	protected readonly switchEnabled = signal(true)
	protected readonly comboboxValue = signal('')
	protected readonly comboboxTyped = signal('')
	protected readonly comboboxOptions = computed<ReadonlyArray<ComboboxOption>>(
		() => {
			const typed = this.comboboxTyped().trim()
			return typed.includes('@')
				? [
						...COMBOBOX_PEOPLE,
						{ id: `invite:${typed}`, label: `Invite ${typed}` },
					]
				: COMBOBOX_PEOPLE
		},
	)
	protected readonly activeDialog = signal<
		'rename' | 'quick' | 'delete' | 'side' | null
	>(null)
	protected readonly menuWrap = signal(true)
	protected readonly menuLast = signal('Nothing chosen yet.')

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() =>
				this.galleryQuery.data()
					? { title: 'UI gallery', robots: 'noindex, nofollow' }
					: undefined,
			),
			errorSignal: this.galleryQuery.error,
			robots: 'noindex, nofollow',
		})
	}

	protected toggleAllChoices(): void {
		const next = this.selectAllState() !== true
		this.choiceItems.update((items) => items.map(() => next))
	}

	protected setChoiceItem(index: number, checked: boolean): void {
		this.choiceItems.update((items) =>
			items.map((value, i) => (i === index ? checked : value)),
		)
	}
}
