# Ideas

## pi-quota-usage

A Pi extension that renders a compact quota usage widget between the prompt entry area and the footer.

### Goal

Show current usage and next reset time for:
- OpenAI Codex usage tied to the user's ChatGPT account
- GitHub Copilot premium requests

### UX intent

- Always visible
- Compact, richer TUI styling rather than plain ASCII
- Can wrap on narrow terminals
- Shows loading state until data arrives
- Refreshes every minute
- Keeps stale cached data in memory if refresh fails, with a visible stale indicator
- Shows only providers that are currently available/authenticated

### Preferred data display

- **Codex**: percentage + current period + reset time
- **Codex windows**: show both windows if available
  - short rolling window (for example 5h)
  - longer window (for example 7d)
- **Copilot**: used / total + current period + reset time
- **Reset display**: relative time only

### Security and auth constraints

- No hard-coded credentials
- Zero-config when Pi auth already exists
- Reuse Pi/global auth if supported
- No extra login/setup required beyond what Pi already uses
- Only show available providers if one is missing
- Avoid persisting usage/account data to disk
- No telemetry
- Linux only for now
- Intended for public release on Git + npm

### Publishing/product constraints

- General public release quality
- Current latest Pi version only
- Optional settings are desirable, but defaults should work with no setup
- Store docs/screenshots later if the design stabilizes

### Open questions to resolve before implementation

- Whether internal-but-official-client endpoints are acceptable when there is no public API
- Exact auth integration strategy for Codex vs Copilot inside Pi
- Settings mechanism for a public Pi package
- Final stale-data visual treatment
- Final compact layout and theming
