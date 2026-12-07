import { expect, test } from 'vitest'
import {
	workspaceDirectoryMediaType,
	workspacePageMediaType,
} from '#universal/workspace-page.ts'
import {
	isSafeSameOriginPreviewPath,
	resolveFileViewerDescriptor,
	withDownloadParam,
} from './viewer-routing.ts'

test('resolveFileViewerDescriptor maps media types and extensions to the right viewer kind', () => {
	expect(
		resolveFileViewerDescriptor('Folder', workspaceDirectoryMediaType).kind,
	).toBe('directory')
	expect(
		resolveFileViewerDescriptor('Kickoff', workspacePageMediaType).kind,
	).toBe('page')
	expect(
		resolveFileViewerDescriptor('README.md', 'application/octet-stream').kind,
	).toBe('markdown')
	expect(
		resolveFileViewerDescriptor('index.html', 'application/octet-stream').kind,
	).toBe('html')
	expect(
		resolveFileViewerDescriptor('data.csv', 'application/octet-stream').kind,
	).toBe('csv')
	expect(
		resolveFileViewerDescriptor('package.json', 'application/octet-stream')
			.kind,
	).toBe('json')
	expect(
		resolveFileViewerDescriptor('photo.png', 'application/octet-stream').kind,
	).toBe('image')
	expect(
		resolveFileViewerDescriptor('demo.mp4', 'application/octet-stream').kind,
	).toBe('video')
	expect(
		resolveFileViewerDescriptor('podcast.mp3', 'application/octet-stream').kind,
	).toBe('audio')
	expect(
		resolveFileViewerDescriptor('spec.pdf', 'application/octet-stream').kind,
	).toBe('pdf')
	expect(
		resolveFileViewerDescriptor('report.docx', 'application/octet-stream').kind,
	).toBe('docx')
	expect(
		resolveFileViewerDescriptor('budget.xlsx', 'application/octet-stream').kind,
	).toBe('xlsx')
	expect(
		resolveFileViewerDescriptor('deck.pptx', 'application/octet-stream').kind,
	).toBe('pptx')
	expect(
		resolveFileViewerDescriptor('bundle.zip', 'application/octet-stream').kind,
	).toBe('zip')
	expect(
		resolveFileViewerDescriptor('server.ts', 'text/plain', 'utf8'),
	).toMatchObject({ kind: 'code', language: 'typescript' })
	expect(
		resolveFileViewerDescriptor(
			'firmware.bin',
			'application/octet-stream',
			'base64',
		).kind,
	).toBe('unsupported')
})

test('isSafeSameOriginPreviewPath allows Kody preview paths and blocks unsafe URLs', () => {
	expect(
		isSafeSameOriginPreviewPath('/file-assets/acme/550e8400#toolbar=1'),
	).toBe(true)
	expect(
		isSafeSameOriginPreviewPath(
			`/shared-file-assets/acme/root-1/${'a'.repeat(64)}/item-1`,
		),
	).toBe(true)
	expect(isSafeSameOriginPreviewPath('/html-preview/acme')).toBe(true)
	expect(
		isSafeSameOriginPreviewPath(
			'/office-preview/acme/docx?script=%2Foffice-viewers%2Fdocx-0123456789ab.js',
		),
	).toBe(true)

	expect(isSafeSameOriginPreviewPath('https://evil.example/x')).toBe(false)
	expect(isSafeSameOriginPreviewPath('//evil.example/x')).toBe(false)
	expect(isSafeSameOriginPreviewPath('javascript:alert(1)')).toBe(false)
	expect(isSafeSameOriginPreviewPath('/office-preview/acme/exe')).toBe(false)
	expect(isSafeSameOriginPreviewPath('/arbitrary-path')).toBe(false)
})

test('withDownloadParam appends download=true cleanly without corrupting query parameters', () => {
	expect(withDownloadParam('/file-assets/acme/f1')).toBe(
		'/file-assets/acme/f1?download=true',
	)
	expect(withDownloadParam('/file-assets/acme/f1?revision=r1')).toBe(
		'/file-assets/acme/f1?revision=r1&download=true',
	)
})
