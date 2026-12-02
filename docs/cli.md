# Command Line Interface

GitHub Desktop Pro Max includes a CLI that lets you open repositories and clone them directly from the terminal. It is macOS only.

## Installing

Choose **GitHub Desktop Pro Max** > **Install Command Line Tool…** in the app menu. This links `/usr/local/bin/github-desktop-pro-max-cli` to the CLI script inside the app bundle (it asks for administrator rights if it cannot write there).

## Usage

```
github-desktop-pro-max-cli                           Open the current directory
github-desktop-pro-max-cli open [path]               Open the provided path
github-desktop-pro-max-cli clone [-b branch] <url>   Clone a repository by URL or name/owner (e.g. torvalds/linux)
```

### Options

- Add `-n`/`--new-window` to any of the commands above to always open the result in a new window instead of reusing an existing one.

  ```bash
  github-desktop-pro-max-cli open --new-window [path]
  ```

## Creating a shorter alias

If you find `github-desktop-pro-max-cli` too long to type, you can create a shorter alias in your shell (for example `pm`).

The examples below create an alias called `pm`; replace it with your preferred name.

### Bash or Zsh

Add this line to your `~/.bashrc` or `~/.zshrc`:

```bash
alias pm='github-desktop-pro-max-cli'
```

### Fish

Run once:

```fish
alias --save pm github-desktop-pro-max-cli
```
