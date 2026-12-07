import '@angular/compiler'
import { UrlSegment } from '@angular/router'
import { expect, test } from 'vitest'
import {
	matchOrgOperationsPrefix,
	operationsRoutes,
} from '#angular/routes/operations.routes.ts'
import { applyOptimisticEmailClassification } from './email-page.component.ts'
import {
	credentialPresentationSearchKeys,
	credentialsPageQuery,
	secretsPageQuery,
} from './operations-rpc.ts'

test('matchOrgOperationsPrefix extracts orgSlug without leading @ and rejects invalid paths', () => {
	const matched = matchOrgOperationsPrefix([
		new UrlSegment('@acme', {}),
		new UrlSegment('-', {}),
		new UrlSegment('credentials', {}),
	])
	expect(matched).not.toBeNull()
	expect(matched?.consumed.map((s) => s.path)).toEqual(['@acme', '-'])
	expect(matched?.posParams?.['orgSlug']?.path).toBe('acme')

	expect(
		matchOrgOperationsPrefix([
			new UrlSegment('acme', {}),
			new UrlSegment('-', {}),
			new UrlSegment('credentials', {}),
		]),
	).toBeNull()

	expect(
		matchOrgOperationsPrefix([
			new UrlSegment('@acme', {}),
			new UrlSegment('pkg', {}),
			new UrlSegment('credentials', {}),
		]),
	).toBeNull()
})

test('credentials and secrets page queries require freshAuthorization', () => {
	const credOpts = credentialsPageQuery('user-1', { orgSlug: 'acme' })
	expect(credOpts.meta?.freshAuthorization).toBe(true)
	expect(credOpts.meta?.actorKey).toBe('user-1')

	const secOpts = secretsPageQuery('user-1', { orgSlug: 'acme' })
	expect(secOpts.meta?.freshAuthorization).toBe(true)
	expect(secOpts.meta?.actorKey).toBe('user-1')
})

test('applyOptimisticEmailClassification overlays pending mutations cleanly', () => {
	const base = [
		{ id: 'm1', subject: 'Hello', classification: 'inbox', archived: false },
		{ id: 'm2', subject: 'Promo', classification: 'inbox', archived: false },
	]
	const result = applyOptimisticEmailClassification(base, [
		{
			orgSlug: 'acme',
			messageId: 'm2',
			classification: 'spam',
			archived: true,
		},
	])
	expect(result[0]).toEqual(base[0])
	expect(result[1]).toEqual({
		id: 'm2',
		subject: 'Promo',
		classification: 'spam',
		archived: true,
	})
})

test('operationsRoutes defines lazy-loaded routes for all 11 operations sections', () => {
	const parent = operationsRoutes[0]
	expect(parent?.matcher).toBe(matchOrgOperationsPrefix)
	const children = parent?.children ?? []
	const paths = children.map((r) => r.path)
	for (const required of [
		'credentials',
		'secrets',
		'secret-providers',
		'integrations',
		'mcp-servers',
		'email',
		'jobs',
		'workflows',
		'webhooks',
		'execution-contexts',
		'values',
	]) {
		expect(paths).toContain(required)
	}
	for (const route of children) {
		expect(typeof route.loadComponent).toBe('function')
	}
	const credRoute = children.find((r) => r.path === 'credentials')
	expect(credRoute?.data?.['presentationSearchKeys']).toEqual(
		credentialPresentationSearchKeys,
	)
})
