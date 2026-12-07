import { ChangeDetectionStrategy, Component } from '@angular/core'
import {
	KodyButtonComponent,
	KodyMarkComponent,
	publicAsset,
} from '#angular/components/index.ts'
import { applyStaticPublicHead } from './public-rpc.ts'

const BRAND_GROUPS = [
	{
		id: 'logo',
		title: 'Logo',
		note: 'The mark with the “Kody” wordmark. PNGs are 2048px wide and transparent.',
		previews: [
			{
				tone: 'light',
				caption: 'Light',
				preview: '/images/brand/kody-logo-outlined.svg',
				alt: 'Kody logo: outlined mark and black wordmark',
				files: [
					{
						format: 'SVG',
						href: '/images/brand/kody-logo-outlined.svg',
						filename: 'kody-logo-outlined.svg',
					},
					{
						format: 'PNG',
						href: '/images/brand/kody-logo-outlined.png',
						filename: 'kody-logo-outlined.png',
					},
				],
			},
			{
				tone: 'dark',
				caption: 'Dark',
				preview: '/images/brand/kody-logo-white.svg',
				alt: 'Kody logo: solid white mark and wordmark',
				files: [
					{
						format: 'SVG',
						href: '/images/brand/kody-logo-white.svg',
						filename: 'kody-logo-white.svg',
					},
					{
						format: 'PNG',
						href: '/images/brand/kody-logo-white.png',
						filename: 'kody-logo-white.png',
					},
				],
			},
		],
	},
	{
		id: 'mark',
		title: 'Mark',
		note: 'The koala on its own, for tight spaces. PNGs are 2048px wide and transparent.',
		previews: [
			{
				tone: 'light',
				caption: 'Light',
				preview: '/images/brand/kody-mark-outlined.svg',
				alt: 'Outlined black Kody mark',
				files: [
					{
						format: 'SVG',
						href: '/images/brand/kody-mark-outlined.svg',
						filename: 'kody-mark-outlined.svg',
					},
					{
						format: 'PNG',
						href: '/images/brand/kody-mark-outlined.png',
						filename: 'kody-mark-outlined.png',
					},
				],
			},
			{
				tone: 'dark',
				caption: 'Dark',
				preview: '/images/brand/kody-mark-white.svg',
				alt: 'Solid white Kody mark',
				files: [
					{
						format: 'SVG',
						href: '/images/brand/kody-mark-white.svg',
						filename: 'kody-mark-white.svg',
					},
					{
						format: 'PNG',
						href: '/images/brand/kody-mark-white.png',
						filename: 'kody-mark-white.png',
					},
				],
			},
		],
	},
] as const

const BRAND_COLORS = [
	{ name: 'Eucalyptus Primary', token: 'var(--color-primary)', hex: '#10b981' },
	{ name: 'Canvas Background', token: 'var(--color-background)', hex: 'Theme' },
	{ name: 'Elevated Surface', token: 'var(--color-surface)', hex: 'Theme' },
	{ name: 'Primary Ink', token: 'var(--color-text)', hex: 'Theme' },
] as const

/** Public Brand Guide (`/brand-guide`). */
@Component({
	selector: 'kody-brand-guide-page',
	imports: [KodyButtonComponent, KodyMarkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-brand-page {
			max-width: var(--layout-max-content, 64rem);
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4.5rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 6rem);
			display: grid;
			gap: clamp(2rem, 5vw, 3rem);
		}
		.kody-brand-head {
			display: grid;
			gap: var(--spacing-sm, 0.5rem);
		}
		.kody-brand-head h1 {
			margin: 0;
			font-family: var(--font-display);
			font-size: clamp(2.1rem, 5vw, 3rem);
			line-height: 1.08;
		}
		.kody-brand-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(17rem, 1fr));
			gap: var(--spacing-lg, 1.5rem);
		}
		.kody-brand-plate {
			display: grid;
			place-items: center;
			min-height: 10rem;
			padding: var(--spacing-xl, 2rem);
			border-radius: var(--radius-md, 0.75rem);
			border: 1px solid var(--color-border);
		}
		.kody-brand-plate--light {
			background: #ffffff;
			color: #111111;
		}
		.kody-brand-plate--dark {
			background: #111315;
			color: #ffffff;
		}
		.kody-brand-plate img {
			max-height: 4.5rem;
			width: auto;
		}
		.kody-swatch-grid {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
			gap: var(--spacing-md, 1rem);
		}
		.kody-swatch-chip {
			height: 3.5rem;
			border-radius: var(--radius-md, 0.5rem);
			border: 1px solid var(--color-border);
		}
	`,
	template: `
		<section class="kody-brand-page" data-testid="brand-guide-page">
			<header class="kody-brand-head">
				<div style="display: inline-flex; align-items: center; gap: 0.5rem;">
					<kody-mark [size]="32" />
					<span
						style="font-size: 0.8rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--color-primary-text);"
					>
						Brand guide
					</span>
				</div>
				<h1>Kody brand assets</h1>
				<p class="kody-description" style="max-width: 40rem;">
					Official Kody marks, logos, and color tokens for press, integrations,
					and community projects.
				</p>
			</header>

			@for (group of groups; track group.id) {
				<section style="display: grid; gap: var(--spacing-md, 1rem);">
					<div>
						<h2 class="kody-card-title" [id]="group.id">{{ group.title }}</h2>
						<p class="kody-description">{{ group.note }}</p>
					</div>
					<div class="kody-brand-grid">
						@for (preview of group.previews; track preview.caption) {
							<div class="kody-card">
								<div
									class="kody-brand-plate"
									[class.kody-brand-plate--light]="preview.tone === 'light'"
									[class.kody-brand-plate--dark]="preview.tone === 'dark'"
								>
									<img
										[src]="asset(preview.preview)"
										[alt]="preview.alt"
										loading="lazy"
									/>
								</div>
								<div
									style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;"
								>
									<strong>{{ preview.caption }}</strong>
									<div style="display: flex; gap: 0.45rem;">
										@for (file of preview.files; track file.format) {
											<kody-button
												[href]="asset(file.href)"
												[reloadDocument]="true"
												variant="secondary"
												size="sm"
											>
												{{ file.format }}
											</kody-button>
										}
									</div>
								</div>
							</div>
						}
					</div>
				</section>
			}

			<section style="display: grid; gap: var(--spacing-md, 1rem);">
				<h2 class="kody-card-title">Palette tokens</h2>
				<div class="kody-swatch-grid">
					@for (swatch of swatches; track swatch.name) {
						<div class="kody-inset-card">
							<div
								class="kody-swatch-chip"
								[style.background]="swatch.token"
							></div>
							<strong>{{ swatch.name }}</strong>
							<code style="font-size: 0.8rem;">{{ swatch.token }}</code>
						</div>
					}
				</div>
			</section>
		</section>
	`,
})
export class BrandGuidePageComponent {
	protected readonly groups = BRAND_GROUPS
	protected readonly swatches = BRAND_COLORS

	constructor() {
		applyStaticPublicHead('brandGuide', '/brand-guide')
	}

	protected asset(path: string): string {
		return publicAsset(path)
	}
}
