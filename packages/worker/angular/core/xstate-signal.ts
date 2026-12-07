/**
 * XState v6 Signal Adapter for Angular v22 Zoneless components.
 *
 * Wraps `xstate@6` machines (such as `#client/routes/*-state.ts`) in Angular
 * signals with automatic `DestroyRef` subscription and actor cleanup.
 */

import {
	computed,
	DestroyRef,
	inject,
	signal,
	type Signal,
} from '@angular/core'
import {
	createActor,
	type Actor,
	type ActorOptions,
	type AnyActorLogic,
	type AnyActorRef,
	type EventFrom,
	type SnapshotFrom,
} from 'xstate'
import { sendUiEvent, uiState } from '#client/ui-actor.ts'

export type InjectedActor<TLogic extends AnyActorLogic> = {
	readonly snapshot: Signal<SnapshotFrom<TLogic>>
	readonly send: Actor<TLogic>['send']
	readonly actor: Actor<TLogic>
	/** Convenience selector returning a derived Angular `Signal`. */
	readonly select: <TSelected>(
		selector: (snapshot: SnapshotFrom<TLogic>) => TSelected,
		equal?: (a: TSelected, b: TSelected) => boolean,
	) => Signal<TSelected>
	/** Explicitly stop the actor and unsubscribe (also invoked automatically on `DestroyRef`). */
	readonly stop: () => void
}

export type InjectActorDestroyTarget = {
	onDestroy: (callback: () => void) => () => void
}

/**
 * Create, start, and bind an XState v6 actor to an Angular `Signal` with
 * automatic `DestroyRef` cleanup.
 *
 * Works inside any Angular injection context (components, directives, services)
 * and also supports explicit `destroyRef` injection for unit tests.
 */
export function injectActor<TLogic extends AnyActorLogic>(
	machine: TLogic,
	options?: ActorOptions<TLogic> & { destroyRef?: InjectActorDestroyTarget },
): InjectedActor<TLogic> {
	const { destroyRef: explicitDestroyRef, ...actorOptions } = options ?? {}
	let destroyRef: InjectActorDestroyTarget | null = explicitDestroyRef ?? null
	if (!destroyRef) {
		try {
			destroyRef = inject(DestroyRef, { optional: true })
		} catch {
			// Allow invocation outside an injection context (e.g. pure unit tests).
			destroyRef = null
		}
	}

	const hasActorOptions = Object.keys(actorOptions).length > 0
	const actor = hasActorOptions
		? (
				createActor as (
					logic: TLogic,
					opts?: ActorOptions<TLogic>,
				) => Actor<TLogic>
			)(machine, actorOptions as ActorOptions<TLogic>)
		: (createActor as (logic: TLogic) => Actor<TLogic>)(machine)

	const state = signal<SnapshotFrom<TLogic>>(actor.getSnapshot())
	const subscription = actor.subscribe((nextSnapshot) => {
		state.set(nextSnapshot)
	})
	actor.start()
	// Sync snapshot once more in case entry actions mutated initial state synchronously.
	state.set(actor.getSnapshot())

	let stopped = false
	const stop = () => {
		if (stopped) return
		stopped = true
		subscription.unsubscribe()
		actor.stop()
	}

	destroyRef?.onDestroy(stop)

	const readonlySnapshot = state.asReadonly()
	const send = ((event: Parameters<Actor<TLogic>['send']>[0]) => {
		if (stopped) return
		actor.send(event)
	}) as Actor<TLogic>['send']
	return {
		snapshot: readonlySnapshot,
		send,
		actor,
		select<TSelected>(
			selector: (snapshot: SnapshotFrom<TLogic>) => TSelected,
			equal?: (a: TSelected, b: TSelected) => boolean,
		): Signal<TSelected> {
			return computed(
				() => selector(readonlySnapshot()),
				equal ? { equal } : undefined,
			)
		},
		stop,
	}
}

/**
 * Subscribe to an existing XState v6 actor ref with a selector returning a
 * fine-grained Angular `Signal`, cleaning up on `DestroyRef`.
 */
export function injectSelector<TActor extends AnyActorRef, TSelected>(
	actor: TActor,
	selector: (snapshot: SnapshotFrom<TActor>) => TSelected,
	options?: {
		equal?: (a: TSelected, b: TSelected) => boolean
		destroyRef?: InjectActorDestroyTarget
	},
): Signal<TSelected> {
	let destroyRef: InjectActorDestroyTarget | null = options?.destroyRef ?? null
	if (!destroyRef) {
		try {
			destroyRef = inject(DestroyRef, { optional: true })
		} catch {
			destroyRef = null
		}
	}

	const equal = options?.equal ?? Object.is
	const selected = signal<TSelected>(
		selector(actor.getSnapshot() as SnapshotFrom<TActor>),
		{ equal },
	)
	const subscription = actor.subscribe((snapshot) => {
		selected.set(selector(snapshot as SnapshotFrom<TActor>))
	})
	destroyRef?.onDestroy(() => subscription.unsubscribe())
	return selected.asReadonly()
}

/**
 * Convenience helper for Kody's `#client/routes/*-state.ts` UI machines that
 * follow the `#client/ui-actor.ts` `{ status, ...data }` convention.
 */
export function injectUiActor<
	TView extends { status: string },
	TLogic extends AnyActorLogic,
>(
	machine: TLogic,
	options?: ActorOptions<TLogic> & { destroyRef?: InjectActorDestroyTarget },
) {
	const injected = injectActor(machine, options)
	const view = computed<TView>(() =>
		uiState<TView>(
			injected.snapshot() as unknown as {
				value: unknown
				context: { data: object }
			},
		),
	)
	const sendEvent = (event: EventFrom<Actor<TLogic>>): boolean =>
		sendUiEvent(injected.actor, event)
	return {
		...injected,
		view,
		sendEvent,
	}
}
