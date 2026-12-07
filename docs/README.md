# GitHub Desktop Documentation

This is the development documentation of GitHub Desktop Pro Max, a fork of
[GitHub Desktop](https://github.com/desktop/desktop). The Pro Max-specific
documents are in [pro-max/](pro-max/): the [plan](pro-max/PLAN.md) and the
[task list](pro-max/TASKS.md). Most other documents here were inherited from
the original project and have not been adapted: they describe its team, issue
tracker and processes, and parts of them still mention Windows and Linux or
the release process, which this fork does not have.

## Contributing

If you are interested in contributing to the project, you should read these
resources to get familiar with how things work:

 - **[How Can I Contribute?](../.github/CONTRIBUTING.md#how-can-i-contribute)** -
    details about how you can participate
 - **[Development Environment Setup](contributing/setup.md)** - everything
    you need to know to get Desktop up and running
 - **[Engineering Values](contributing/engineering-values.md)** - our high-level engineering values
 - **[Style Guide](contributing/styleguide.md)** - notes on the coding style
 - **[Tooling](contributing/tooling.md)** - if you have a preferred IDE,
    there's some enhancements to make your life easier
 - **[Troubleshooting](contributing/troubleshooting.md)** - some additional
    known issues if you're having environment issues

## Process

Details about how the original GitHub Desktop team organizes its work:

 - **[Roadmap](process/roadmap.md)** - the future as planned so far
 - **[Issue Triage](process/issue-triage.md)** - how we address issues reported
    by users
 - **[Pull Requests](process/pull-requests.md)** - how code contributions are submitted and reviewed

## Technical

These documents contain more details about the internals of GitHub Desktop
and how things work:

 - **[Dialogs](technical/dialogs.md)** - details about the dialog component API
 - **[Windows menu bar](technical/windows-menu-bar.md)** - Electron doesn't
    provide inbuilt support for styling the menu for Windows, so we've created
    our own custom components to achieve this.
 - **[OAuth App](technical/oauth.md)** - how GitHub sign-in is configured with
    your own OAuth App, and how accounts and credentials are handled.
 - **[Building and Packaging Desktop](technical/packaging.md)** - Outlines how
    Desktop is built and packaged for macOS
 - **[Automatic Git Proxy support](technical/proxies.md)** - A pre-launch overview
    and troubleshooting guide for the Git automatic proxy support in GitHub Desktop.
