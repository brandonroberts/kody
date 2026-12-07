import {
	ChangeDetectionStrategy,
	Component,
	computed,
	effect,
	input,
	output,
	signal,
} from '@angular/core'
import {
	KodyAlertComponent,
	KodyBadgeComponent,
	KodyButtonComponent,
	KodyCopyTextButtonComponent,
	KodyDialogActionsComponent,
	KodyDialogComponent,
	KodyFieldComponent,
	KodyInlineComponent,
	KodyInputComponent,
	KodyLoadingIndicatorComponent,
	KodySelectComponent,
	KodyStackComponent,
	KodySwitchComponent,
	KodyTabComponent,
	KodyTabListComponent,
	KodyTabPanelComponent,
	KodyTabsComponent,
} from '#angular/components/index.ts'
import { injectRpcCaller } from '#angular/core/index.ts'
import {
	filePermissionOptions,
	type FilePermission,
} from '#universal/file-permissions.ts'
import type { FileMetadata } from '#universal/files.ts'
import {
	callFilesRpc,
	changeFileCollaboratorRpc,
	manageWorkspaceFileRpc,
	readFilePermissionsRpc,
	revokeFileInvitationRpc,
	setFilePublicLinkRpc,
	shareFileRpc,
	type FileCollaboratorGrant,
	type FilePermissionsPayload,
} from './files-rpc.ts'

type AccessPreset = 'read' | 'contribute' | 'manage'

@Component({
	selector: 'kody-file-permissions-dialog',
	imports: [
		KodyAlertComponent,
		KodyBadgeComponent,
		KodyButtonComponent,
		KodyCopyTextButtonComponent,
		KodyDialogActionsComponent,
		KodyDialogComponent,
		KodyFieldComponent,
		KodyInlineComponent,
		KodyInputComponent,
		KodyLoadingIndicatorComponent,
		KodySelectComponent,
		KodyStackComponent,
		KodySwitchComponent,
		KodyTabComponent,
		KodyTabListComponent,
		KodyTabPanelComponent,
		KodyTabsComponent,
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	styles: `
		.perm-row {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			align-items: center;
			gap: var(--spacing-sm, 0.75rem);
			padding: 0.5rem 0;
			border-bottom: 1px solid var(--color-border-subtle);
		}
		.perm-row:last-child {
			border-bottom: 0;
		}
		.perm-name {
			font-weight: 600;
			font-size: 0.875rem;
		}
		.perm-sub {
			font-size: 0.78rem;
			color: var(--color-text-muted);
		}
		.perm-custom-grid {
			display: flex;
			flex-wrap: wrap;
			gap: 0.625rem;
			padding: 0.5rem 0;
		}
		.perm-check-label {
			display: inline-flex;
			align-items: center;
			gap: 0.35rem;
			font-size: 0.8125rem;
		}
		.perm-link-box {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--spacing-xs, 0.5rem);
			padding: 0.5rem 0.75rem;
			border: 1px solid var(--color-border);
			border-radius: 0.5rem;
			background: var(--color-background);
			font-family: var(--font-mono, monospace);
			font-size: 0.8rem;
			word-break: break-all;
		}
	`,
	template: `
		<kody-dialog
			[open]="open()"
			size="lg"
			[title]="'Share “' + (file()?.name ?? 'File') + '”'"
			description="Manage workspace access, member permissions, invite links, and public sharing."
			[dismissOnOutsideClick]="true"
			(closed)="closed.emit()"
		>
			<kody-stack gap="md">
				@if (statusMessage(); as msg) {
					<kody-alert [tone]="statusAlertTone()">{{ msg }}</kody-alert>
				}

				@if (loading()) {
					<kody-loading-indicator label="Loading access settings…" />
				} @else {
					<kody-tabs
						[activeTab]="activeTab()"
						(activeTabChange)="activeTab.set($event)"
						size="md"
					>
						<kody-tab-list ariaLabel="Sharing settings">
							<kody-tab name="people">People & Access</kody-tab>
							<kody-tab name="public">Public Link</kody-tab>
						</kody-tab-list>

						<kody-tab-panel name="people">
							<kody-stack gap="md">
								<kody-field
									label="Workspace access policy"
									description="Inherited files follow their parent folder. Restricted files are visible only to explicit collaborators."
								>
									<kody-select
										ariaLabel="Access policy"
										[value]="accessMode()"
										[disabled]="busy()"
										(valueChange)="updateAccessMode($event)"
									>
										<option value="inherit">
											Inherit from workspace / parent
										</option>
										<option value="restricted">
											Restricted to specific people
										</option>
									</kody-select>
								</kody-field>

								<kody-field
									label="Invite by username or email"
									description="Creates a direct collaborator grant or shareable invite link."
								>
									<kody-inline gap="xs" align="center">
										<kody-input
											placeholder="teammate@example.com or @username"
											ariaLabel="Recipient email or username"
											[value]="inviteRecipient()"
											(valueChange)="inviteRecipient.set($event)"
										/>
										<kody-select
											ariaLabel="Invite permission preset"
											[value]="invitePreset()"
											(valueChange)="setInvitePreset($event)"
										>
											<option value="read">Can view</option>
											<option value="contribute">Can edit</option>
											<option value="manage">Can manage</option>
										</kody-select>
										<kody-button
											size="sm"
											variant="primary"
											[disabled]="!inviteRecipient().trim() || busy()"
											[pending]="busy()"
											(clicked)="sendInvite()"
										>
											Share
										</kody-button>
									</kody-inline>
								</kody-field>

								@if (generatedInviteUrl(); as inviteUrl) {
									<div class="perm-link-box">
										<span>{{ inviteUrl }}</span>
										<kody-copy-text-button
											[value]="inviteUrl"
											idleLabel="Copy invite link"
											variant="secondary"
											size="sm"
										/>
									</div>
								}

								@if (collaborators().length > 0) {
									<div>
										<div class="perm-name">Direct collaborators</div>
										@for (grant of collaborators(); track grant.id) {
											<div class="perm-row">
												<div>
													<div class="perm-name">
														{{ grant.label }}
														<kody-badge tone="neutral">{{
															grant.kind
														}}</kody-badge>
													</div>
													@if (grant.secondaryLabel) {
														<div class="perm-sub">
															{{ grant.secondaryLabel }}
														</div>
													}
												</div>
												<kody-inline gap="xs" align="center">
													<kody-select
														[ariaLabel]="'Permissions for ' + grant.label"
														[value]="grant.preset ?? 'custom'"
														[disabled]="busy()"
														(valueChange)="updateGrantPreset(grant, $event)"
													>
														<option value="read">Can view</option>
														<option value="contribute">Can edit</option>
														<option value="manage">Can manage</option>
														<option value="custom">Custom</option>
													</kody-select>
													<kody-button
														size="xs"
														variant="ghost"
														[disabled]="busy()"
														(clicked)="removeGrant(grant)"
													>
														Remove
													</kody-button>
												</kody-inline>
											</div>

											@if (editingCustomGrantId() === grant.id) {
												<div class="perm-custom-grid">
													@for (
														opt of permissionOptions;
														track opt.permission
													) {
														<label class="perm-check-label">
															<input
																type="checkbox"
																[checked]="
																	customPermissions().includes(opt.permission)
																"
																(change)="
																	toggleCustomPermission(opt.permission)
																"
															/>
															{{ opt.label }}
														</label>
													}
													<kody-button
														size="xs"
														variant="primary"
														[disabled]="
															!customPermissions().includes('file:read') ||
															busy()
														"
														(clicked)="saveCustomPermissions(grant)"
													>
														Save custom
													</kody-button>
												</div>
											}
										}
									</div>
								}

								@if (pendingInvites().length > 0) {
									<div>
										<div class="perm-name">Pending invitations</div>
										@for (invite of pendingInvites(); track invite.id) {
											<div class="perm-row">
												<div>
													<div class="perm-name">
														{{
															invite.inviteeEmail ||
																invite.inviteeUsername ||
																'Invite link'
														}}
													</div>
													<div class="perm-sub">
														Role: {{ invite.preset || 'read' }}
													</div>
												</div>
												<kody-button
													size="xs"
													variant="danger"
													[disabled]="busy()"
													(clicked)="revokeInvite(invite.id)"
												>
													Revoke
												</kody-button>
											</div>
										}
									</div>
								}
							</kody-stack>
						</kody-tab-panel>

						<kody-tab-panel name="public">
							<kody-stack gap="md">
								<kody-inline justify="between" align="center" gap="md">
									<div>
										<div class="perm-name">Public share link</div>
										<div class="perm-sub">
											Anyone with this link can view this file or folder without
											signing in.
										</div>
									</div>
									<kody-switch
										[checked]="publicLinkEnabled()"
										[disabled]="busy()"
										ariaLabel="Enable public share link"
										(checkedChange)="togglePublicLink($event)"
									/>
								</kody-inline>

								@if (publicLinkUrl(); as url) {
									<div class="perm-link-box">
										<span>{{ url }}</span>
										<kody-copy-text-button
											[value]="url"
											idleLabel="Copy link"
											variant="primary"
											size="sm"
										/>
									</div>
								}

								@if (permissionsData()?.publicVia; as via) {
									<kody-alert tone="info">
										This item is also publicly reachable through parent folder
										“{{ via.name }}”.
									</kody-alert>
								}
							</kody-stack>
						</kody-tab-panel>
					</kody-tabs>
				}

				<kody-dialog-actions>
					<kody-button variant="secondary" size="sm" (clicked)="closed.emit()">
						Done
					</kody-button>
				</kody-dialog-actions>
			</kody-stack>
		</kody-dialog>
	`,
})
export class FilePermissionsDialogComponent {
	private readonly rpc = injectRpcCaller()

	readonly open = input.required<boolean>()
	readonly orgSlug = input.required<string>()
	readonly file = input<FileMetadata | null>(null)

	readonly closed = output<void>()
	readonly changed = output<void>()

	protected readonly permissionOptions = filePermissionOptions
	protected readonly activeTab = signal('people')
	protected readonly loading = signal(false)
	protected readonly busy = signal(false)
	protected readonly statusMessage = signal('')
	protected readonly statusTone = signal<
		'info' | 'success' | 'warning' | 'danger'
	>('info')
	protected readonly statusAlertTone = computed<'info' | 'error'>(() =>
		this.statusTone() === 'danger' || this.statusTone() === 'warning'
			? 'error'
			: 'info',
	)
	protected readonly permissionsData = signal<FilePermissionsPayload | null>(
		null,
	)

	protected readonly inviteRecipient = signal('')
	protected readonly invitePreset = signal<AccessPreset>('read')
	protected readonly generatedInviteUrl = signal<string | null>(null)
	protected readonly editingCustomGrantId = signal<string | null>(null)
	protected readonly customPermissions = signal<Array<FilePermission>>([
		'file:read',
	])

	protected readonly accessMode = computed(
		() =>
			this.permissionsData()?.file.accessMode ??
			this.file()?.accessMode ??
			'inherit',
	)
	protected readonly collaborators = computed(
		() => this.permissionsData()?.direct?.collaborators ?? [],
	)
	protected readonly pendingInvites = computed(
		() => this.permissionsData()?.invites ?? [],
	)
	protected readonly publicLinkEnabled = computed(
		() => this.permissionsData()?.publicLink?.enabled ?? false,
	)
	protected readonly publicLinkUrl = computed(
		() => this.permissionsData()?.publicLink?.url ?? null,
	)

	constructor() {
		effect(() => {
			if (!this.open()) return
			const target = this.file()
			if (!target) return
			void this.loadPermissions(target.id)
		})
	}

	private async loadPermissions(fileId: string): Promise<void> {
		this.loading.set(true)
		this.statusMessage.set('')
		try {
			const result = await callFilesRpc(this.rpc, readFilePermissionsRpc, {
				orgSlug: this.orgSlug(),
				fileId,
			})
			this.permissionsData.set(result)
		} catch (error) {
			this.statusTone.set('warning')
			this.statusMessage.set(
				error instanceof Error
					? error.message
					: 'Could not load sharing details.',
			)
		} finally {
			this.loading.set(false)
		}
	}

	protected setInvitePreset(value: string): void {
		if (value === 'read' || value === 'contribute' || value === 'manage') {
			this.invitePreset.set(value)
		}
	}

	protected async updateAccessMode(nextMode: string): Promise<void> {
		const target = this.file()
		if (!target || (nextMode !== 'inherit' && nextMode !== 'restricted')) {
			return
		}
		this.busy.set(true)
		this.statusMessage.set('')
		try {
			await callFilesRpc(this.rpc, manageWorkspaceFileRpc, {
				orgSlug: this.orgSlug(),
				input: {
					file_id: target.id,
					operation_id: crypto.randomUUID(),
					expected_version: target.metadataVersion ?? 0,
					action: 'access',
					access_mode: nextMode,
				},
			})
			this.statusTone.set('success')
			this.statusMessage.set(`Access policy set to ${nextMode}.`)
			this.changed.emit()
			await this.loadPermissions(target.id)
		} catch (error) {
			this.statusTone.set('danger')
			this.statusMessage.set(
				error instanceof Error
					? error.message
					: 'Failed to update access policy.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected async sendInvite(): Promise<void> {
		const target = this.file()
		const recipient = this.inviteRecipient().trim()
		if (!target || !recipient) return
		this.busy.set(true)
		this.statusMessage.set('')
		try {
			const res = await callFilesRpc(this.rpc, shareFileRpc, {
				orgSlug: this.orgSlug(),
				fileId: target.id,
				recipient,
				preset: this.invitePreset(),
			})
			if (res.inviteUrl) this.generatedInviteUrl.set(res.inviteUrl)
			this.inviteRecipient.set('')
			this.statusTone.set(res.ok ? 'success' : 'warning')
			this.statusMessage.set(res.message ?? 'Invitation sent.')
			this.changed.emit()
			await this.loadPermissions(target.id)
		} catch (error) {
			this.statusTone.set('danger')
			this.statusMessage.set(
				error instanceof Error ? error.message : 'Failed to share file.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected async updateGrantPreset(
		grant: FileCollaboratorGrant,
		value: string,
	): Promise<void> {
		if (value === 'custom') {
			this.editingCustomGrantId.set(grant.id)
			this.customPermissions.set(
				grant.permissions.length > 0 ? [...grant.permissions] : ['file:read'],
			)
			return
		}
		if (value !== 'read' && value !== 'contribute' && value !== 'manage') return
		const target = this.file()
		if (!target) return
		this.busy.set(true)
		try {
			await callFilesRpc(this.rpc, changeFileCollaboratorRpc, {
				orgSlug: this.orgSlug(),
				fileId: target.id,
				subjectType: grant.subjectType,
				subjectId: grant.subjectId,
				action: 'set',
				preset: value,
			})
			this.editingCustomGrantId.set(null)
			this.changed.emit()
			await this.loadPermissions(target.id)
		} catch (error) {
			this.statusTone.set('danger')
			this.statusMessage.set(
				error instanceof Error
					? error.message
					: 'Failed to update collaborator.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected toggleCustomPermission(permission: FilePermission): void {
		this.customPermissions.update((list) =>
			list.includes(permission)
				? list.filter((item) => item !== permission)
				: [...list, permission],
		)
	}

	protected async saveCustomPermissions(
		grant: FileCollaboratorGrant,
	): Promise<void> {
		const target = this.file()
		if (!target) return
		this.busy.set(true)
		try {
			await callFilesRpc(this.rpc, changeFileCollaboratorRpc, {
				orgSlug: this.orgSlug(),
				fileId: target.id,
				subjectType: grant.subjectType,
				subjectId: grant.subjectId,
				action: 'set',
				permissions: this.customPermissions(),
			})
			this.editingCustomGrantId.set(null)
			this.changed.emit()
			await this.loadPermissions(target.id)
		} catch (error) {
			this.statusTone.set('danger')
			this.statusMessage.set(
				error instanceof Error
					? error.message
					: 'Failed to save custom permissions.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected async removeGrant(grant: FileCollaboratorGrant): Promise<void> {
		const target = this.file()
		if (!target) return
		this.busy.set(true)
		try {
			await callFilesRpc(this.rpc, changeFileCollaboratorRpc, {
				orgSlug: this.orgSlug(),
				fileId: target.id,
				subjectType: grant.subjectType,
				subjectId: grant.subjectId,
				action: 'remove',
			})
			this.changed.emit()
			await this.loadPermissions(target.id)
		} catch (error) {
			this.statusTone.set('danger')
			this.statusMessage.set(
				error instanceof Error
					? error.message
					: 'Failed to remove collaborator.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected async revokeInvite(inviteId: string): Promise<void> {
		const target = this.file()
		if (!target) return
		this.busy.set(true)
		try {
			await callFilesRpc(this.rpc, revokeFileInvitationRpc, {
				orgSlug: this.orgSlug(),
				fileId: target.id,
				inviteId,
			})
			this.changed.emit()
			await this.loadPermissions(target.id)
		} catch (error) {
			this.statusTone.set('danger')
			this.statusMessage.set(
				error instanceof Error ? error.message : 'Failed to revoke invitation.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected async togglePublicLink(enabled: boolean): Promise<void> {
		const target = this.file()
		if (!target) return
		this.busy.set(true)
		try {
			const res = await callFilesRpc(this.rpc, setFilePublicLinkRpc, {
				orgSlug: this.orgSlug(),
				fileId: target.id,
				enabled,
			})
			this.permissionsData.update((current) =>
				current ? { ...current, publicLink: res } : current,
			)
			this.statusTone.set('success')
			this.statusMessage.set(
				res.enabled
					? 'Public share link enabled.'
					: 'Public share link disabled.',
			)
			this.changed.emit()
		} catch (error) {
			this.statusTone.set('danger')
			this.statusMessage.set(
				error instanceof Error
					? error.message
					: 'Failed to update public link.',
			)
		} finally {
			this.busy.set(false)
		}
	}
}
