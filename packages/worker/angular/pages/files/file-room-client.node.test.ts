import '@angular/compiler'
import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate } from 'y-protocols/awareness'
import * as syncProtocol from 'y-protocols/sync'
import { encodeCollaborationBytes } from '#universal/file-collaboration.ts'
import {
	AngularFileRoomClient,
	buildFileSessionWebSocketUrl,
	computeReconnectDelayMs,
	decodeSyncFrame,
	dedupePresenceSessions,
	encodePresenceAwarenessUpdate,
	encodeSyncStep1Frame,
	encodeSyncUpdateFrame,
	readPresenceCursor,
} from './file-room-client.ts'

test('Yjs sync framing round-trips sync step-1 and incremental updates between two docs', () => {
	const docA = new Y.Doc()
	const docB = new Y.Doc()
	docA.getText('content').insert(0, 'Hello Kody')

	const step1FromB = encodeSyncStep1Frame(docB)
	const responseFromA = decodeSyncFrame(step1FromB, docA)
	expect(responseFromA.messageType).toBe(syncProtocol.messageYjsSyncStep1)
	expect(responseFromA.reply).not.toBeNull()

	const applyToB = decodeSyncFrame(responseFromA.reply!, docB)
	expect(applyToB.messageType).toBe(syncProtocol.messageYjsSyncStep2)
	expect(docB.getText('content').toString()).toBe('Hello Kody')

	const capturedUpdates: Array<Uint8Array> = []
	docA.on('update', (update) => capturedUpdates.push(update))
	docA.getText('content').insert(10, ' Angular!')
	expect(capturedUpdates).toHaveLength(1)

	const updateFrame = encodeSyncUpdateFrame(capturedUpdates[0]!)
	const applyUpdate = decodeSyncFrame(updateFrame, docB)
	expect(applyUpdate.messageType).toBe(syncProtocol.messageYjsUpdate)
	expect(docB.getText('content').toString()).toBe('Hello Kody Angular!')

	docA.destroy()
	docB.destroy()
})

test('presence awareness encoding deduplicates sessions by freshest lastSeen', () => {
	const doc = new Y.Doc()
	const awareness = new Awareness(doc)
	const deduped = dedupePresenceSessions([
		{
			sessionId: '550e8400-e29b-41d4-a716-446655440010',
			actor: {
				id: 'actor-1',
				personId: 'person-1',
				name: 'Alice',
				kind: 'person',
				profileId: null,
				runId: null,
			},
			lastSeen: 100,
			state: 'viewing',
		},
		{
			sessionId: '550e8400-e29b-41d4-a716-446655440010',
			actor: {
				id: 'actor-1',
				personId: 'person-1',
				name: 'Alice',
				kind: 'person',
				profileId: null,
				runId: null,
			},
			lastSeen: 250,
			state: 'editing',
			selection: {
				anchor: '{"type":"block","offset":1}',
				head: '{"type":"block","offset":4}',
			},
		},
	])

	expect(deduped).toHaveLength(1)
	expect(deduped[0]?.state).toBe('editing')

	const encoded = encodePresenceAwarenessUpdate(
		awareness,
		deduped,
		'local-session-id',
		doc.clientID,
		500,
	)
	applyAwarenessUpdate(awareness, encoded, 'remote')

	const states = Array.from(awareness.getStates().values())
	expect(
		states.some(
			(state) => (state as { user?: { name?: string } }).user?.name === 'Alice',
		),
	).toBe(true)

	awareness.destroy()
	doc.destroy()
})

test('file room helpers compute exponential reconnect backoff, WS URLs, and cursor parsing', () => {
	expect(computeReconnectDelayMs(0)).toBe(500)
	expect(computeReconnectDelayMs(1)).toBe(1000)
	expect(computeReconnectDelayMs(2)).toBe(2000)
	expect(computeReconnectDelayMs(10)).toBe(10_000)

	expect(
		buildFileSessionWebSocketUrl(
			'https://kody.codes',
			'https:',
			'acme',
			'file-1',
			'sess-1',
		),
	).toBe('wss://kody.codes/file-session/acme/file-1?session=sess-1')

	expect(
		buildFileSessionWebSocketUrl(
			'http://localhost:5173',
			'http:',
			'acme',
			'file-1',
			'sess-1',
		),
	).toBe('ws://localhost:5173/file-session/acme/file-1?session=sess-1')

	expect(
		readPresenceCursor({ anchor: '{"pos":1}', head: '{"pos":2}' }),
	).toEqual({ anchor: { pos: 1 }, head: { pos: 2 } })
	expect(readPresenceCursor({ anchor: 'bad-json', head: '{}' })).toBeNull()
})

test('AngularFileRoomClient updates signals on snapshot and forbidden server messages', () => {
	const sourceDoc = new Y.Doc()
	sourceDoc.getText('body').insert(0, 'Initial snapshot')
	const encodedState = encodeCollaborationBytes(
		Y.encodeStateAsUpdate(sourceDoc),
	)

	const client = new AngularFileRoomClient({
		orgSlug: 'acme',
		fileId: '550e8400-e29b-41d4-a716-446655440001',
		personId: 'person-1',
	})

	expect(client.status()).toBe('connecting')
	expect(client.ready()).toBe(false)

	client.receiveServerMessage({
		type: 'snapshot',
		snapshot: {
			commentCursors: {},
			nextCursor: null,
			notifications: [],
			state: encodedState,
			revisionId: '550e8400-e29b-41d4-a716-446655440002',
			sequence: 1,
			threads: [],
			comments: [],
			recent: [],
			presence: [],
			actor: {
				id: 'actor-1',
				personId: 'person-1',
				name: 'Alice',
				kind: 'person',
				profileId: null,
				runId: null,
			},
			access: { read: true, write: true, comment: true, manage: true },
		},
	})

	expect(client.ready()).toBe(true)
	expect(client.status()).toBe('saved')
	expect(client.doc.getText('body').toString()).toBe('Initial snapshot')

	client.receiveServerMessage({
		type: 'error',
		code: 'forbidden',
		message: 'Access revoked',
	})
	expect(client.status()).toBe('forbidden')
	expect(client.message()).toBe('Access revoked')

	client.dispose()
	sourceDoc.destroy()
})
