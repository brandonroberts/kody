import { computed, signal, type Signal } from '@angular/core'
import * as Y from 'yjs'
import * as syncProtocol from 'y-protocols/sync'
import { Awareness, applyAwarenessUpdate } from 'y-protocols/awareness'
import * as encoding from 'lib0/encoding'
import * as decoding from 'lib0/decoding'
import { actorColor, sessionNumber } from '#universal/collaboration-color.ts'
import {
	decodeCollaborationBytes,
	encodeCollaborationBytes,
	type CommentCommand,
	type FileComment,
	type FileNotification,
	type FilePresence,
	type FileThread,
	type RecentParticipant,
	type RoomClientMessage,
	type RoomServerMessage,
	type RoomSnapshot,
} from '#universal/file-collaboration.ts'
import {
	readFileCollaborationRpc,
	readFileThreadCommentsRpc,
	sendFileCommentRpc,
} from './files-rpc.ts'

export type RoomConnectionStatus =
	| 'connecting'
	| 'saved'
	| 'pending'
	| 'offline'
	| 'forbidden'
	| 'error'

export type RoomConnectionState = {
	status: RoomConnectionStatus
	ready: boolean
	locallySaved: boolean
	message: string
	snapshot: RoomSnapshot | null
}

type PersistedRoomCache = {
	state: Uint8Array
	pending: Array<[string, string]>
	comments: Array<CommentCommand>
}

export type PresenceCursor = {
	anchor: Record<string, unknown>
	head: Record<string, unknown>
}

// ---------- Pure Protocol & Framing Helpers (Node-testable) ----------

/** Compute capped exponential backoff delay in ms for WebSocket reconnects. */
export function computeReconnectDelayMs(
	attempt: number,
	baseMs = 500,
	maxMs = 10_000,
): number {
	const safeAttempt = Math.max(0, Math.floor(attempt))
	const delay = baseMs * 2 ** safeAttempt
	return Math.min(maxMs, delay)
}

/** Build the WebSocket URL for `/file-session/:orgSlug/:fileId`. */
export function buildFileSessionWebSocketUrl(
	origin: string,
	protocol: string,
	orgSlug: string,
	fileId: string,
	sessionId: string,
): string {
	const url = new URL(
		`/file-session/${encodeURIComponent(orgSlug)}/${encodeURIComponent(fileId)}`,
		origin,
	)
	url.protocol = protocol === 'https:' || protocol === 'wss:' ? 'wss:' : 'ws:'
	url.searchParams.set('session', sessionId)
	return url.toString()
}

/** Encode a Yjs sync step-1 frame using `y-protocols/sync` + `lib0/encoding`. */
export function encodeSyncStep1Frame(doc: Y.Doc): Uint8Array {
	const encoder = encoding.createEncoder()
	syncProtocol.writeSyncStep1(encoder, doc)
	return encoding.toUint8Array(encoder)
}

/** Encode a Yjs incremental update frame using `y-protocols/sync` + `lib0/encoding`. */
export function encodeSyncUpdateFrame(update: Uint8Array): Uint8Array {
	const encoder = encoding.createEncoder()
	syncProtocol.writeUpdate(encoder, update)
	return encoding.toUint8Array(encoder)
}

/**
 * Decode and apply a Yjs sync frame (`syncStep1`, `syncStep2`, or `update`)
 * against `doc`, returning the sync message type and optional reply payload.
 */
export function decodeSyncFrame(
	frame: Uint8Array,
	doc: Y.Doc,
	origin: unknown = 'remote',
): { messageType: number; reply: Uint8Array | null } {
	const decoder = decoding.createDecoder(frame)
	const replyEncoder = encoding.createEncoder()
	const messageType = syncProtocol.readSyncMessage(
		decoder,
		replyEncoder,
		doc,
		origin,
	)
	const reply =
		encoding.length(replyEncoder) > 0
			? encoding.toUint8Array(replyEncoder)
			: null
	return { messageType, reply }
}

/** Parse serialized presence selection anchors safely. */
export function readPresenceCursor(
	selection: FilePresence['selection'],
): PresenceCursor | null {
	if (!selection) return null
	try {
		const anchor = JSON.parse(selection.anchor) as unknown
		const head = JSON.parse(selection.head) as unknown
		if (!anchor || typeof anchor !== 'object' || Array.isArray(anchor)) {
			return null
		}
		if (!head || typeof head !== 'object' || Array.isArray(head)) {
			return null
		}
		return {
			anchor: anchor as Record<string, unknown>,
			head: head as Record<string, unknown>,
		}
	} catch {
		return null
	}
}

/** Deduplicate presence sessions keeping the freshest `lastSeen` entry per session. */
export function dedupePresenceSessions(
	participants: ReadonlyArray<FilePresence>,
): Array<FilePresence> {
	const sessions = new Map<string, FilePresence>()
	for (const participant of participants) {
		const previous = sessions.get(participant.sessionId)
		if (!previous || participant.lastSeen >= previous.lastSeen) {
			sessions.set(participant.sessionId, participant)
		}
	}
	return Array.from(sessions.values())
}

/**
 * Encode remote presence entries as a Yjs `Awareness` binary update payload
 * and clear departed client IDs.
 */
export function encodePresenceAwarenessUpdate(
	awareness: Awareness,
	participants: ReadonlyArray<FilePresence>,
	localSessionId: string,
	localClientId: number,
	now = Date.now(),
): Uint8Array {
	const deduped = dedupePresenceSessions(participants)
	const remote = new Map<
		number,
		{ clock: number; state: Record<string, unknown> | null }
	>()
	for (const participant of deduped) {
		if (participant.sessionId === localSessionId) continue
		const clientId = sessionNumber(participant.sessionId)
		remote.set(clientId, {
			clock: now,
			state: {
				user: {
					name: participant.actor.name,
					color: actorColor(participant.actor.id),
					sessionId: participant.sessionId,
				},
				cursor: readPresenceCursor(participant.selection),
			},
		})
	}
	for (const existingClientId of awareness.getStates().keys()) {
		if (existingClientId !== localClientId && !remote.has(existingClientId)) {
			remote.set(existingClientId, { clock: now, state: null })
		}
	}
	const encoder = encoding.createEncoder()
	encoding.writeVarUint(encoder, remote.size)
	for (const [id, entry] of remote) {
		encoding.writeVarUint(encoder, id)
		encoding.writeVarUint(encoder, entry.clock)
		encoding.writeVarString(encoder, JSON.stringify(entry.state))
	}
	return encoding.toUint8Array(encoder)
}

async function openRoomIndexedDb(): Promise<IDBDatabase | null> {
	if (typeof indexedDB === 'undefined') return null
	return new Promise<IDBDatabase>((resolve, reject) => {
		const request = indexedDB.open('kody-file-collaboration', 1)
		request.onupgradeneeded = () => {
			if (!request.result.objectStoreNames.contains('files')) {
				request.result.createObjectStore('files')
			}
		}
		request.onsuccess = () => resolve(request.result)
		request.onerror = () => reject(request.error)
	})
}

export type FileRoomClientOptions = {
	orgSlug: string
	fileId: string
	personId: string
	/** Optional WebSocket factory for tests; defaults to global `WebSocket` in browser. */
	createSocket?: (url: string) => WebSocket
}

/**
 * Signal-backed Yjs + WebSocket collaboration client for Kody workspace files.
 *
 * Connects to `/file-session/:orgSlug/:fileId?session=<sessionId>` only when
 * `start()` is invoked in a browser context (SSR-safe: never opens a socket or
 * IndexedDB on the server).
 */
export class AngularFileRoomClient {
	readonly doc = new Y.Doc()
	readonly awareness = new Awareness(this.doc)
	readonly sessionId = crypto.randomUUID()
	readonly orgSlug: string
	readonly fileId: string

	private readonly cacheKey: string
	private readonly createSocket?: (url: string) => WebSocket

	private readonly _state = signal<RoomConnectionState>({
		status: 'connecting',
		ready: false,
		locallySaved: false,
		message: '',
		snapshot: null,
	})
	private readonly _threads = signal<ReadonlyArray<FileThread>>([])
	private readonly _comments = signal<ReadonlyArray<FileComment>>([])
	private readonly _participants = signal<ReadonlyArray<FilePresence>>([])
	private readonly _recent = signal<ReadonlyArray<RecentParticipant>>([])

	readonly state: Signal<RoomConnectionState> = this._state.asReadonly()
	readonly status: Signal<RoomConnectionStatus> = computed(
		() => this._state().status,
	)
	readonly ready: Signal<boolean> = computed(() => this._state().ready)
	readonly locallySaved: Signal<boolean> = computed(
		() => this._state().locallySaved,
	)
	readonly message: Signal<string> = computed(() => this._state().message)
	readonly snapshot: Signal<RoomSnapshot | null> = computed(
		() => this._state().snapshot,
	)
	readonly notifications: Signal<ReadonlyArray<FileNotification>> = computed(
		() => this._state().snapshot?.notifications ?? [],
	)
	readonly threads: Signal<ReadonlyArray<FileThread>> =
		this._threads.asReadonly()
	readonly comments: Signal<ReadonlyArray<FileComment>> =
		this._comments.asReadonly()
	readonly participants: Signal<ReadonlyArray<FilePresence>> =
		this._participants.asReadonly()
	readonly recent: Signal<ReadonlyArray<RecentParticipant>> =
		this._recent.asReadonly()

	private pendingUpdates = new Map<string, string>()
	private pendingComments: Array<CommentCommand> = []
	private awaitingAcks = new Map<
		string,
		{ resolve: () => void; reject: (error: Error) => void }
	>()
	private socket: WebSocket | null = null
	private cacheDb: IDBDatabase | null = null
	private disposed = false
	private reconnectTimer: ReturnType<typeof setTimeout> | undefined
	private heartbeatTimer: ReturnType<typeof setInterval> | undefined
	private presenceTimer: ReturnType<typeof setTimeout> | undefined
	private persistTimer: ReturnType<typeof setTimeout> | undefined
	private reconnectAttempt = 0
	private failedConnections = 0

	constructor(options: FileRoomClientOptions) {
		this.orgSlug = options.orgSlug
		this.fileId = options.fileId
		this.cacheKey = `${options.personId}:${options.orgSlug}:${options.fileId}`
		this.createSocket = options.createSocket

		this.doc.on('update', (update: Uint8Array, origin: unknown) => {
			if (origin === 'remote' || origin === 'cache') return
			const operationId = crypto.randomUUID()
			this.pendingUpdates.set(operationId, encodeCollaborationBytes(update))
			this.patchState({
				status: this.isSocketOpen() ? 'pending' : 'offline',
			})
			void this.persistCache().then(() => this.flushPending())
		})

		this.awareness.on(
			'update',
			({
				added,
				updated,
			}: {
				added: Array<number>
				updated: Array<number>
			}) => {
				if (
					added.includes(this.doc.clientID) ||
					updated.includes(this.doc.clientID)
				) {
					this.schedulePresenceSend()
				}
			},
		)
	}

	private isSocketOpen(): boolean {
		return this.socket !== null && this.socket.readyState === WebSocket.OPEN
	}

	private patchState(patch: Partial<RoomConnectionState>): void {
		this._state.update((current) => ({ ...current, ...patch }))
	}

	/** Start IndexedDB restoration and WebSocket sync (browser-only). */
	async start(): Promise<void> {
		if (this.disposed) return
		if (typeof window === 'undefined' && !this.createSocket) return

		try {
			this.cacheDb = await openRoomIndexedDb()
			if (this.cacheDb) {
				const cached = await new Promise<PersistedRoomCache | undefined>(
					(resolve, reject) => {
						const request = this.cacheDb!.transaction('files')
							.objectStore('files')
							.get(this.cacheKey)
						request.onsuccess = () =>
							resolve(request.result as PersistedRoomCache | undefined)
						request.onerror = () => reject(request.error)
					},
				)
				if (cached && !this.disposed) {
					Y.applyUpdate(this.doc, cached.state, 'cache')
					this.pendingUpdates = new Map(cached.pending)
					this.pendingComments = [...cached.comments]
					this.patchState({ locallySaved: true })
				}
			}
		} catch {
			this.patchState({ locallySaved: false })
		}

		if (!this.disposed) {
			this.connect()
		}
	}

	private async persistCache(): Promise<void> {
		if (!this.cacheDb) return
		try {
			await new Promise<void>((resolve, reject) => {
				const tx = this.cacheDb!.transaction('files', 'readwrite')
				tx.objectStore('files').put(
					{
						state: Y.encodeStateAsUpdate(this.doc),
						pending: Array.from(this.pendingUpdates),
						comments: this.pendingComments,
					} satisfies PersistedRoomCache,
					this.cacheKey,
				)
				tx.oncomplete = () => resolve()
				tx.onerror = () => reject(tx.error)
				tx.onabort = () => reject(tx.error)
			})
			this.patchState({ locallySaved: true })
		} catch {
			this.patchState({ locallySaved: false })
		}
	}

	private schedulePersist(): void {
		if (this.persistTimer) clearTimeout(this.persistTimer)
		this.persistTimer = setTimeout(() => {
			void this.persistCache()
		}, 100)
	}

	private connect(): void {
		if (this.disposed) return
		const origin =
			typeof location !== 'undefined' ? location.origin : 'https://kody.local'
		const protocol =
			typeof location !== 'undefined' ? location.protocol : 'https:'
		const wsUrl = buildFileSessionWebSocketUrl(
			origin,
			protocol,
			this.orgSlug,
			this.fileId,
			this.sessionId,
		)
		const socket = this.createSocket
			? this.createSocket(wsUrl)
			: new WebSocket(wsUrl)
		this.socket = socket

		socket.onopen = () => {
			if (this.disposed) return
			const stateVector = encodeCollaborationBytes(
				Y.encodeStateVector(this.doc),
			)
			this.send({ type: 'sync', stateVector })
		}

		socket.onmessage = (event) => {
			if (this.disposed) return
			try {
				const raw = typeof event.data === 'string' ? event.data : ''
				if (!raw) return
				const parsed = JSON.parse(raw) as RoomServerMessage
				this.receiveServerMessage(parsed)
			} catch {
				this.patchState({
					status: 'error',
					message: 'Could not read a collaboration update.',
				})
			}
		}

		socket.onclose = (event) => {
			for (const pending of this.awaitingAcks.values()) pending.resolve()
			this.awaitingAcks.clear()
			this.awareness.setLocalStateField('cursor', null)
			if (this.disposed) return

			if (event.code === 4003) {
				this.patchState({
					status: 'forbidden',
					message: 'Your access to this file changed.',
				})
				return
			}

			this.patchState({ status: 'offline' })
			this.failedConnections += 1

			if (!this._state().ready && this.failedConnections >= 3) {
				void readFileCollaborationRpc({
					data: { orgSlug: this.orgSlug, fileId: this.fileId },
				}).then(
					(snapshot) => {
						if (!this.disposed) {
							this.receiveServerMessage({ type: 'snapshot', snapshot })
							this.patchState({ status: 'offline' })
						}
					},
					() => {
						if (!this.disposed) {
							this.patchState({
								status: 'forbidden',
								message:
									'Could not open this file. Check your access and reconnect.',
							})
						}
					},
				)
				return
			}

			const delayMs = computeReconnectDelayMs(this.reconnectAttempt)
			this.reconnectAttempt += 1
			this.reconnectTimer = setTimeout(() => this.connect(), delayMs)
		}

		socket.onerror = () => {
			if (!this.disposed) {
				this.patchState({ status: 'offline' })
			}
		}
	}

	/** Apply an incoming `RoomServerMessage` (public for deterministic tests). */
	receiveServerMessage(message: RoomServerMessage): void {
		if (message.type === 'snapshot') {
			if (message.snapshot.state) {
				Y.applyUpdate(
					this.doc,
					decodeCollaborationBytes(message.snapshot.state),
					'remote',
				)
			}
			this.reconnectAttempt = 0
			this.failedConnections = 0
			this.patchState({
				snapshot: message.snapshot,
				ready: true,
				status:
					this.pendingUpdates.size > 0 || this.pendingComments.length > 0
						? 'pending'
						: 'saved',
				message: '',
			})
			this.awareness.setLocalStateField('user', {
				name: message.snapshot.actor.name,
				color: actorColor(message.snapshot.actor.id),
			})
			this._threads.set(message.snapshot.threads)
			this._comments.set(message.snapshot.comments)
			this.applyPresence(message.snapshot.presence, message.snapshot.recent)
			this.flushPending()

			if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
			this.heartbeatTimer = setInterval(
				() => this.schedulePresenceSend(),
				15_000,
			)
			this.schedulePresenceSend()
		} else if (message.type === 'file') {
			const snap = this._state().snapshot
			if (snap) {
				this.patchState({
					snapshot: {
						...snap,
						revisionId: message.revisionId,
						sequence: message.sequence,
					},
				})
			}
		} else if (message.type === 'update') {
			const update = decodeCollaborationBytes(message.update)
			Y.applyUpdate(this.doc, update, 'remote')
			const snap = this._state().snapshot
			if (snap) {
				this.patchState({
					snapshot: {
						...snap,
						revisionId: message.revisionId,
						sequence: Math.max(snap.sequence, message.sequence),
					},
				})
			}
		} else if (message.type === 'ack') {
			this.awaitingAcks.get(message.operationId)?.resolve()
			this.awaitingAcks.delete(message.operationId)
			this.pendingUpdates.delete(message.operationId)
			this.pendingComments = this.pendingComments.filter(
				(item) => item.operationId !== message.operationId,
			)
			const snap = this._state().snapshot
			this.patchState({
				status:
					this.pendingUpdates.size > 0 || this.pendingComments.length > 0
						? 'pending'
						: 'saved',
				snapshot: snap
					? {
							...snap,
							revisionId: message.revisionId,
							sequence: message.sequence,
						}
					: null,
			})
		} else if (message.type === 'notifications') {
			const snap = this._state().snapshot
			if (snap) {
				this.patchState({
					snapshot: {
						...snap,
						notifications: message.notifications,
					},
				})
			}
		} else if (message.type === 'comments') {
			this.mergeComments(message.threads, message.comments)
			const snap = this._state().snapshot
			if (snap) {
				this.patchState({
					snapshot: {
						...snap,
						sequence: message.sequence,
						commentCursors: {
							...message.commentCursors,
							...snap.commentCursors,
						},
					},
				})
			}
		} else if (message.type === 'presence') {
			this.applyPresence(message.presence, message.recent)
		} else {
			if (message.operationId) {
				this.awaitingAcks
					.get(message.operationId)
					?.reject(new Error(message.message))
				this.awaitingAcks.delete(message.operationId)
			}
			this.patchState({
				status: message.code === 'forbidden' ? 'forbidden' : 'error',
				message: message.message,
			})
		}
		this.schedulePersist()
	}

	private applyPresence(
		participants: ReadonlyArray<FilePresence>,
		recent: ReadonlyArray<RecentParticipant>,
	): void {
		const deduped = dedupePresenceSessions(participants)
		this._participants.set(deduped)
		this._recent.set(recent)
		const encoded = encodePresenceAwarenessUpdate(
			this.awareness,
			deduped,
			this.sessionId,
			this.doc.clientID,
		)
		applyAwarenessUpdate(this.awareness, encoded, 'remote')
	}

	private schedulePresenceSend(): void {
		if (this.presenceTimer || this.disposed) return
		this.presenceTimer = setTimeout(() => {
			this.presenceTimer = undefined
			this.publishPresence()
		}, 80)
	}

	private publishPresence(): void {
		const localState = this.awareness.getLocalState() as
			| { cursor?: PresenceCursor | null }
			| null
			| undefined
		const cursor = localState?.cursor ?? null
		const hidden = typeof document !== 'undefined' && document.hidden
		this.send({
			type: 'presence',
			state: hidden ? 'idle' : cursor ? 'editing' : 'viewing',
			selection: cursor
				? {
						anchor: JSON.stringify(cursor.anchor),
						head: JSON.stringify(cursor.head),
					}
				: undefined,
		})
	}

	private send(message: RoomClientMessage): void {
		if (this.isSocketOpen()) {
			this.socket!.send(JSON.stringify(message))
		}
	}

	private flushPending(): void {
		const current = this._state()
		if (current.status === 'error' || current.status === 'forbidden') return
		if (current.snapshot?.access.write) {
			for (const [operationId, update] of this.pendingUpdates) {
				this.send({ type: 'update', operationId, update })
			}
		}
		if (current.snapshot?.access.comment) {
			for (const command of this.pendingComments) {
				this.send({ type: 'comment', command })
			}
		}
	}

	private mergeComments(
		threads: ReadonlyArray<FileThread>,
		comments: ReadonlyArray<FileComment>,
	): void {
		const threadMap = new Map<string, FileThread>()
		for (const existing of this._threads()) threadMap.set(existing.id, existing)
		for (const incoming of threads) threadMap.set(incoming.id, incoming)
		this._threads.set(Array.from(threadMap.values()))

		const commentMap = new Map<string, FileComment>()
		for (const existing of this._comments()) {
			commentMap.set(existing.id, existing)
		}
		for (const incoming of comments) commentMap.set(incoming.id, incoming)
		this._comments.set(Array.from(commentMap.values()))
	}

	async loadMoreThreads(): Promise<void> {
		const snap = this._state().snapshot
		const cursor = snap?.nextCursor
		if (!cursor || !snap) return
		const result = await readFileCollaborationRpc({
			data: { orgSlug: this.orgSlug, fileId: this.fileId, cursor },
		})
		this.mergeComments(result.threads, result.comments)
		this.patchState({
			snapshot: {
				...snap,
				nextCursor: result.nextCursor,
				commentCursors: {
					...snap.commentCursors,
					...result.commentCursors,
				},
			},
		})
	}

	async loadMoreComments(threadId: string): Promise<void> {
		const snap = this._state().snapshot
		const cursor = snap?.commentCursors[threadId]
		if (!cursor || !snap) return
		const result = await readFileThreadCommentsRpc({
			data: { orgSlug: this.orgSlug, fileId: this.fileId, threadId, cursor },
		})
		this.mergeComments([], result.comments)
		this.patchState({
			snapshot: {
				...snap,
				commentCursors: {
					...snap.commentCursors,
					[threadId]: result.nextCursor,
				},
			},
		})
	}

	async sendCommentCommand(command: CommentCommand): Promise<void> {
		if (command.kind !== 'read' && !this._state().snapshot?.access.comment) {
			throw new Error('Comment access is required.')
		}
		this.pendingComments.push(command)
		this.patchState({
			status: this.isSocketOpen() ? 'pending' : 'offline',
		})
		await this.persistCache()

		if (this.isSocketOpen()) {
			await new Promise<void>((resolve, reject) => {
				this.awaitingAcks.set(command.operationId, { resolve, reject })
				this.send({ type: 'comment', command })
			})
			return
		}

		try {
			const result = await sendFileCommentRpc({
				data: { orgSlug: this.orgSlug, fileId: this.fileId, command },
			})
			this.mergeComments(result.threads, result.comments)
			this.pendingComments = this.pendingComments.filter(
				(item) => item.operationId !== command.operationId,
			)
			await this.persistCache()
		} catch (error) {
			this.patchState({
				status: 'error',
				message:
					error instanceof Error
						? error.message
						: 'Could not send the comment.',
			})
			throw error
		}
	}

	retry(): void {
		if (this.disposed) return
		if (this.isSocketOpen()) {
			this.patchState({
				status:
					this.pendingUpdates.size > 0 || this.pendingComments.length > 0
						? 'pending'
						: 'saved',
				message: '',
			})
			this.flushPending()
			return
		}
		if (this.socket?.readyState === WebSocket.CONNECTING) return
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
		this.failedConnections = 0
		this.reconnectAttempt = 0
		this.patchState({ status: 'connecting', message: '' })
		this.connect()
	}

	dispose(): void {
		if (this.disposed) return
		this.disposed = true
		if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
		if (this.heartbeatTimer) clearInterval(this.heartbeatTimer)
		if (this.presenceTimer) clearTimeout(this.presenceTimer)
		if (this.persistTimer) clearTimeout(this.persistTimer)
		for (const pending of this.awaitingAcks.values()) pending.resolve()
		this.awaitingAcks.clear()
		void this.persistCache().finally(() => this.cacheDb?.close())
		this.socket?.close(1000)
		this.socket = null
		this.awareness.destroy()
		this.doc.destroy()
	}
}
