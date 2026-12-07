import { effect, inject, type Signal } from '@angular/core'
import { KODY_RESPONSE_STATE } from '#angular/app.routes.ts'
import { publicAsset } from '#angular/components/index.ts'
import {
	createPageQuery,
	DocumentHeadService,
	injectRpcCaller,
	isRouteNotFoundError,
	isRouteRedirectError,
	readDocumentActorKey,
	type DocumentHeadInput,
} from '#angular/core/index.ts'
import type { PublicCommunityListing } from '#universal/community-public-types.ts'
import type {
	DocumentHeadKey,
	ResolvedDocumentHead,
} from '#universal/document-head.ts'
import type { HighlightedCode } from '#universal/highlighted-code.ts'
import type { LandingHeroVideo } from '#universal/landing-hero-copy.ts'
import {
	landingArtAttrs,
	type LandingArtName,
} from '#universal/landing-images.ts'
import type {
	BlogCategoryLoaderData,
	BlogLoaderData,
	BlogPostLoaderData,
	BlogSeriesLoaderData,
	CommunityIndexLoaderData,
	DiscordPageLoaderData,
	DocDetailLoaderData,
	DocsConnectLoaderData,
	ProfileLoaderData,
} from '#universal/loader-data.ts'
import type { WalkthroughHostPick } from '#universal/walkthrough-hosts.ts'

export type LoadHomeOutput = {
	initialHosts: WalkthroughHostPick
	landingAgentOrder: Array<string>
	landingHeroVideos: Array<LandingHeroVideo>
	head: ResolvedDocumentHead
}

export type StaticPagePath =
	| '/support'
	| '/privacy'
	| '/terms'
	| '/case-studies'
	| '/faq'
	| '/pricing'
	| '/discord'
	| '/login'
	| '/signup'

export type LoadStaticPageInput = StaticPagePath
export type LoadStaticPageOutput = {
	head: ResolvedDocumentHead
}

export type LoadDiscordOutput = {
	data: DiscordPageLoaderData
	head: ResolvedDocumentHead
}

export type LoadNewsletterInput = {
	status?: string | null
	error?: string | null
	token?: string | null
}

export type LoadNewsletterOutput = {
	turnstileSiteKey: string | null
	status: string | null
	error: string | null
	token: string | null
	head: ResolvedDocumentHead
}

export type LoadDesktopDownloadOutput = {
	platform?: 'mac' | 'win' | 'linux' | null
	arch?: 'arm64' | 'x64' | null
	agentArch?: 'arm64' | 'x64' | null
	clientHints?: boolean
	head: ResolvedDocumentHead
}

export type LoadFilesFeatureOutput = {
	loggedIn: boolean
	head: ResolvedDocumentHead
}

export type LoadUiGalleryOutput = {
	ok: true
	head: ResolvedDocumentHead
}

export type LoadDocInput = {
	slug: string
	search?: string
}

export type LoadDocOutput = {
	doc: DocDetailLoaderData
	head: ResolvedDocumentHead
}

export type LoadDocsConnectOutput = {
	data: DocsConnectLoaderData
	isAdmin: boolean
	head: ResolvedDocumentHead
}

export type LoadBlogOutput = BlogLoaderData & {
	head: ResolvedDocumentHead
}

export type LoadBlogCategoryInput = {
	category: string
}

export type LoadBlogCategoryOutput = BlogCategoryLoaderData & {
	head: ResolvedDocumentHead
}

export type LoadBlogSeriesInput = {
	series: string
}

export type LoadBlogSeriesOutput = BlogSeriesLoaderData & {
	head: ResolvedDocumentHead
}

export type LoadBlogPostInput = {
	slug: string
}

export type LoadBlogPostOutput = BlogPostLoaderData & {
	head: ResolvedDocumentHead
}

export type LoadCommunityInput = {
	query: string
	sort: string | null
	category: string | null
	limit: number
	installOrg?: string | null
}

export type LoadCommunityOutput = {
	data: CommunityIndexLoaderData
	head: ResolvedDocumentHead
}

export type LoadPackageInput = {
	username: string
	kodyId: string
	page?: 'settings'
	listingId?: string
	search?: string
}

export type PublicPackageHeaderDto = {
	listing: PublicCommunityListing | null
	username: string
	kodyId: string
	description: string
	isPrivate: boolean
	ownerProfilePublic: boolean
	viewerIsOwner: boolean
	viewerCanManage: boolean
	viewerCanManageAccess: boolean
	viewerCanSeeConnectedPeople: boolean
	hasPackage: boolean
	packageShaped: boolean
	openMergeRequestCount: number
	iconUrl: string | null
}

export type PublicPackagePageDataDto = {
	username: string
	kodyId: string
	loggedIn: boolean
	viewerIsAdmin: boolean
	viewerCanManage: boolean
	redirectsToApp?: boolean
	readmeContent: string | null
	readmeFences?: Array<HighlightedCode>
	imageBaseHref?: string | null
	hasAgentsDocs?: boolean
	listing: PublicCommunityListing | null
}

export type LoadPackageOutput =
	| {
			kind: 'no_access'
			data: unknown
			head: ResolvedDocumentHead
	  }
	| {
			kind: 'unauthorized'
	  }
	| {
			kind: 'page'
			data: PublicPackagePageDataDto
			header: PublicPackageHeaderDto
			head: ResolvedDocumentHead
	  }

export type InstallCommunityPackageInput = {
	listingId: string
	acknowledged: true
	org?: string | null
}

export type ForkReadablePackageInput = {
	username: string
	kodyId: string
	org?: string | null
}

export type FeatureCommunityPackageInput = {
	listingId: string
	featured: boolean
}

export type ReportCommunityPackageInput = {
	listingId: string
	reason: string
}

export type LoadCommunityForkStateInput = {
	listingId: string
	org?: string | null
}

export type LoadCommunityForkStateOutput = {
	state: string
}

export type CommunityInstallOrgOption = {
	slug: string
	displayName?: string | null
	personal?: boolean
}

export type LoadCommunityInstallOrgsOutput = {
	owners: Array<CommunityInstallOrgOption>
}

export type LoadProfileInput = {
	username: string
	query: string
	limit?: number
}

export type LoadProfileOutput = {
	data: ProfileLoaderData | null
	orgHome: {
		slug: string
		displayName?: string | null
		personal?: boolean
	} | null
	head: ResolvedDocumentHead
}

/**
 * Resolve responsive landing art attributes with `publicAsset()` applied.
 */
export function publicArtAttrs(name: LandingArtName) {
	const attrs = landingArtAttrs(name)
	const srcSet = attrs.srcSet
		.split(',')
		.map((part) => {
			const trimmed = part.trim()
			const space = trimmed.indexOf(' ')
			if (space < 0) return publicAsset(trimmed)
			return `${publicAsset(trimmed.slice(0, space))}${trimmed.slice(space)}`
		})
		.join(', ')
	return {
		...attrs,
		src: publicAsset(attrs.src),
		srcSet,
	}
}

/**
 * Safely read the document actor key (returns `null` during SSR when no browser DOM exists).
 */
export function safeActorKey(): string | null {
	try {
		return readDocumentActorKey()
	} catch {
		return null
	}
}

/**
 * Create SSR-safe, browser-safe typed page query factories & mutation helpers
 * backed by `#angular/core/index.ts` (`injectRpcCaller` + `createPageQuery`).
 * Uses pure client-side DTOs with ZERO `#angular/server/*` imports.
 */
export function injectPublicQueries() {
	const rpc = injectRpcCaller()

	const loadHome = createPageQuery<void, LoadHomeOutput>(
		'loadHome',
		rpc.bind<void, LoadHomeOutput>({ id: 'public/loadHome', method: 'GET' }),
		{ staleTime: 60_000 },
	)

	const loadStaticPage = createPageQuery<
		LoadStaticPageInput,
		LoadStaticPageOutput
	>(
		'loadStaticPage',
		rpc.bind<LoadStaticPageInput, LoadStaticPageOutput>({
			id: 'public/loadStaticPage',
			method: 'GET',
		}),
		{ staleTime: 5 * 60_000 },
	)

	const loadDiscord = createPageQuery<void, LoadDiscordOutput>(
		'loadDiscord',
		rpc.bind<void, LoadDiscordOutput>({
			id: 'public/loadDiscord',
			method: 'GET',
		}),
	)

	const loadNewsletterPage = createPageQuery<
		LoadNewsletterInput,
		LoadNewsletterOutput
	>(
		'loadNewsletterPage',
		rpc.bind<LoadNewsletterInput, LoadNewsletterOutput>({
			id: 'public/loadNewsletterPage',
			method: 'GET',
		}),
	)

	const loadDesktopDownloadPage = createPageQuery<
		void,
		LoadDesktopDownloadOutput
	>(
		'loadDesktopDownloadPage',
		rpc.bind<void, LoadDesktopDownloadOutput>({
			id: 'public/loadDesktopDownloadPage',
			method: 'GET',
		}),
		{ staleTime: 5 * 60_000 },
	)

	const loadFilesFeature = createPageQuery<void, LoadFilesFeatureOutput>(
		'loadFilesFeature',
		rpc.bind<void, LoadFilesFeatureOutput>({
			id: 'public/loadFilesFeature',
			method: 'GET',
		}),
	)

	const loadUiGallery = createPageQuery<void, LoadUiGalleryOutput>(
		'loadUiGallery',
		rpc.bind<void, LoadUiGalleryOutput>({
			id: 'public/loadUiGallery',
			method: 'GET',
		}),
		{ staleTime: 0 },
	)

	const loadDoc = createPageQuery<LoadDocInput, LoadDocOutput>(
		'loadDoc',
		rpc.bind<LoadDocInput, LoadDocOutput>({
			id: 'docs/loadDoc',
			method: 'GET',
		}),
		{ staleTime: 5 * 60_000, gcTime: 30 * 60_000 },
	)

	const loadDocsConnect = createPageQuery<void, LoadDocsConnectOutput>(
		'loadDocsConnect',
		rpc.bind<void, LoadDocsConnectOutput>({
			id: 'docs/loadDocsConnect',
			method: 'GET',
		}),
		{ staleTime: 5 * 60_000, gcTime: 30 * 60_000 },
	)

	const loadBlog = createPageQuery<void, LoadBlogOutput>(
		'loadBlog',
		rpc.bind<void, LoadBlogOutput>({ id: 'blog/loadBlog', method: 'GET' }),
		{ staleTime: 5 * 60_000 },
	)

	const loadBlogCategory = createPageQuery<
		LoadBlogCategoryInput,
		LoadBlogCategoryOutput
	>(
		'loadBlogCategory',
		rpc.bind<LoadBlogCategoryInput, LoadBlogCategoryOutput>({
			id: 'blog/loadBlogCategory',
			method: 'GET',
		}),
		{ staleTime: 5 * 60_000 },
	)

	const loadBlogSeries = createPageQuery<
		LoadBlogSeriesInput,
		LoadBlogSeriesOutput
	>(
		'loadBlogSeries',
		rpc.bind<LoadBlogSeriesInput, LoadBlogSeriesOutput>({
			id: 'blog/loadBlogSeries',
			method: 'GET',
		}),
		{ staleTime: 5 * 60_000 },
	)

	const loadBlogPost = createPageQuery<LoadBlogPostInput, LoadBlogPostOutput>(
		'loadBlogPost',
		rpc.bind<LoadBlogPostInput, LoadBlogPostOutput>({
			id: 'blog/loadBlogPost',
			method: 'GET',
		}),
		{ staleTime: 5 * 60_000 },
	)

	const loadCommunity = createPageQuery<
		LoadCommunityInput,
		LoadCommunityOutput
	>(
		'loadCommunity',
		rpc.bind<LoadCommunityInput, LoadCommunityOutput>({
			id: 'community/loadCommunity',
			method: 'GET',
		}),
	)

	const loadPackage = createPageQuery<LoadPackageInput, LoadPackageOutput>(
		'loadPackage',
		rpc.bind<LoadPackageInput, LoadPackageOutput>({
			id: 'community/loadPackage',
			method: 'GET',
		}),
	)

	const loadCommunityForkState = createPageQuery<
		LoadCommunityForkStateInput,
		LoadCommunityForkStateOutput
	>(
		'loadCommunityForkState',
		rpc.bind<LoadCommunityForkStateInput, LoadCommunityForkStateOutput>({
			id: 'community/loadCommunityForkState',
			method: 'GET',
		}),
	)

	const loadCommunityInstallOrgs = createPageQuery<
		Record<string, never> | undefined,
		LoadCommunityInstallOrgsOutput
	>(
		'loadCommunityInstallOrgs',
		rpc.bind<Record<string, never> | undefined, LoadCommunityInstallOrgsOutput>(
			{
				id: 'community/loadCommunityInstallOrgs',
				method: 'GET',
			},
		),
	)

	const loadProfile = createPageQuery<LoadProfileInput, LoadProfileOutput>(
		'loadProfile',
		rpc.bind<LoadProfileInput, LoadProfileOutput>({
			id: 'profiles/loadProfile',
			method: 'GET',
		}),
	)

	return {
		isServer: rpc.isServer,
		loadHome,
		loadStaticPage,
		loadDiscord,
		loadNewsletterPage,
		loadDesktopDownloadPage,
		loadFilesFeature,
		loadUiGallery,
		loadDoc,
		loadDocsConnect,
		loadBlog,
		loadBlogCategory,
		loadBlogSeries,
		loadBlogPost,
		loadCommunity,
		loadPackage,
		loadCommunityForkState,
		loadCommunityInstallOrgs,
		loadProfile,
		installCommunityPackage: (input: InstallCommunityPackageInput) =>
			rpc.call<InstallCommunityPackageInput, unknown>(
				'community/installCommunityPackage',
				'POST',
				input,
			),
		forkReadablePackage: (input: ForkReadablePackageInput) =>
			rpc.call<ForkReadablePackageInput, unknown>(
				'community/forkReadablePackage',
				'POST',
				input,
			),
		featureCommunityPackage: (input: FeatureCommunityPackageInput) =>
			rpc.call<FeatureCommunityPackageInput, unknown>(
				'community/featureCommunityPackage',
				'POST',
				input,
			),
		reportCommunityPackage: (input: ReportCommunityPackageInput) =>
			rpc.call<ReportCommunityPackageInput, unknown>(
				'community/reportCommunityPackage',
				'POST',
				input,
			),
	}
}

/**
 * Update the SSR response HTTP status (or redirect) when available.
 */
export function injectSsrResponseState() {
	const state = inject(KODY_RESPONSE_STATE, { optional: true })
	return {
		setStatus(status: number) {
			if (state) {
				state.status = status
			}
		},
		setRedirect(href: string, status = 302) {
			if (state) {
				state.status = status
				state.redirectTo = { href, status }
			}
		},
	}
}

/**
 * Reactively apply resolved document head metadata from a query signal
 * (falling back to a static route key), and record SSR 404/redirect status
 * whenever the query errors with a not-found or redirect outcome.
 */
export function syncPublicQueryHead(options: {
	headSignal: Signal<DocumentHeadInput | undefined>
	errorSignal?: Signal<unknown>
	fallbackKey?: DocumentHeadKey
	fallbackPathname?: () => string
	robots?: string
	jsonLd?: () => DocumentHeadInput['jsonLd']
}) {
	const headService = inject(DocumentHeadService)
	const ssrState = injectSsrResponseState()

	if (options.fallbackKey && options.fallbackPathname) {
		headService.applyRouteHeadKey(options.fallbackKey, {
			pathname: options.fallbackPathname(),
			robots: options.robots,
			jsonLd: options.jsonLd?.(),
		})
	}

	effect(() => {
		const error = options.errorSignal?.()
		if (error) {
			if (isRouteNotFoundError(error)) {
				ssrState.setStatus(404)
				headService.applyHead(undefined)
				return
			}
			if (isRouteRedirectError(error)) {
				ssrState.setRedirect(error.href, error.status)
				if (typeof window !== 'undefined' && window.location) {
					if (error.replace) {
						window.location.replace(error.href)
					} else {
						window.location.assign(error.href)
					}
				}
				return
			}
		}

		const resolved = options.headSignal()
		if (resolved) {
			headService.applyHead({
				...resolved,
				...(options.robots ? { robots: options.robots } : {}),
				...(options.jsonLd ? { jsonLd: options.jsonLd() } : {}),
			})
		}
	})
}

/** Apply a static `#universal/document-head.ts` key cleanly during SSR & SPA nav. */
export function applyStaticPublicHead(
	key: DocumentHeadKey,
	pathname: string,
	options?: {
		search?: string
		params?: Record<string, string | undefined>
		robots?: string
		jsonLd?: DocumentHeadInput['jsonLd']
	},
) {
	const headService = inject(DocumentHeadService)
	headService.applyRouteHeadKey(key, {
		pathname,
		search: options?.search,
		params: options?.params,
		robots: options?.robots,
		jsonLd: options?.jsonLd,
	})
}
