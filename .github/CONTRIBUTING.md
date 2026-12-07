# Contributing to GitHub Desktop Pro Max

GitHub Desktop Pro Max is a personal fork of GitHub Desktop. It is maintained by one person in
spare time, so there is no support channel, no response-time promise and no roadmap beyond
[`docs/pro-max/PLAN.md`](../docs/pro-max/PLAN.md). Issues and pull requests in this repository are
welcome, and they are read when there is time.

Read the [README](../README.md) first: it says what exists today (only Phase 1 is in the source
tree) and what is planned.

## What should I know before I get started?

- The project is [MIT licensed](../LICENSE); see [NOTICE.md](../NOTICE.md) for credits and for what
  the license does not cover (GitHub's name and logos).
- Contributions are expected to follow the [Code of Conduct](../CODE_OF_CONDUCT.md).
- Problems that also happen in the unmodified, official GitHub Desktop are not specific to this
  fork; this repository is not the place to track them.
- Do not add GitHub logos or other third-party artwork, and never commit OAuth client IDs or
  secrets (they belong in the git-ignored `.env.local`).

## How Can I Contribute?

### Reporting bugs

Open an issue in this repository and fill in the bug report template. A good report says what you
did, what you expected and what happened, and includes the app version, your macOS version and
the log files from **Help** > **Show Logs in Finder**. Remove tokens and other secrets from
anything you attach.

### Suggesting enhancements

Open an issue with the feature request template. Say what problem the feature solves and, for
interface changes, include a sketch or screenshot.

### Sending code

1. Set up your machine as described in the [README](../README.md#requirements) and in
   [`docs/contributing/setup-macos.md`](../docs/contributing/setup-macos.md).
2. Follow the conventions in [`copilot-instructions.md`](copilot-instructions.md) (they apply to
   people as well) and the [style guide](../docs/contributing/styleguide.md).
3. Run the checks that do not start the app: `npm run lint:src`, `npm run test:unit`,
   `npm run test:script` and `npm run preflight`.
4. Do not build or launch the app outside the isolated-launch tooling described in the README.
   A stock build can take over GitHub Desktop's URL schemes.
5. Open a pull request against `pro-max/main` using the pull request template.
