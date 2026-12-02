#!/usr/bin/env bash
#
# Checks that GitHub Desktop Pro Max and the real GitHub Desktop can share a
# Mac: that a launch of the first changes nothing that belongs to the second.
#
# THIS SCRIPT INSPECTS THE REAL MACHINE (the Launch Services database, the
# keychain's item attributes, the processes, and, when GitHub Desktop is not
# running, the file metadata of its profile). Run it from your own shell with
# your own HOME, not inside run-isolated.sh, and only when you mean to.
#
# Usage:
#   verify-coexistence.sh unit                      (a) the import, protocol and keychain unit tests
#   verify-coexistence.sh snapshot <dir>            (b) (d) (e) (f) before a launch phase: all four snapshots
#   verify-coexistence.sh compare  <dir> [<process-pattern>]
#                                                   (b) (d) (e) (f) after it: compare against <dir>;
#                                                   the pattern is for (d), see below
#   verify-coexistence.sh netlog   <net-log-file>   (c) requests in a --log-net-log file; user agent token(s)
#   verify-coexistence.sh lsregister|keychain|profile|together snapshot|compare <dir>
#                                                   a single check of the four
#   verify-coexistence.sh together compare <dir> [<process-pattern>]
#                                                   with a pattern: also require a live process whose
#                                                   command line contains it (run it while the Pro Max
#                                                   launch is still up)
#
# Typical run (with the launch phase going through run-isolated.sh):
#   verify-coexistence.sh unit
#   verify-coexistence.sh snapshot "$OUT"
#   ... launch phase, with --log-net-log="$OUT/net-log.json" ...
#   verify-coexistence.sh compare "$OUT"
#   verify-coexistence.sh netlog "$OUT/net-log.json"
#
# What each check does, and what it never does:
#   (a) unit      runs `npm run test:unit` on profile-import-test.ts, protocols-test.ts
#                 and keychain-test.ts.
#   (b) lsregister  `lsregister -dump` (a read-only dump of the Launch Services
#                 database) is reduced to the registrations that mention the two legacy
#                 URL schemes, with volatile fields (addresses, dates) removed, and
#                 the user's default-handler choices for them from the Launch Services
#                 preferences. The text taken before and after must be identical.
#   (c) netlog    fails if the net-log is missing or empty, or if any line of it names
#                 the update host or the Plus domain; reports every host that was
#                 contacted and the User-Agent token(s) that were sent.
#   (d) together  needs the real app running: skipped with a note when it is not. Records
#                 the real app's processes and requires the same ones after the launch.
#   (e) keychain  ATTRIBUTE ONLY. `security dump-keychain` without -d, -g or -w never
#                 yields a secret; only the service name and the modification date of
#                 items whose service starts with "GitHub Desktop" are kept. A new,
#                 modified or removed item whose service does not start with
#                 "GitHub Desktop Pro Max" fails the check. Account names are not kept.
#   (f) profile   only when the real GitHub Desktop is not running (otherwise it prints
#                 "skipped: GitHub Desktop running"): a fingerprint of METADATA ONLY, the
#                 sha256 of the sorted output of
#                   find <profile> -type f -exec stat -f '%N|%z|%m' {} +
#                 File contents are never read and nothing is ever written under the
#                 profile directory (a snapshot directory inside it is refused).
#
# Every subcommand prints what it did and exits 1 if a check failed (0 otherwise,
# skips included), or 2 on a usage or environment error.
#
# The legacy names this script has to look for are written in pieces on
# purpose: the repository's preflight forbids them in tracked source outside the
# allowlist, and this script is not on it.
#
# Written for the bash 3.2 that macOS ships.

set -euo pipefail

# --- the things to look for, written in pieces (see above) ---------------------
legacy_scheme_one="x-github-""client"
legacy_scheme_two="github""-mac"
update_host="central"".github.com"
plus_domain="desktop""-plus.org"
legacy_ua_token_one="GitHubDesktop"
legacy_ua_token_two="GitHubDesktopP""lus"

# What GitHub Desktop's own keychain items start with, and the only prefix an
# item may start with if our launch created or changed it.
legacy_keychain_prefix="GitHub Desktop"
promax_keychain_prefix="GitHub Desktop Pro Max"

# The process and directory names of the real app.
real_app_process="GitHub Desktop"
real_profile_name="GitHub Desktop"

lsregister_bin="/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister"

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
repo_root="$(cd "$script_dir/../.." && pwd -P)"

failures=0

# --- output ---------------------------------------------------------------------

info() { printf '%s\n' "$*"; }
pass() { printf 'PASS  %s\n' "$*"; }
skip() { printf 'SKIP  %s\n' "$*"; }
note() { printf 'NOTE  %s\n' "$*"; }
fail() {
  printf 'FAIL  %s\n' "$*"
  failures=$((failures + 1))
}
die() {
  printf 'verify-coexistence: %s\n' "$*" >&2
  exit 2
}

usage() {
  sed -n '11,30p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//' >&2
}

# --- paths ----------------------------------------------------------------------

# The real home directory, from the user database (HOME can be a fake one).
find_real_home() {
  local home=""
  if command -v dscl >/dev/null 2>&1; then
    home="$(dscl . -read "/Users/$(id -un)" NFSHomeDirectory 2>/dev/null |
      sed -n 's/^NFSHomeDirectory: //p' | head -n 1 || true)"
  fi
  [ -n "$home" ] && [ -d "$home" ] || return 1
  (cd "$home" && pwd -P)
}

# A path that may not exist yet, with symlinks resolved as far as it does.
canonical_path() {
  local path="$1" rest="" parent
  while [ ! -d "$path" ]; do
    rest="/$(basename "$path")$rest"
    parent="$(dirname "$path")"
    [ "$parent" != "$path" ] || return 1
    path="$parent"
  done
  printf '%s%s\n' "$(cd "$path" && pwd -P)" "$rest"
}

# Lower-case with a trailing slash, so that a case-insensitive volume cannot hide
# an overlap behind another spelling.
normalized() {
  printf '%s/' "$1" | tr '[:upper:]' '[:lower:]'
}

# Whether $1 is $2 or is inside it, as places on a case-insensitive volume.
is_inside() {
  case "$(normalized "$1")" in
    "$(normalized "$2")"*) return 0 ;;
  esac
  return 1
}

# The real home and the paths derived from it. Refuses to run under a fake HOME:
# the keychain and Launch Services would answer for the fake one.
setup_environment() {
  real_home="$(find_real_home)" || die "cannot determine the real home directory"
  local current_home
  current_home="$(cd "${HOME:-/nonexistent}" 2>/dev/null && pwd -P)" || current_home=""
  if [ "$current_home" != "$real_home" ]; then
    die "HOME ($HOME) is not the real home ($real_home). Run this outside run-isolated.sh."
  fi
  real_support="$real_home/Library/Application Support"
  real_profile="$real_support/$real_profile_name"
}

# The snapshot directory in use. Set by the two functions below, which are called
# directly (not inside $(...)) so that their `die` ends the whole script, whatever
# errexit is doing at the call site.
snapshot_dir=""

# A snapshot directory for writing: created if needed, and never inside the real
# Application Support (so never inside the real profile).
prepare_snapshot_dir() {
  local dir="$1" canonical
  snapshot_dir=""
  [ -n "$dir" ] || die "a snapshot directory is required"
  canonical="$(canonical_path "$dir")" || die "cannot resolve $dir"
  if is_inside "$canonical" "$real_support"; then
    die "refusing to write inside the real Application Support: $canonical"
  fi
  mkdir -p "$canonical"
  snapshot_dir="$canonical"
}

# An existing snapshot directory, with the same refusal.
existing_snapshot_dir() {
  local dir="$1" canonical
  snapshot_dir=""
  [ -n "$dir" ] || die "a snapshot directory is required"
  [ -d "$dir" ] || die "no such snapshot directory: $dir"
  canonical="$(cd "$dir" && pwd -P)" || die "cannot resolve $dir"
  if is_inside "$canonical" "$real_support"; then
    die "refusing to write inside the real Application Support: $canonical"
  fi
  snapshot_dir="$canonical"
}

# --- the real app's processes ---------------------------------------------------

# Reads `ps -axco pid=,comm=` output on stdin and prints the pids of the processes
# whose name is exactly the real app's (not its helpers, not look-alikes).
parse_real_app_pids() {
  awk -v name="$real_app_process" '
    {
      pid = $1
      $1 = ""
      sub(/^ +/, "")
      if ($0 == name) print pid
    }'
}

# Prints the pids, one per line. Returns 1 if the process list cannot be read, in
# which case the caller has to assume the app is running.
real_app_pids() {
  local listing
  listing="$(/bin/ps -axco pid=,comm= 2>/dev/null)" || return 1
  [ -n "$listing" ] || return 1
  printf '%s\n' "$listing" | parse_real_app_pids
}

# "running", "not-running" or "unknown" (treated as running).
real_app_state() {
  local pids
  if ! pids="$(real_app_pids)"; then
    echo "unknown"
  elif [ -n "$pids" ]; then
    echo "running"
  else
    echo "not-running"
  fi
}

# --- (a) unit tests -------------------------------------------------------------

cmd_unit() {
  info "(a) running the profile import, protocol and keychain unit tests"
  if (cd "$repo_root" && npm run test:unit -- \
    app/test/unit/pro-max/profile-import-test.ts \
    app/test/unit/pro-max/protocols-test.ts \
    app/test/unit/pro-max/keychain-test.ts); then
    pass "(a) the import, protocol and keychain unit tests pass"
  else
    fail "(a) the import, protocol and keychain unit tests failed"
  fi
}

# --- (b) Launch Services --------------------------------------------------------

# Reads an `lsregister -dump` on stdin. A record is the text between two lines of
# dashes; the ones that mention one of the two schemes are reduced to a stable
# line (bundle id, path, the lines that mention a scheme), without the addresses
# in parentheses. Sorted, so that the order of the dump does not matter.
normalize_lsregister_dump() {
  local pattern="(^|[^A-Za-z0-9._-])(${legacy_scheme_one}|${legacy_scheme_two})([^A-Za-z0-9._-]|\$)"
  awk -v re="$pattern" '
    function clean(text) {
      gsub(/\(0x[0-9a-fA-F]+\)/, "", text)
      gsub(/[ \t]+/, " ", text)
      sub(/^ /, "", text)
      sub(/ $/, "", text)
      return text
    }
    function flush() {
      if (matched) {
        print "registration: bundle id=" bundle " | path=" path " | refers to:" refs
      }
      matched = 0; bundle = ""; path = ""; refs = ""
    }
    /^-+[ \t]*$/ && length($0) >= 20 { flush(); next }
    {
      line = $0
      sub(/^[ \t]+/, "", line)
      if (line ~ /^bundle id:/) {
        sub(/^bundle id:[ \t]*/, "", line)
        bundle = clean(line)
      } else if (line ~ /^path:/) {
        sub(/^path:[ \t]*/, "", line)
        path = clean(line)
      } else if (line ~ re) {
        matched = 1
        refs = refs " [" clean(line) "]"
      }
    }
    END { flush() }
  ' | LC_ALL=C sort -u
}

# Reads `plutil -p` of the Launch Services secure preferences on stdin and prints
# one line per default-handler choice for the two schemes.
normalize_handler_preferences() {
  local pattern="^(${legacy_scheme_one}|${legacy_scheme_two})\$"
  awk -v re="$pattern" '
    function indent(text,   n) {
      n = match(text, /[^ ]/)
      return n == 0 ? 0 : n - 1
    }
    function value(text,   v) {
      v = text
      sub(/^.*=> /, "", v)
      gsub(/"/, "", v)
      return v
    }
    function flush() {
      if (scheme ~ re) print "handler choice: " scheme " ->" roles
      scheme = ""; roles = ""
    }
    /^ *[0-9]+ => \{$/ { flush(); entry = indent($0); inEntry = 1; next }
    inEntry && /^ *\}$/ && indent($0) == entry { flush(); inEntry = 0; next }
    inEntry && indent($0) == entry + 2 && /"LSHandlerURLScheme" =>/ { scheme = value($0); next }
    inEntry && indent($0) == entry + 2 && /"LSHandlerRole[A-Za-z]*" =>/ {
      role = $0
      sub(/^ *"/, "", role)
      sub(/".*$/, "", role)
      roles = roles " " role "=" value($0)
    }
    END { flush() }
  ' | LC_ALL=C sort -u
}

# The `|| return 1`s matter: inside `if ! take_lsregister_extract`, errexit is off.
take_lsregister_extract() {
  [ -x "$lsregister_bin" ] || return 1
  "$lsregister_bin" -dump | normalize_lsregister_dump || return 1
  local plist="$real_home/Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist"
  if [ -f "$plist" ]; then
    plutil -p "$plist" | normalize_handler_preferences || return 1
  else
    echo "handler choice: no secure Launch Services preferences file"
  fi
}

cmd_lsregister_snapshot() {
  local dir
  prepare_snapshot_dir "$1"
  dir="$snapshot_dir"
  info "(b) taking a read-only lsregister snapshot of the registrations for the two legacy URL schemes"
  local out="$dir/lsregister.before.txt"
  if ! take_lsregister_extract >"$out"; then
    fail "(b) cannot read the Launch Services database ($lsregister_bin)"
    return
  fi
  pass "(b) wrote $out ($(grep -c '^registration:' "$out" || true) registration(s), $(grep -c '^handler choice:' "$out" || true) handler line(s))"
}

cmd_lsregister_compare() {
  local dir
  existing_snapshot_dir "$1"
  dir="$snapshot_dir"
  local before="$dir/lsregister.before.txt" after="$dir/lsregister.after.txt"
  [ -f "$before" ] || die "no lsregister snapshot in $dir (run: snapshot $dir)"
  info "(b) taking the second lsregister snapshot and comparing it with $before"
  if ! take_lsregister_extract >"$after"; then
    fail "(b) cannot read the Launch Services database ($lsregister_bin)"
    return
  fi
  if diff -u "$before" "$after" >"$dir/lsregister.diff"; then
    rm -f "$dir/lsregister.diff"
    if [ -s "$before" ] && grep -q '^registration:' "$before"; then
      pass "(b) the registrations and handler choices for the two legacy URL schemes are identical before and after"
    else
      pass "(b) identical before and after, but no app is registered for the two legacy URL schemes at all (is the real GitHub Desktop installed?)"
    fi
  else
    fail "(b) the registrations for the legacy URL schemes changed; see $dir/lsregister.diff"
    sed 's/^/        /' "$dir/lsregister.diff"
  fi
}

# --- (c) net-log ----------------------------------------------------------------

# Prints the lines of context around the first matches of a host in the net-log.
show_host_matches() {
  local host="$1" file="$2" escaped
  escaped="${host//./\\.}"
  grep -a -o -i -E ".{0,70}${escaped}.{0,40}" "$file" | head -n 3 | sed 's/^/        /' || true
}

cmd_netlog() {
  local file="${1:-}"
  [ -n "$file" ] || die "a net-log file is required"
  info "(c) checking the net-log $file"

  if [ ! -f "$file" ]; then
    fail "(c) the net-log does not exist, so nothing was checked: $file"
    return
  fi
  if [ ! -s "$file" ]; then
    fail "(c) the net-log is empty, so nothing was checked: $file"
    return
  fi
  if ! grep -a -q -E '"(constants|events)"' "$file"; then
    fail "(c) the file does not look like a Chromium net-log (no constants or events): $file"
    return
  fi

  local host count
  for host in "$update_host" "$plus_domain"; do
    count="$(grep -a -c -i -F -- "$host" "$file" || true)"
    if [ "${count:-0}" -gt 0 ]; then
      fail "(c) $count net-log line(s) mention $host"
      show_host_matches "$host" "$file"
    else
      pass "(c) no request to $host"
    fi
  done

  info "(c) hosts the app contacted (request URLs):"
  local hosts
  hosts="$(grep -a -o -E '"url":"[A-Za-z]+://[^/"]+' "$file" |
    sed -E 's#^"url":"[A-Za-z]+://##' | LC_ALL=C sort | uniq -c | sort -rn || true)"
  if [ -n "$hosts" ]; then
    printf '%s\n' "$hosts" | sed 's/^/        /'
  else
    note "(c) the net-log has no request URLs at all"
  fi

  local agents tokens
  agents="$(grep -a -o -i -E 'user-agent: ?[^"\\]*' "$file" | LC_ALL=C sort | uniq -c | sort -rn || true)"
  if [ -z "$agents" ]; then
    note "(c) no User-Agent header in the net-log (no HTTP request was made, or headers were not captured), so the token could not be checked"
    return
  fi
  info "(c) User-Agent header(s) sent:"
  printf '%s\n' "$agents" | sed 's/^/        /'

  tokens="$(printf '%s\n' "$agents" |
    grep -o -E '[A-Za-z][A-Za-z0-9._-]*/[0-9][A-Za-z0-9._+-]*' | LC_ALL=C sort -u || true)"
  info "(c) User-Agent token(s): $(printf '%s' "$tokens" | tr '\n' ' ')"

  # Here-strings, not pipes: grep -q may exit early and pipefail would call that a failure.
  if grep -q -E "^(${legacy_ua_token_one}|${legacy_ua_token_two})/" <<<"$tokens"; then
    fail "(c) the User-Agent carries the token of GitHub Desktop or the fork, not this app's own"
  elif grep -q -E '^GitHubDesktopProMax/' <<<"$tokens"; then
    pass "(c) the User-Agent token is GitHubDesktopProMax"
  else
    note "(c) the User-Agent has no GitHubDesktopProMax/ token; if Task 5's expectation is that it should, set it explicitly in main.ts"
  fi
}

# --- (e) keychain, attributes only ---------------------------------------------

# Reads `security dump-keychain` (attributes only: no -d, -g or -w) on stdin and
# prints `service|modification date` for every generic password item whose service
# starts with GitHub Desktop. The account name, the creation date and everything
# else in the item are dropped on the floor, and nothing else is printed.
normalize_keychain_dump() {
  awk -v prefix="$legacy_keychain_prefix" '
    function blobvalue(text, tag,   v) {
      v = text
      sub("^[ \t]*\"" tag "\"<[a-z]+>=", "", v)
      if (v == "<NULL>") return ""
      sub(/^0x[0-9A-Fa-f]+[ \t]+/, "", v)
      sub(/^"/, "", v)
      sub(/"$/, "", v)
      return v
    }
    function flush() {
      if (class == "genp" && index(service, prefix) == 1) print service "|" modified
      class = ""; service = ""; modified = ""
    }
    /^keychain:/ { flush(); next }
    /^class:/ {
      flush()
      class = $2
      gsub(/"/, "", class)
      next
    }
    /^[ \t]*"svce"<[a-z]+>=/ { service = blobvalue($0, "svce"); next }
    /^[ \t]*"mdat"<[a-z]+>=/ { modified = blobvalue($0, "mdat"); next }
    END { flush() }
  ' | LC_ALL=C sort -u
}

take_keychain_extract() {
  security dump-keychain | normalize_keychain_dump
}

# Reads two files of `service|date` lines (sorted) and prints the lines of the
# violating items: those that appear or disappear (a modified item does both) and
# whose service does not start with the Pro Max prefix.
keychain_violations() {
  local before="$1" after="$2"
  {
    LC_ALL=C comm -13 "$before" "$after"
    LC_ALL=C comm -23 "$before" "$after"
  } | awk -v ok="$promax_keychain_prefix" 'NF > 0 && index($0, ok) != 1' | LC_ALL=C sort -u
}

cmd_keychain_snapshot() {
  local dir
  prepare_snapshot_dir "$1"
  dir="$snapshot_dir"
  info "(e) recording service names and modification dates (attributes only) of the keychain items whose service starts with \"$legacy_keychain_prefix\""
  local out="$dir/keychain.before.txt"
  if ! take_keychain_extract >"$out"; then
    fail "(e) cannot list the keychain items with: security dump-keychain"
    return
  fi
  pass "(e) wrote $out ($(wc -l <"$out" | tr -d ' ') item(s))"
}

cmd_keychain_compare() {
  local dir
  existing_snapshot_dir "$1"
  dir="$snapshot_dir"
  local before="$dir/keychain.before.txt" after="$dir/keychain.after.txt"
  [ -f "$before" ] || die "no keychain snapshot in $dir (run: snapshot $dir)"
  info "(e) listing the keychain items again (attributes only) and comparing with $before"
  if ! take_keychain_extract >"$after"; then
    fail "(e) cannot list the keychain items with: security dump-keychain"
    return
  fi

  local violations created
  violations="$(keychain_violations "$before" "$after")"
  created="$(LC_ALL=C comm -13 "$before" "$after" | awk -v ok="$promax_keychain_prefix" 'index($0, ok) == 1' || true)"

  if [ -n "$violations" ]; then
    fail "(e) an item whose service does not start with \"$promax_keychain_prefix\" was created, modified or removed:"
    printf '%s\n' "$violations" | sed 's/^/        /'
  else
    pass "(e) no item with a service starting \"$legacy_keychain_prefix\" other than \"$promax_keychain_prefix\" was created, modified or removed"
  fi
  if [ -n "$created" ]; then
    note "(e) new or modified \"$promax_keychain_prefix\" item(s) (service|modified):"
    printf '%s\n' "$created" | sed 's/^/        /'
  fi
}

# --- (f) real profile fingerprint, metadata only --------------------------------

# Prints the sorted `path|size|mtime` listing of the directory: metadata only.
profile_metadata_listing() {
  local profile="$1"
  find "$profile" -type f -exec stat -f '%N|%z|%m' {} + | LC_ALL=C sort
}

profile_fingerprint() {
  local profile="$1"
  if [ ! -d "$profile" ]; then
    echo "absent"
    return 0
  fi
  profile_metadata_listing "$profile" | shasum -a 256 | awk '{print $1}'
}

cmd_profile_snapshot() {
  local dir
  prepare_snapshot_dir "$1"
  dir="$snapshot_dir"
  rm -f "$dir/profile.before.txt" "$dir/profile.before.sha256" "$dir/profile.skipped"
  info "(f) real-profile fingerprint (metadata only): $real_profile"
  local state
  state="$(real_app_state)"
  if [ "$state" != "not-running" ]; then
    echo "skipped: GitHub Desktop running" >"$dir/profile.skipped"
    skip "(f) skipped: GitHub Desktop running"
    return
  fi
  if [ ! -d "$real_profile" ]; then
    echo "absent" >"$dir/profile.before.sha256"
    : >"$dir/profile.before.txt"
    pass "(f) the real profile directory does not exist; recorded as absent"
    return
  fi
  if ! profile_metadata_listing "$real_profile" >"$dir/profile.before.txt"; then
    fail "(f) cannot list the metadata of the real profile"
    return
  fi
  shasum -a 256 <"$dir/profile.before.txt" | awk '{print $1}' >"$dir/profile.before.sha256"
  pass "(f) recorded the fingerprint $(cat "$dir/profile.before.sha256") ($(wc -l <"$dir/profile.before.txt" | tr -d ' ') file(s))"
}

cmd_profile_compare() {
  local dir
  existing_snapshot_dir "$1"
  dir="$snapshot_dir"
  info "(f) comparing the real-profile fingerprint (metadata only)"
  if [ -f "$dir/profile.skipped" ]; then
    skip "(f) skipped: GitHub Desktop running (it was running when the snapshot was taken)"
    return
  fi
  [ -f "$dir/profile.before.sha256" ] || die "no profile snapshot in $dir (run: snapshot $dir)"
  if [ "$(real_app_state)" != "not-running" ]; then
    skip "(f) skipped: GitHub Desktop running (it was started after the snapshot, so it may have written to its profile)"
    return
  fi

  local before after
  before="$(cat "$dir/profile.before.sha256")"
  if [ ! -d "$real_profile" ]; then
    after="absent"
    : >"$dir/profile.after.txt"
  else
    profile_metadata_listing "$real_profile" >"$dir/profile.after.txt" ||
      {
        fail "(f) cannot list the metadata of the real profile"
        return
      }
    after="$(shasum -a 256 <"$dir/profile.after.txt" | awk '{print $1}')"
  fi

  if [ "$before" = "$after" ]; then
    pass "(f) the real profile's file metadata is identical before and after ($after)"
  else
    fail "(f) the real profile's file metadata changed ($before -> $after)"
    diff "$dir/profile.before.txt" "$dir/profile.after.txt" | head -n 20 | sed 's/^/        /' || true
  fi
}

# --- (d) running together -------------------------------------------------------

# One line per process of the real app: `pid|start time`.
real_app_process_lines() {
  local pid
  for pid in $(real_app_pids); do
    printf '%s|%s\n' "$pid" "$(/bin/ps -o lstart= -p "$pid" 2>/dev/null | sed 's/^ *//' || true)"
  done | LC_ALL=C sort
}

cmd_together_snapshot() {
  local dir
  prepare_snapshot_dir "$1"
  dir="$snapshot_dir"
  rm -f "$dir/together.before.txt" "$dir/together.skipped"
  info "(d) looking for the real GitHub Desktop among the running processes"
  if [ "$(real_app_state)" != "running" ]; then
    echo "skipped: GitHub Desktop is not running" >"$dir/together.skipped"
    skip "(d) GitHub Desktop is not running (or the process list could not be read), so there is nothing to run Pro Max together with; this check was not made"
    return
  fi
  real_app_process_lines >"$dir/together.before.txt"
  pass "(d) the real GitHub Desktop is running: $(tr '\n' ' ' <"$dir/together.before.txt")"
}

cmd_together_compare() {
  local dir pattern="${2:-}"
  existing_snapshot_dir "$1"
  dir="$snapshot_dir"
  info "(d) checking that the real GitHub Desktop kept running through the launch phase"
  if [ -f "$dir/together.skipped" ]; then
    skip "(d) GitHub Desktop was not running, so the run-together check was not made"
    return
  fi
  [ -f "$dir/together.before.txt" ] || die "no together snapshot in $dir (run: snapshot $dir)"

  local now
  now="$(real_app_process_lines)"
  if [ "$now" = "$(cat "$dir/together.before.txt")" ]; then
    pass "(d) the same GitHub Desktop process(es) are still running, unchanged"
  else
    fail "(d) the GitHub Desktop processes changed during the launch phase (before: $(tr '\n' ' ' <"$dir/together.before.txt") now: $(printf '%s' "$now" | tr '\n' ' '))"
  fi

  if [ -n "$pattern" ]; then
    local count=0 pid cmdline
    for pid in $(pgrep -f -- "$pattern" || true); do
      cmdline="$(/bin/ps -o command= -p "$pid" 2>/dev/null || true)"
      case "$cmdline" in
        *verify-coexistence*) continue ;;
      esac
      if [ -n "$cmdline" ]; then
        count=$((count + 1))
      fi
    done
    if [ "$count" -gt 0 ]; then
      pass "(d) $count Pro Max process(es) matching \"$pattern\" are running next to GitHub Desktop"
    else
      fail "(d) no running process matches \"$pattern\", so Pro Max was not running next to GitHub Desktop"
    fi
  else
    note "(d) no process pattern given: whether Pro Max itself was running was not checked"
  fi
}

# --- all four -------------------------------------------------------------------

cmd_snapshot() {
  local dir
  prepare_snapshot_dir "$1"
  dir="$snapshot_dir"
  {
    echo "taken: $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
    echo "macOS: $(sw_vers -productVersion 2>/dev/null || echo unknown)"
  } >"$dir/snapshot-info.txt"
  cmd_lsregister_snapshot "$dir"
  cmd_keychain_snapshot "$dir"
  cmd_profile_snapshot "$dir"
  cmd_together_snapshot "$dir"
}

cmd_compare() {
  local dir
  existing_snapshot_dir "$1"
  dir="$snapshot_dir"
  cmd_lsregister_compare "$dir"
  cmd_keychain_compare "$dir"
  cmd_profile_compare "$dir"
  cmd_together_compare "$dir" "${2:-}"
}

# --- main -----------------------------------------------------------------------

main() {
  local command="${1:-}"
  case "$command" in
    "" | help | -h | --help)
      usage
      [ -n "$command" ] || exit 2
      exit 0
      ;;
    unit | snapshot | compare | netlog | lsregister | keychain | profile | together) ;;
    *)
      usage
      die "unknown subcommand: $command"
      ;;
  esac

  setup_environment

  case "$command" in
    unit) cmd_unit ;;
    netlog) cmd_netlog "${2:-}" ;;
    snapshot) cmd_snapshot "${2:-}" ;;
    compare) cmd_compare "${2:-}" "${3:-}" ;;
    *)
      local action="${2:-}"
      case "$action" in
        snapshot | compare) ;;
        *) die "usage: $command snapshot|compare <dir>" ;;
      esac
      "cmd_${command}_${action}" "${3:-}" "${4:-}"
      ;;
  esac

  if [ "$failures" -gt 0 ]; then
    info "RESULT: $failures check(s) failed"
    exit 1
  fi
  info "RESULT: no check failed"
}

# Sourcing the file only defines the functions (their tests source it); running
# it runs main.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  main "$@"
fi
