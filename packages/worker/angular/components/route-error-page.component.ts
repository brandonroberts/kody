import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	input,
} from '@angular/core'
import { ActivatedRoute, Router } from '@angular/router'
import {
	isRouteNotFoundError,
	KODY_RESPONSE_STATE,
} from '#angular/core/index.ts'
import { buildPermissionDeniedErrorAgentPrompt } from '#universal/error-agent-prompt-presets.ts'
import { orgGrantsPath, orgMembersPath } from '#universal/org-pages.ts'
import {
	isPermissionDeniedError,
	readDeniedPermission,
} from '#universal/permission-denied.ts'
import { routes } from '#universal/routes.ts'
import { KodyButtonComponent } from './button.component.ts'
import { KodyErrorAgentPromptButtonComponent } from './error-agent-prompt-button.component.ts'
import { KodyInternalErrorPageComponent } from './internal-error-page.component.ts'
import { KodyNotFoundPageComponent } from './not-found-page.component.ts'

/**
 * Route error boundary view: `RouteNotFoundError` renders a 404 page; expected
 * `PermissionDeniedError`s render a 403 explainer with org Grants/Members
 * links; unexpected failures render `KodyInternalErrorPageComponent`.
 */
@Component({
	selector: 'kody-route-error-page',
	imports: [
		KodyButtonComponent,
		KodyErrorAgentPromptButtonComponent,
		KodyInternalErrorPageComponent,
		KodyNotFoundPageComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (isNotFound()) {
			<kody-not-found-page />
		} @else if (deniedInfo(); as denied) {
			<section
				data-testid="permission-denied-page"
				class="kody-illustrated-error-page"
			>
				<h1 class="kody-illustrated-error-heading">
					You do not have access to this page
				</h1>
				<p class="kody-illustrated-error-copy">{{ denied.message }}</p>
				<p class="kody-illustrated-error-copy">
					@if (!denied.orgSlug) {
						Ask an owner for access, then try again.
					} @else if (denied.permission) {
						An org Owner can grant <code>{{ denied.permission }}</code> org-wide
						on the Grants page.
					} @else {
						Access comes from your role in this org. Ask an org Owner to change
						it.
					}
				</p>
				<nav
					aria-label="What to try next"
					class="kody-illustrated-error-actions"
				>
					@if (denied.orgSlug; as slug) {
						@if (denied.permission) {
							<kody-button [href]="grantsHref(slug)" variant="primary">
								Open Grants
							</kody-button>
						} @else {
							<kody-button [href]="membersHref(slug)" variant="primary">
								See members
							</kody-button>
						}
					}
					<kody-button [href]="homeHref" variant="secondary">
						Go home
					</kody-button>
				</nav>
				<kody-error-agent-prompt-button [prompt]="denied.prompt" />
			</section>
		} @else {
			<kody-internal-error-page [pathname]="resolvedPath()" />
		}
	`,
})
export class KodyRouteErrorPageComponent {
	private readonly router = inject(Router, { optional: true })
	private readonly route = inject(ActivatedRoute, { optional: true })
	private readonly responseState = inject(KODY_RESPONSE_STATE, {
		optional: true,
	})

	readonly error = input.required<unknown>()
	readonly orgSlug = input<string | null | undefined>(undefined)
	readonly pathname = input<string | undefined>(undefined)

	protected readonly homeHref = routes.home.href()

	protected readonly isNotFound = computed(() =>
		isRouteNotFoundError(this.error()),
	)

	protected readonly resolvedPath = computed(() => {
		const explicit = this.pathname()
		if (explicit !== undefined) return explicit
		const url = this.router?.url
		if (!url) return '/'
		try {
			return new URL(url, 'https://kody.local').pathname
		} catch {
			return '/'
		}
	})

	private readonly resolvedOrgSlug = computed(() => {
		const explicit = this.orgSlug()
		if (explicit !== undefined) return explicit
		const param = this.route?.snapshot.paramMap.get('orgSlug')
		return param ?? null
	})

	protected readonly deniedInfo = computed(() => {
		const err = this.error()
		if (!isPermissionDeniedError(err)) return null
		const permission = readDeniedPermission(err)
		const slug = this.resolvedOrgSlug()
		const path = this.resolvedPath()
		return {
			message: err.message,
			permission,
			orgSlug: slug,
			prompt: buildPermissionDeniedErrorAgentPrompt({
				path,
				message: err.message,
				permission,
				orgSlug: slug,
			}),
		}
	})

	constructor() {
		effect(() => {
			if (!this.responseState) return
			const err = this.error()
			if (!err) return
			if (isRouteNotFoundError(err)) {
				if (this.responseState.status === 200) {
					this.responseState.status = 404
				}
				return
			}
			if (isPermissionDeniedError(err)) {
				this.responseState.status = 403
			}
			if (!this.responseState.errors.includes(err)) {
				this.responseState.errors.push(err)
			}
		})
	}

	protected grantsHref(slug: string): string {
		return orgGrantsPath(slug)
	}

	protected membersHref(slug: string): string {
		return orgMembersPath(slug)
	}
}
