import { connectOauthInput } from '#universal/connect-input.ts'
import { expect, test } from 'vitest'
import { isBareConnectOauthVisit } from '#app/handlers/connect-oauth.ts'

test('bare and provider visits are distinguished from query parameters', () => {
	const bareVisits = {
		'': true,
		'?state=abc': true,
		'?provider=github': false,
		'?code=auth-code&state=abc': false,
		'?error=access_denied&state=abc': false,
	}
	for (const [search, expected] of Object.entries(bareVisits)) {
		const isBare = isBareConnectOauthVisit(
			new URL(`https://example.com/connect/oauth${search}`),
		)
		expect({ search, isBare }).toEqual({ search, isBare: expected })
	}
})

test('connectOauthInput parses explicit org, provider, app, platform, and mode parameters', () => {
	expect(
		connectOauthInput(
			'?org=acme&provider=github&app=triage&platform=slack&mode=personal',
		),
	).toEqual({
		orgSlug: 'acme',
		provider: 'github',
		code: undefined,
		error: undefined,
		appSlug: 'triage',
		platformSlug: 'slack',
		mode: 'personal',
		search: [
			['org', 'acme'],
			['provider', 'github'],
			['app', 'triage'],
			['platform', 'slack'],
			['mode', 'personal'],
		],
	})
})
