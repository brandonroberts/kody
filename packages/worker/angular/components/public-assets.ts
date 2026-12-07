/**
 * Public asset URL resolver for Angular components.
 * Public files follow the Vite base URL, while application URLs stay at root.
 */
export function publicAsset(path: string): string {
	if (
		!/^\/(?:images|fonts|feature-scenes)\//.test(path) &&
		!/^\/(?:(?:logo(?:-[0-9]+)?\.(?:png|webp)|feature-pages\.css|styles\.css|android-chrome-[0-9]+x[0-9]+\.png|favicon(?:-[^/]+)?\.(?:ico|png|svg)|apple-touch-icon\.png|site\.webmanifest|page-init\.js|emotion-style-hoist\.js))$/.test(
			path,
		)
	) {
		return path
	}
	const base =
		(import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ??
		'/'
	return `${base}${path.slice(1)}`
}
