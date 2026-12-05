/**
 * Windows have their own stores but share the profile's databases. A window
 * that changed shared state tells the main process only which kind of state it
 * was, never the data; the main process passes that on to the other windows,
 * which read the database again.
 */
export type SharedStateKind = 'repositories' | 'accounts'

/** How long the notifications of one kind are gathered before one is sent. */
export const SharedStateNotifyDelayMs = 250

const SharedStateKinds: ReadonlyArray<string> = ['repositories', 'accounts']

/** Whether `value` is a kind of shared state (it may come from a renderer). */
export function isSharedStateKind(value: unknown): value is SharedStateKind {
  return typeof value === 'string' && SharedStateKinds.includes(value)
}

/** The timer functions a notifier uses, so that a test can drive them. */
export interface INotifierTimers<H> {
  setTimeout(fn: () => void, ms: number): H
  clearTimeout(handle: H): void
}

export interface ICoalescedNotifier {
  /** Notes that shared state of this kind changed. */
  notify(kind: SharedStateKind): void
  /** Drops the notifications that are waiting, and ignores later ones. */
  dispose(): void
}

/**
 * Sends one notification for a burst of changes. The first `notify` of a kind
 * starts a timer of `delayMs`; further notifies of that kind before it fires
 * are merged into it; when it fires, `send(kind)` is called once. A notify
 * after that starts a new delay. Each kind has its own delay.
 */
export function createCoalescedNotifier<H>(
  send: (kind: SharedStateKind) => void,
  delayMs: number,
  timers: INotifierTimers<H>
): ICoalescedNotifier {
  const pending = new Map<SharedStateKind, H>()
  let disposed = false

  return {
    notify(kind) {
      if (disposed || pending.has(kind)) {
        return
      }

      pending.set(
        kind,
        timers.setTimeout(() => {
          // Forget the timer first: a notify made while sending is a new change.
          pending.delete(kind)
          send(kind)
        }, delayMs)
      )
    },

    dispose() {
      disposed = true
      for (const handle of pending.values()) {
        timers.clearTimeout(handle)
      }
      pending.clear()
    },
  }
}
