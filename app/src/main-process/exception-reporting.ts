import { app } from 'electron'
import { getArchitecture } from '../lib/get-architecture'

let hasSentFatalError = false

/**
 * Write a report of the error to the local log.
 *
 * GitHub Desktop Pro Max never sends error reports anywhere: nothing leaves
 * the machine, so the report only ends up in the process' own output.
 */
export async function reportError(
  error: Error,
  extra?: { [key: string]: string },
  nonFatal?: boolean
) {
  if (__DEV__) {
    return
  }

  // We never want to report more than one fatal error (i.e. crash) per
  // application session. This guards against us ending up in a feedback loop
  // where the act of reporting a crash triggers another unhandled exception
  // which causes us to report a crash and so on and so forth.
  if (nonFatal !== true) {
    if (hasSentFatalError) {
      return
    }
    hasSentFatalError = true
  }

  const data = new Map<string, string>()

  data.set('name', error.name)
  data.set('message', error.message)

  if (error.stack) {
    data.set('stack', error.stack)
  }

  data.set('platform', process.platform)
  data.set('architecture', getArchitecture(app))
  data.set('sha', __SHA__)
  data.set('version', app.getVersion())

  if (extra) {
    for (const key of Object.keys(extra)) {
      data.set(key, extra[key])
    }
  }

  console.error(
    `Exception report: ${JSON.stringify(Object.fromEntries(data.entries()))}`
  )
}
