import {
	afterNextRender,
	ChangeDetectionStrategy,
	Component,
	computed,
	signal,
} from '@angular/core'
import {
	KodyButtonComponent,
	KodyTextLinkComponent,
} from '#angular/components/index.ts'
import { injectPageQuery } from '#angular/core/index.ts'
import {
	injectPublicQueries,
	safeActorKey,
	syncPublicQueryHead,
} from './public-rpc.ts'

type DesktopPlatform = 'mac' | 'win' | 'linux'
type DesktopArch = 'arm64' | 'x64'
type DesktopDownloadTarget = {
	platform: DesktopPlatform
	arch: DesktopArch
}

type UserAgentData = {
	getHighEntropyValues?: (
		hints: Array<string>,
	) => Promise<{ architecture?: string; bitness?: string }>
}

const DESKTOP_RELEASES_LATEST_URL =
	'https://github.com/kody-hq/kody-desktop/releases/latest'

const DESKTOP_PLATFORM_NAMES: Record<DesktopPlatform, string> = {
	mac: 'macOS',
	win: 'Windows',
	linux: 'Linux',
}

const DESKTOP_DOWNLOAD_TARGETS: ReadonlyArray<DesktopDownloadTarget> = [
	{ platform: 'mac', arch: 'arm64' },
	{ platform: 'mac', arch: 'x64' },
	{ platform: 'win', arch: 'x64' },
	{ platform: 'win', arch: 'arm64' },
	{ platform: 'linux', arch: 'x64' },
	{ platform: 'linux', arch: 'arm64' },
]

function detectPlatform(userAgent: string): DesktopPlatform | null {
	const ua = userAgent.toLowerCase()
	if (ua.includes('mac os x') || ua.includes('macintosh')) return 'mac'
	if (ua.includes('windows')) return 'win'
	if (ua.includes('linux') && !ua.includes('android')) return 'linux'
	return null
}

function detectArch(userAgent: string): DesktopArch | null {
	const ua = userAgent.toLowerCase()
	if (ua.includes('arm64') || ua.includes('aarch64')) return 'arm64'
	if (ua.includes('x86_64') || ua.includes('win64') || ua.includes('x64')) {
		return 'x64'
	}
	return null
}

function archFromClientHints(values: {
	architecture?: string
	bitness?: string
}): DesktopArch | null {
	if (values.bitness !== '64') return null
	if (values.architecture === 'arm') return 'arm64'
	if (values.architecture === 'x86') return 'x64'
	return null
}

function resolveArch(
	platform: DesktopPlatform,
	explicitArch: DesktopArch | null,
	clientHintArch: DesktopArch | null,
	agentArch: DesktopArch | null,
): DesktopArch {
	if (explicitArch) return explicitArch
	if (clientHintArch) return clientHintArch
	if (platform === 'mac') return 'arm64'
	return agentArch ?? 'x64'
}

/** Public Desktop App Download page (`/download`). */
@Component({
	selector: 'kody-download-page',
	imports: [KodyButtonComponent, KodyTextLinkComponent],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.kody-download-page {
			max-width: 44rem;
			margin-inline: auto;
			padding: clamp(2.5rem, 6vw, 4rem) var(--page-gutter, 1.5rem)
				clamp(3.5rem, 8vw, 5.5rem);
			display: grid;
			gap: var(--spacing-xl, 2rem);
		}
		.kody-download-page h1 {
			margin: 0 0 var(--spacing-sm, 0.5rem);
			font-family: var(--font-display);
			font-size: clamp(2rem, 5vw, 2.9rem);
			line-height: 1.08;
		}
		.kody-download-list {
			list-style: none;
			margin: 0;
			padding: 0;
			display: grid;
			gap: var(--spacing-xs, 0.45rem);
		}
	`,
	template: `
		<section class="kody-download-page" data-testid="download-page">
			<header>
				<h1>Download Kody</h1>
				<p class="kody-description" style="font-size: 1.08rem;">
					The desktop app runs your Kody packages on this computer and keeps
					itself up to date.
				</p>
			</header>

			@if (recommendedTarget(); as target) {
				<div class="kody-card">
					<h2 class="kody-card-title">
						Kody for {{ platformName(target.platform) }}
					</h2>
					<p class="kody-description">{{ archName(target) }} build</p>
					<div style="display: flex; flex-wrap: wrap; gap: 0.75rem;">
						<kody-button
							[href]="downloadHref(target)"
							[reloadDocument]="true"
							variant="primary"
							size="lg"
						>
							Download for {{ platformName(target.platform) }}
						</kody-button>
						@if (alternateTarget(); as other) {
							<kody-button
								[href]="downloadHref(other)"
								[reloadDocument]="true"
								variant="secondary"
								size="lg"
							>
								{{ archName(other) }} build
							</kody-button>
						}
					</div>
				</div>
			}

			<section style="display: grid; gap: var(--spacing-sm, 0.75rem);">
				<h2 class="kody-card-title">All downloads</h2>
				<ul class="kody-download-list">
					@for (item of allTargets; track item.platform + '-' + item.arch) {
						<li>
							<kody-text-link
								[href]="downloadHref(item)"
								[reloadDocument]="true"
							>
								{{ platformName(item.platform) }} ({{ archName(item) }})
							</kody-text-link>
						</li>
					}
				</ul>
				<p class="kody-description">
					Every file, checksum, and release note is on the
					<kody-text-link
						[href]="latestReleaseUrl"
						[reloadDocument]="true"
						target="_blank"
						rel="noreferrer noopener"
					>
						latest release
					</kody-text-link>
					.
				</p>
			</section>
		</section>
	`,
})
export class DownloadPageComponent {
	private readonly queries = injectPublicQueries()
	private readonly detectedPlatform = signal<DesktopPlatform | null>(null)
	private readonly detectedArch = signal<DesktopArch | null>(null)
	private readonly detectedHintArch = signal<DesktopArch | null>(null)

	protected readonly downloadQuery = injectPageQuery(() =>
		this.queries.loadDesktopDownloadPage(safeActorKey(), undefined),
	)

	protected readonly recommendedTarget = computed<DesktopDownloadTarget | null>(
		() => {
			const serverData = this.downloadQuery.data()
			const platform = serverData?.platform ?? this.detectedPlatform()
			if (!platform) return null
			const arch = resolveArch(
				platform,
				serverData?.arch ?? null,
				this.detectedHintArch(),
				serverData?.agentArch ?? this.detectedArch(),
			)
			return { platform, arch }
		},
	)

	protected readonly alternateTarget = computed<DesktopDownloadTarget | null>(
		() => {
			const target = this.recommendedTarget()
			if (!target) return null
			return {
				platform: target.platform,
				arch: target.arch === 'arm64' ? 'x64' : 'arm64',
			}
		},
	)

	protected readonly allTargets = DESKTOP_DOWNLOAD_TARGETS
	protected readonly latestReleaseUrl = DESKTOP_RELEASES_LATEST_URL

	constructor() {
		syncPublicQueryHead({
			headSignal: computed(() => this.downloadQuery.data()?.head),
			fallbackKey: 'desktopDownload',
			fallbackPathname: () => '/download',
			robots: 'noindex, nofollow',
		})

		afterNextRender(() => {
			if (typeof navigator === 'undefined') return
			this.detectedPlatform.set(detectPlatform(navigator.userAgent))
			this.detectedArch.set(detectArch(navigator.userAgent))
			const uaData = (
				navigator as Navigator & { userAgentData?: UserAgentData }
			).userAgentData
			if (uaData?.getHighEntropyValues) {
				void uaData
					.getHighEntropyValues(['architecture', 'bitness'])
					.then((values) => {
						const hint = archFromClientHints(values)
						if (hint) this.detectedHintArch.set(hint)
					})
					.catch(() => {})
			}
		})
	}

	protected platformName(platform: DesktopPlatform): string {
		return DESKTOP_PLATFORM_NAMES[platform]
	}

	protected archName(target: DesktopDownloadTarget): string {
		if (target.platform === 'mac') {
			return target.arch === 'arm64' ? 'Apple Silicon' : 'Intel'
		}
		return target.arch === 'arm64' ? 'ARM64' : 'x64'
	}

	protected downloadHref(target: DesktopDownloadTarget): string {
		return `/download?platform=${target.platform}&arch=${target.arch}`
	}
}
