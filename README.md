# pi-quota-usage

A Pi extension that renders a compact quota usage widget between the prompt editor and the footer.

It uses **Pi auth only** and currently targets **Linux**.

It shows:
- OpenAI Codex quota tied to your ChatGPT account
- GitHub Copilot premium request quota
- Remaining quota, so the bars count down as usage goes up
- Relative reset times
- Per-provider stale indicators when cached data is being shown

## Example

```text
Codex 5h ████░░ 62% left • 2h 2m  ·  1w █████░ 81% left • 4d  │  Copilot ██████░░ 218/300 left • 12d
```

## Features

- Zero-config when Pi auth already exists
- Uses Pi's existing `openai-codex` and `github-copilot` auth
- Refreshes every minute by default
- Keeps the last good values in memory when refresh fails
- Marks stale providers with a yellow dot
- Shows muted `unavailable` labels when a provider is not available
- Renders below the editor, above the footer
- Shows Codex `5h` and `1w` remaining quota separately
- Shows Copilot as `remaining/total left`
- Uses a red bar only when remaining quota drops below `10%`

## Display behavior

- Codex shows the main short and long windows only: `5h` and `1w`
- Codex windows are separated by a subtle divider
- Codex and Copilot sections are separated by a stronger divider
- Codex displays remaining percentage as `% left`
- Copilot displays rounded whole-number remaining quota, e.g. `218/300 left`
- Codex `5h` reset times use compact detailed formatting such as `2h 2m` or `54m`
- Codex `1w` and Copilot reset times are rounded more aggressively:
  - `>= 1 day`: whole days only, e.g. `4d`
  - `< 1 day` and `>= 1 hour`: whole hours only, e.g. `18h`
  - `< 1 hour`: minutes, e.g. `42m`

## Installation

### Local project package

Add this package to `.pi/settings.json` or install it with Pi.

```json
{
  "packages": ["/absolute/path/to/pi-quota-usage"]
}
```

### npm package

```bash
pi install npm:pi-quota-usage
```

## Settings

Configure via `~/.pi/agent/settings.json` or `.pi/settings.json` using a `quotaUsage` block.

```json
{
  "quotaUsage": {
    "refreshSeconds": 60,
    "showCodex": true,
    "showCopilot": true,
    "warnOnStale": true,
    "style": "compact"
  }
}
```

### Options

- `refreshSeconds`: polling interval in seconds. Default: `60`
- `showCodex`: show the Codex section. Default: `true`
- `showCopilot`: show the Copilot section. Default: `true`
- `warnOnStale`: show the per-provider yellow stale dot. Default: `true`
- `style`: reserved for future variants. Default: `"compact"`

## Notes

- This extension does not persist usage data to disk.
- It uses Pi auth only. There is no extra login flow and no credential fallback.
- It relies on internal-but-official-client usage endpoints.
- For Copilot usage, it uses the currently selected billing entity exposed by the GitHub endpoint.
- For Codex, it shows the main short and long windows and hides extra rate-limit buckets.
- If refresh fails after a successful load, the widget keeps showing the last good in-memory values and marks that provider as stale.
- Linux-only for now.

## Commands

- `/quota-refresh`: refresh the widget immediately

## Repository

- GitHub: `https://github.com/Limb/pi-quota-usage`
