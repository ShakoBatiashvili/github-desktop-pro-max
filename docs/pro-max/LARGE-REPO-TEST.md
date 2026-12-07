# Large repository check

Use GitHub Desktop Pro Max on macOS after the installed-app checks in Task 23c.
Keep GitHub Desktop available for your usual work. Use Pro Max for the steps below.

1. From this source checkout, run the fixture generator. It prints the target,
   file and directory counts, and elapsed time. The default fixture has 100,000
   tracked files in 1,000 directories on `main`. Its `storm` branch changes
   10,000 files. Use `--reuse` to open a fixture with the same settings again.

   ```sh
   fixture="${TMPDIR:-/tmp}/promax-large-repository"
   node script/pro-max/make-large-repository.mjs "$fixture"
   ```

2. In Pro Max, add the fixture and a small local repository. Open both and
   Command-click the other repository's tab to split the workspace. Widen the
   window if both panes are needed. Both pane headers should show the live dot.
   A polling ring means the pane is refreshing on its polling interval.

3. Open Activity Monitor and locate the Pro Max renderer. Record its PID, CPU
   usage after the workspace settles, and `lsof -p <pid> | wc -l` before and after
   opening the large repository. Record the change in the count. The automated
   large-repository test allows at most 50 additional entries and takes both
   readings from the same renderer.

4. Create a file in the fixture and time how long it takes to appear in the
   large pane's Changes list. The automated check allows 30 seconds and records
   a warning above five seconds. Remove the file after recording the result.

   ```sh
   printf 'watch test\n' > "$fixture/files/d0500/promax-manual-check.txt"
   ```

5. Run `git -C "$fixture" checkout storm` in Terminal. While the checkout runs,
   click the small pane's header. Focus should move within one second. Return to
   `main` with `git -C "$fixture" checkout main` after the checkout finishes.

6. Record the Pro Max version, macOS version, fixture size, mode of each pane,
   CPU reading, descriptor difference, time to show the change, and time to
   switch focus. Include any error shown in a pane. For a large repository of
   your own, do the same checks with a disposable edit and a branch change
   appropriate to that repository.

7. Remove the fixture from Pro Max. If you generated it for this check, confirm
   the fixture path and marker before deleting it. The fixture should disappear
   from the repository list and from disk.

   ```sh
   test -f "$fixture/.git/promax-large-repository.json" && rm -rf -- "$fixture"
   ```
