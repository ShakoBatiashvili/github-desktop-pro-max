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

  /**
   * Only files whose repository-relative path matches one of these globs (the
   * allowlist's syntax) are scanned. Every file is scanned when it is not set.
   */
  readonly paths?: ReadonlyArray<string>

  /**
   * Match against the file with its comments blanked out (see
   * {@link blankComments}), so a name that a comment merely mentions is not a
   * hit. Line numbers are unaffected.
   */
  readonly ignoreComments?: boolean

  /**
   * The rule is about what a file says, not what it is called, so it is not
   * applied to file and directory names (see {@link findForbiddenPaths}).
   */
  readonly contentOnly?: boolean

  /**
   * Text that is allowed in one file: in files whose path matches `path` (a
   * glob), every match of `pattern` is blanked out before the rule is applied,
   * so exactly those places are not reported and nothing else in the file is
   * exempt. Exempting a declaration by name is only worth anything because the
   * path must match too.
   */
  readonly exemptions?: ReadonlyArray<{
    readonly path: string
    readonly pattern: RegExp
  }>
}

export interface IPreflightHit {
  readonly rule: string
  readonly path: string
  /** 1-based line on which the match starts. */
  readonly line: number
}

/** A forbidden string in the name of a file or of one of its directories. */
export interface IPreflightPathHit {
  readonly rule: string
  /** Repository-relative path using forward slashes. */
  readonly path: string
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

// What may sit between the words of a name: any run of whitespace (line breaks
// and indentation included), `_` and `-`, and the `//`, `*` or `#` that carries
// a comment on to the next line, so `Desktop\n * Plus` in a wrapped doc comment
// is the name too. A comment marker only counts as one when whitespace sits on
// both sides of it, so `desktop*plus` and `desktop#plus` stay clean.
const nameSeparator = '(?:[\\s_-]|(?<=\\s)(?:\\/\\/|\\*|#)(?=\\s))*'

// The service names that GitHub Desktop stores its secrets under. A fork that
// reuses them reads, overwrites and deletes the sign-ins of the real app.
// Four shapes are reported, none of them inside a comment (and only below
// app/src, see the rule):
//   - a service name as such: a literal that starts `GitHub Desktop - ` or
//     `GitHub Desktop Dev - `, in any kind of quotes;
//   - the development name `GitHub Desktop Dev` as a literal of its own, which
//     only exists to be picked by `__DEV__ ? ... : ...`;
//   - the bare name: a string literal that is exactly `GitHub Desktop`, wherever
//     it is (an argument of keytar, of a wrapper around it, a constant of any
//     name, an array element, a return value). The one place that has a good
//     reason for it is the importer, which looks for the real app by that name;
//     its two constants are exempt in that file only (see the rule);
//   - a constant that is named like a service, a keychain, a prefix or the
//     app's name, in any case and with or without underscores (`SERVICE`,
//     `SERVICE_NAME`, `KEYCHAIN_SERVICE`, `APP_NAME`, `prefix`, `NAME`), and
//     whose value starts with the real app's name without being ours.

/** `service` as a pattern that ignores case: `[Ss][Ee][Rr]...`. */
const anyCase = (word: string) =>
  [...word].map(c => `[${c.toUpperCase()}${c.toLowerCase()}]`).join('')

// The words that make a name a likely home for a service name.
const serviceLikeWords = [
  anyCase('service'),
  anyCase('keychain'),
  anyCase('keyring'),
  anyCase('prefix'),
  `${anyCase('app')}_?${anyCase('name')}`,
]

const serviceLikeName =
  `(?:[\\w$]*(?:${serviceLikeWords.join('|')})[\\w$]*` + `|${anyCase('name')})`

const legacyKeychainNamePattern = new RegExp(
  [
    `['"\`]GitHub Desktop(?: Dev)? - `,
    `['"]GitHub Desktop Dev['"]`,
    '([\'"`])GitHub Desktop\\1',
    // Reported at the literal, whichever line the constant's name is on.
    `['"\`](?<=\\b${serviceLikeName}\\s*(?:(?::[^=;\\n]+)?=|:)\\s*(?:[^;\\n]*\\?\\s*)?['"\`])GitHub Desktop(?! Pro Max)`,
  ].join('|')
)

// The importer finds the real GitHub Desktop by its process name and by the
// name of its profile folder, so these two declarations hold the bare name for
// good reason. They are exempt in that one file, spelled exactly like this.
const importerExemptions = [
  {
    path: 'app/src/main-process/profile-import.ts',
    pattern:
      /\bconst\s+SourceApp(?:Process|Directory)Name\s*=\s*(['"`])GitHub Desktop\1/,
  },
]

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
    // `desktop-plus`, `desktop_plus`, `DesktopPlus`, in any case, and also with
    // the words further apart: several spaces, or a line break (and whatever
    // indents or comments the next line) between them. The pattern is matched
    // against the whole file, so a wrapped name is found and reported on the
    // line it starts on.
    pattern: new RegExp(`desktop${nameSeparator}plus`, 'i'),
    description: 'Desktop Plus product, package or repository name',
  },
  {
    id: 'plus-author',
    // `polrivero` is covered by the optional separator.
    pattern: new RegExp(`pol${nameSeparator}rivero`, 'i'),
    description: "Desktop Plus's author handle or name",
  },
  {
    id: 'unknown-url-scheme',
    pattern: unknownUrlSchemePattern,
    description: `URL scheme registration other than ${allowedUrlSchemes.join(
      ' and '
    )}`,
    contentOnly: true,
  },
  {
    id: 'hardcoded-oauth-credential',
    pattern: hardcodedCredentialPattern,
    description:
      'OAuth client ID or secret hardcoded in a devClientId*/devClientSecret* variable; credentials belong in .env.local',
    contentOnly: true,
  },
  {
    id: 'legacy-keychain-name',
    pattern: legacyKeychainNamePattern,
    description:
      "GitHub Desktop's own keychain service name; build service names from getKeychainAppName() so the apps never share secrets",
    paths: ['app/src/**'],
    ignoreComments: true,
    contentOnly: true,
    exemptions: importerExemptions,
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
 * Replaces every comment in JavaScript or TypeScript source with spaces, so
 * that offsets and line breaks stay where they were. Comment markers inside
 * string and template literals are left alone, and so are the parts of a
 * template literal that are text; the `${...}` expressions in one are code.
 *
 * This is a scanner, not a parser: a regular expression literal that contains
 * a quote or a comment marker can confuse it. It only ever blanks text, so the
 * worst that can happen is that a match is missed, never that one is invented.
 */
export function blankComments(content: string): string {
  const out = content.split('')
  const length = content.length

  const blank = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      if (out[i] !== '\n' && out[i] !== '\r') {
        out[i] = ' '
      }
    }
  }

  // One entry per `${` that is still open: the depth of `{` inside it.
  const openExpressions: number[] = []
  let inTemplate = false
  let i = 0

  while (i < length) {
    const c = content[i]

    if (inTemplate) {
      if (c === '\\') {
        i += 2
      } else if (c === '`') {
        inTemplate = false
        i++
      } else if (c === '$' && content[i + 1] === '{') {
        openExpressions.push(0)
        inTemplate = false
        i += 2
      } else {
        i++
      }
      continue
    }

    const next = content[i + 1]

    if (c === '/' && next === '/') {
      let end = content.indexOf('\n', i)
      end = end === -1 ? length : end
      blank(i, end)
      i = end
    } else if (c === '/' && next === '*') {
      const close = content.indexOf('*/', i + 2)
      const end = close === -1 ? length : close + 2
      blank(i, end)
      i = end
    } else if (c === "'" || c === '"') {
      // These cannot span lines, so a stray quote (an apostrophe in JSX text)
      // stops at the end of its line.
      i++
      while (i < length && content[i] !== c && content[i] !== '\n') {
        i += content[i] === '\\' ? 2 : 1
      }
      i++
    } else if (c === '`') {
      inTemplate = true
      i++
    } else if (c === '{' && openExpressions.length > 0) {
      openExpressions[openExpressions.length - 1]++
      i++
    } else if (c === '}' && openExpressions.length > 0) {
      if (openExpressions[openExpressions.length - 1] === 0) {
        openExpressions.pop()
        inTemplate = true
      } else {
        openExpressions[openExpressions.length - 1]--
      }
      i++
    } else {
      i++
    }
  }

  return out.join('')
}

/** Replaces every match of `pattern` with spaces (line breaks stay). */
function blankMatches(text: string, pattern: RegExp): string {
  return text.replace(pattern, match => match.replace(/[^\r\n]/g, ' '))
}

/** Whether a rule is limited to some paths, and this is not one of them. */
function isOutOfScope(
  scopes: ReadonlyArray<RegExp> | undefined,
  path: string
): boolean {
  return scopes !== undefined && !scopes.some(scope => scope.test(path))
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
    scopes: r.paths?.map(globToRegExp),
    ignoreComments: r.ignoreComments === true,
    exemptions: (r.exemptions ?? []).map(e => ({
      path: globToRegExp(e.path),
      pattern: withGlobalFlag(e.pattern),
    })),
  }))
  const hits: IPreflightHit[] = []

  for (const { path, content } of files) {
    if (isAllowlisted(path, allowlist)) {
      continue
    }

    let lineStarts: ReadonlyArray<number> | undefined
    let withoutComments: string | undefined
    for (const {
      id,
      pattern,
      scopes,
      ignoreComments,
      exemptions,
    } of compiled) {
      if (isOutOfScope(scopes, path)) {
        continue
      }

      let text = content
      if (ignoreComments) {
        withoutComments ??= blankComments(content)
        text = withoutComments
      }
      for (const exemption of exemptions) {
        if (exemption.path.test(path)) {
          text = blankMatches(text, exemption.pattern)
        }
      }

      const seen = new Set<number>()
      for (const match of text.matchAll(pattern)) {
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

/**
 * Applies the rules to the paths themselves, so that a file or a directory
 * named after what the rules forbid (`desktop-plus-cli.sh`,
 * `desktop-plus-logo.ts`) is found even when its content is clean, binary or
 * not read at all. Rules marked `contentOnly` are left out. A rule is reported
 * at most once per path, hits are sorted by path and then rule id.
 *
 * The allowlist is not consulted: it exists for files that may *say* the
 * forbidden strings (documentation, the rules themselves), and nothing may be
 * *named* after them.
 */
export function findForbiddenPaths(
  paths: ReadonlyArray<string>,
  rules: ReadonlyArray<IPreflightRule>
): ReadonlyArray<IPreflightPathHit> {
  const compiled = rules
    .filter(r => r.contentOnly !== true)
    .map(r => ({ id: r.id, pattern: withGlobalFlag(r.pattern) }))
  const hits: IPreflightPathHit[] = []

  for (const path of paths) {
    for (const { id, pattern } of compiled) {
      if (path.match(pattern) !== null) {
        hits.push({ rule: id, path })
      }
    }
  }

  const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
  return hits.sort((a, b) => compare(a.path, b.path) || compare(a.rule, b.rule))
}
