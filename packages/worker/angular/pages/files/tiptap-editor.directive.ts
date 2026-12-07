import { isPlatformBrowser } from '@angular/common'
import {
	afterNextRender,
	DestroyRef,
	Directive,
	ElementRef,
	inject,
	input,
	output,
	PLATFORM_ID,
	signal,
	type Signal,
} from '@angular/core'
import { Editor, type AnyExtension } from '@tiptap/core'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import StarterKit from '@tiptap/starter-kit'
import type { Awareness } from 'y-protocols/awareness'
import type * as Y from 'yjs'

export type TiptapToolbarState = {
	isBold: boolean
	isItalic: boolean
	headingLevel: 1 | 2 | 3 | null
	isBulletList: boolean
	isOrderedList: boolean
	isCodeBlock: boolean
	isBlockquote: boolean
	canUndo: boolean
	canRedo: boolean
	selectedText: string
}

export type TiptapCollaborationUser = {
	name: string
	color: string
}

const EMPTY_TOOLBAR_STATE: TiptapToolbarState = {
	isBold: false,
	isItalic: false,
	headingLevel: null,
	isBulletList: false,
	isOrderedList: false,
	isCodeBlock: false,
	isBlockquote: false,
	canUndo: false,
	canRedo: false,
	selectedText: '',
}

function readToolbarState(editor: Editor): TiptapToolbarState {
	const { from, to } = editor.state.selection
	const selectedText =
		from !== to ? editor.state.doc.textBetween(from, to, ' ').trim() : ''
	const headingLevel: 1 | 2 | 3 | null = editor.isActive('heading', {
		level: 1,
	})
		? 1
		: editor.isActive('heading', { level: 2 })
			? 2
			: editor.isActive('heading', { level: 3 })
				? 3
				: null

	return {
		isBold: editor.isActive('bold'),
		isItalic: editor.isActive('italic'),
		headingLevel,
		isBulletList: editor.isActive('bulletList'),
		isOrderedList: editor.isActive('orderedList'),
		isCodeBlock: editor.isActive('codeBlock'),
		isBlockquote: editor.isActive('blockquote'),
		canUndo: editor.can().undo(),
		canRedo: editor.can().redo(),
		selectedText,
	}
}

/**
 * SSR-safe Angular v22 directive wrapping `@tiptap/core` (`Editor`) with
 * `@tiptap/starter-kit`, `@tiptap/extension-collaboration`, and
 * `@tiptap/extension-collaboration-caret`.
 *
 * Mounts exclusively in `afterNextRender` (browser-only) and destroys cleanly
 * via `DestroyRef` with zero `@tiptap/react` dependency.
 */
@Directive({
	selector: '[kodyTiptapEditor]',
	exportAs: 'kodyTiptapEditor',
})
export class KodyTiptapEditorDirective {
	private readonly elementRef = inject<ElementRef<HTMLElement>>(ElementRef)
	private readonly platformId = inject(PLATFORM_ID)
	private readonly destroyRef = inject(DestroyRef)

	readonly yDoc = input<Y.Doc | null>(null)
	readonly yField = input<string>('default')
	readonly awareness = input<Awareness | null>(null)
	readonly collaborationUser = input<TiptapCollaborationUser | null>(null)
	readonly initialContent = input<string>('')
	readonly editable = input<boolean>(true)
	readonly ariaLabel = input<string>('Document editor')

	readonly editorReady = output<Editor>()
	readonly contentChange = output<string>()
	readonly selectionChange = output<string>()

	private editorInstance: Editor | null = null
	private readonly _toolbarState = signal<TiptapToolbarState>({
		...EMPTY_TOOLBAR_STATE,
	})
	private readonly _mounted = signal(false)

	readonly toolbarState: Signal<TiptapToolbarState> =
		this._toolbarState.asReadonly()
	readonly mounted: Signal<boolean> = this._mounted.asReadonly()

	constructor() {
		afterNextRender(() => {
			if (!isPlatformBrowser(this.platformId)) return
			this.mountEditor()
		})

		this.destroyRef.onDestroy(() => {
			this.destroyEditor()
		})
	}

	get editor(): Editor | null {
		return this.editorInstance
	}

	private mountEditor(): void {
		this.destroyEditor()

		const doc = this.yDoc()
		const awareness = this.awareness()
		const user = this.collaborationUser()

		const extensions: Array<AnyExtension> = [
			StarterKit.configure(doc ? { undoRedo: false } : {}),
		]

		if (doc) {
			extensions.push(
				Collaboration.configure({
					document: doc,
					field: this.yField(),
				}),
			)
			if (awareness) {
				extensions.push(
					CollaborationCaret.configure({
						provider: { awareness },
						user: user ?? { name: 'Collaborator', color: '#6b62c7' },
					}),
				)
			}
		}

		const editor = new Editor({
			element: this.elementRef.nativeElement,
			editable: this.editable(),
			extensions,
			content: doc ? undefined : this.initialContent(),
			editorProps: {
				attributes: {
					role: 'textbox',
					'aria-multiline': 'true',
					'aria-label': this.ariaLabel(),
					class: 'kody-tiptap-content',
				},
			},
			onUpdate: ({ editor: current }) => {
				const state = readToolbarState(current)
				this._toolbarState.set(state)
				this.contentChange.emit(current.getText())
			},
			onSelectionUpdate: ({ editor: current }) => {
				const state = readToolbarState(current)
				this._toolbarState.set(state)
				this.selectionChange.emit(state.selectedText)
			},
			onTransaction: ({ editor: current }) => {
				this._toolbarState.set(readToolbarState(current))
			},
		})

		this.editorInstance = editor
		this._toolbarState.set(readToolbarState(editor))
		this._mounted.set(true)
		this.editorReady.emit(editor)
	}

	private destroyEditor(): void {
		if (this.editorInstance) {
			this.editorInstance.destroy()
			this.editorInstance = null
		}
		this._mounted.set(false)
		this._toolbarState.set({ ...EMPTY_TOOLBAR_STATE })
	}

	toggleBold(): void {
		this.editorInstance?.chain().focus().toggleBold().run()
	}

	toggleItalic(): void {
		this.editorInstance?.chain().focus().toggleItalic().run()
	}

	toggleHeading(level: 1 | 2 | 3): void {
		this.editorInstance?.chain().focus().toggleHeading({ level }).run()
	}

	toggleBulletList(): void {
		this.editorInstance?.chain().focus().toggleBulletList().run()
	}

	toggleOrderedList(): void {
		this.editorInstance?.chain().focus().toggleOrderedList().run()
	}

	toggleCodeBlock(): void {
		this.editorInstance?.chain().focus().toggleCodeBlock().run()
	}

	toggleBlockquote(): void {
		this.editorInstance?.chain().focus().toggleBlockquote().run()
	}

	undo(): void {
		this.editorInstance?.chain().focus().undo().run()
	}

	redo(): void {
		this.editorInstance?.chain().focus().redo().run()
	}

	getMarkdownLikeText(): string {
		return this.editorInstance?.getText() ?? ''
	}

	getHtmlContent(): string {
		return this.editorInstance?.getHTML() ?? ''
	}

	getJsonContent(): Record<string, unknown> {
		return (this.editorInstance?.getJSON() ?? {}) as Record<string, unknown>
	}
}
