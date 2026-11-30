import { useEffect, useRef } from 'react'

// "Don't lose my work" for exercises. Answers only reach the server when the
// learner clicks Finish, so a reload, a closed tab or a jump to another lesson
// used to throw a half-done exercise away. While a quiz is unfinished its
// in-progress answers are kept in localStorage on this device and put back
// the next time the exercise opens; the draft goes once the quiz is submitted
// (or the learner clicks "Try again"). A leave-page prompt stays registered
// while any mounted exercise holds unsubmitted work, recordings included.

const DRAFT_VERSION = 1
const SAVE_DELAY_MS = 400

export const draftKey = (lessonId: number, quizId: number) =>
  `aa:draft:${lessonId}:${quizId}`

interface StoredDraft {
  v: number
  data: unknown
  savedAt: number
}

const storage = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

const readDraft = (key: string): unknown | undefined => {
  try {
    const raw = storage()?.getItem(key)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as StoredDraft
    if (!parsed || parsed.v !== DRAFT_VERSION || !('data' in parsed)) {
      return undefined
    }
    return parsed.data
  } catch {
    return undefined
  }
}

const writeDraft = (key: string, data: unknown) => {
  try {
    const payload: StoredDraft = { v: DRAFT_VERSION, data, savedAt: Date.now() }
    storage()?.setItem(key, JSON.stringify(payload))
  } catch {
    // Storage full or blocked: the draft is best-effort.
  }
}

const removeDraft = (key: string) => {
  try {
    storage()?.removeItem(key)
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Unsaved-work registry and the leave-page prompt.

/** Keys with work that hasn't been submitted (drafts and live recordings). */
const dirtyKeys = new Set<string>()
/** Debounced draft writes not yet flushed, run before the page goes away. */
const pendingWrites = new Map<string, () => void>()

const flushPendingWrites = () => {
  Array.from(pendingWrites.values()).forEach((flush) => flush())
}

const handleBeforeUnload = (event: BeforeUnloadEvent) => {
  flushPendingWrites()
  if (dirtyKeys.size === 0) return
  // Shows the browser's own "Leave site? Changes you made may not be saved".
  event.preventDefault()
  event.returnValue = ''
}

let listening = false
const syncListeners = () => {
  if (typeof window === 'undefined') return
  const want = dirtyKeys.size > 0 || pendingWrites.size > 0
  if (want && !listening) {
    window.addEventListener('beforeunload', handleBeforeUnload)
    window.addEventListener('pagehide', flushPendingWrites)
    listening = true
  } else if (!want && listening) {
    window.removeEventListener('beforeunload', handleBeforeUnload)
    window.removeEventListener('pagehide', flushPendingWrites)
    listening = false
  }
}

const setDirty = (key: string, dirty: boolean) => {
  if (dirty) dirtyKeys.add(key)
  else dirtyKeys.delete(key)
  syncListeners()
}

/** Drop a quiz's saved draft (after a submit, or on "Try again"). */
export const clearDraft = (lessonId: number, quizId: number) => {
  const key = draftKey(lessonId, quizId)
  pendingWrites.delete(key)
  removeDraft(key)
  setDirty(key, false)
}

let unsavedWorkSeq = 0

/**
 * Count something that can't be kept (a recording) as unsaved work, so the
 * leave-page prompt shows while `active` is true.
 */
export const useUnsavedWork = (active: boolean) => {
  const keyRef = useRef<string>('')
  if (!keyRef.current) keyRef.current = `aa:unsaved:${++unsavedWorkSeq}`
  useEffect(() => {
    const key = keyRef.current
    setDirty(key, active)
    return () => setDirty(key, false)
  }, [active])
}

// ---------------------------------------------------------------------------

interface UseExerciseDraftOptions<T> {
  lessonId: number
  /** Unknown until the quiz data loads. */
  quizId: number | null | undefined
  /** Saved server progress has loaded (so `isCompleted` is trustworthy and a
   *  restored draft isn't overwritten by it). */
  ready: boolean
  isCompleted: boolean
  /** The learner's in-progress answers and position. JSON-serialisable. */
  value: T
  /** True for the untouched starting state: nothing is saved for it. */
  isEmpty: (value: T) => boolean
  /** Turn a stored draft back into `T`, or null when its shape doesn't fit
   *  (the content changed, or it's from an older build). */
  parse: (raw: unknown) => T | null
  /** Put a parsed draft back into the exercise's state. Called at most once. */
  onRestore: (draft: T) => void
}

/**
 * Keep an unfinished exercise's answers on this device. Restores once, when
 * the quiz is known, its progress has loaded and it isn't completed; then
 * saves `value` (debounced) while it stays unfinished. A completed quiz drops
 * its draft.
 */
export function useExerciseDraft<T>({
  lessonId,
  quizId,
  ready,
  isCompleted,
  value,
  isEmpty,
  parse,
  onRestore,
}: UseExerciseDraftOptions<T>) {
  const key = quizId != null ? draftKey(lessonId, quizId) : null
  const restoredRef = useRef(false)
  /** Set when a draft was just handed to onRestore: the save effect's next
   *  run still sees the pre-restore value and must not overwrite the draft. */
  const skipSaveRef = useRef(false)
  // Latest callbacks without re-running the effects when they change identity.
  const latest = useRef({ isEmpty, parse, onRestore, value })
  latest.current = { isEmpty, parse, onRestore, value }

  // Restore, once.
  useEffect(() => {
    if (!key || !ready || restoredRef.current) return
    restoredRef.current = true
    if (isCompleted) return
    const raw = readDraft(key)
    if (raw === undefined) return
    let draft: T | null = null
    try {
      draft = latest.current.parse(raw)
    } catch {
      draft = null
    }
    if (draft === null || latest.current.isEmpty(draft)) {
      removeDraft(key)
      return
    }
    skipSaveRef.current = true
    latest.current.onRestore(draft)
  }, [key, ready, isCompleted])

  const serialized = JSON.stringify(value)

  // Save while unfinished; drop the draft once completed.
  useEffect(() => {
    if (!key || !ready || !restoredRef.current) return
    if (isCompleted) {
      pendingWrites.delete(key)
      removeDraft(key)
      setDirty(key, false)
      return
    }
    if (skipSaveRef.current) {
      skipSaveRef.current = false
      setDirty(key, true)
      return
    }
    const empty = latest.current.isEmpty(latest.current.value)
    const data = serialized
    const flush = () => {
      if (pendingWrites.get(key) === flush) pendingWrites.delete(key)
      if (empty) removeDraft(key)
      else writeDraft(key, JSON.parse(data))
      syncListeners()
    }
    pendingWrites.set(key, flush)
    setDirty(key, !empty)
    const timer = setTimeout(flush, SAVE_DELAY_MS)
    // The pending write is left registered so leaving the exercise (below) or
    // the page can still flush it; the next run replaces it.
    return () => clearTimeout(timer)
  }, [key, ready, isCompleted, serialized])

  // Leaving the exercise (Next/Previous, another lesson): save what's pending
  // and stop counting it as unsaved, since it now lives on this device.
  useEffect(() => {
    if (!key) return
    return () => {
      pendingWrites.get(key)?.()
      setDirty(key, false)
    }
  }, [key])
}
