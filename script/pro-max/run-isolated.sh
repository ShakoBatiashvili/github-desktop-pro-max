#!/usr/bin/env bash
#
# Runs a command in an isolated environment, so that a test launch of
# GitHub Desktop Pro Max cannot touch the real GitHub Desktop or the user's own
# files:
#
#   script/pro-max/run-isolated.sh <command> [args...]
#
# What it does, in this order:
#   1. Runs `npm run preflight` from the repository root and refuses to go on
#      (exit 1) if it fails.
#   2. Checks that ${TMPDIR:-/tmp} is not inside the real Application Support (see
#      5), then creates a fresh temporary directory <tmp> with mktemp -d there.
#   3. Creates an empty <tmp>/import-source. (Not the fake profile in
#      script/pro-max/fixtures: its placeholder database is not one Chromium
#      can open, and a launch that imported it showed a blank window. The
#      fixture is only for the tests that need it.)
#   4. Exports HOME=<tmp>/home, XDG_CONFIG_HOME=<tmp>/xdg,
#      PROMAX_IMPORT_SOURCE=<tmp>/import-source (replacing any value from the
#      calling shell), PROMAX_ISOLATED=1 and PROMAX_ISOLATED_DIR=<tmp> (for
#      callers that want to put a net-log or a --user-data-dir there). TMPDIR
#      is left alone. With PROMAX_ISOLATED=1 the app refuses to start without
#      a --user-data-dir: Electron ignores HOME, so that switch is the only
#      thing that keeps it out of its real profile in
#      ~/Library/Application Support.
#   5. Refuses (exit 1) if any of those paths is, or is inside, the real
#      "<real home>/Library/Application Support".
#   6. Prints the temporary directory and runs the command with that
#      environment, then exits with the command's status.
#   7. Removes <tmp> on exit, unless PROMAX_KEEP_TMP=1.
#
# It never launches anything by itself: the command is yours. An Electron app
# started this way must also be given its own --user-data-dir (inside <tmp>,
# not inside the import source, which the importer refuses to overlap), or it
# exits at once. `npm start` passes none, so it cannot run under this wrapper.
#
# The real home is looked up in the user database (dscl), not taken from HOME,
# so the check still means something when this script is started from a shell
# that already has a fake HOME. Nothing under "Application Support" is read,
# listed or stat'ed: its path is only compared as text.
#
# Written for the bash 3.2 that macOS ships.

set -euo pipefail

usage() {
  echo "usage: ${0##*/} <command> [args...]" >&2
  echo "  runs the command with a fake HOME and XDG_CONFIG_HOME in a fresh temp dir," >&2
  echo "  PROMAX_IMPORT_SOURCE pointing at an empty directory there and PROMAX_ISOLATED=1" >&2
  echo "  (the app then refuses to start without --user-data-dir)." >&2
  echo "  PROMAX_KEEP_TMP=1 keeps the temp dir." >&2
}

die() {
  echo "run-isolated: $*" >&2
  exit 1
}

# Lower-case, with a trailing slash, so that the default case-insensitive macOS
# volume cannot hide an overlap behind a different spelling.
normalized() {
  printf '%s/' "$1" | tr '[:upper:]' '[:lower:]'
}

# Directories that must never be an isolated launch's home, config or import
# source. Filled in by main.
protected_roots=()

# Whether the (physical) path is one of the protected roots or inside one.
inside_protected() {
  local candidate protected
  candidate="$(normalized "$1")"
  for protected in "${protected_roots[@]}"; do
    case "$candidate" in
      "$(normalized "$protected")"*) return 0 ;;
    esac
  done
  return 1
}

# Refuses (exit 1) if the directory $1, described by $2, is inside a protected root.
refuse_if_protected() {
  local physical
  physical="$(cd "$1" && pwd -P)" || die "cannot resolve $2: $1"
  if inside_protected "$physical"; then
    die "refusing to run: $2 ($physical) is inside the real Application Support directory"
  fi
}

tmp_root=""

cleanup() {
  [ -n "$tmp_root" ] || return 0
  case "$tmp_root" in
    /*/promax-isolated.*)
      if [ "${PROMAX_KEEP_TMP:-}" = "1" ]; then
        echo "run-isolated: kept $tmp_root (PROMAX_KEEP_TMP=1)" >&2
      else
        rm -rf -- "$tmp_root"
      fi
      ;;
    *)
      echo "run-isolated: not removing unexpected directory: $tmp_root" >&2
      ;;
  esac
}

main() {
  if [ "$#" -eq 0 ]; then
    usage
    exit 2
  fi

  local script_dir repo_root real_home path physical status
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
  repo_root="$(cd "$script_dir/../.." && pwd -P)"

  # 1. The gate. This runs before HOME is replaced, so npm finds its own config.
  echo "run-isolated: running npm run preflight"
  if ! (cd "$repo_root" && npm run preflight); then
    die "refusing to run: npm run preflight failed. Fix what it reports first."
  fi

  # The real home, from the user database. HOME is only a fallback.
  real_home=""
  if command -v dscl >/dev/null 2>&1; then
    real_home="$(dscl . -read "/Users/$(id -un)" NFSHomeDirectory 2>/dev/null |
      sed -n 's/^NFSHomeDirectory: //p' | head -n 1 || true)"
  fi
  if [ -z "$real_home" ] || [ ! -d "$real_home" ]; then
    real_home="${HOME:-}"
  fi
  [ -n "$real_home" ] && [ -d "$real_home" ] || die "cannot determine the real home directory"
  real_home="$(cd "$real_home" && pwd -P)"

  # The real Application Support, and the same place reached through the HOME
  # the shell was started with (they differ under a fake HOME).
  protected_roots=("$real_home/Library/Application Support")
  if [ -n "${HOME:-}" ] && [ -d "$HOME" ]; then
    protected_roots+=("$(cd "$HOME" && pwd -P)/Library/Application Support")
  fi

  # 2. The temporary directory. Where it will be created is checked first: a
  # TMPDIR inside the real Application Support must not even get a directory.
  local tmp_base="${TMPDIR:-/tmp}"
  [ -d "$tmp_base" ] || die "TMPDIR is not a directory: $tmp_base"
  refuse_if_protected "$tmp_base" "the directory for the temporary files (TMPDIR)"
  tmp_root="$(mktemp -d "$tmp_base/promax-isolated.XXXXXX")"
  tmp_root="$(cd "$tmp_root" && pwd -P)"
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM

  # 3. An empty import source: a launch into an empty profile imports nothing.
  mkdir -p "$tmp_root/home" "$tmp_root/xdg" "$tmp_root/import-source"

  local isolated_home="$tmp_root/home"
  local isolated_xdg="$tmp_root/xdg"
  local isolated_import_source="$tmp_root/import-source"

  # 5. The guard, for everything that was derived from <tmp>.
  for path in "$tmp_root" "$isolated_home" "$isolated_xdg" "$isolated_import_source"; do
    physical="$(cd "$path" && pwd -P)"
    if inside_protected "$physical"; then
      die "refusing to run: $physical is inside the real Application Support directory"
    fi
  done

  # 4. The environment.
  export HOME="$isolated_home"
  export XDG_CONFIG_HOME="$isolated_xdg"
  export PROMAX_IMPORT_SOURCE="$isolated_import_source"
  export PROMAX_ISOLATED=1
  export PROMAX_ISOLATED_DIR="$tmp_root"

  # 6. Report, then run. Not `exec`: the temporary directory is removed afterwards.
  echo "run-isolated: temp dir $tmp_root"
  echo "run-isolated: HOME=$HOME"
  echo "run-isolated: XDG_CONFIG_HOME=$XDG_CONFIG_HOME"
  echo "run-isolated: PROMAX_IMPORT_SOURCE=$PROMAX_IMPORT_SOURCE (empty)"
  echo "run-isolated: PROMAX_ISOLATED=1 (the app needs --user-data-dir)"
  echo "run-isolated: running: $*"

  status=0
  "$@" || status=$?
  exit "$status"
}

# Sourcing the file only defines the functions (the guard has a test that
# sources it); running it runs main.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
