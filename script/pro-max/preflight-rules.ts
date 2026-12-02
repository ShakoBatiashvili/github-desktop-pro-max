/**
 * Pure matching logic for the Pro Max preflight guard.
 *
 * This file must stay free of Node-only imports so the unit tests (which are
 * type-checked against the app's tsconfig) can import it directly. The CLI in
 * `preflight.ts` does all file-system and git access.
 *
 * Every forbidden string lives in this file or in a docs/test fixture, so this
 * file and the allowlist are themselves allowlisted.
 */

export interface IPreflightRule {
  /** Stable kebab-case identifier, printed next to every hit. */
  readonly id: string
  /**
   * Matched against the whole file content, so a pattern may span lines. The
   * rule is applied with the global flag whether or not the pattern has it.
   */
  readonly pattern: RegExp
  readonly description: string
}

export interface IPreflightHit {
  readonly rule: string
  readonly path: string
  /** 1-based line on which the match starts. */
  readonly line: number
}

export interface IPreflightFile {
  /** Repository-relative path using forward slashes. */
  readonly path: string
  readonly content: string
}

/** The only two URL schemes the app may register. */
const allowedUrlSchemes: ReadonlyArray<string> = [
  'x-github-desktop-pro-max-client',
  'x-github-desktop-pro-max-auth',
]

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/** A pattern matching any of the given literal strings. */
const literals = (...values: ReadonlyArray<string>) =>
  new RegExp(values.map(escapeRegExp).join('|'))

const allowedSchemeAlternation = allowedUrlSchemes.map(escapeRegExp).join('|')

// An allowed scheme followed by something that cannot continue a scheme name,
// so `x-github-desktop-pro-max-clientfoo` is still reported.
const notAnAllowedScheme = `(?!(?:${allowedSchemeAlternation})(?![\\w.+-]))`

const unknownUrlSchemePattern = new RegExp(
  [
    // Linux MimeType entries and `xdg-mime` invocations.
    `x-scheme-handler\\/${notAnAllowedScheme}[\\w.+-]+`,
    // Info.plist: report each unexpected <string> inside a
    // CFBundleURLSchemes array, on its own line.
    `(?<=<key>CFBundleURLSchemes<\\/key>\\s*<array>(?:\\s*<string>[^<]*<\\/string>)*\\s*)<string>(?!(?:${allowedSchemeAlternation})<\\/string>)[^<]*<\\/string>`,
    // The electron-packager `protocols[].schemes` array in script/build.ts.
    `(?<=\\bschemes\\s*:\\s*\\[(?:\\s*['"][^'"]*['"]\\s*,)*\\s*)['"](?!(?:${allowedSchemeAlternation})['"])[^'"]*['"]`,
  ].join('|')
)

// Matches an assignment (or object property) of a non-empty string literal to a
// devClientId* or devClientSecret* name. `\s*` after the operator lets it span
// the line break prettier inserts for long literals. This is deliberately
// broader than "20-40 hex characters or Ov23li-style": GitHub's hex pair and
// `Ov23li` client IDs are covered, and so are the opaque tokens of the other
// providers (Bitbucket, GitLab, Codeberg, Gitea) whose constants must not
// survive either.
const hardcodedCredentialPattern =
  /\bdevClient(?:Id|Secret)\w*\s*(?:(?::[^=;\n]+)?=|:)\s*['"`][^'"`\s]{8,}['"`]/

export const defaultRules: ReadonlyArray<IPreflightRule> = [
  {
    id: 'legacy-url-scheme',
    pattern: literals(
      'x-github-client',
      'github-mac',
      'x-github-desktop-auth',
      'x-github-desktop-dev-auth'
    ),
    description:
      'GitHub Desktop / Desktop Plus URL scheme; it would take over links meant for the original app',
  },
  {
    id: 'legacy-bundle-id',
    pattern: literals('com.github.GitHubClient'),
    description: "GitHub Desktop's bundle identifier",
  },
  {
    id: 'central-github',
    pattern: literals('central.github.com'),
    description: "GitHub Desktop's update and release-notes host",
  },
  {
    id: 'plus-domain',
    pattern: literals('desktop-plus.org', 'org.desktop-plus'),
    description: "Desktop Plus's domain or reverse-DNS identifier",
  },
  {
    id: 'plus-name',
    // Every spelling of the product name: `Desktop Plus`, `GitHub Desktop Plus`,
    // `desktop-plus`, `desktop_plus`, `DesktopPlus`, in any case.
    pattern: /desktop[\s_-]?plus/i,
    description: 'Desktop Plus product, package or repository name',
  },
  {
    id: 'plus-author',
    // `polrivero` is covered by the optional separator.
    pattern: /pol[\s_-]?rivero/i,
    description: "Desktop Plus's author handle or name",
  },
  {
    id: 'unknown-url-scheme',
    pattern: unknownUrlSchemePattern,
    description: `URL scheme registration other than ${allowedUrlSchemes.join(
      ' and '
    )}`,
  },
  {
    id: 'hardcoded-oauth-credential',
    pattern: hardcodedCredentialPattern,
    description:
      'OAuth client ID or secret hardcoded in a devClientId*/devClientSecret* variable; credentials belong in .env.local',
  },
]

const globToRegExp = (glob: string) =>
  new RegExp(
    '^' +
      glob
        .split('**')
        .map(part => part.split('*').map(escapeRegExp).join('[^/]*'))
        .join('.*') +
      '$'
  )

/**
 * Whether the repository-relative path matches one of the allowlist patterns.
 * Patterns are anchored at the repository root and support `**` (anything,
 * including `/`), `*` (anything except `/`) and exact paths.
 */
export function isAllowlisted(path: string, allowlist: ReadonlyArray<string>) {
  return allowlist.some(glob => globToRegExp(glob).test(path))
}

const withGlobalFlag = (pattern: RegExp) =>
  pattern.global ? pattern : new RegExp(pattern.source, `${pattern.flags}g`)

/** Offsets at which each line starts, for turning match offsets into lines. */
function getLineStarts(content: string) {
  const starts = [0]
  for (
    let i = content.indexOf('\n');
    i !== -1;
    i = content.indexOf('\n', i + 1)
  ) {
    starts.push(i + 1)
  }
  return starts
}

/** 1-based line containing `offset`, by binary search over the line starts. */
function lineAt(lineStarts: ReadonlyArray<number>, offset: number) {
  let low = 0
  let high = lineStarts.length - 1
  while (low < high) {
    const mid = Math.ceil((low + high) / 2)
    if (lineStarts[mid] <= offset) {
      low = mid
    } else {
      high = mid - 1
    }
  }
  return low + 1
}

/**
 * Finds every place in `files` where one of the `rules` matches, skipping
 * allowlisted paths. A rule is reported at most once per line. Hits are sorted
 * by path, then line, then rule id.
 */
export function findForbiddenStrings(
  files: ReadonlyArray<IPreflightFile>,
  rules: ReadonlyArray<IPreflightRule>,
  allowlist: ReadonlyArray<string>
): ReadonlyArray<IPreflightHit> {
  const compiled = rules.map(r => ({
    id: r.id,
    pattern: withGlobalFlag(r.pattern),
  }))
  const hits: IPreflightHit[] = []

  for (const { path, content } of files) {
    if (isAllowlisted(path, allowlist)) {
      continue
    }

    let lineStarts: ReadonlyArray<number> | undefined
    for (const { id, pattern } of compiled) {
      const seen = new Set<number>()
      for (const match of content.matchAll(pattern)) {
        lineStarts ??= getLineStarts(content)
        const line = lineAt(lineStarts, match.index ?? 0)
        if (!seen.has(line)) {
          seen.add(line)
          hits.push({ rule: id, path, line })
        }
      }
    }
  }

  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return hits.sort(
    (a, b) =>
      compare(a.path, b.path) || a.line - b.line || compare(a.rule, b.rule)
  )
}
