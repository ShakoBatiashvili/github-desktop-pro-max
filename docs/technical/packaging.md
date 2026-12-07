# Building and Packaging Desktop

This document outlines how Desktop is built and packaged. GitHub Desktop Pro
Max builds for macOS on Apple Silicon only, and has no release or publishing
step; the Windows and Linux packaging of upstream GitHub Desktop was removed.

## `webpack`

GitHub Desktop use webpack to transpile and bundle its application resources.
The configuration files that webpack uses are found under `app/`:

 - `app/webpack.common.ts` - base config and settings
 - `app/webpack.development.ts` - additional changes to base config for building
    and running Desktop in development mode
 - `app/webpack.production.ts` - additional changes to base config for building
    and running the app in production mode

The webpack configuration files organize the source files into these targets:

 - `main.js` - logic in the main process in Electron
 - `renderer.js` - logic in the renderer process in Electron
 - `crash.js` - specialised UI for displaying an error that crashed the app
 - `highlighter.js` - logic for syntax highlighting, which runs in a web worker
 - `cli.js` - logic for the `github` command line interface

Webpack also handles these steps:

 - placeholders in source for platform-specific values are now replaced, using
   `app/app-info.ts` and the values of the platform the build is being performed
   on
 - SCSS stylesheets under `app/styles/` are transpiled to CSS and emitted
 - source maps are generated to help with correlating runtime errors to the
   corresponding TypeScript source

The output from webpack is stored in the `out` directory, and this folder is
ignored in version control.

The renderer includes the Copilot SDK's native Koffi dependency. Only the
`@koromix/koffi-<platform>-<architecture>` package matching the build target is
bundled, even if cross-compilation setup installed optional packages for other
platforms. The architecture comes from `getDistArchitecture()` (including its
`npm_config_arch` override), not necessarily the build machine's architecture.
The target package must be installed; a missing package fails the build.
`npm run test:script` verifies that multiple installed Koffi packages produce only
the target's `koffi.node`, without filename collisions.

## `app/package.json`

The `version` attribute in `app/package.json` is the canonical reference for
the version number you see in the **About** view of GitHub Desktop.

## `changelog.json`

In upstream GitHub Desktop this file tracks the user-facing changes of each
release. GitHub Desktop Pro Max has no release notes, so it only holds the
minimal structure that `script/validate-changelog.ts` and the app accept.

## `script/build.ts`

After webpack the next component in the pipeline is  `script/build.ts` which
handles moving app resources into place and launching `electron-packager`, which
merges the application resources and Electron runtime for the current
platform into an executable program.

This script is responsible for:

 - merging additional static resources into the output directory
 - generating a license bundle from the projects that Desktop uses, which are
   accessible from the **About GitHub Desktop** dialog
 - generating license metadata from the `choosealicense.com` source repository,
   so the user can add a suitable license to their new repository when creating
   a repository in Desktop

`electron-packager` is also responsible for code-signing on macOS at this stage,
and if you do not have this configured you will likely see an error like this:

```
Packaging app for platform darwin x64 using electron v2.0.9
WARNING: Code sign failed; please retry manually. Error: No identity found for signing.
```

This is fine for development purposes. GitHub Desktop Pro Max always signs
ad hoc (identity `-`), for development and production builds alike, so no
signing certificate is needed; it is meant to be built and installed locally,
not distributed.

## `script/package.ts`

After the build is the final step is to package the application for distribution
to end users, and this is where much of the platform-specific variations occur.

### macOS

macOS does not need any additional work, as the previous step generated an
application bundle and performed the required code-signing.

The generated app is compressed into a `.zip` archive, reducing the download
size by ~60%.
