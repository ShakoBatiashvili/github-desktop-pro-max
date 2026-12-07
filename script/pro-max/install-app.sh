#!/bin/bash

# Check and copy the signed Pro Max bundle. The owner opens the installed app.

fail() {
  printf '%s\n' "$*" >&2
  return 1
}

bundle_id() {
  plutil -extract CFBundleIdentifier raw -expect string -o - "$1/Contents/Info.plist"
}

check_schemes() {
  local plist="$1/Contents/Info.plist"
  local types type entries index scheme client=0 auth=0
  types=$(plutil -extract CFBundleURLTypes raw -expect array -o - "$plist") || return 1
  for ((type = 0; type < types; type++)); do
    entries=$(plutil -extract "CFBundleURLTypes.$type.CFBundleURLSchemes" raw -expect array -o - "$plist") || return 1
    for ((index = 0; index < entries; index++)); do
      scheme=$(plutil -extract "CFBundleURLTypes.$type.CFBundleURLSchemes.$index" raw -expect string -o - "$plist") || return 1
      case "$scheme" in
        x-github-desktop-pro-max-client) client=$((client + 1)) ;;
        x-github-desktop-pro-max-auth) auth=$((auth + 1)) ;;
        *) return 1 ;;
      esac
    done
  done
  [ "$client" -eq 1 ] && [ "$auth" -eq 1 ]
}

cdhash() {
  local output
  output=$(codesign -dvvv "$1" 2>&1) || return 1
  printf '%s\n' "$output" | /usr/bin/awk -F= '$1 == "CDHash" {print $2}'
}

check_target() {
  local target="$1" identifier="$2"
  if [ -L "$target" ] || { [ -e "$target" ] && [ "$(bundle_id "$target")" != "$identifier" ]; }; then
    fail "The existing path is not a Pro Max bundle: $target"
    return 1
  fi
}

check_quarantine() {
  local attributes
  if ! attributes=$(xattr "$1"); then
    fail 'Could not read the bundle quarantine attributes.'
    return 1
  fi
  if printf '%s\n' "$attributes" | /usr/bin/grep -Fqx 'com.apple.quarantine'; then
    fail 'The bundle copy has a quarantine attribute.'
    return 1
  fi
}

install_main() (
  set -u

  local bundle='GitHub Desktop Pro Max.app'
  local identifier='com.shakobatiashvili.GitHubDesktopProMax'
  local here source='' dry_run=0
  here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P) || return 1

  while [ "$#" -gt 0 ]; do
    case "$1" in
      --dry-run)
        [ "$dry_run" -eq 0 ] || return 2
        dry_run=1
        ;;
      -*|'')
        printf '%s\n' 'Usage: install-app.sh [--dry-run] [<source.app>]' >&2
        return 2
        ;;
      *)
        [ -z "$source" ] || return 2
        source="$1"
        ;;
    esac
    shift
  done

  source=${source:-"$here/../../dist/GitHub Desktop Pro Max-darwin-arm64/$bundle"}
  source=${source%/}
  local target_dir=${PROMAX_INSTALL_DIR:-/Applications}
  local target="$target_dir/$bundle"
  if [ "${source##*/}" != "$bundle" ] || [ ! -d "$source" ] || [ ! -f "$source/Contents/Info.plist" ]; then
    fail "Expected a $bundle bundle with Contents/Info.plist: $source"
    return 1
  fi
  source=$(cd -- "$source" && pwd -P) || return 1
  if [ "$(bundle_id "$source")" != "$identifier" ]; then
    fail 'The source bundle identifier is not Pro Max.'
    return 1
  fi
  if ! check_schemes "$source"; then
    fail 'The source bundle must declare exactly the two Pro Max URL schemes.'
    return 1
  fi
  if ! codesign --verify --deep --strict "$source"; then
    fail 'The source bundle signature did not verify.'
    return 1
  fi
  local running_status=0
  pgrep -f 'GitHub Desktop Pro Max[.]app/Contents/MacOS/' >/dev/null || running_status=$?
  case "$running_status" in
    0) fail 'Quit GitHub Desktop Pro Max first.'; return 1 ;;
    1) ;;
    *) fail 'Could not check whether GitHub Desktop Pro Max is running.'; return 1 ;;
  esac
  check_target "$target" "$identifier" || return 1
  if [ "$target" -ef "$source" ]; then
    fail 'The source bundle is already at the install path.'
    return 1
  fi
  if [ "$dry_run" -eq 1 ]; then
    [ ! -d "$target" ] || printf 'Would move the current bundle to a backup under %s\n' "${TMPDIR:-/tmp}"
    printf 'Would copy %s to %s and verify the installed signature, CDHash and quarantine state.\n' "$source" "$target"
    return 0
  fi

  local expected backup='' stage=''
  expected=$(cdhash "$source") || return 1
  if [ -z "$expected" ]; then
    fail 'Could not read the source bundle CDHash.'
    return 1
  fi
  local lock="$target_dir/.promax-install.lock"
  if ! mkdir -- "$lock"; then
    fail 'A Pro Max install is already in progress, or the destination could not be locked.'
    return 1
  fi
  trap '[ -z "$stage" ] || rm -rf -- "$stage"; rmdir -- "$lock"' EXIT
  stage=$(mktemp -d "$target_dir/.promax-install.XXXXXX") || return 1

  if ! ditto "$source" "$stage/$bundle" ||
     ! codesign --verify --deep --strict "$stage/$bundle" ||
     [ "$(cdhash "$stage/$bundle")" != "$expected" ]; then
    fail 'The bundle copy did not match the verified source.'
    return 1
  fi
  check_quarantine "$stage/$bundle" || return 1

  check_target "$target" "$identifier" || return 1
  if [ -e "$target" ]; then
    backup="${TMPDIR:-/tmp}/promax-previous-install.$(date +%Y%m%d%H%M%S).app"
    if [ -e "$backup" ] || [ -L "$backup" ]; then
      fail "The backup path already exists: $backup"
      return 1
    fi
    mv -- "$target" "$backup" || return 1
  fi
  if ! mv -- "$stage/$bundle" "$target_dir/"; then
    if [ -n "$backup" ] && [ ! -e "$target" ]; then
      mv -- "$backup" "$target" || fail "The previous app is saved at $backup"
    fi
    return 1
  fi

  if ! codesign --verify --deep --strict "$target" ||
     [ "$(cdhash "$target")" != "$expected" ] ||
     ! check_quarantine "$target"; then
    fail 'The installed bundle failed signature, CDHash or quarantine verification.'
    if mv -- "$target" "$stage/$bundle" && [ -n "$backup" ]; then
      mv -- "$backup" "$target" || fail "The previous app is saved at $backup"
    fi
    return 1
  fi

  printf 'Installed %s\n' "$target"
  printf 'CDHash matches the source. No quarantine attribute.\n'
  [ -z "$backup" ] || printf 'Previous bundle saved at %s\n' "$backup"
)

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  install_main "$@"
fi
