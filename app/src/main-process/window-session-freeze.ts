// Whether the window session (see window-session.ts) is frozen. While the app
// quits, crashes or relaunches, its windows close, and that must not be saved
// as the user closing them, or the next launch would open only one window.
//
// A module of its own, with no electron import, so that the repository
// import's relaunch (profile-import-glue.ts) can freeze the session without
// importing main.ts.

let frozen = false

/** No session writes until unfreezeWindowSession. */
export function freezeWindowSession(): void {
  frozen = true
}

/** Session writes resume (a quit was cancelled). */
export function unfreezeWindowSession(): void {
  frozen = false
}

export function isWindowSessionFrozen(): boolean {
  return frozen
}
