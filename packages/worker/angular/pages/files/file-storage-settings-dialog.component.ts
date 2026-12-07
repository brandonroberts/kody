import {
	ChangeDetectionStrategy,
	Component,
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
} from '#angular/components/index.ts'
import { injectRpcCaller } from '#angular/core/index.ts'
import type { FileStorageConfig } from '#universal/file-storage.ts'
import {
	callFilesRpc,
	readFileStorageCredentialsRpc,
	readFileStorageRpc,
	setFileStorageRpc,
	type FileStorageStatus,
} from './files-rpc.ts'

const R2_SETUP_PROMPT =
	'Help me create a private Cloudflare R2 bucket for Kody Files. Show me how to create an Object Read & Write key scoped to that bucket and find its S3 API endpoint. Use region auto.'
const S3_SETUP_PROMPT =
	'Help me create a private Amazon S3 bucket for Kody Files. Show me how to create a dedicated access key with permission to read, write, and delete objects in that bucket and find its regional HTTPS S3 endpoint and region.'

@Component({
	selector: 'kody-file-storage-settings-dialog',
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
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	template: `
		<kody-dialog
			[open]="open()"
			size="md"
			title="File storage settings"
			description="Connect an external S3-compatible bucket (Cloudflare R2 or Amazon S3) or use Kody's included storage."
			[dismissOnOutsideClick]="true"
			(closed)="closed.emit()"
		>
			<kody-stack gap="md">
				@if (errorMessage(); as err) {
					<kody-alert tone="error">{{ err }}</kody-alert>
				}
				@if (successMessage(); as msg) {
					<kody-alert tone="info">{{ msg }}</kody-alert>
				}

				@if (loading()) {
					<kody-loading-indicator label="Loading storage configuration…" />
				} @else {
					@if (status()?.active; as active) {
						<kody-alert tone="info">
							Active external bucket: <strong>{{ active.bucket }}</strong> ({{
								active.endpoint
							}}) · Region {{ active.region }}. New revisions use this bucket;
							older revisions stay in their original storage.
						</kody-alert>
						<kody-inline gap="sm">
							<kody-button
								size="sm"
								variant="secondary"
								[disabled]="busy()"
								(clicked)="useIncludedStorage()"
							>
								Switch to included storage
							</kody-button>
						</kody-inline>
					} @else {
						<kody-inline gap="xs" align="center">
							<kody-badge tone="neutral">Included storage active</kody-badge>
						</kody-inline>
					}

					@if ((status()?.providers ?? []).length > 0) {
						<kody-inline gap="xs" align="center">
							@for (provider of status()?.providers ?? []; track provider.id) {
								<kody-button
									size="xs"
									variant="secondary"
									(clicked)="selectSavedProvider(provider)"
								>
									Reconnect {{ provider.bucket }}
								</kody-button>
							}
						</kody-inline>
					}

					<kody-field label="S3 API endpoint">
						<kody-input
							type="url"
							placeholder="https://<account-id>.r2.cloudflarestorage.com"
							ariaLabel="S3 API endpoint"
							[value]="endpoint()"
							(valueChange)="endpoint.set($event)"
						/>
					</kody-field>

					<kody-field label="Bucket name">
						<kody-input
							placeholder="my-kody-files"
							ariaLabel="Bucket name"
							[value]="bucket()"
							(valueChange)="bucket.set($event)"
						/>
					</kody-field>

					<kody-field label="Region">
						<kody-input
							placeholder="auto"
							ariaLabel="Bucket region"
							[value]="region()"
							(valueChange)="region.set($event)"
						/>
					</kody-field>

					<kody-field
						label="Storage credential"
						description="Select an org credential storing JSON accessKeyId + secretAccessKey."
					>
						@if (credentials().length > 0) {
							<kody-select
								ariaLabel="Storage credential"
								[value]="credentialName()"
								(valueChange)="credentialName.set($event)"
							>
								<option value="">Choose a credential…</option>
								@for (cred of credentials(); track cred) {
									<option [value]="cred">{{ cred }}</option>
								}
							</kody-select>
						} @else {
							<kody-input
								placeholder="r2-files-credential"
								ariaLabel="Storage credential name"
								[value]="credentialName()"
								(valueChange)="credentialName.set($event)"
							/>
						}
					</kody-field>

					<kody-inline gap="xs" align="center">
						<kody-copy-text-button
							[value]="r2Prompt"
							idleLabel="Copy R2 setup prompt"
							variant="secondary"
							size="sm"
						/>
						<kody-copy-text-button
							[value]="s3Prompt"
							idleLabel="Copy S3 setup prompt"
							variant="secondary"
							size="sm"
						/>
					</kody-inline>
				}

				<kody-dialog-actions>
					<kody-button variant="ghost" size="sm" (clicked)="closed.emit()">
						Cancel
					</kody-button>
					<kody-button
						variant="primary"
						size="sm"
						[disabled]="
							busy() ||
							!endpoint().trim() ||
							!bucket().trim() ||
							!credentialName().trim()
						"
						[pending]="busy()"
						pendingLabel="Connecting…"
						(clicked)="saveConfiguration()"
					>
						Connect bucket
					</kody-button>
				</kody-dialog-actions>
			</kody-stack>
		</kody-dialog>
	`,
})
export class FileStorageSettingsDialogComponent {
	private readonly rpc = injectRpcCaller()

	readonly open = input.required<boolean>()
	readonly orgSlug = input.required<string>()

	readonly closed = output<void>()
	readonly updated = output<void>()

	protected readonly r2Prompt = R2_SETUP_PROMPT
	protected readonly s3Prompt = S3_SETUP_PROMPT

	protected readonly loading = signal(false)
	protected readonly busy = signal(false)
	protected readonly errorMessage = signal('')
	protected readonly successMessage = signal('')
	protected readonly status = signal<FileStorageStatus | null>(null)
	protected readonly credentials = signal<ReadonlyArray<string>>([])

	protected readonly endpoint = signal('')
	protected readonly bucket = signal('')
	protected readonly region = signal('auto')
	protected readonly credentialName = signal('')
	private activeConfigId: string = crypto.randomUUID()

	constructor() {
		effect(() => {
			if (!this.open()) return
			void this.loadStorage()
		})
	}

	private async loadStorage(): Promise<void> {
		this.loading.set(true)
		this.errorMessage.set('')
		this.successMessage.set('')
		try {
			const [storageStatus, credNames] = await Promise.all([
				callFilesRpc(this.rpc, readFileStorageRpc, {
					orgSlug: this.orgSlug(),
				}),
				callFilesRpc(this.rpc, readFileStorageCredentialsRpc, {
					orgSlug: this.orgSlug(),
				}).catch(() => [] as Array<string>),
			])
			this.status.set(storageStatus)
			this.credentials.set(credNames)
		} catch (error) {
			this.errorMessage.set(
				error instanceof Error
					? error.message
					: 'Could not load storage settings.',
			)
		} finally {
			this.loading.set(false)
		}
	}

	protected selectSavedProvider(provider: FileStorageConfig): void {
		this.activeConfigId = provider.id
		this.endpoint.set(provider.endpoint)
		this.bucket.set(provider.bucket)
		this.region.set(provider.region)
		this.credentialName.set(provider.credentialName)
	}

	protected async saveConfiguration(): Promise<void> {
		this.busy.set(true)
		this.errorMessage.set('')
		this.successMessage.set('')
		try {
			const next = await callFilesRpc(this.rpc, setFileStorageRpc, {
				orgSlug: this.orgSlug(),
				configuration: {
					id: this.activeConfigId,
					endpoint: this.endpoint().trim(),
					bucket: this.bucket().trim(),
					region: this.region().trim() || 'auto',
					credentialName: this.credentialName().trim(),
				},
			})
			this.status.set(next)
			this.activeConfigId = crypto.randomUUID()
			this.successMessage.set('Storage bucket connected.')
			this.updated.emit()
		} catch (error) {
			this.errorMessage.set(
				error instanceof Error
					? error.message
					: 'Could not connect storage bucket.',
			)
		} finally {
			this.busy.set(false)
		}
	}

	protected async useIncludedStorage(): Promise<void> {
		this.busy.set(true)
		this.errorMessage.set('')
		this.successMessage.set('')
		try {
			const next = await callFilesRpc(this.rpc, setFileStorageRpc, {
				orgSlug: this.orgSlug(),
				configuration: null,
			})
			this.status.set(next)
			this.successMessage.set('Switched back to included storage.')
			this.updated.emit()
		} catch (error) {
			this.errorMessage.set(
				error instanceof Error ? error.message : 'Could not switch storage.',
			)
		} finally {
			this.busy.set(false)
		}
	}
}
