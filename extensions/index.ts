import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { SettingsManager } from "@mariozechner/pi-coding-agent";
import {
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
  type Component,
  type TUI,
} from "@mariozechner/pi-tui";

const WIDGET_KEY = "pi-quota-usage";
const COMMAND_REFRESH = "quota-refresh";
const DEFAULT_CODEX_BASE_URL = "https://chatgpt.com/backend-api";
const DEFAULT_COPILOT_API_URL = "https://api.github.com";

type WidgetStyle = "compact";

interface QuotaUsageSettings {
  refreshSeconds: number;
  showCodex: boolean;
  showCopilot: boolean;
  warnOnStale: boolean;
  style: WidgetStyle;
}

interface UsageWindow {
  usedPercent: number;
  windowDurationMins?: number;
  resetsAt?: number;
}

interface CodexUsageData {
  planType?: string;
  primary?: UsageWindow;
  secondary?: UsageWindow;
}

interface CopilotQuotaSnapshot {
  quota_id?: string;
  entitlement?: number;
  quota_remaining?: number;
  remaining?: number;
  unlimited?: boolean;
}

interface CopilotUsageData {
  plan?: string;
  premium?: {
    used: number;
    total: number;
    remaining: number;
    resetAt?: string;
  };
}

type ProviderStatus = "loading" | "ready" | "unavailable";

interface ProviderState<T> {
  status: ProviderStatus;
  stale: boolean;
  error?: string;
  data?: T;
  updatedAt?: number;
}

interface WidgetState {
  initialized: boolean;
  settings: QuotaUsageSettings;
  codex: ProviderState<CodexUsageData>;
  copilot: ProviderState<CopilotUsageData>;
}

class QuotaUsageWidget implements Component {
  private cachedWidth?: number;
  private cachedVersion?: string;
  private cachedLines?: string[];

  constructor(
    private readonly getState: () => WidgetState,
    private readonly theme: ExtensionContext["ui"]["theme"],
  ) {}

  render(width: number): string[] {
    const state = this.getState();
    const version = JSON.stringify({
      initialized: state.initialized,
      settings: state.settings,
      codex: {
        status: state.codex.status,
        stale: state.codex.stale,
        error: state.codex.error,
        data: state.codex.data,
        updatedAt: state.codex.updatedAt,
      },
      copilot: {
        status: state.copilot.status,
        stale: state.copilot.stale,
        error: state.copilot.error,
        data: state.copilot.data,
        updatedAt: state.copilot.updatedAt,
      },
    });

    if (this.cachedLines && this.cachedWidth === width && this.cachedVersion === version) {
      return this.cachedLines;
    }

    const lines = this.renderLines(width, state);
    this.cachedWidth = width;
    this.cachedVersion = version;
    this.cachedLines = lines;
    return lines;
  }

  invalidate(): void {
    this.cachedWidth = undefined;
    this.cachedVersion = undefined;
    this.cachedLines = undefined;
  }

  private renderLines(width: number, state: WidgetState): string[] {
    if (!state.settings.showCodex && !state.settings.showCopilot) {
      return [truncateToWidth(this.theme.fg("muted", "Quota widget disabled in settings"), width)];
    }

    const segments: string[] = [];
    if (state.settings.showCodex) segments.push(this.renderCodex(state));
    if (state.settings.showCopilot) segments.push(this.renderCopilot(state));

    if (!state.initialized && segments.every((segment) => segment.includes("Loading usage…"))) {
      return [truncateToWidth(this.theme.fg("muted", "Loading usage…"), width)];
    }

    const separator = this.theme.fg("muted", "  │  ");
    const oneLine = segments.join(separator);
    if (segments.length > 1 && visibleWidth(oneLine) <= width) {
      return [truncateToWidth(oneLine, width)];
    }

    const lines: string[] = [];
    for (const segment of segments) {
      const wrapped = wrapTextWithAnsi(segment, width);
      if (wrapped.length > 0) {
        lines.push(...wrapped.map((line) => truncateToWidth(line, width)));
      }
    }
    return lines.length > 0 ? lines : [""];
  }

  private renderCodex(state: WidgetState): string {
    const label = this.renderLabel("Codex", state.codex.stale && state.settings.warnOnStale);
    if (state.codex.status === "loading") {
      return `${label} ${this.theme.fg("muted", "Loading usage…")}`;
    }
    if (state.codex.status === "unavailable" || !state.codex.data) {
      return `${label} ${this.theme.fg("muted", "unavailable")}`;
    }

    const windows: string[] = [];
    const primary = state.codex.data.primary;
    const secondary = state.codex.data.secondary;
    if (primary) windows.push(this.renderWindow(primary, true));
    if (secondary) windows.push(this.renderWindow(secondary, false));

    return `${label} ${windows.join(this.theme.fg("dim", "  ·  "))}`.trim();
  }

  private renderCopilot(state: WidgetState): string {
    const label = this.renderLabel("Copilot", state.copilot.stale && state.settings.warnOnStale);
    if (state.copilot.status === "loading") {
      return `${label} ${this.theme.fg("muted", "Loading usage…")}`;
    }
    if (state.copilot.status === "unavailable" || !state.copilot.data?.premium) {
      return `${label} ${this.theme.fg("muted", "unavailable")}`;
    }

    const premium = state.copilot.data.premium;
    const roundedRemaining = Math.round(premium.remaining);
    const roundedTotal = Math.round(premium.total);
    const remainingPercent = roundedTotal > 0 ? (roundedRemaining / roundedTotal) * 100 : 0;
    const bar = this.renderBar(remainingPercent, 8);
    const reset = premium.resetAt ? formatRoundedLongRelativeDate(new Date(premium.resetAt).getTime()) : "-";
    const stats = `${roundedRemaining}/${roundedTotal} left`;
    return `${label} ${bar} ${this.theme.fg("text", stats)} ${this.theme.fg("dim", "•")} ${this.theme.fg("muted", reset)}`;
  }

  private renderLabel(text: string, stale: boolean): string {
    const label = this.theme.fg("accent", this.theme.bold(text));
    if (!stale) return label;
    return `${label} ${this.theme.fg("warning", "●")}`;
  }

  private renderWindow(window: UsageWindow, detailedReset: boolean): string {
    const label = formatWindowLabel(window.windowDurationMins);
    const remainingPercent = remainingPercentFromUsed(window.usedPercent);
    const bar = this.renderBar(remainingPercent, 6);
    const percent = `${Math.round(remainingPercent)}% left`;
    const reset = window.resetsAt
      ? detailedReset
        ? formatDetailedRelativeDate(window.resetsAt * 1000)
        : formatRoundedLongRelativeDate(window.resetsAt * 1000)
      : "-";
    return `${this.theme.fg("muted", label)} ${bar} ${this.theme.fg("text", percent)} ${this.theme.fg("dim", "•")} ${this.theme.fg("muted", reset)}`;
  }

  private renderBar(remainingPercent: number, length: number): string {
    const clamped = Math.max(0, Math.min(100, remainingPercent));
    const filled = Math.round((clamped / 100) * length);
    const empty = Math.max(0, length - filled);
    const filledText = filled > 0 ? this.theme.fg(barColor(clamped), "█".repeat(filled)) : "";
    const emptyText = empty > 0 ? this.theme.fg("dim", "░".repeat(empty)) : "";
    return `${filledText}${emptyText}`;
  }
}

function remainingPercentFromUsed(usedPercent: number): number {
  return Math.max(0, Math.min(100, 100 - usedPercent));
}

function barColor(remainingPercent: number): "error" | "accent" {
  return remainingPercent < 10 ? "error" : "accent";
}

function formatWindowLabel(windowDurationMins?: number): string {
  if (!windowDurationMins || windowDurationMins <= 0) return "?";
  if (windowDurationMins % (60 * 24 * 7) === 0) return `${Math.round(windowDurationMins / (60 * 24 * 7))}w`;
  if (windowDurationMins % (60 * 24) === 0) return `${Math.round(windowDurationMins / (60 * 24))}d`;
  if (windowDurationMins % 60 === 0) return `${Math.round(windowDurationMins / 60)}h`;
  return `${windowDurationMins}m`;
}

function formatDetailedRelativeDate(timestampMs: number): string {
  if (!Number.isFinite(timestampMs)) return "-";
  const diffMs = Math.max(0, timestampMs - Date.now());
  const totalMinutes = Math.round(diffMs / 60000);
  if (totalMinutes <= 0) return "<1m";
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  return `${minutes}m`;
}

function formatRoundedLongRelativeDate(timestampMs: number): string {
  if (!Number.isFinite(timestampMs)) return "-";
  const diffMs = Math.max(0, timestampMs - Date.now());
  if (diffMs <= 0) return "<1m";

  const minuteMs = 60 * 1000;
  const hourMs = 60 * minuteMs;
  const dayMs = 24 * hourMs;

  if (diffMs >= dayMs) {
    return `${Math.max(1, Math.round(diffMs / dayMs))}d`;
  }
  if (diffMs >= hourMs) {
    return `${Math.max(1, Math.round(diffMs / hourMs))}h`;
  }
  return `${Math.max(1, Math.round(diffMs / minuteMs))}m`;
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = parts[1]?.replace(/-/g, "+").replace(/_/g, "/");
    if (!payload) return null;
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, "=");
    const json = Buffer.from(padded, "base64").toString("utf8");
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function getCodexAccountId(cred: unknown, token: string | undefined): string | undefined {
  if (cred && typeof cred === "object" && typeof (cred as { accountId?: unknown }).accountId === "string") {
    return (cred as { accountId: string }).accountId;
  }
  if (!token) return undefined;
  const payload = decodeJwtPayload(token);
  const auth = payload?.["https://api.openai.com/auth"];
  if (!auth || typeof auth !== "object") return undefined;
  const accountId = (auth as { chatgpt_account_id?: unknown }).chatgpt_account_id;
  return typeof accountId === "string" && accountId.length > 0 ? accountId : undefined;
}

function normalizeGitHubDomain(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  try {
    const url = trimmed.includes("://") ? new URL(trimmed) : new URL(`https://${trimmed}`);
    return url.hostname;
  } catch {
    return undefined;
  }
}

function getCopilotEndpoint(cred: unknown): string {
  if (cred && typeof cred === "object") {
    const domain = normalizeGitHubDomain((cred as { enterpriseUrl?: unknown }).enterpriseUrl as string | undefined);
    if (domain) {
      return `https://api.${domain}/copilot_internal/user`;
    }
  }
  return `${DEFAULT_COPILOT_API_URL}/copilot_internal/user`;
}

function loadSettings(cwd: string): QuotaUsageSettings {
  const defaults: QuotaUsageSettings = {
    refreshSeconds: 60,
    showCodex: true,
    showCopilot: true,
    warnOnStale: true,
    style: "compact",
  };

  try {
    const manager = SettingsManager.create(cwd);
    const globalSettings = ((manager.getGlobalSettings() as unknown as Record<string, unknown>).quotaUsage ?? {}) as Partial<QuotaUsageSettings>;
    const projectSettings = ((manager.getProjectSettings() as unknown as Record<string, unknown>).quotaUsage ?? {}) as Partial<QuotaUsageSettings>;
    const merged = { ...defaults, ...globalSettings, ...projectSettings };
    const refreshSeconds = Number.isFinite(merged.refreshSeconds)
      ? Math.max(15, Math.min(3600, Math.round(merged.refreshSeconds)))
      : defaults.refreshSeconds;

    return {
      refreshSeconds,
      showCodex: merged.showCodex ?? defaults.showCodex,
      showCopilot: merged.showCopilot ?? defaults.showCopilot,
      warnOnStale: merged.warnOnStale ?? defaults.warnOnStale,
      style: merged.style ?? defaults.style,
    };
  } catch {
    return defaults;
  }
}

async function fetchJson(url: string, init: RequestInit, timeoutMs = 15000): Promise<{ response: Response; body: unknown }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    const text = await response.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = text;
    }
    return { response, body };
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchCodexUsage(ctx: ExtensionContext): Promise<CodexUsageData | undefined> {
  const authStorage = ctx.modelRegistry.authStorage;
  const token = await authStorage.getApiKey("openai-codex", { includeFallback: false });
  const cred = authStorage.get("openai-codex") as unknown;
  const accountId = getCodexAccountId(cred, token);
  if (!token || !accountId) return undefined;

  const model = ctx.modelRegistry.getAll().find((item) => item.provider === "openai-codex");
  const baseUrl = trimTrailingSlash(model?.baseUrl || DEFAULT_CODEX_BASE_URL);
  const usageUrl = baseUrl.includes("/backend-api") ? `${baseUrl}/wham/usage` : `${baseUrl}/api/codex/usage`;
  const { response, body } = await fetchJson(usageUrl, {
    headers: {
      Authorization: `Bearer ${token}`,
      "ChatGPT-Account-Id": accountId,
      "User-Agent": "codex-cli",
      originator: "pi",
    },
  });

  if (!response.ok) {
    throw new Error(`Codex usage request failed with ${response.status}`);
  }
  if (!body || typeof body !== "object") {
    throw new Error("Codex usage response was not an object");
  }

  const payload = body as {
    plan_type?: unknown;
    rate_limit?: {
      primary_window?: {
        used_percent?: unknown;
        limit_window_seconds?: unknown;
        reset_at?: unknown;
      };
      secondary_window?: {
        used_percent?: unknown;
        limit_window_seconds?: unknown;
        reset_at?: unknown;
      };
    };
  };

  const primary = payload.rate_limit?.primary_window;
  const secondary = payload.rate_limit?.secondary_window;
  return {
    planType: typeof payload.plan_type === "string" ? payload.plan_type : undefined,
    primary: primary && typeof primary.used_percent === "number"
      ? {
          usedPercent: primary.used_percent,
          windowDurationMins: typeof primary.limit_window_seconds === "number" ? Math.round(primary.limit_window_seconds / 60) : undefined,
          resetsAt: typeof primary.reset_at === "number" ? primary.reset_at : undefined,
        }
      : undefined,
    secondary: secondary && typeof secondary.used_percent === "number"
      ? {
          usedPercent: secondary.used_percent,
          windowDurationMins: typeof secondary.limit_window_seconds === "number" ? Math.round(secondary.limit_window_seconds / 60) : undefined,
          resetsAt: typeof secondary.reset_at === "number" ? secondary.reset_at : undefined,
        }
      : undefined,
  };
}

async function fetchCopilotUsage(ctx: ExtensionContext): Promise<CopilotUsageData | undefined> {
  const authStorage = ctx.modelRegistry.authStorage;
  await authStorage.getApiKey("github-copilot", { includeFallback: false });
  const cred = authStorage.get("github-copilot") as unknown;
  if (!cred || typeof cred !== "object") return undefined;

  const githubToken = (cred as { refresh?: unknown }).refresh;
  if (typeof githubToken !== "string" || githubToken.length === 0) return undefined;

  const { response, body } = await fetchJson(getCopilotEndpoint(cred), {
    headers: {
      Authorization: `Bearer ${githubToken}`,
      Accept: "application/json",
      "User-Agent": "pi-quota-usage",
    },
  });

  if (!response.ok) {
    throw new Error(`Copilot usage request failed with ${response.status}`);
  }
  if (!body || typeof body !== "object") {
    throw new Error("Copilot usage response was not an object");
  }

  const payload = body as {
    copilot_plan?: unknown;
    quota_snapshots?: unknown;
    quota_reset_date_utc?: unknown;
    quota_reset_date?: unknown;
  };

  const snapshotsValue = payload.quota_snapshots;
  const snapshots = Array.isArray(snapshotsValue)
    ? snapshotsValue
    : snapshotsValue && typeof snapshotsValue === "object"
      ? Object.values(snapshotsValue)
      : [];

  const premium = snapshots.find((item) => {
    if (!item || typeof item !== "object") return false;
    return (item as CopilotQuotaSnapshot).quota_id === "premium_interactions";
  }) as CopilotQuotaSnapshot | undefined;

  if (!premium || premium.unlimited) {
    return {
      plan: typeof payload.copilot_plan === "string" ? payload.copilot_plan : undefined,
    };
  }

  const total = typeof premium.entitlement === "number" ? premium.entitlement : 0;
  const remainingValue = typeof premium.quota_remaining === "number"
    ? premium.quota_remaining
    : typeof premium.remaining === "number"
      ? premium.remaining
      : 0;

  return {
    plan: typeof payload.copilot_plan === "string" ? payload.copilot_plan : undefined,
    premium: {
      used: Math.max(0, total - remainingValue),
      total,
      remaining: remainingValue,
      resetAt: typeof payload.quota_reset_date_utc === "string"
        ? payload.quota_reset_date_utc
        : typeof payload.quota_reset_date === "string"
          ? payload.quota_reset_date
          : undefined,
    },
  };
}

function createInitialState(cwd: string): WidgetState {
  const settings = loadSettings(cwd);
  return {
    initialized: false,
    settings,
    codex: settings.showCodex ? { status: "loading", stale: false } : { status: "unavailable", stale: false },
    copilot: settings.showCopilot ? { status: "loading", stale: false } : { status: "unavailable", stale: false },
  };
}

function updateProviderState<T>(provider: ProviderState<T>, result: { data?: T; unavailable?: boolean; error?: string }): ProviderState<T> {
  if (result.data) {
    return {
      status: "ready",
      stale: false,
      error: undefined,
      data: result.data,
      updatedAt: Date.now(),
    };
  }

  if (provider.data) {
    return {
      ...provider,
      status: "ready",
      stale: true,
      error: result.error,
    };
  }

  return {
    status: "unavailable",
    stale: false,
    error: result.error,
  };
}

export default function quotaUsageExtension(pi: ExtensionAPI): void {
  let ctxRef: ExtensionContext | undefined;
  let state: WidgetState | undefined;
  let pollTimer: ReturnType<typeof setInterval> | undefined;
  let requestRender: (() => void) | undefined;
  let refreshInFlight = false;

  const refresh = async (manual = false): Promise<void> => {
    const ctx = ctxRef;
    if (!ctx || !state || refreshInFlight) return;

    refreshInFlight = true;
    const previousRefreshSeconds = state.settings.refreshSeconds;
    state.settings = loadSettings(ctx.cwd);
    if (state.settings.refreshSeconds !== previousRefreshSeconds) {
      restartPolling();
    }

    if (!state.settings.showCodex) {
      state.codex = { status: "unavailable", stale: false };
    } else if (!state.codex.data && state.codex.status !== "loading") {
      state.codex = { status: "loading", stale: false };
    }

    if (!state.settings.showCopilot) {
      state.copilot = { status: "unavailable", stale: false };
    } else if (!state.copilot.data && state.copilot.status !== "loading") {
      state.copilot = { status: "loading", stale: false };
    }

    requestRender?.();

    try {
      let hadIssues = false;
      const [codexResult, copilotResult] = await Promise.allSettled([
        state.settings.showCodex ? fetchCodexUsage(ctx) : Promise.resolve(undefined),
        state.settings.showCopilot ? fetchCopilotUsage(ctx) : Promise.resolve(undefined),
      ]);

      if (state.settings.showCodex) {
        if (codexResult.status === "fulfilled") {
          if (!codexResult.value) hadIssues = true;
          state.codex = updateProviderState(state.codex, codexResult.value ? { data: codexResult.value } : { unavailable: true, error: "Codex auth unavailable" });
        } else {
          hadIssues = true;
          state.codex = updateProviderState(state.codex, { error: codexResult.reason instanceof Error ? codexResult.reason.message : String(codexResult.reason) });
        }
      }

      if (state.settings.showCopilot) {
        if (copilotResult.status === "fulfilled") {
          if (!copilotResult.value) hadIssues = true;
          state.copilot = updateProviderState(state.copilot, copilotResult.value ? { data: copilotResult.value } : { unavailable: true, error: "Copilot auth unavailable" });
        } else {
          hadIssues = true;
          state.copilot = updateProviderState(state.copilot, { error: copilotResult.reason instanceof Error ? copilotResult.reason.message : String(copilotResult.reason) });
        }
      }

      state.initialized = true;
      requestRender?.();

      if (manual) {
        ctx.ui.notify(hadIssues ? "Quota refresh completed with warnings" : "Quota usage refreshed", hadIssues ? "warning" : "info");
      }
    } finally {
      refreshInFlight = false;
    }
  };

  const restartPolling = (): void => {
    if (pollTimer) clearInterval(pollTimer);
    if (!ctxRef || !state) return;
    pollTimer = setInterval(() => {
      void refresh(false);
    }, state.settings.refreshSeconds * 1000);
  };

  pi.registerCommand(COMMAND_REFRESH, {
    description: "Refresh Codex and Copilot quota usage",
    handler: async (_args, ctx) => {
      ctxRef = ctx;
      if (!state) state = createInitialState(ctx.cwd);
      await refresh(true);
      restartPolling();
    },
  });

  pi.on("session_start", async (_event, ctx) => {
    if (!ctx.hasUI) return;
    ctxRef = ctx;
    state = createInitialState(ctx.cwd);
    requestRender = undefined;

    ctx.ui.setWidget(
      WIDGET_KEY,
      (tui: TUI, theme) => {
        requestRender = () => tui.requestRender();
        return new QuotaUsageWidget(() => state ?? createInitialState(ctx.cwd), theme);
      },
      { placement: "belowEditor" },
    );

    restartPolling();
    void refresh(false);
  });

  pi.on("session_shutdown", async (_event, ctx) => {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = undefined;
    ctx.ui.setWidget(WIDGET_KEY, undefined, { placement: "belowEditor" });
    requestRender = undefined;
    ctxRef = undefined;
    state = undefined;
  });
}
