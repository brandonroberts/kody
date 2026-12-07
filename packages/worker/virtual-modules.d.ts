declare module 'virtual:kody-office-viewers' {
	const officeViewerScripts: {
		readonly docx: string
		readonly xlsx: string
		readonly pptx: string
	}
	export default officeViewerScripts
}

declare module 'virtual:kody-angular-client-manifest' {
	export type AngularClientManifest = {
		readonly dev: boolean
		readonly scripts: ReadonlyArray<string>
		readonly styles: ReadonlyArray<string>
		readonly preloads: ReadonlyArray<string>
	}
	const manifest: AngularClientManifest
	export default manifest
}
