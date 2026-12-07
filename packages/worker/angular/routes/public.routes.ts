import { UrlSegment, type Routes, type UrlMatchResult } from '@angular/router'
import {
	wrapLazyRouteImport,
	type IntentPreloadService,
} from '#angular/core/index.ts'

/**
 * Matches public user/org profile URLs: `/@:username` (exactly 1 segment starting with `@`).
 */
export function matchPublicProfileUrl(
	segments: Array<UrlSegment>,
): UrlMatchResult | null {
	if (segments.length !== 1) return null
	const raw = segments[0]?.path ?? ''
	if (!raw.startsWith('@') || raw.length <= 1) return null
	const username = raw.slice(1)
	if (!username || username.includes('/')) return null
	return {
		consumed: segments,
		posParams: {
			username: new UrlSegment(username, {}),
		},
	}
}

/**
 * Matches public package detail URLs: `/@:username/:kodyId`.
 * Explicitly excludes `kodyId === '-'` so org workspace routes (`/@:orgSlug/-/*`)
 * fall through to `workspaceRoutes` / `operationsRoutes` / `filesRoutes`.
 */
export function matchPublicPackageUrl(
	segments: Array<UrlSegment>,
): UrlMatchResult | null {
	if (segments.length !== 2) return null
	const ownerRaw = segments[0]?.path ?? ''
	const kodyId = segments[1]?.path ?? ''
	if (!ownerRaw.startsWith('@') || ownerRaw.length <= 1) return null
	if (!kodyId || kodyId === '-') return null
	const username = ownerRaw.slice(1)
	return {
		consumed: segments,
		posParams: {
			username: new UrlSegment(username, {}),
			kodyId: new UrlSegment(kodyId, {}),
		},
	}
}

const loadPublicShell = wrapLazyRouteImport(() =>
	import('../pages/public/public-shell.component.ts').then(
		(m) => m.PublicShellLayoutComponent,
	),
)
const loadHomePage = wrapLazyRouteImport(() =>
	import('../pages/public/home-page.component.ts').then(
		(m) => m.HomePageComponent,
	),
)
const loadPricingPage = wrapLazyRouteImport(() =>
	import('../pages/public/pricing-page.component.ts').then(
		(m) => m.PricingPageComponent,
	),
)
const loadDocDetailPage = wrapLazyRouteImport(() =>
	import('../pages/public/doc-detail-page.component.ts').then(
		(m) => m.DocDetailPageComponent,
	),
)
const loadDocsConnectPage = wrapLazyRouteImport(() =>
	import('../pages/public/docs-connect-page.component.ts').then(
		(m) => m.DocsConnectPageComponent,
	),
)
const loadBlogIndexPage = wrapLazyRouteImport(() =>
	import('../pages/public/blog-index-page.component.ts').then(
		(m) => m.BlogIndexPageComponent,
	),
)
const loadBlogCategoryPage = wrapLazyRouteImport(() =>
	import('../pages/public/blog-category-page.component.ts').then(
		(m) => m.BlogCategoryPageComponent,
	),
)
const loadBlogSeriesPage = wrapLazyRouteImport(() =>
	import('../pages/public/blog-series-page.component.ts').then(
		(m) => m.BlogSeriesPageComponent,
	),
)
const loadBlogPostPage = wrapLazyRouteImport(() =>
	import('../pages/public/blog-post-page.component.ts').then(
		(m) => m.BlogPostPageComponent,
	),
)
const loadCommunityPage = wrapLazyRouteImport(() =>
	import('../pages/public/community-page.component.ts').then(
		(m) => m.CommunityPageComponent,
	),
)
const loadCommunityDetailPage = wrapLazyRouteImport(() =>
	import('../pages/public/community-detail-page.component.ts').then(
		(m) => m.CommunityDetailPageComponent,
	),
)
const loadProfilePage = wrapLazyRouteImport(() =>
	import('../pages/public/profile-page.component.ts').then(
		(m) => m.ProfilePageComponent,
	),
)
const loadFeaturesOverviewPage = wrapLazyRouteImport(() =>
	import('../pages/public/features-overview-page.component.ts').then(
		(m) => m.FeaturesOverviewPageComponent,
	),
)
const loadFeatureDetailPage = wrapLazyRouteImport(() =>
	import('../pages/public/feature-detail-page.component.ts').then(
		(m) => m.FeatureDetailPageComponent,
	),
)
const loadAcquisitionPage = wrapLazyRouteImport(() =>
	import('../pages/public/acquisition-page.component.ts').then(
		(m) => m.AcquisitionPageComponent,
	),
)
const loadAboutPage = wrapLazyRouteImport(() =>
	import('../pages/public/about-page.component.ts').then(
		(m) => m.AboutPageComponent,
	),
)
const loadBelievePage = wrapLazyRouteImport(() =>
	import('../pages/public/believe-page.component.ts').then(
		(m) => m.BelievePageComponent,
	),
)
const loadBrandGuidePage = wrapLazyRouteImport(() =>
	import('../pages/public/brand-guide-page.component.ts').then(
		(m) => m.BrandGuidePageComponent,
	),
)
const loadCaseStudiesPage = wrapLazyRouteImport(() =>
	import('../pages/public/case-studies-page.component.ts').then(
		(m) => m.CaseStudiesPageComponent,
	),
)
const loadContactPage = wrapLazyRouteImport(() =>
	import('../pages/public/contact-page.component.ts').then(
		(m) => m.ContactPageComponent,
	),
)
const loadDiscordPage = wrapLazyRouteImport(() =>
	import('../pages/public/discord-page.component.ts').then(
		(m) => m.DiscordPageComponent,
	),
)
const loadDownloadPage = wrapLazyRouteImport(() =>
	import('../pages/public/download-page.component.ts').then(
		(m) => m.DownloadPageComponent,
	),
)
const loadFaqPage = wrapLazyRouteImport(() =>
	import('../pages/public/faq-page.component.ts').then(
		(m) => m.FaqPageComponent,
	),
)
const loadBusinessPage = wrapLazyRouteImport(() =>
	import('../pages/public/business-page.component.ts').then(
		(m) => m.BusinessPageComponent,
	),
)
const loadNewsletterPage = wrapLazyRouteImport(() =>
	import('../pages/public/newsletter-page.component.ts').then(
		(m) => m.NewsletterPageComponent,
	),
)
const loadSupportPage = wrapLazyRouteImport(() =>
	import('../pages/public/support-page.component.ts').then(
		(m) => m.SupportPageComponent,
	),
)
const loadWithAgentPage = wrapLazyRouteImport(() =>
	import('../pages/public/with-agent-page.component.ts').then(
		(m) => m.WithAgentPageComponent,
	),
)
const loadPrivacyPage = wrapLazyRouteImport(() =>
	import('../pages/public/legal-pages.component.ts').then(
		(m) => m.PrivacyPageComponent,
	),
)
const loadTermsPage = wrapLazyRouteImport(() =>
	import('../pages/public/legal-pages.component.ts').then(
		(m) => m.TermsPageComponent,
	),
)
const loadNotFoundPage = wrapLazyRouteImport(() =>
	import('../pages/public/error-pages.component.ts').then(
		(m) => m.PublicNotFoundPageComponent,
	),
)
const loadInternalErrorPage = wrapLazyRouteImport(() =>
	import('../pages/public/error-pages.component.ts').then(
		(m) => m.PublicInternalErrorPageComponent,
	),
)
const loadUiGalleryPage = wrapLazyRouteImport(() =>
	import('../pages/public/ui-gallery-page.component.ts').then(
		(m) => m.UiGalleryPageComponent,
	),
)

const PUBLIC_MARKETING_DATA = {
	sessionVerification: 'public',
	anonymousDocumentCache: 'marketing',
} as const

const PUBLIC_VISIBILITY_DATA = {
	sessionVerification: 'public',
	anonymousDocumentCache: 'visibility',
} as const

const FEATURE_DETAIL_SLUGS = [
	'agent-profiles',
	'apps',
	'context',
	'credentials',
	'email',
	'files',
	'integrations',
	'memory',
	'packages',
	'secrets',
	'skills',
	'triggers',
] as const

/**
 * All public, marketing, docs, blog, community, profile, error, and dev UI
 * gallery routes. Every route uses lazy `loadComponent` so origin Worker
 * startup stays minimal.
 */
export const publicRoutes: Routes = [
	{
		path: 'dev/ui',
		loadComponent: loadUiGalleryPage,
		data: {
			routeId: '/dev/ui',
			sessionVerification: 'public',
			shell: { mode: 'standalone' },
		},
	},
	{
		path: '',
		loadComponent: loadPublicShell,
		children: [
			// 1. Home & Pricing
			{
				path: '',
				pathMatch: 'full',
				loadComponent: loadHomePage,
				data: { routeId: '/', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'pricing',
				loadComponent: loadPricingPage,
				data: { routeId: '/pricing', ...PUBLIC_MARKETING_DATA },
			},

			// 2. Docs
			{
				path: 'docs',
				pathMatch: 'full',
				loadComponent: loadDocDetailPage,
				data: { routeId: '/docs', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'docs/connect',
				loadComponent: loadDocsConnectPage,
				data: { routeId: '/docs/connect', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'docs/:slug',
				loadComponent: loadDocDetailPage,
				data: {
					routeId: '/docs/$slug',
					sessionVerification: 'page-data',
					anonymousDocumentCache: 'marketing',
				},
			},

			// 3. Blog
			{
				path: 'blog',
				pathMatch: 'full',
				loadComponent: loadBlogIndexPage,
				data: { routeId: '/blog', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'blog/technical',
				loadComponent: loadBlogCategoryPage,
				data: {
					routeId: '/blog/technical',
					category: 'technical',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'blog/category/:category',
				loadComponent: loadBlogCategoryPage,
				data: { routeId: '/blog/category/$category', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'blog/series/:series',
				loadComponent: loadBlogSeriesPage,
				data: { routeId: '/blog/series/$series', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'blog/:slug',
				loadComponent: loadBlogPostPage,
				data: { routeId: '/blog/$slug', ...PUBLIC_MARKETING_DATA },
			},

			// 4. Community & Public Profiles
			{
				path: 'community',
				pathMatch: 'full',
				loadComponent: loadCommunityPage,
				data: { routeId: '/community', ...PUBLIC_VISIBILITY_DATA },
			},
			{
				path: 'community/:listingId',
				loadComponent: loadCommunityDetailPage,
				data: { routeId: '/community/$listingId', ...PUBLIC_VISIBILITY_DATA },
			},
			{
				matcher: matchPublicProfileUrl,
				loadComponent: loadProfilePage,
				data: { routeId: '/@$username', ...PUBLIC_VISIBILITY_DATA },
			},
			{
				matcher: matchPublicPackageUrl,
				loadComponent: loadCommunityDetailPage,
				data: { routeId: '/@$username/$kodyId', ...PUBLIC_VISIBILITY_DATA },
			},

			// 5. Features
			{
				path: 'features',
				pathMatch: 'full',
				loadComponent: loadFeaturesOverviewPage,
				data: { routeId: '/features', ...PUBLIC_MARKETING_DATA },
			},
			...FEATURE_DETAIL_SLUGS.map((slug) => ({
				path: `features/${slug}`,
				loadComponent: loadFeatureDetailPage,
				data: {
					routeId: `/features/${slug}`,
					featureSlug: slug,
					...PUBLIC_MARKETING_DATA,
				},
			})),

			// 5b. Acquisition, Compare & Integrations
			{
				path: 'use-cases',
				pathMatch: 'full',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/use-cases',
					pageKey: 'useCases',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'use-cases/ai-workflow-automation',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/use-cases/ai-workflow-automation',
					pageKey: 'automation',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'use-cases/claude-code-custom-tools',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/use-cases/claude-code-custom-tools',
					pageKey: 'customTools',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'use-cases/mcp-gateway',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/use-cases/mcp-gateway',
					pageKey: 'mcpGateway',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'use-cases/scheduled-workflows',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/use-cases/scheduled-workflows',
					pageKey: 'scheduledWorkflows',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'use-cases/shared-agent-memory',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/use-cases/shared-agent-memory',
					pageKey: 'sharedMemory',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'compare/composio-alternatives',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/compare/composio-alternatives',
					pageKey: 'composioAlternatives',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'compare/n8n-alternatives',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/compare/n8n-alternatives',
					pageKey: 'n8nAlternatives',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'integrations/claude',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/integrations/claude',
					pageKey: 'claudeIntegrations',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'integrations/gmail',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/integrations/gmail',
					pageKey: 'gmail',
					...PUBLIC_MARKETING_DATA,
				},
			},
			{
				path: 'integrations/slack',
				loadComponent: loadAcquisitionPage,
				data: {
					routeId: '/integrations/slack',
					pageKey: 'slack',
					...PUBLIC_MARKETING_DATA,
				},
			},

			// 5c. Marketing, Info, Legal & Error Pages
			{
				path: 'about',
				loadComponent: loadAboutPage,
				data: { routeId: '/about', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'believe',
				loadComponent: loadBelievePage,
				data: { routeId: '/believe', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'brand-guide',
				loadComponent: loadBrandGuidePage,
				data: { routeId: '/brand-guide', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'case-studies',
				loadComponent: loadCaseStudiesPage,
				data: { routeId: '/case-studies', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'contact',
				loadComponent: loadContactPage,
				data: { routeId: '/contact', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'discord',
				loadComponent: loadDiscordPage,
				data: { routeId: '/discord', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'download',
				loadComponent: loadDownloadPage,
				data: { routeId: '/download', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'faq',
				loadComponent: loadFaqPage,
				data: { routeId: '/faq', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'for/business',
				loadComponent: loadBusinessPage,
				data: { routeId: '/for/business', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'newsletter',
				pathMatch: 'full',
				loadComponent: loadNewsletterPage,
				data: { routeId: '/newsletter', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'newsletter/confirm',
				loadComponent: loadNewsletterPage,
				data: {
					routeId: '/newsletter/confirm',
					confirm: true,
					sessionVerification: 'public',
				},
			},
			{
				path: 'support',
				loadComponent: loadSupportPage,
				data: { routeId: '/support', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'with/:agent',
				loadComponent: loadWithAgentPage,
				data: { routeId: '/with/$agent', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'privacy',
				loadComponent: loadPrivacyPage,
				data: { routeId: '/privacy', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: 'terms',
				loadComponent: loadTermsPage,
				data: { routeId: '/terms', ...PUBLIC_MARKETING_DATA },
			},
			{
				path: '404',
				loadComponent: loadNotFoundPage,
				data: { routeId: '/404', sessionVerification: 'public' },
			},
			{
				path: '500',
				loadComponent: loadInternalErrorPage,
				data: { routeId: '/500', sessionVerification: 'public' },
			},
		],
	},
]

/**
 * Register hover/focus chunk preloaders with `IntentPreloadService` so
 * `[kodyPreload]` links warm lazy public route chunks before click.
 */
export function registerPublicRoutePreloaders(
	preloader: IntentPreloadService,
): ReadonlyArray<() => void> {
	return [
		preloader.register({
			match: (loc) => loc.pathname === '/',
			queries: () => [],
			loadChunk: loadHomePage,
		}),
		preloader.register({
			match: (loc) => loc.pathname === '/pricing',
			queries: () => [],
			loadChunk: loadPricingPage,
		}),
		preloader.register({
			match: (loc) =>
				loc.pathname === '/docs' ||
				(loc.pathname.startsWith('/docs/') && loc.pathname !== '/docs/connect'),
			queries: () => [],
			loadChunk: loadDocDetailPage,
		}),
		preloader.register({
			match: (loc) => loc.pathname === '/docs/connect',
			queries: () => [],
			loadChunk: loadDocsConnectPage,
		}),
		preloader.register({
			match: (loc) => loc.pathname === '/blog',
			queries: () => [],
			loadChunk: loadBlogIndexPage,
		}),
		preloader.register({
			match: (loc) =>
				loc.pathname === '/blog/technical' ||
				loc.pathname.startsWith('/blog/category/'),
			queries: () => [],
			loadChunk: loadBlogCategoryPage,
		}),
		preloader.register({
			match: (loc) =>
				loc.pathname.startsWith('/blog/') &&
				!loc.pathname.startsWith('/blog/category/') &&
				!loc.pathname.startsWith('/blog/series/') &&
				loc.pathname !== '/blog/technical',
			queries: () => [],
			loadChunk: loadBlogPostPage,
		}),
		preloader.register({
			match: (loc) => loc.pathname === '/community',
			queries: () => [],
			loadChunk: loadCommunityPage,
		}),
		preloader.register({
			match: (loc) =>
				loc.pathname.startsWith('/community/') ||
				(/^\/@[^/]+\/[^/]+$/.test(loc.pathname) &&
					!loc.pathname.includes('/-/')),
			queries: () => [],
			loadChunk: loadCommunityDetailPage,
		}),
		preloader.register({
			match: (loc) => /^\/@[^/]+$/.test(loc.pathname),
			queries: () => [],
			loadChunk: loadProfilePage,
		}),
		preloader.register({
			match: (loc) => loc.pathname === '/features',
			queries: () => [],
			loadChunk: loadFeaturesOverviewPage,
		}),
		preloader.register({
			match: (loc) => loc.pathname.startsWith('/features/'),
			queries: () => [],
			loadChunk: loadFeatureDetailPage,
		}),
	]
}
