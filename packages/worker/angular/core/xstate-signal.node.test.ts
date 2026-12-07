import '@angular/compiler'
import { createEnvironmentInjector, runInInjectionContext } from '@angular/core'
import { expect, test } from 'vitest'
import { loginState, type AuthFormState } from '#client/routes/login-state.ts'
import { submissionGateState } from '#client/routes/submission-gate-state.ts'
import { injectActor, injectSelector, injectUiActor } from './xstate-signal.ts'

test('xstate-signal: binds submissionGateState to reactive Angular signals and cleans up on DestroyRef', () => {
	const injector = createEnvironmentInjector([], {
		get: () => null,
	} as never)

	const result = runInInjectionContext(injector, () =>
		injectActor(submissionGateState),
	)
	const isRunning = result.select((snap) => snap.matches('running'))

	expect(result.snapshot().value).toBe('idle')
	expect(isRunning()).toBe(false)

	result.send({ type: 'SUBMIT' })
	expect(result.snapshot().value).toBe('running')
	expect(isRunning()).toBe(true)

	result.send({ type: 'SETTLED' })
	expect(result.snapshot().value).toBe('idle')
	expect(isRunning()).toBe(false)

	// DestroyRef cleanup stops the actor and unsubscribes signal updates.
	injector.destroy()
	expect(result.actor.getSnapshot().status).toBe('stopped')
	result.send({ type: 'SUBMIT' })
	expect(result.snapshot().value).toBe('idle')
})

test('xstate-signal: works with Kody UI machines (#client/routes/login-state.ts) via injectUiActor and injectSelector', () => {
	const destroyCallbacks: Array<() => void> = []
	const fakeDestroyRef = {
		onDestroy(cb: () => void) {
			destroyCallbacks.push(cb)
			return () => {}
		},
	}

	const login = injectUiActor<AuthFormState, typeof loginState>(loginState, {
		destroyRef: fakeDestroyRef,
	})
	const statusSignal = injectSelector(login.actor, (snap) => snap.value, {
		destroyRef: fakeDestroyRef,
	})

	expect(login.view()).toEqual({ status: 'idle' })
	expect(statusSignal()).toBe('idle')

	expect(
		login.sendEvent({
			type: 'SUBMIT',
			requestId: 'req-1',
			data: {},
		}),
	).toBe(true)
	expect(login.view()).toEqual({ status: 'submitting' })
	expect(statusSignal()).toBe('submitting')

	// Stale requestId is ignored by machine guard.
	login.sendEvent({
		type: 'RESPONSE_ERROR',
		requestId: 'req-stale',
		data: { message: 'Stale failure' },
	})
	expect(login.view()).toEqual({ status: 'submitting' })

	// Matching requestId transitions to error with message payload.
	login.sendEvent({
		type: 'RESPONSE_ERROR',
		requestId: 'req-1',
		data: { message: 'Invalid credentials' },
	})
	expect(login.view()).toEqual({
		status: 'error',
		message: 'Invalid credentials',
	})

	for (const cb of destroyCallbacks) cb()
	expect(login.actor.getSnapshot().status).toBe('stopped')
})
