import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { isExecutedDirectly } from './node-runtime.ts'

const repoRoot = fileURLToPath(new URL('..', import.meta.url))

const angularRoutesDirectory = path.join(
	'packages',
	'worker',
	'angular',
	'routes',
)
const angularHttpRoutesDirectory = path.join(
	'packages',
	'worker',
	'angular',
	'http-routes',
)

export const startRouteTreePath = path.join(
	'tools',
	'control-kody',
	'route-inventory.gen.ts',
)

export const startRouteTreeCheckPath = path.join(
	'tools',
	'control-kody',
	'route-inventory.gen.check.ts',
)

function normalizeRoutePath(raw: string): string {
	let normalized = raw.trim()
	if (!normalized.startsWith('/')) normalized = `/${normalized}`
	normalized = normalized.replaceAll(/\/+/g, '/')
	if (normalized.length > 1 && normalized.endsWith('/')) {
		normalized = normalized.slice(0, -1)
	}
	normalized = normalized
		.replace(/\/@:orgSlug(?=\/|$)/g, '/@{$orgSlug}')
		.replace(/\/@:username(?=\/|$)/g, '/@{$username}')
		.replace(/\/:([A-Za-z_][\w]*)\.(md|png|json|xml|txt)\b/g, '/{$$$1}.$2')
		.replace(/\/:([A-Za-z_][\w]*)/g, '/$$$1')
	return normalized
}

function joinRoutePrefix(prefix: string, segment: string): string {
	const cleanPrefix = prefix.replace(/\/$/, '')
	const cleanSegment = segment.replace(/^\//, '').replace(/\/$/, '')
	if (!cleanPrefix && !cleanSegment) return '/'
	if (!cleanPrefix) return `/${cleanSegment}`
	if (!cleanSegment) return cleanPrefix
	return `${cleanPrefix}/${cleanSegment}`
}

function extractStringArrayLiteral(node: ts.Expression): Array<string> | null {
	if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) {
		return extractStringArrayLiteral(node.expression)
	}
	if (
		ts.isNewExpression(node) &&
		ts.isIdentifier(node.expression) &&
		node.expression.text === 'Set' &&
		node.arguments?.[0]
	) {
		return extractStringArrayLiteral(node.arguments[0])
	}
	if (!ts.isArrayLiteralExpression(node)) return null
	const items: Array<string> = []
	for (const element of node.elements) {
		if (ts.isStringLiteralLike(element)) {
			items.push(element.text)
		}
	}
	return items
}

function getPropertyExpression(
	obj: ts.ObjectLiteralExpression,
	name: string,
): ts.Expression | undefined {
	for (const prop of obj.properties) {
		if (!ts.isPropertyAssignment(prop)) continue
		const propName =
			ts.isIdentifier(prop.name) || ts.isStringLiteralLike(prop.name)
				? prop.name.text
				: null
		if (propName === name) return prop.initializer
	}
	return undefined
}

function extractTemplateWithSingleParam(
	expr: ts.Expression,
	paramName: string,
	value: string,
): string | null {
	if (ts.isIdentifier(expr) && expr.text === paramName) return value
	if (ts.isStringLiteralLike(expr)) return expr.text
	if (ts.isTemplateExpression(expr)) {
		let result = expr.head.text
		for (const span of expr.templateSpans) {
			if (
				ts.isIdentifier(span.expression) &&
				span.expression.text === paramName
			) {
				result += value + span.literal.text
			} else {
				return null
			}
		}
		return result
	}
	return null
}

function collectMatcherRoutes(
	matcherName: string,
	stringCollections: ReadonlyMap<string, Array<string>>,
	routes: Set<string>,
): { prefix?: string } {
	switch (matcherName) {
		case 'orgWorkspacePrefixMatcher':
		case 'matchOrgOperationsPrefix':
			return { prefix: '/@{$orgSlug}/-' }
		case 'matchOrgFilesRoute':
			routes.add('/@{$orgSlug}/-/files')
			routes.add('/@{$orgSlug}/-/files/$fileId')
			return {}
		case 'orgPackageDetailMatcher': {
			const tabs = stringCollections.get('PACKAGE_DETAIL_TABS') ?? [
				'settings',
				'credentials',
				'collaborators',
				'triggers',
				'files',
				'merge-requests',
			]
			for (const tab of tabs) {
				routes.add(`/@{$username}/$kodyId/${tab}`)
			}
			routes.add('/@{$username}/$kodyId/files/$')
			return {}
		}
		case 'matchPublicProfileUrl':
			routes.add('/@{$username}')
			return {}
		case 'matchPublicPackageUrl':
			routes.add('/@{$username}/$kodyId')
			return {}
		default:
			return {}
	}
}

function walkAngularRouteArray(
	arrayExpr: ts.ArrayLiteralExpression,
	parentPrefix: string,
	stringCollections: ReadonlyMap<string, Array<string>>,
	routes: Set<string>,
) {
	for (const element of arrayExpr.elements) {
		if (ts.isSpreadElement(element)) {
			const expr = element.expression
			if (
				ts.isCallExpression(expr) &&
				ts.isPropertyAccessExpression(expr.expression) &&
				expr.expression.name.text === 'map'
			) {
				const sourceExpr = expr.expression.expression
				const items = ts.isIdentifier(sourceExpr)
					? (stringCollections.get(sourceExpr.text) ?? null)
					: extractStringArrayLiteral(sourceExpr)
				const callback = expr.arguments[0]
				if (
					items &&
					callback &&
					(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
				) {
					const param = callback.parameters[0]
					const paramName =
						param && ts.isIdentifier(param.name) ? param.name.text : null
					let bodyExpr: ts.Expression | null = null
					if (ts.isParenthesizedExpression(callback.body)) {
						bodyExpr = callback.body.expression
					} else if (!ts.isBlock(callback.body)) {
						bodyExpr = callback.body
					}
					if (paramName && bodyExpr && ts.isObjectLiteralExpression(bodyExpr)) {
						const pathExpr = getPropertyExpression(bodyExpr, 'path')
						if (pathExpr) {
							for (const item of items) {
								const expanded = extractTemplateWithSingleParam(
									pathExpr,
									paramName,
									item,
								)
								if (expanded !== null) {
									routes.add(
										normalizeRoutePath(joinRoutePrefix(parentPrefix, expanded)),
									)
								}
							}
						}
					}
				}
			}
			continue
		}

		if (!ts.isObjectLiteralExpression(element)) continue
		const pathExpr = getPropertyExpression(element, 'path')
		const matcherExpr = getPropertyExpression(element, 'matcher')
		const childrenExpr = getPropertyExpression(element, 'children')
		const redirectToExpr = getPropertyExpression(element, 'redirectTo')

		let currentPrefix = parentPrefix
		let hasConcretePath = false
		let isEmptyPathRedirect = false

		if (matcherExpr && ts.isIdentifier(matcherExpr)) {
			const result = collectMatcherRoutes(
				matcherExpr.text,
				stringCollections,
				routes,
			)
			if (result.prefix) {
				currentPrefix = result.prefix
			}
		} else if (pathExpr && ts.isStringLiteralLike(pathExpr)) {
			if (pathExpr.text === '**') continue
			if (pathExpr.text === '' && redirectToExpr) {
				isEmptyPathRedirect = true
			}
			currentPrefix = joinRoutePrefix(parentPrefix, pathExpr.text)
			hasConcretePath = true
		}

		if (childrenExpr && ts.isArrayLiteralExpression(childrenExpr)) {
			walkAngularRouteArray(
				childrenExpr,
				currentPrefix,
				stringCollections,
				routes,
			)
			if (hasConcretePath && currentPrefix !== '/' && !isEmptyPathRedirect) {
				routes.add(normalizeRoutePath(currentPrefix))
			}
		} else if (hasConcretePath && !isEmptyPathRedirect) {
			routes.add(normalizeRoutePath(currentPrefix))
		}
	}
}

function collectRoutesFromAngularRouteFile(
	sourceText: string,
	fileName: string,
	routes: Set<string>,
) {
	const sourceFile = ts.createSourceFile(
		fileName,
		sourceText,
		ts.ScriptTarget.Latest,
		true,
	)
	const stringCollections = new Map<string, Array<string>>()

	for (const statement of sourceFile.statements) {
		if (!ts.isVariableStatement(statement)) continue
		for (const decl of statement.declarationList.declarations) {
			if (!ts.isIdentifier(decl.name) || !decl.initializer) continue
			const items = extractStringArrayLiteral(decl.initializer)
			if (items && items.length > 0) {
				stringCollections.set(decl.name.text, items)
			}
		}
	}

	for (const statement of sourceFile.statements) {
		if (!ts.isVariableStatement(statement)) continue
		const isExported = statement.modifiers?.some(
			(mod) => mod.kind === ts.SyntaxKind.ExportKeyword,
		)
		if (!isExported) continue
		for (const decl of statement.declarationList.declarations) {
			if (!ts.isIdentifier(decl.name) || !decl.initializer) continue
			if (!decl.name.text.endsWith('Routes')) continue
			if (ts.isArrayLiteralExpression(decl.initializer)) {
				walkAngularRouteArray(decl.initializer, '', stringCollections, routes)
			}
		}
	}
}

function normalizeCommentRoutePattern(rawPattern: string): string {
	let route = rawPattern.trim()
	// Strip optional splat notation like `(/*relativePath)` -> `/$`
	route = route.replace(/\(\/\*[^)]+\)/g, '/$')
	// Replace `:hash.:ext` -> `{$hash}.{$ext}`
	route = route.replace(
		/:([A-Za-z_][\w]*)\.:([A-Za-z_][\w]*)/g,
		'{$$$1}.{$$$2}',
	)
	return normalizeRoutePath(route)
}

function collectRoutesFromHttpRouteFile(
	sourceText: string,
	fileName: string,
	routes: Set<string>,
) {
	const sourceFile = ts.createSourceFile(
		fileName,
		sourceText,
		ts.ScriptTarget.Latest,
		true,
	)

	// 1. Collect documented parameterized routes from `// /...` route headers
	//    immediately above regex matchers in http-routes/*.ts.
	for (const match of sourceText.matchAll(
		/^[ \t]*\/\/[ \t]*(\/[^\s]+)\r?\n[ \t]*(?:const\s+\w+\s*=\s*)?\/\^\\\//gm,
	)) {
		const rawPattern = match[1]!
		if (rawPattern.includes('*') && !rawPattern.includes('(/*')) continue
		routes.add(normalizeCommentRoutePattern(rawPattern))
	}

	// 2. Walk AST for exact `case '/...'`, `pathname === '/...'`,
	//    `pathname.startsWith('/...')`, Set of string paths, and well-known
	//    webhook/redirect regexes.
	function visit(node: ts.Node) {
		if (
			ts.isCaseClause(node) &&
			ts.isStringLiteralLike(node.expression) &&
			node.expression.text.startsWith('/')
		) {
			routes.add(normalizeRoutePath(node.expression.text))
		} else if (ts.isBinaryExpression(node)) {
			if (
				node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
				ts.isIdentifier(node.left) &&
				node.left.text === 'pathname' &&
				ts.isStringLiteralLike(node.right) &&
				node.right.text.startsWith('/')
			) {
				routes.add(normalizeRoutePath(node.right.text))
			}
		} else if (
			ts.isCallExpression(node) &&
			ts.isPropertyAccessExpression(node.expression) &&
			ts.isIdentifier(node.expression.expression) &&
			node.expression.expression.text === 'pathname' &&
			node.expression.name.text === 'startsWith' &&
			node.arguments[0] &&
			ts.isStringLiteralLike(node.arguments[0]) &&
			node.arguments[0].text.startsWith('/')
		) {
			const prefix = node.arguments[0].text.replace(/\/$/, '')
			routes.add(normalizeRoutePath(`${prefix}/$`))
		} else if (ts.isVariableDeclaration(node) && node.initializer) {
			const items = extractStringArrayLiteral(node.initializer)
			if (items) {
				for (const item of items) {
					if (item.startsWith('/')) {
						routes.add(normalizeRoutePath(item))
					}
				}
			}
		} else if (ts.isRegularExpressionLiteral(node)) {
			const text = node.text
			const unescaped = text.replaceAll('\\/', '/')
			if (unescaped.includes('/@[^/]+/webhooks/')) {
				routes.add(
					'/@{$username}/webhooks/$packageKodyId/$webhookName/$urlSecret',
				)
			} else if (unescaped.includes('/@[^/]+/-/connections')) {
				routes.add('/@{$orgSlug}/-/connections')
				routes.add('/@{$orgSlug}/-/connections/$')
			} else if (unescaped.includes('/auth/([^/]+)/callback')) {
				routes.add('/auth/$provider/callback')
			} else if (unescaped.includes('/@[^/]+/-/billing/success')) {
				routes.add('/@{$orgSlug}/-/billing/success')
			} else if (unescaped.includes('/@[^/]+/-/usage')) {
				routes.add('/@{$orgSlug}/-/usage')
			} else if (unescaped.includes('/claim/([^/]+)')) {
				routes.add('/claim/$code')
			} else if (unescaped.includes('/account/')) {
				const simple = /^\/\^\/account\/([a-z-]+)(?:\/\?)?\$/.exec(unescaped)
				if (simple) {
					routes.add(`/account/${simple[1]}`)
				}
				const nested = /^\/\^\/account\/([a-z-]+)\(\?:/.exec(unescaped)
				if (nested) {
					routes.add(`/account/${nested[1]}`)
				}
			}
		}
		ts.forEachChild(node, visit)
	}

	visit(sourceFile)
}

export async function collectAngularRouteInventory(root = repoRoot) {
	const routes = new Set<string>()

	const routeDir = path.resolve(root, angularRoutesDirectory)
	const routeFiles = (await readdir(routeDir))
		.filter((name) => name.endsWith('.routes.ts'))
		.toSorted()
	for (const file of routeFiles) {
		const content = await readFile(path.join(routeDir, file), 'utf8')
		collectRoutesFromAngularRouteFile(content, file, routes)
	}

	const httpRouteDir = path.resolve(root, angularHttpRoutesDirectory)
	const httpRouteFiles = (await readdir(httpRouteDir))
		.filter(
			(name) =>
				name.endsWith('.ts') &&
				!name.endsWith('.test.ts') &&
				name !== 'index.ts' &&
				name !== 'types.ts',
		)
		.toSorted()
	for (const file of httpRouteFiles) {
		const content = await readFile(path.join(httpRouteDir, file), 'utf8')
		collectRoutesFromHttpRouteFile(content, file, routes)
	}

	return [...routes].toSorted()
}

export function renderRouteInventorySource(
	routes: ReadonlyArray<string>,
): string {
	const lines = [
		'// Generated by `npm run routes:generate`. Do not hand-edit.',
		'// Source: packages/worker/angular/routes/*.routes.ts & packages/worker/angular/http-routes/*.ts',
		'',
		'export type FileRoutesByFullPath = {',
		...routes.map((route) => `\t'${route}': string`),
		'}',
		'',
	]
	return lines.join('\n')
}

export async function generateStartRouteTree(
	generatedRouteTree = startRouteTreePath,
) {
	const routes = await collectAngularRouteInventory(repoRoot)
	const output = renderRouteInventorySource(routes)
	await writeFile(path.resolve(repoRoot, generatedRouteTree), output, 'utf8')
	return generatedRouteTree
}

if (isExecutedDirectly(import.meta.url)) {
	await generateStartRouteTree()
}
