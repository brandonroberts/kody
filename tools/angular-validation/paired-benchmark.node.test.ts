import { expect, test } from 'vitest'
import {
	buildAlternatingSchedule,
	computeBootstrapDeltaCi,
	computeBootstrapMedianCi,
	computeMedian,
	computeQuantile,
	formatDelta,
	formatStat,
	renderPairedBenchmarkMarkdown,
	sanitizeBenchmarkText,
	type ArmBenchmarkReport,
	type PairedBenchmarkReport,
} from './paired-benchmark.ts'

test('computeMedian and computeQuantile handle odd, even, and empty arrays', () => {
	expect(computeMedian([])).toBeNull()
	expect(computeMedian([42])).toBe(42)
	expect(computeMedian([50, 10, 30])).toBe(30)
	expect(computeMedian([40, 10, 30, 20])).toBe(25)
	expect(computeQuantile([10, 20, 30, 40, 50], 0.95)).toBeCloseTo(48, 5)
	expect(computeQuantile([], 0.5)).toBeNull()
})

test('computeBootstrapMedianCi and computeBootstrapDeltaCi are deterministic and bracket medians', () => {
	const a = [100, 102, 105, 108, 110, 112, 115]
	const b = [60, 62, 65, 68, 70, 72, 74]

	const statA1 = computeBootstrapMedianCi(a, { iterations: 1000, seed: 42 })
	const statA2 = computeBootstrapMedianCi(a, { iterations: 1000, seed: 42 })
	expect(statA1).toEqual(statA2)
	expect(statA1.n).toBe(7)
	expect(statA1.median).toBe(108)
	expect(statA1.ciLow).toBeLessThanOrEqual(statA1.median!)
	expect(statA1.ciHigh).toBeGreaterThanOrEqual(statA1.median!)

	const delta = computeBootstrapDeltaCi(a, b, { iterations: 1000, seed: 99 })
	expect(delta.deltaMedian).toBe(-40)
	expect(delta.pctChange).toBeCloseTo(-37.0, 1)
	expect(delta.ciLow).toBeLessThanOrEqual(delta.deltaMedian!)
	expect(delta.ciHigh).toBeGreaterThanOrEqual(delta.deltaMedian!)
	expect(delta.ciHigh!).toBeLessThan(0)
})

test('buildAlternatingSchedule uses counterbalanced ABBA ordering', () => {
	expect(buildAlternatingSchedule(1)).toEqual(['A', 'B'])
	expect(buildAlternatingSchedule(2)).toEqual(['A', 'B', 'B', 'A'])
	expect(buildAlternatingSchedule(3)).toEqual(['A', 'B', 'B', 'A', 'A', 'B'])
})

test('sanitizeBenchmarkText strips local workspace, tmp paths, and ephemeral ports', () => {
	const raw =
		'Ran /home/antigravity/brandonroberts/kody vs /tmp/kody-start-baseline on http://localhost:41234 and http://127.0.0.1:9876'
	const clean = sanitizeBenchmarkText(raw)
	expect(clean).not.toContain('/home/antigravity')
	expect(clean).not.toContain('/tmp/kody-start-baseline')
	expect(clean).not.toContain('41234')
	expect(clean).not.toContain('9876')
	expect(clean).toContain('<workspace>')
	expect(clean).toContain('<tmp>')
	expect(clean).toContain('http://localhost:<port>')
})

test('formatStat, formatDelta, and renderPairedBenchmarkMarkdown emit full paired comparison tables', () => {
	const makeStat = (samples: Array<number>) =>
		computeBootstrapMedianCi(samples, { iterations: 500, seed: 7 })

	const sA = makeStat([440, 456, 470, 452, 460])
	const sB = makeStat([260, 275, 280, 270, 268])
	expect(formatStat(sA, 'ms', 1)).toContain('456.0 ms [')
	const d = computeBootstrapDeltaCi(sA.samples, sB.samples, {
		iterations: 500,
		seed: 7,
	})
	expect(formatDelta(d, 'ms', 1)).toContain('-186.0 ms')

	const makeArm = (
		id: 'A' | 'B',
		label: string,
		branch: string,
		sha: string,
		upload: number,
		nav4x: Array<number>,
	): ArmBenchmarkReport => ({
		id,
		label,
		branch,
		gitSha: sha,
		build: {
			serverDirName: id === 'A' ? 'server' : 'ssr',
			totalUploadMiB: upload,
			gzipUploadMiB: upload / 4,
			serverEntryFile: 'index.js',
			serverEntryRawKb: 1200,
			serverEntryGzipKb: 310,
			serverTotalRawKb: 4200,
			serverTotalGzipKb: 1100,
			serverFileCount: 12,
			clientJsTotalGzipKb: 950,
			clientJsLargestChunkGzipKb: 210,
			clientJsChunkCount: 40,
			twoByteServerModulesCount: 0,
			routeClientJsGzipKb: { '/': 120.5, '/account': 145.2 },
			routeClientJsFiles: { '/': 8, '/account': 11 },
		},
		startup: {
			samples: [
				{ activeMs: 140, garbageCollectionMs: 12, idleMs: 200 },
				{ activeMs: 135, garbageCollectionMs: 11, idleMs: 195 },
				{ activeMs: 145, garbageCollectionMs: 13, idleMs: 205 },
			],
			bestOfFirst3Ms: 135,
			bestOfAllMs: 135,
			activeStats: makeStat([140, 135, 145]),
		},
		ssrRoutes: {
			'/': {
				path: '/',
				auth: false,
				statuses: [200, 200, 200],
				htmlBytesMedian: 42000,
				ttfbMs: makeStat([18, 20, 22]),
			},
			'/pricing': {
				path: '/pricing',
				auth: false,
				statuses: [200, 200, 200],
				htmlBytesMedian: 38000,
				ttfbMs: makeStat([16, 19, 21]),
			},
			'/docs': {
				path: '/docs',
				auth: false,
				statuses: [200, 200, 200],
				htmlBytesMedian: 45000,
				ttfbMs: makeStat([20, 24, 26]),
			},
			'/account': {
				path: '/account',
				auth: true,
				statuses: [200, 200, 200],
				htmlBytesMedian: 32000,
				ttfbMs: makeStat([35, 38, 41]),
			},
			'/@kody/-/overview': {
				path: '/@kody/-/overview',
				auth: true,
				statuses: [200, 200, 200],
				htmlBytesMedian: 41000,
				ttfbMs: makeStat([50, 55, 60]),
			},
			'/@kody/-/credentials': {
				path: '/@kody/-/credentials',
				auth: true,
				statuses: [200, 200, 200],
				htmlBytesMedian: 36000,
				ttfbMs: makeStat([40, 44, 48]),
			},
		},
		spaNav: {
			fromToPair: ['/@kody/-/overview', '/@kody/-/credentials'],
			cpu1xMs: makeStat([75, 80, 85]),
			cpu4xMs: makeStat(nav4x),
			transitionsChecked: 12,
			totalLoadingFlashes: 0,
		},
		hydration: {
			'/:desktop': {
				route: '/',
				profile: 'desktop',
				fcpMs: makeStat([100, 110, 120]),
				lcpMs: makeStat([140, 150, 160]),
				cls: makeStat([0, 0, 0]),
				tbtMs: makeStat([0, 5, 10]),
				timeToHydratedMs: makeStat([180, 190, 200]),
				cdpScriptDurationMs: makeStat([45, 50, 55]),
				cdpTaskDurationMs: makeStat([90, 95, 100]),
				jsGzipKb: makeStat([120.5, 120.5, 120.5]),
			},
		},
		memorySoak: {
			runs: [
				{
					transitions: 20,
					filterOperations: 10,
					baselineHeapMb: 18.2,
					midHeapMb: 18.8,
					finalHeapMb: 19.1,
					heapDeltaMb: 0.9,
					baselineDomNodes: 420,
					midDomNodes: 420,
					finalDomNodes: 420,
					domNodeDelta: 0,
				},
			],
			baselineHeapMb: makeStat([18.2]),
			finalHeapMb: makeStat([19.1]),
			heapDeltaMb: makeStat([0.9]),
			baselineDomNodes: makeStat([420]),
			finalDomNodes: makeStat([420]),
			domNodeDelta: makeStat([0]),
		},
	})

	const report: PairedBenchmarkReport = {
		timestampIso: '2026-12-07T15:00:00.000Z',
		nodeVersion: 'v26.14.0',
		npmVersion: '11.21.3',
		hostCpus: 2,
		hostMemoryGb: 7.8,
		lighthouseAvailable: false,
		rounds: 3,
		schedule: ['A', 'B', 'B', 'A', 'A', 'B'],
		startupRounds: 3,
		bootstrapIterations: 500,
		armA: makeArm(
			'A',
			'TanStack Start + Redact',
			'main',
			'486417a1acc840e95115b8201aa4b2fb2c7efbba',
			48.0,
			[440, 456, 470],
		),
		armB: makeArm(
			'B',
			'Angular v22 + AnalogJS 3.0',
			'feat/angular-port',
			'66a71a4e07c2806d4eff6bbe5e663314cf29948f',
			44.29,
			[260, 275, 280],
		),
	}

	const md = renderPairedBenchmarkMarkdown(report)
	expect(md).toContain('486417a1acc840e95115b8201aa4b2fb2c7efbba')
	expect(md).toContain('66a71a4e07c2806d4eff6bbe5e663314cf29948f')
	expect(md).toContain('Nested SPA nav (4× CPU)')
	expect(md).toContain('Memory Soak Probe')
	expect(md).toContain('`/@kody/-/credentials`')
	expect(md).not.toContain('/home/')
	expect(md).not.toContain('/tmp/')
})
