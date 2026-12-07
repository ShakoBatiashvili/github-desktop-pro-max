# GitHub Desktop Pro Max - Agent Instructions

This repository contains GitHub Desktop Pro Max, a personal fork of GitHub Desktop, an open-source Electron-based Git client written in TypeScript and React. See the [README](../README.md) for what exists today and what is planned, and [docs/pro-max/PLAN.md](../docs/pro-max/PLAN.md) for the design.

## Safety rule (read first)

This fork must run beside the real GitHub Desktop without touching its data, URL schemes or keychain items. The preflight guard (`npm run preflight`, run first by every `start`, `build:*`, `package` and `test:e2e*` script) and the isolated-launch tooling were built and verified in Task 11 of [docs/pro-max/TASKS.md](../docs/pro-max/TASKS.md); the results are in [docs/pro-max/PROGRESS.md](../docs/pro-max/PROGRESS.md). Builds run outside the wrapper, behind the preflight guard. Every launch of the app, including e2e runs, goes through `script/pro-max/run-isolated.sh` with a temp `--user-data-dir` (the wrapper's fake `HOME` does not isolate Electron: only `--user-data-dir` isolates the profile, and the app refuses to start under the wrapper without it); see "Build and run on macOS" in the [README](../README.md). Do not run `npm start` or `npm run start:prod` directly, do not `npm run package` or install the app before Task 23, and run `script/pro-max/verify-coexistence.sh` (it inspects the real machine, metadata and attributes only) only when a task says so. Never read OAuth client IDs or secrets (`.env.local`), the contents of `out/` or `dist/` (a build inlines the OAuth secret), or GitHub Desktop's data folder.

## Agent workflow

Also follow the root [AGENTS.md](../AGENTS.md), including the shared
PR-preparation skill.

## Technology Stack

- **Language**: TypeScript (strict mode enabled)
- **UI Framework**: React 16.x
- **Runtime**: Electron > 38.x (see `app/.npmrc` for specific version)
- **Build Tool**: Webpack with parallel builds
- **Package Manager**: npm (bundled with the Node.js version in `.nvmrc`)
- **Node Version**: >= 22.12.0 (see `.nvmrc` for the recommended version)
- **Testing**: Node.js built-in test runner (run using `npm test`, optionally providing one or more test files e.g `npm test -- app/test/unit/repository-list-test.ts`)

## Code Style & Conventions

GitHub Desktop has been developed for many years through many iterations of technologies and coding styles, there may be conflicting styles in different parts of the codebase. When contributing new code or refactoring existing code, please follow the conventions outlined below.

### TypeScript Style

- Avoid creating new classes unless necessary; prefer functions and interfaces/types, sticking to more idiomatic TypeScript/JavaScript patterns.
- Avoid using enums; prefer union types of string literals instead.
- **Use strict TypeScript** with all strict mode checks enabled
- **Naming conventions**:
  - PascalCase for classes
  - camelCase for methods and properties
  - Interfaces MUST start with `I` prefix (e.g., `IRepository`, `ICommit`)
  - Avoid reserved keywords as variable names (`any`, `Number`, `String`, `Boolean`, `Undefined`, etc.)
- **Type safety**:
  - Avoid using `as` for type assertions, prefer proper type narrowing and guards.
  - Use the `assertNever` helper (from `app/src/lib/fatal-error.ts`) for exhaustiveness checks in switch statements or conditional logic
  - Avoid non-null assertions (`!`) unless absolutely necessary
  - Write custom type definitions when none exist
  - Avoid `any` unless absolutely necessary
- **Member ordering in classes**:
  1. Static fields
  2. Static methods
  3. Instance fields
  4. Abstract methods
  5. Constructor
  6. Instance methods
- **Visibility modifiers**: Always use explicit member accessibility (`public`, `private`, `protected`)
- **Avoid default exports**: Use named exports only

### React Conventions

- **Props and State**: Always use `readonly` for props and state types to prevent accidental mutation
- **JSX**: Always use explicit boolean values (e.g., `<Component visible={true} />` instead of `<Component visible />`)
- **No binding in JSX**: Use arrow functions or pre-bind methods instead of binding in render
- **No string refs**: Use React refs API instead
- **Accessibility**: Autofocus is allowed when used appropriately in dialogs and focused contexts

### Immutability & Pure Functions

- **Prefer `const` over `let`**: Use `const` whenever possible to enforce immutability
- **Prefer ternary over reassignment**: Use `const a = condition ? value : otherValue` instead of `let` with conditional reassignment
- **Pure functions**: Write functions that operate only on their parameters when possible
- **Lift computation logic**: Separate data gathering from data processing into different functions
- **Use readonly arrays**: Mark arrays and objects as `readonly` in interfaces and function parameters

### Import Restrictions

- **Never import `ipcRenderer` directly** from `electron` or `electron/renderer` - use `import * as ipcRenderer from 'ipc-renderer'` (app/src/lib/ipc-renderer.ts) for strongly typed IPC methods
- **Never import `ipcMain` directly** from `electron` or `electron/main` - use `import * as ipcMain from 'ipc-main'` (app/src/lib/ipc-main.ts) for strongly typed IPC methods

### Code Quality

- **Curly braces**: Always use curly braces for control structures
- **Strict equality**: Use `===` and `!==` (smart equality checking allowed)
- **No `eval`**: Never use `eval()`
- **No `var`**: Use `const` or `let`
- **Async operations**: Use async/await, avoid synchronous Node.js APIs in application code (use `Sync` suffix when necessary)
- **Git arguments**: Follow the [Git command argument conventions](../docs/contributing/styleguide.md#git-command-arguments) for option boundaries, revision and path separators, canonical refs, and caller-shaped tests.

### Documentation

- **Use JSDoc format** for documentation with `/**` opener (exactly two stars)
- **Document public APIs**: All public classes, methods, and properties should have JSDoc comments
- **Format**: Use a short title line followed by blank line before detailed description
- **AppStore methods**: Internal methods called by Dispatcher should be prefixed with `_` and include comment: `/** This shouldn't be called directly. See 'Dispatcher'. */`

### ESLint Rules

The codebase uses comprehensive ESLint rules. Key custom rules:
- `insecure-random`: Prevents use of insecure random number generation
- `react-no-unbound-dispatcher-props`: Enforces proper dispatcher prop handling
- `react-readonly-props-and-state`: Prevents mutation of React props and state
- `react-proper-lifecycle-methods`: Enforces correct React lifecycle usage
- `no-loosely-typed-webcontents-ipc`: Ensures type-safe IPC communication

## Building & Testing

### Development Workflow

```bash
# Install dependencies
npm ci

# Static checks (these never start the app)
npx tsc --noEmit -p tsconfig.json
npm run lint:src
npm run preflight
```

### Testing

```bash
# Run all tests
npm run test:unit
```

**Test Conventions**:
- Use Node.js built-in test runner (not Jest or Mocha)
- Test files should be in `app/test/unit/` directory
- Use `.ts` or `.tsx` extensions
- Avoid synchronous tests; use async/await.

### Linting

```bash
# Run all linters
npm run lint

# Fix auto-fixable issues
npm run lint:fix

# Lint source code
npm run lint:src

# Check Markdown files
npm run markdownlint

# Format with Prettier
npm run prettier

# Fix Prettier issues
npm run prettier -- --write
```

## Security & Quality

### Security

- **Never commit secrets, passwords, or sensitive data**
- **Validate and sanitize user input**
- **Follow secure coding practices**: Review code for XSS, injection, and other vulnerabilities
- **Report security issues**: Follow [SECURITY.md](../SECURITY.md), not public issues

### Git Practices

- **Follow commit message conventions**: Clear, descriptive commit messages
- **Reference issues**: Include issue numbers in commits when applicable

## Project Structure

- **`app/`**: Application source code and assets
  - `app/src/`: TypeScript source files
  - `app/test/`: Test files
  - `app/static/`: Static assets
  - `app/styles/`: SASS stylesheets
- **`script/`**: Build and utility scripts
- **`docs/`**: Documentation
  - `docs/contributing/`: Contributor guides
  - `docs/process/`: Process documentation
  - `docs/technical/`: Technical documentation
- **`eslint-rules/`**: Custom ESLint rules
- **`.github/`**: GitHub-specific files (issue templates, pull request template, contributing guide, agent instructions and skills)

## Development Tips

- **Use the Dispatcher**: Route state-changing interactions through the `Dispatcher` to the `AppStore`
- **Avoid direct AppStore manipulation**: Methods in AppStore should be called via Dispatcher
- **Leverage TypeScript**: Use type system for compile-time verification of exhaustiveness and correctness

## Contributing

- See [CONTRIBUTING.md](CONTRIBUTING.md) for detailed contribution guidelines
- Follow the [Engineering Values](../docs/contributing/engineering-values.md)
- Review [Style Guide](../docs/contributing/styleguide.md) before submitting code
- Setup instructions: [../docs/contributing/setup.md](../docs/contributing/setup.md)

## Code of Conduct

This project adheres to the Contributor Covenant [Code of Conduct](../CODE_OF_CONDUCT.md). All interactions must be respectful and professional.

## Resources

- [README](../README.md) and [project plan](../docs/pro-max/PLAN.md)
- [Upstream GitHub Desktop](https://github.com/desktop/desktop), the project this is forked from
- [Known issues](../docs/known-issues.md)

## When Making Changes

1. **Keep changes minimal**: Make the smallest possible changes to achieve the goal
2. **Run tests frequently**: Test after each meaningful change
3. **Run `npm run lint:fix` after any code change**: This runs Prettier and ESLint with auto-fix to ensure formatting and lint rules are satisfied before committing
4. **Update documentation**: Update docs if changes affect documented behavior
5. **Follow existing patterns**: Match the style and patterns already in the codebase
6. **Don't remove working code**: Only modify what's necessary for the task

### Usage Data Changes

When changing stats fields, dimensions, measures, serialization, or endpoint request envelopes:

1. Run `npm run generate-example-usage-data`.
2. Run `npm test -- app/test/unit/usage-data-test.ts`.
3. Commit the updated `docs/process/usage-data.json`.

Never edit `docs/process/usage-data.json` manually. It must match the request body generated by `StatsStore`.
