import { detectFileMediaType, fileViewerKind } from '#universal/file-viewers.ts'
import {
	workspaceDirectoryMediaType,
	workspacePageMediaType,
} from '#universal/workspace-page.ts'

export type ResolvedViewerKind =
	| 'page'
	| 'directory'
	| 'markdown'
	| 'html'
	| 'csv'
	| 'json'
	| 'image'
	| 'video'
	| 'audio'
	| 'pdf'
	| 'docx'
	| 'xlsx'
	| 'pptx'
	| 'zip'
	| 'code'
	| 'unsupported'

export type FileViewerDescriptor = {
	kind: ResolvedViewerKind
	detectedMediaType: string
	language: string
}

const CODE_EXTENSIONS: Record<string, string> = {
	ts: 'typescript',
	tsx: 'tsx',
	js: 'javascript',
	jsx: 'jsx',
	mjs: 'javascript',
	cjs: 'javascript',
	json: 'json',
	jsonc: 'json',
	css: 'css',
	scss: 'scss',
	less: 'less',
	html: 'html',
	htm: 'html',
	xml: 'xml',
	svg: 'xml',
	yaml: 'yaml',
	yml: 'yaml',
	toml: 'toml',
	sh: 'bash',
	bash: 'bash',
	zsh: 'bash',
	py: 'python',
	go: 'go',
	rs: 'rust',
	sql: 'sql',
	rb: 'ruby',
	java: 'java',
	kt: 'kotlin',
	swift: 'swift',
	c: 'c',
	cpp: 'cpp',
	h: 'c',
	txt: 'text',
	log: 'text',
	env: 'text',
	ini: 'ini',
	md: 'markdown',
	markdown: 'markdown',
}

/** Map a filename + mediaType + encoding to the Angular viewer kind. */
export function resolveFileViewerDescriptor(
	name: string,
	mediaType: string,
	encoding?: 'utf8' | 'base64',
): FileViewerDescriptor {
	if (mediaType === workspaceDirectoryMediaType) {
		return {
			kind: 'directory',
			detectedMediaType: mediaType,
			language: 'text',
		}
	}
	if (mediaType === workspacePageMediaType) {
		return {
			kind: 'page',
			detectedMediaType: mediaType,
			language: 'json',
		}
	}

	const detected = detectFileMediaType(name, mediaType)
	const extension = name.toLowerCase().split('.').at(-1) ?? ''
	const language = CODE_EXTENSIONS[extension] ?? 'text'

	const binaryKind = fileViewerKind(name, detected)
	if (binaryKind) {
		return { kind: binaryKind, detectedMediaType: detected, language }
	}
	if (detected === 'text/markdown') {
		return {
			kind: 'markdown',
			detectedMediaType: detected,
			language: 'markdown',
		}
	}
	if (detected === 'text/html') {
		return { kind: 'html', detectedMediaType: detected, language: 'html' }
	}
	if (detected === 'text/csv') {
		return { kind: 'csv', detectedMediaType: detected, language: 'csv' }
	}
	if (
		encoding !== 'base64' &&
		(detected.startsWith('text/') ||
			detected === 'application/javascript' ||
			detected === 'application/typescript' ||
			detected === 'application/xml' ||
			detected.endsWith('+xml') ||
			extension in CODE_EXTENSIONS)
	) {
		return { kind: 'code', detectedMediaType: detected, language }
	}

	return { kind: 'unsupported', detectedMediaType: detected, language }
}

/**
 * Validate that an iframe URL is a strictly same-origin Kody preview or file
 * asset path before bypassing Angular's `DomSanitizer` resource URL check.
 */
export function isSafeSameOriginPreviewPath(url: string): boolean {
	if (!url || !url.startsWith('/') || url.startsWith('//')) return false
	if (/[\r\n\0]/.test(url)) return false
	return (
		/^\/file-assets\/[a-zA-Z0-9_%-]+\/[a-zA-Z0-9_%-]+(?:\?[^#\s]*)?(?:#[^\s]*)?$/.test(
			url,
		) ||
		/^\/shared-file-assets\/[a-zA-Z0-9_%-]+\/[a-zA-Z0-9_%-]+\/[a-f0-9]{64}\/[a-zA-Z0-9_%-]+(?:\?[^#\s]*)?(?:#[^\s]*)?$/.test(
			url,
		) ||
		/^\/html-preview\/[a-zA-Z0-9_%-]+$/.test(url) ||
		/^\/office-preview\/[a-zA-Z0-9_%-]+\/(?:docx|xlsx|pptx)(?:\?script=[^#\s]+)?$/.test(
			url,
		)
	)
}

/** Append `?download=true` cleanly to a relative or absolute asset URL. */
export function withDownloadParam(assetUrl: string): string {
	const base = 'https://kody.local'
	const url = new URL(assetUrl, base)
	url.searchParams.set('download', 'true')
	return url.origin === base
		? `${url.pathname}${url.search}${url.hash}`
		: url.href
}
