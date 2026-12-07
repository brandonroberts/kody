import type { Page, Request } from './playwright-utils.ts'

export const RPC_PATH_PREFIX = '/_rpc/'
export const RPC_ROUTE_GLOB = '**/_rpc/**'

export function isRpcUrl(url: string | URL): boolean {
	const parsed = typeof url === 'string' ? new URL(url) : url
	return parsed.pathname.startsWith(RPC_PATH_PREFIX)
}

export function decodeRpcId(url: string | URL): string | null {
	const parsed = typeof url === 'string' ? new URL(url) : url
	if (!parsed.pathname.startsWith(RPC_PATH_PREFIX)) return null
	try {
		return decodeURIComponent(parsed.pathname.slice(RPC_PATH_PREFIX.length))
	} catch {
		return parsed.pathname.slice(RPC_PATH_PREFIX.length)
	}
}

export function isRpcAction(url: string | URL, name: string): boolean {
	const id = decodeRpcId(url)
	return Boolean(id && id.includes(name))
}

/** Match the root RPC input, not nested values from context or another request. */
export function requestHasDataFields(
	request: Pick<Request, 'url' | 'method'>,
	fields: Record<string, string | null | undefined>,
	excludedFields: Array<string> = [],
) {
	const url = new URL(request.url())
	if (request.method() !== 'GET' || !url.pathname.startsWith(RPC_PATH_PREFIX))
		return false
	const raw = url.searchParams.get('input')
	if (raw === null) return false
	try {
		return objectMatchesFields(JSON.parse(raw), fields, excludedFields)
	} catch {
		return false
	}
}

export function requestHasMutationDataFields(
	request: Pick<Request, 'url' | 'method' | 'postData'>,
	fields: Record<string, string | null | undefined>,
	excludedFields: Array<string> = [],
) {
	if (
		request.method() !== 'POST' ||
		!new URL(request.url()).pathname.startsWith(RPC_PATH_PREFIX)
	)
		return false
	const raw = request.postData()
	if (!raw) return false
	try {
		const parsed = JSON.parse(raw) as unknown
		const input =
			parsed &&
			typeof parsed === 'object' &&
			'input' in parsed &&
			(parsed as { input?: unknown }).input !== undefined
				? (parsed as { input: unknown }).input
				: parsed
		return objectMatchesFields(input, fields, excludedFields)
	} catch {
		return false
	}
}

function objectMatchesFields(
	value: unknown,
	fields: Record<string, string | null | undefined>,
	excludedFields: Array<string>,
): boolean {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false
	const input = value as Record<string, unknown>
	if (excludedFields.some((key) => key in input && input[key] !== undefined)) {
		return false
	}
	return Object.entries(fields).every(([key, expected]) => {
		if (expected === undefined) {
			return !(key in input) || input[key] === undefined
		}
		if (expected === null) {
			return input[key] === null
		}
		return input[key] === expected
	})
}

export function waitForOrgRead(page: Page, orgSlug: string) {
	return page.waitForResponse((response) =>
		requestHasDataFields(response.request(), { orgSlug }, ['section']),
	)
}
