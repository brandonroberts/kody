import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	signal,
} from '@angular/core'
import { toSignal } from '@angular/core/rxjs-interop'
import { ActivatedRoute } from '@angular/router'
import {
	KodyAlertComponent,
	KodyButtonComponent,
	KodyFieldComponent,
	KodyInputDirective,
	KodyTextLinkComponent,
} from '#angular/components/index.ts'
import { injectPageQuery } from '#angular/core/index.ts'
import {
	renderTurnstileWidgets,
	turnstileWidgetClassName,
} from '#client/public-form-protection.ts'
import { honeypotFieldName } from '#universal/public-form-protection.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

function newsletterErrorMessage(error: string | null): string | null {
	switch (error) {
		case 'invalid_email':
			return 'That email address does not look right. Check it and try again.'
		case 'rate_limited':
			return 'Too many sign-ups from here. Wait a few minutes and try again.'
		case 'unavailable':
			return 'Sign-up is not available right now. Please try again later.'
		case 'verification_failed':
			return 'We could not confirm you are human. Complete the check and try again.'
		case 'invalid_link':
			return 'That confirmation link has expired or was already used. Enter your email to get a new one.'
		default:
			return error
	}
}

/** Public Newsletter sign-up & confirmation page (`/newsletter`, `/newsletter/confirm`). */
@Component({
	selector: 'kody-newsletter-page',
	imports: [
		KodyAlertComponent,
		KodyButtonComponent,
		KodyFieldComponent,
		KodyInputDirective,
		KodyTextLinkComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-newsletter-page {
			max-width: 42rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
			display: grid;
			gap: var(--spacing-xl, 2rem);
		}
		.kody-newsletter-eyebrow {
			font-size: 0.8rem;
			font-weight: 700;
			letter-spacing: 0.08em;
			text-transform: uppercase;
			color: var(--color-primary-text);
		}
		.kody-newsletter-page h1 {
			margin: 0.25rem 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
		.kody-honeypot {
			position: absolute;
			left: -9999px;
			width: 1px;
			height: 1px;
			overflow: hidden;
		}
	`,
	template: `
		<section class="kody-newsletter-page" data-testid="newsletter-page">
			<header>
				<span class="kody-newsletter-eyebrow">Newsletter</span>
				<h1>What&apos;s New in Kody</h1>
				<p class="kody-description" style="font-size: 1.05rem;">
					One short email every other week about what shipped in Kody: new
					capabilities, packages worth trying, and what is coming next. No
					account needed, and you can unsubscribe from any email.
				</p>
			</header>

			@if (isConfirmRoute() && token()) {
				<form method="post" action="/newsletter/confirm" class="kody-card">
					<h2 class="kody-card-title">Confirm your subscription</h2>
					<p class="kody-description">
						Click below to finish subscribing to What&apos;s New in Kody.
					</p>
					<input type="hidden" name="token" [value]="token()" />
					<div>
						<kody-button type="submit" variant="primary" size="lg">
							Confirm subscription
						</kody-button>
					</div>
				</form>
			} @else if (status() === 'confirmed') {
				<kody-alert tone="info">
					<strong>You are subscribed.</strong> Thanks for confirming.
					What&apos;s New in Kody will show up in your inbox every other week.
				</kody-alert>
			} @else if (status() === 'sent') {
				<kody-alert tone="info">
					<strong>Check your inbox.</strong> If that address can get the
					newsletter, a confirmation link is on its way. The link works for 7
					days.
				</kody-alert>
			} @else {
				<form
					method="post"
					action="/newsletter"
					class="kody-card"
					(submit)="submitting.set(true)"
				>
					@if (errorMessage(); as errText) {
						<kody-alert tone="error">{{ errText }}</kody-alert>
					}
					<kody-field label="Email address">
						<input
							kodyInput
							name="email"
							type="email"
							autocomplete="email"
							required
							placeholder="you@example.com"
						/>
					</kody-field>
					<div class="kody-honeypot" aria-hidden="true">
						<label>
							Leave this field empty
							<input
								type="text"
								[name]="honeypotName"
								tabindex="-1"
								autocomplete="off"
							/>
						</label>
					</div>
					@if (turnstileSiteKey(); as siteKey) {
						<div [class]="turnstileClass" [attr.data-sitekey]="siteKey"></div>
					}
					<div>
						<kody-button
							type="submit"
							variant="primary"
							size="lg"
							[pending]="submitting()"
							pendingLabel="Subscribing…"
						>
							Subscribe
						</kody-button>
					</div>
				</form>
			}

			<p class="kody-description">
				Want to read past dispatches right now? Browse the
				<kody-text-link href="/blog">Kody Blog</kody-text-link>.
			</p>
		</section>
	`,
})
export class NewsletterPageComponent {
	private readonly route = inject(ActivatedRoute)
	private readonly queries = injectPublicQueries()

	private readonly queryParamMap = toSignal(this.route.queryParamMap, {
		initialValue: this.route.snapshot.queryParamMap,
	})

	protected readonly isConfirmRoute = computed(
		() => this.route.snapshot.data['confirm'] === true,
	)
	protected readonly status = computed(
		() => this.queryParamMap().get('status') ?? null,
	)
	protected readonly errorCode = computed(
		() => this.queryParamMap().get('error') ?? null,
	)
	protected readonly token = computed(
		() => this.queryParamMap().get('token') ?? null,
	)

	protected readonly newsletterQuery = injectPageQuery(() =>
		this.queries.loadNewsletterPage(safeActorKey(), {
			status: this.status(),
			error: this.errorCode(),
			token: this.token(),
		}),
	)

	protected readonly turnstileSiteKey = computed(
		() => this.newsletterQuery.data()?.turnstileSiteKey ?? null,
	)
	protected readonly errorMessage = computed(() =>
		newsletterErrorMessage(
			this.newsletterQuery.data()?.error ?? this.errorCode(),
		),
	)

	protected readonly submitting = signal(false)
	protected readonly honeypotName = honeypotFieldName
	protected readonly turnstileClass = turnstileWidgetClassName

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.newsletterQuery.data()?.head),
			errorSignal: this.newsletterQuery.error,
			fallbackKey: this.isConfirmRoute() ? 'newsletterConfirm' : 'newsletter',
			fallbackPathname: () =>
				this.isConfirmRoute() ? '/newsletter/confirm' : '/newsletter',
		})

		afterNextRender(() => {
			const siteKey = this.turnstileSiteKey()
			if (siteKey) {
				void renderTurnstileWidgets(siteKey)
			}
		})
	}
}
