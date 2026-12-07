import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	inject,
	signal,
} from '@angular/core'
import {
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodyRecordTableComponent,
	KodyRouteErrorPageComponent,
	KodyStackComponent,
	type RecordTableColumn,
	type RecordTableRow,
} from '#angular/components/index.ts'
import {
	DocumentHeadService,
	injectMatchedPageScope,
	injectPageQuery,
} from '#angular/core/index.ts'
import { orgSkillsQuery, type OrgSkillItem } from './workspace-rpc.ts'

/**
 * Org Skills Dashboard (`/@<orgSlug>/-/skills`) with search filter, version
 * inspection, and skill revision history panel.
 */
@Component({
	selector: 'kody-workspace-skills-page',
	imports: [
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodyRecordTableComponent,
		KodyRouteErrorPageComponent,
		KodyStackComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		@if (skillsQuery.error(); as err) {
			<kody-route-error-page [error]="err" [orgSlug]="orgSlug()" />
		} @else {
			<kody-stack gap="lg" data-testid="workspace-skills-page">
				<header class="kody-page-header">
					<span class="kody-page-eyebrow">@{{ orgSlug() }}</span>
					<h1 class="kody-page-title">Skills</h1>
					<p class="kody-page-description">
						Agent skills installed and available in @{{ orgSlug() }}.
					</p>
				</header>

				@if (skillsQuery.isPending()) {
					<kody-loading-indicator label="Loading skills" />
				} @else {
					<kody-record-table
						ariaLabel="Organization skills"
						mode="expand"
						[columns]="columns"
						[rows]="rows()"
						[selectedId]="selectedSkillId()"
						[hasRecord]="selectedSkill() !== null"
						[countLabel]="countLabel()"
						emptyLabel="No skills available in this workspace yet."
						(navigated)="selectSkill($event)"
					>
						<div kodyRecordTableToolbar style="flex: 1 1 14rem; min-width: 0;">
							<kody-input
								type="search"
								size="sm"
								background="canvas"
								ariaLabel="Filter skills"
								placeholder="Filter skills..."
								[(value)]="filterText"
							/>
						</div>
						@if (selectedSkill(); as skill) {
							<div kodyRecordTableRecord>
								<kody-stack gap="md">
									<kody-inline justify="between" gap="sm">
										<h2 class="kody-card-title">
											{{ skill.title ?? skill.name }}
										</h2>
										@if (skill.version) {
											<kody-badge tone="accent"
												>v{{ skill.version }}</kody-badge
											>
										}
									</kody-inline>
									@if (skill.description) {
										<p class="kody-description">{{ skill.description }}</p>
									}
									@if (skill.history && skill.history.length > 0) {
										<kody-stack gap="xs">
											<h3 class="kody-section-title">Revision history</h3>
											@for (rev of skill.history; track rev.version) {
												<div class="kody-inset-card">
													<kody-inline justify="between" gap="sm">
														<strong>v{{ rev.version }}</strong>
														<span class="kody-description">{{
															rev.updatedAt ?? ''
														}}</span>
													</kody-inline>
													@if (rev.summary) {
														<p class="kody-description">{{ rev.summary }}</p>
													}
												</div>
											}
										</kody-stack>
									}
									<kody-inline gap="sm">
										<kody-button
											type="button"
											variant="secondary"
											size="sm"
											(clicked)="selectedSkillId.set(null)"
										>
											Close details
										</kody-button>
									</kody-inline>
								</kody-stack>
							</div>
						}
					</kody-record-table>
				}
			</kody-stack>
		}
	`,
})
export class WorkspaceSkillsPageComponent {
	private readonly scope = injectMatchedPageScope()
	private readonly headService = inject(DocumentHeadService)

	protected readonly orgSlug = computed(() => this.scope().orgSlug ?? '')
	protected readonly actorKey = computed(() => this.scope().actorKey)

	protected readonly filterText = signal<string>('')
	protected readonly selectedSkillId = signal<string | null>(null)

	protected readonly columns: ReadonlyArray<RecordTableColumn> = [
		{ key: 'name', label: 'Skill', primary: true },
		{ key: 'source', label: 'Source' },
		{ key: 'version', label: 'Version', align: 'end' },
	]

	protected readonly skillsQuery = injectPageQuery(() =>
		orgSkillsQuery(this.actorKey(), { orgSlug: this.orgSlug() }),
	)

	protected readonly filteredSkills = computed<ReadonlyArray<OrgSkillItem>>(
		() => {
			const q = this.filterText().trim().toLowerCase()
			const all = this.skillsQuery.data()?.skills ?? []
			if (!q) return all
			return all.filter(
				(s) =>
					s.name.toLowerCase().includes(q) ||
					(s.title ?? '').toLowerCase().includes(q) ||
					(s.description ?? '').toLowerCase().includes(q),
			)
		},
	)

	protected readonly rows = computed<ReadonlyArray<RecordTableRow>>(() =>
		this.filteredSkills().map((skill) => ({
			id: skill.id ?? skill.name,
			href: `/@${encodeURIComponent(this.orgSlug())}/-/skills`,
			cells: {
				name: skill.title ?? skill.name,
				source: skill.source ?? 'workspace',
				version: skill.version ? `v${skill.version}` : '—',
			},
		})),
	)

	protected readonly selectedSkill = computed(() => {
		const id = this.selectedSkillId()
		if (!id) return null
		return this.filteredSkills().find((s) => (s.id ?? s.name) === id) ?? null
	})

	protected readonly countLabel = computed(() => {
		const n = this.rows().length
		return `${n} ${n === 1 ? 'skill' : 'skills'}`
	})

	constructor() {
		effect(() => {
			this.headService.applyHead({
				title: `Skills · @${this.orgSlug()} | Kody`,
			})
		})
	}

	protected selectSkill(id: string): void {
		this.selectedSkillId.update((current) => (current === id ? null : id))
	}
}
