import { NgTemplateOutlet } from '@angular/common'
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	output,
} from '@angular/core'
import { Router, RouterLink } from '@angular/router'

/**
 * Prefixes and extensions that are always served directly as HTTP documents
 * (protocol handshakes, raw downloads, RSS/XML, markdown, OG images, OAuth,
 * webhooks, asset streams) and must use full browser document navigation.
 */
const SERVER_ONLY_PREFIXES = [
	'/oauth/',
	'/auth/',
	'/health',
	'/session',
	'/desktop/session',
	'/sentry-tunnel',
	'/og/',
	'/youtube-thumb/',
	'/webhooks/',
	'/unsubscribe/',
	'/file-assets/',
	'/shared-file-assets/',
	'/file-session/',
	'/office-preview/',
	'/html-preview/',
	'/integrations/logos/',
	'/integrations/provider-marks/',
	'/orgs/',
	'/profiles/',
	'/account/export.json',
	'/account/memories-export.json',
	'/account/packages.json',
	'/account/mcp-servers/logos/',
	'/account/mcp-servers/oauth/',
	'/account/repos/',
	'/.well-known/',
] as const

const SERVER_ONLY_EXTENSIONS =
	/\.(?:md|txt|xml|json|png|jpg|jpeg|webp|svg|ico|pdf|zip|woff2)$/i

export function isServerOnlyHref(href: string): boolean {
	if (!href.startsWith('/') || href.startsWith('//')) return true
	let url: URL
	try {
		url = new URL(href, 'https://kody.local')
	} catch {
		return true
	}
	const pathname = url.pathname
	if (SERVER_ONLY_EXTENSIONS.test(pathname)) return true
	for (const prefix of SERVER_ONLY_PREFIXES) {
		if (pathname === prefix || pathname.startsWith(prefix)) return true
	}
	if (
		/^\/(?:community\/[^/]+|@[^/]+\/[^/]+)\/(?:raw|assets|icon)(?:\/|$)/.test(
			pathname,
		)
	) {
		return true
	}
	if (/^\/@[^/]+\/webhooks(?:\/|$)/.test(pathname)) return true
	return false
}

export type ParsedInternalHref = {
	pathname: string
	queryParams: Record<string, string>
	fragment: string | undefined
}

function parseInternalHref(href: string): ParsedInternalHref | null {
	try {
		const url = new URL(href, 'https://kody.local')
		const queryParams: Record<string, string> = {}
		url.searchParams.forEach((value, key) => {
			queryParams[key] = value
		})
		return {
			pathname: url.pathname,
			queryParams,
			fragment: url.hash ? url.hash.slice(1) : undefined,
		}
	} catch {
		return null
	}
}

/**
 * Shared link primitive. Uses Angular `RouterLink` for SPA routes and falls
 * back to a hard `<a [href]>` document reload for external URLs, protocol
 * handshakes, downloads, server-only HTTP routes, or `reloadDocument`.
 */
@Component({
	selector: 'kody-site-link',
	imports: [NgTemplateOutlet, RouterLink],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		:host {
			display: contents;
		}
	`,
	template: `
		<ng-template #projectedContent><ng-content /></ng-template>
		@if (useDocumentReload()) {
			<a
				[href]="href()"
				[class]="linkClass()"
				[attr.target]="target() ?? null"
				[attr.rel]="rel() ?? null"
				[attr.download]="downloadAttr()"
				[attr.aria-label]="ariaLabel() ?? null"
				[attr.aria-current]="ariaCurrent() ?? null"
				[attr.aria-describedby]="ariaDescribedBy() ?? null"
				[attr.aria-expanded]="ariaExpanded() ?? null"
				[attr.aria-controls]="ariaControls() ?? null"
				[attr.title]="title() ?? null"
				[attr.tabindex]="tabIndex() ?? null"
				[attr.data-button]="dataButton() ? '' : null"
				[attr.data-browser-item]="dataBrowserItem() ?? null"
				(click)="clicked.emit($event)"
				(focus)="focused.emit($event)"
			>
				<ng-container [ngTemplateOutlet]="projectedContent" />
			</a>
		} @else {
			<a
				[routerLink]="parsed()?.pathname"
				[queryParams]="parsed()?.queryParams"
				[fragment]="parsed()?.fragment"
				[class]="linkClass()"
				[attr.target]="target() ?? null"
				[attr.rel]="rel() ?? null"
				[attr.aria-label]="ariaLabel() ?? null"
				[attr.aria-current]="effectiveAriaCurrent()"
				[attr.aria-describedby]="ariaDescribedBy() ?? null"
				[attr.aria-expanded]="ariaExpanded() ?? null"
				[attr.aria-controls]="ariaControls() ?? null"
				[attr.title]="title() ?? null"
				[attr.tabindex]="tabIndex() ?? null"
				[attr.data-button]="dataButton() ? '' : null"
				[attr.data-browser-item]="dataBrowserItem() ?? null"
				(click)="clicked.emit($event)"
				(focus)="focused.emit($event)"
			>
				<ng-container [ngTemplateOutlet]="projectedContent" />
			</a>
		}
	`,
})
export class KodySiteLinkComponent {
	private readonly router = inject(Router, { optional: true })

	readonly href = input.required<string>()
	readonly reloadDocument = input<boolean>(false)
	readonly download = input<string | boolean | undefined>(undefined)
	readonly target = input<string | undefined>(undefined)
	readonly rel = input<string | undefined>(undefined)
	readonly linkClass = input<string>('')
	readonly ariaLabel = input<string | undefined>(undefined)
	readonly ariaCurrent = input<string | undefined>(undefined)
	readonly ariaDescribedBy = input<string | undefined>(undefined)
	readonly ariaExpanded = input<string | undefined>(undefined)
	readonly ariaControls = input<string | undefined>(undefined)
	readonly title = input<string | undefined>(undefined)
	readonly tabIndex = input<number | undefined>(undefined)
	readonly dataButton = input<boolean>(false)
	readonly dataBrowserItem = input<string | undefined>(undefined)

	readonly clicked = output<MouseEvent>()
	readonly focused = output<FocusEvent>()

	protected readonly downloadAttr = computed(() => {
		const d = this.download()
		if (d === undefined || d === false) return null
		return d === true ? '' : d
	})

	protected readonly useDocumentReload = computed(() => {
		if (!this.router) return true
		if (this.reloadDocument()) return true
		const d = this.download()
		if (d !== undefined && d !== false) return true
		const t = this.target()
		if (t && t !== '_self') return true
		return isServerOnlyHref(this.href())
	})

	protected readonly parsed = computed(() => {
		if (this.useDocumentReload()) return null
		return parseInternalHref(this.href())
	})

	protected readonly effectiveAriaCurrent = computed(() => {
		const explicit = this.ariaCurrent()
		if (explicit !== undefined) return explicit
		const parsed = this.parsed()
		if (!this.router || !parsed) return null
		const currentPath = parseInternalHref(this.router.url)?.pathname ?? ''
		return currentPath === parsed.pathname ? 'page' : null
	})
}
