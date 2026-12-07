// Brand, Icons & Assets
export { publicAsset } from './public-assets.ts'
export {
	KodyMarkComponent,
	type KodyMarkVariant,
} from './kody-mark.component.ts'
export { KodyIconComponent, type IconName } from './icon.component.ts'
export { iconGlyphShapes, type IconSvgShape } from './icon-glyphs.ts'

// Links & Buttons
export {
	KodySiteLinkComponent,
	isServerOnlyHref,
	type ParsedInternalHref,
} from './site-link.component.ts'
export {
	KodyTextLinkComponent,
	type TextLinkTone,
} from './text-link.component.ts'
export {
	KodyButtonComponent,
	type ButtonSize,
	type ButtonVariant,
} from './button.component.ts'

// Layout
export {
	KodyInlineComponent,
	KodySectionComponent,
	KodyStackComponent,
	KodyToolbarComponent,
	type LayoutAlign,
	type LayoutJustify,
	type SpaceToken,
} from './layout.component.ts'

// Form Controls
export {
	KODY_FIELD_CONTEXT,
	KodyFieldComponent,
	injectFieldControl,
	type FieldControlContext,
} from './field.component.ts'
export {
	KODY_INPUT_GROUP_CONTEXT,
	KodyInputAddonComponent,
	KodyInputComponent,
	KodyInputDirective,
	KodyInputGroupComponent,
	KodySelectComponent,
	KodySelectDirective,
	KodyTextareaComponent,
	KodyTextareaDirective,
	type ControlBackground,
	type ControlSize,
	type InputGroupContext,
	type TextInputType,
} from './input.component.ts'
export {
	KodyCheckboxComponent,
	KodyRadioComponent,
	KodySwitchComponent,
	type TriStateChecked,
} from './choice-controls.component.ts'

// Overlays & Interactive Widgets
export {
	KodyDialogActionsComponent,
	KodyDialogComponent,
	type DialogPlacement,
	type DialogRole,
	type DialogSize,
} from './dialog.component.ts'
export {
	KodyMenuCheckboxItemComponent,
	KodyMenuComponent,
	KodyMenuGroupComponent,
	KodyMenuItemComponent,
	KodyMenuLinkItemComponent,
	KodyMenuSeparatorComponent,
	type MenuAlign,
	type MenuItemTone,
	type MenuSide,
} from './menu.component.ts'
export {
	KodyComboboxComponent,
	matchesComboboxOption,
	type ComboboxOption,
} from './combobox.component.ts'
export {
	KodyTooltipComponent,
	type TooltipAlign,
	type TooltipSide,
} from './tooltip.component.ts'
export {
	KODY_TABS_CONTEXT,
	KodyTabComponent,
	KodyTabListComponent,
	KodyTabPanelComponent,
	KodyTabsComponent,
	type TabsContext,
	type TabsSize,
	type TabsVariant,
} from './tabs.component.ts'

// Feedback & Code
export { KodyAlertComponent, type AlertTone } from './alert.component.ts'
export { KodyBadgeComponent, type BadgeTone } from './badge.component.ts'
export { KodyToasterComponent } from './toaster.component.ts'
export { KodyLoadingIndicatorComponent } from './loading-indicator.component.ts'
export { KodySyntaxHighlightComponent } from './syntax-highlight.component.ts'
export {
	KodyCopyCodeBlockComponent,
	type CopyFeedbackStatus,
} from './copy-code-block.component.ts'
export {
	KodyCopyTextButtonComponent,
	ONBOARDING_COPIED_CONNECT_ACTION_EVENT,
	type CopyTextButtonTooltip,
	type CopyTextButtonVariant,
} from './copy-text-button.component.ts'

// Safe Markdown
export {
	KodyMarkdownNodesComponent,
	KodyMarkdownViewComponent,
	buildSafeMarkdownTree,
	hasUserScopePath,
	type RenderMarkdownOptions,
	type SafeMarkdownListItem,
	type SafeMarkdownRenderNode,
	type SafeMarkdownTableCell,
} from './markdown-view.component.ts'

// Data Display
export { KodyTableComponent, KodyTableDirective } from './table.component.ts'
export {
	KodyRecordTableComponent,
	type RecordTableCellTemplateContext,
	type RecordTableColumn,
	type RecordTableCreateRow,
	type RecordTableRecordTemplateContext,
	type RecordTableRow,
} from './record-table.component.ts'
export {
	KodyVirtualCollectionComponent,
	type VirtualCollectionItemContext,
} from './virtual-collection.component.ts'
export { KodyChartWrapperComponent } from './chart-wrapper.component.ts'

// Shell, Progressive Sections & Error Pages
export { KodyErrorAgentPromptButtonComponent } from './error-agent-prompt-button.component.ts'
export { KodyNotFoundPageComponent } from './not-found-page.component.ts'
export { KodyInternalErrorPageComponent } from './internal-error-page.component.ts'
export { KodyRouteErrorPageComponent } from './route-error-page.component.ts'
export {
	KodyPageSectionComponent,
	type PageSectionContentContext,
} from './page-section.component.ts'
export {
	KodySiteHeaderComponent,
	type SiteHeaderOrganization,
} from './site-header.component.ts'
export { KodySiteFooterComponent } from './site-footer.component.ts'
export {
	KodyWorkspaceShellComponent,
	type WorkspaceNavItem,
	type WorkspaceRailMode,
} from './workspace-shell.component.ts'

// Desktop Execution
export type {
	DesktopAppsBridge,
	DesktopArchitectureState,
	DesktopExecutionBridge,
	DesktopExecutionState,
	DesktopMachineMenuCommand,
	DesktopNavigationState,
	DesktopShell,
} from './desktop-shell.ts'
export {
	DESKTOP_EXECUTION_API,
	DESKTOP_MACHINE_CONTEXT,
	KodyDesktopExecutionProviderComponent,
	KodyDesktopSetupStageListComponent,
	injectDesktopExecutionApi,
	injectDesktopMachine,
	oneRunnerCopy,
	type DesktopExecutionApi,
	type DesktopExecutionDaemonResult,
	type DesktopMachineContextValue,
} from './desktop-execution.component.ts'
export { KodyDesktopMachinePanelComponent } from './desktop-machine-panel.component.ts'
