// Imported first by main.ts, so this runs before any other module of the main
// process is loaded: before the app is ready and before any window, session or
// profile file exists. Under script/pro-max/run-isolated.sh a launch without its
// own --user-data-dir would use the real profile, so it stops here (fail
// closed). app.exit before the app is ready ends the process at once; nothing
// after this line runs.
import { app } from 'electron'
import { getIsolationViolation } from '../lib/pro-max/isolation'

const violation = getIsolationViolation(process.env, process.argv)

if (violation !== null) {
  process.stderr.write(`${violation}\n`)
  app.exit(1)
}
