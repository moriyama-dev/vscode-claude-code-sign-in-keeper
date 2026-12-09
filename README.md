# Sign-in Keeper for Claude Code

English | [日本語](https://github.com/moriyama-dev/vscode-claude-code-sign-in-keeper/blob/main/README.ja.md)

Found a problem or have an idea? [Open an issue on GitHub](https://github.com/moriyama-dev/vscode-claude-code-sign-in-keeper/issues).

Claude Code's normal sign-in on a machine ends after about a month, and using Claude Code does not extend it. On servers you reach over SSH, that means signing in again on each one, every month. This extension shows when the sign-in ends on every machine you connect to, and renews it from one button, either with the normal sign-in or with a token that lasts a year.

## What it does

- **Shows both credentials.** A view in the Activity Bar lists each machine with its 1-year token and its normal sign-in, the date each one ends, the days left, and which one Claude Code uses. When both are there, the 1-year token takes precedence, and the view says so.
- **Remembers machines.** Machines you connected to before stay in the list with what was true the last time, so you can see which server needs attention before you open it.
- **Days left in the status bar.** For the machine the window is connected to, for example `Claude 1y · 352d` or `Claude · 28d`. It turns yellow when few days are left (7 by default) and red in the last 3 days. You can turn it off.
- **Renews in one go.** **Renew Sign-in…** offers:
  - **Issue a 1-year token**: runs `claude setup-token` in a terminal, checks that the new token answers, saves it in Claude Code's settings on that machine, and takes the old one out.
  - **Sign in again normally**: runs `claude auth login` in a terminal and checks that the sign-in was extended.
  - **Stop using the 1-year token**: goes back to the normal sign-in.
- **Reminds you before it ends**, once a day, with a **Renew** button.

## How renewing works

The extension runs the official Claude Code command in a VS Code terminal. In a Remote-SSH window, VS Code opens the approval page in the browser on your own computer and passes the answer back to the server, so there is nothing to copy. If you are already signed in to claude.ai in that browser, the approval is usually one click or none.

A 1-year token is stored where Claude Code reads it: `env.CLAUDE_CODE_OAUTH_TOKEN` in `~/.claude/settings.json` on that machine (or in `$CLAUDE_CONFIG_DIR`). Both the `claude` command line and the Claude Code extension use it. New Claude Code sessions pick it up; restart sessions that are already open.

The normal sign-in is left as it is when you switch to a 1-year token. It stays as a backup, and you can go back to it at any time.

## Things to know

- **A 1-year token is for chat and coding only.** Remote Control, Claude in Chrome and the connectors you add on claude.ai need the normal sign-in. This is how Claude Code's long-lived tokens work: they carry only the permission to use the model. On a machine where you rely on those, keep the normal sign-in.
- **An old token keeps working until you log it out on claude.ai.** There is no command or API to revoke one, so the extension takes it out of the machine's settings and tells you which entry to log out: on claude.ai, open Settings → Account → the list of places you are logged in, find the Claude Code token entry with the sign-in time the extension shows, and choose “…” → Log out. It may be on a later page; the plain “Claude Code” entries are normal sign-ins, so leave those alone. Set **Time Zone** in the settings to your own so that the times match.
- **API settings win.** If `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `apiKeyHelper` or a cloud provider is set, Claude Code uses that instead of either credential. The view tells you when this happens.
- A 1-year token needs a Claude subscription that allows `claude setup-token` (Pro, Max, Team or Enterprise).

## Privacy

- Tokens never leave the machine they are for. They are not logged, not shown, and not stored by the extension. To recognise a token later, it keeps a short fingerprint (part of a SHA-256 hash) with the issue and expiry dates, in its own folder on that machine.
- The list of machines, kept by VS Code on your computer, holds only names, dates and state names.
- The extension itself sends nothing anywhere. To check a new token before saving it, it asks Claude Code one short question with that token, which uses a very small amount of your plan.

## Requirements

- Claude Code on the machine: the Claude Code extension, or the `claude` command line.
- Linux, macOS or Windows on the machine. On Windows, the terminal cannot be read by the extension, so you copy the new token from it and paste it into the box that appears.

## Install

The extension runs on the machine Claude Code runs on. In a Remote-SSH window, install it **in the remote** (the Extensions view shows an **Install in SSH: …** button). VS Code and VSCodium keep it updated automatically.

### VS Code (Windows, macOS, Linux)

1. Open the Extensions view (`Ctrl+Shift+X`, or `Cmd+Shift+X` on macOS).
2. Search for **Sign-in Keeper for Claude Code** and choose **Install**.

Or from a terminal:

```bash
code --install-extension moriyama-dev.vscode-claude-code-sign-in-keeper
```

### VSCodium (Windows, macOS, Linux)

The extension is on [Open VSX](https://open-vsx.org/extension/moriyama-dev/vscode-claude-code-sign-in-keeper). Search for it in the Extensions view, or run:

```bash
codium --install-extension moriyama-dev.vscode-claude-code-sign-in-keeper
```

### From a file

Each release on [GitHub](https://github.com/moriyama-dev/vscode-claude-code-sign-in-keeper/releases) has a `.vsix` file. In the Extensions view, choose **…** → **Install from VSIX…**. Installed this way, it does not update by itself.

## Settings

| Setting                                    | Default | What it does                                                                                                  |
| ------------------------------------------ | ------- | ------------------------------------------------------------------------------------------------------------- |
| `claudeCodeSignInKeeper.statusBar.enabled` | `true`  | Shows the days left in the status bar.                                                                        |
| `claudeCodeSignInKeeper.warningDays`       | `7`     | Warns when fewer days than this are left.                                                                     |
| `claudeCodeSignInKeeper.timeZone`          | (empty) | Time zone for dates, such as `America/Toronto`. Empty uses the machine's own, which on a server is often UTC. |

## Feedback

**Report an Issue** and **Request a Feature** are in the view's **…** menu and in the Command Palette. They open a new GitHub issue with the extension's version, the editor and the system already filled in. No token, machine name or account detail is included.

## License

[MIT](LICENSE)
