import { showProblem } from "./problemReport";
// Small typed API client for the TA Payment backend.
// Uses relative /api/v1/* which Next.js rewrites to the Fiber backend.
//
// Uploads are the exception — see UPLOAD_ORIGIN below.

import { editRequestHeaders, rememberEditViews, resetEditViews } from "./concurrentEdits";
import { beginRequest, endRequest } from "./loadingBar";
import { tc as clientTc } from "./i18n/client";
import { interpolate, msg, type Vars } from "./i18n/core";
import { recordAPI, responseReference, type DiagnosticReference } from "./apiTelemetry";
import { requestFailure, requestTimeout } from "./requestTimeout";
import { ObsoleteReadError, startPageRead } from "./pageRequests";

// This module is also loaded on the server (lib/session → getMe), where the
// client-only tc() must not be called; there the Thai key is returned as is.
// In the browser the message is translated where it is produced.
const tc = (key: string, vars?: Vars): string =>
  typeof window === "undefined" ? interpolate(key, vars) : clientTc(key, vars);

export type ApiErrorBody = { error: string };

/** Typed error carrying the HTTP status so callers/UI can branch on it. */
export class ApiError extends Error {
  reference?: DiagnosticReference;
  status: number;
  /** Machine-readable code the backend may send in the `error` field. */
  code?: string;
  /** Seconds until a rate limit (429) lifts, from the Retry-After header. */
  retryAfter?: number;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const TIMEOUT_MS = 20000;

/**
 * BETA-only: lets the demo sandbox (app/demo, see internal/demo on the
 * backend) reuse every existing page unmodified. Every real page in this app
 * calls api.get/post/etc, which always resolved to a literal "/api/v1"
 * prefix — fine for exactly one backend, but the sandbox needs each visitor
 * routed to their own isolated workspace at "/api/demo/w/<n>" instead.
 *
 * Rather than duplicate every page under app/demo/staff, app/demo/lecturer,
 * etc., app/demo/enter/page.tsx calls setApiPrefix once after claiming a
 * workspace, and every existing page's calls transparently go to that
 * workspace's backend from then on — no page needed to know the sandbox
 * exists. Persisted to sessionStorage (not localStorage: a demo workspace
 * belongs to one browser session, not "this device forever") so a reload
 * mid-walkthrough doesn't silently drop back to hitting production.
 *
 * Deliberately module-level mutable state, not React context: api.ts is
 * called from far outside the component tree (SWR fetchers, event handlers
 * with no provider above them), and the prefix changes at most once per
 * demo session, not something anything needs to re-render on.
 */
const DEMO_PREFIX_KEY = "ta-payment:demo-api-prefix";
// เข้าคู่กับ DEMO_BASE_PATH ใน app/lib/session.ts — รูปแบบเดียวที่ slotBasePath()
// (internal/demo/handlers.go) จะออกมาได้ · เสี่ยงต่ำกว่าเวอร์ชัน server-side
// เพราะต้องมี XSS ที่เขียน sessionStorage ได้อยู่แล้วจึงจะยัดค่านี้ได้ แต่ req()
// เรียก fetch(`${apiPrefix}${path}`, {credentials:"include"}) ตรง ๆ — ค่าที่ขึ้น
// ต้นด้วย "//" หรือมี scheme จะทำให้ fetch ยิงออกนอกโดเมนแทนที่จะเป็น path สัมพัทธ์
const API_PREFIX_PATTERN = /^\/api\/demo\/w\/\d{1,3}$/;
let apiPrefix = "/api/v1";
if (typeof window !== "undefined") {
  try {
    // Landing on /login (a hard load or a browser-restored tab, not a
    // client-side navigation — this runs once at module load) is an
    // unambiguous "this must be production" signal. Never hydrate a stale
    // demo prefix there: a tab that visited /demo earlier and never
    // clicked "ออกจากโหมดทดลอง" would otherwise start this fresh /login
    // load still demo-prefixed, misrouting the real login POST at a demo
    // slot's own route tree. app/login/page.tsx's own mount-time clear
    // covers the client-side-navigation-TO-/login case; this covers the
    // hard-load case that fix's effect runs too late for (DemoBanner reads
    // this same module-level apiPrefix synchronously on its own first
    // render, before that effect fires).
    //
    // /docs-embed is the manual drawer's <iframe> (DocsPanel). A same-origin
    // frame shares the parent tab's sessionStorage, so it would come up in
    // demo mode too — and DemoBanner, DemoGuidePanel and the scenario
    // engine would all mount INSIDE the 440px drawer. The embed makes no
    // API calls of its own (it is server-rendered), so it simply stays on
    // the production prefix and every demo-only component stays off there.
    const path = window.location.pathname;
    if (!path.startsWith("/login") && !path.startsWith("/docs-embed")) {
      const provided = document.querySelector<HTMLMetaElement>('meta[name="ta-payment-api-base"]')?.content;
      const saved = provided ?? window.sessionStorage.getItem(DEMO_PREFIX_KEY);
      if (saved && API_PREFIX_PATTERN.test(saved)) apiPrefix = saved;
      if (provided === "/api/v1") window.sessionStorage.removeItem(DEMO_PREFIX_KEY);
    }
  } catch {
    /* storage blocked — stay on production */
  }
}

export function setDemoApiPrefix(prefix: string | null) {
  if (prefix && !API_PREFIX_PATTERN.test(prefix)) return;
  apiPrefix = prefix ?? "/api/v1";
  if (typeof window === "undefined") return;
  try {
    if (prefix) window.sessionStorage.setItem(DEMO_PREFIX_KEY, prefix);
    else window.sessionStorage.removeItem(DEMO_PREFIX_KEY);
  } catch {
    /* not fatal — apiPrefix itself is already updated for this tab */
  }
}

export function isDemoMode(): boolean {
  return apiPrefix !== "/api/v1";
}

export function getDemoBasePath(): string | null {
  return isDemoMode() ? apiPrefix : null;
}

/**
 * The URL for an API path that the browser fetches/opens on its own — a
 * download link, an <iframe>/<img> src, a raw fetch() for a blob — instead of
 * going through req(). Those used to hard-code "/api/v1", so inside /demo they
 * hit production with no production session and came back 401 "missing token"
 * (the course ZIP export, the timetable PDF, the review previews).
 *
 * Accepts either a path relative to the API root ("/exports/course/1.zip") or
 * one the backend already built absolute ("/api/v1/announcements/media/k" —
 * see service.announce_media.go), which is re-pointed at the current prefix.
 *
 * Anonymous /p/* share pages must NOT use this: they are server-rendered
 * against production and a tab that once visited /demo still carries the
 * demo prefix in sessionStorage.
 */
export function apiUrl(path: string): string {
  const rel = path.startsWith("/api/v1/") ? path.slice("/api/v1".length) : path;
  return `${apiPrefix}${rel}`;
}

/**
 * Same sessionStorage-persistence pattern as apiPrefix above, for the one
 * other thing a demo session needs to survive a client-side navigation:
 * DemoEnterResult.demo_password — a shared, intentionally-published
 * constant (see internal/demo's DemoPassword doc comment), not a real
 * secret. Without this, only app/demo/page.tsx's own onPick (which holds it
 * in a plain useState that's gone once the tester navigates away) could log
 * into a seeded account — every OTHER page would have no way to switch
 * which of the 9 seeded accounts is currently logged in, which is exactly
 * what the guided TA/lecturer-actor steps need mid-walkthrough (see
 * DemoGuidePanel.tsx's SubStepRow: "สลับไปเป็น {label} แล้วไปทำเอง").
 */
const DEMO_PASSWORD_KEY = "ta-payment:demo-password";
let demoPassword: string | null = null;
if (typeof window !== "undefined") {
  try {
    if (!window.location.pathname.startsWith("/login")) {
      demoPassword = window.sessionStorage.getItem(DEMO_PASSWORD_KEY);
    }
  } catch {
    /* storage blocked — account switching just won't be offered */
  }
}

export function setDemoPassword(password: string | null) {
  demoPassword = password;
  if (typeof window === "undefined") return;
  try {
    if (password) window.sessionStorage.setItem(DEMO_PASSWORD_KEY, password);
    else window.sessionStorage.removeItem(DEMO_PASSWORD_KEY);
  } catch {
    /* not fatal — demoPassword itself is already updated for this tab */
  }
}

export function getDemoPassword(): string | null {
  return demoPassword;
}

/**
 * Origin that file uploads POST to, bypassing the Next.js rewrite.
 *
 * Next buffers the ENTIRE body of a proxied request in memory so it can be read
 * twice, and caps that buffer (proxyClientMaxBodySize). With a 10 MB document
 * limit that meant every upload was held in the Next process on top of being
 * held again in the Go process for virus scanning — two copies of the same file,
 * for the several seconds a scan takes. Posting straight to the API removes the
 * first copy entirely; nothing else about the request changes.
 *
 * Empty (the default) keeps the old relative path, so an environment that has
 * not set this — or one where the API is not reachable from the browser — is
 * unaffected. Only uploads use it; every other call still goes through the
 * rewrite, which is what keeps them same-origin and free of CORS entirely.
 *
 * Two things must hold when it IS set:
 *   - The API must allow this page's origin in CORS_ORIGINS, with credentials.
 *   - The session cookie must actually be sent. It is SameSite=Lax, which
 *     covers a different PORT on the same host (ports are not part of a "site")
 *     and a different subdomain of the same registrable domain. A backend on a
 *     genuinely different domain would need SameSite=None; Secure instead —
 *     check this before pointing it at one.
 */
const UPLOAD_ORIGIN = (process.env.NEXT_PUBLIC_API_ORIGIN ?? "").replace(/\/$/, "");

// Backend error codes that carry a specific redirect/UX meaning rather than a
// human message.
const CODE_MESSAGES: Record<string, string> = {
  password_change_required: msg("กรุณาเปลี่ยนรหัสผ่านก่อนใช้งาน"),
  // See internal/handler/middleware.go's AccountGuard — the mandatory-2FA
  // twin of password_change_required, same shape: every admin/staff/
  // executive account without totp_enabled_at set gets this on every
  // endpoint except /me, /me/2fa/*, and /auth/heartbeat.
  mfa_setup_required: msg("กรุณาตั้งค่าการยืนยันตัวตนสองขั้นตอน (2FA) ก่อนใช้งาน"),
  ta_profile_not_approved: msg("เอกสารของคุณยังไม่ได้รับการอนุมัติ"),
  // See internal/handler/middleware.go's AccountGuard — these three all come
  // back as a plain 401 with one of these as the `error` field. SESSION_REASONS
  // below is the subset the login page turns into a banner via ?reason=; the
  // messages here are what shows in an inline toast for a request that fails
  // mid-page instead of at the moment of redirect (e.g. a background poll).
  session_idle: msg("ออกจากระบบอัตโนมัติเนื่องจากไม่มีการใช้งานเกิน 15 นาที"),
  session_superseded: msg("บัญชีนี้ถูกเข้าใช้งานจากอุปกรณ์อื่น คุณจึงถูกออกจากระบบที่นี่"),
  session_revoked: msg("เซสชันนี้สิ้นสุดแล้ว กรุณาเข้าสู่ระบบใหม่"),
};

/** The subset of CODE_MESSAGES that the login page shows as a ?reason= banner. */
export const SESSION_REASONS = ["session_idle", "session_superseded", "session_revoked"] as const;
export type SessionReason = (typeof SESSION_REASONS)[number];

function humanMessage(status: number, raw: string): string {
  if (raw && CODE_MESSAGES[raw]) return tc(CODE_MESSAGES[raw]);
  // Handler messages meant for a person are Thai — or English, when the API
  // translated them for an English reader (internal/i18n), which it writes as
  // a sentence: a capital letter and at least one space. A bare Fiber/
  // validation string ("forbidden", "invalid id", "term_id required") is
  // neither, so it falls through to the status wording below; the raw text
  // stays on ApiError.code for anything that branches on it.
  if (raw && raw.trim() !== "" && (/[\u0E00-\u0E7F]/.test(raw) || /^[A-Z][^_]*\s\S/.test(raw.trim()))) return raw;
  if (status === 0) return tc("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่");
  // The bare middleware strings ("missing token", "invalid token") land here:
  // the session cookie is gone or expired, so say that rather than the raw text.
  if (status === 401) return tc("เซสชันหมดอายุหรือยังไม่ได้เข้าสู่ระบบ กรุณาเข้าสู่ระบบใหม่");
  if (status === 403) return tc("คุณไม่มีสิทธิ์ดำเนินการนี้");
  if (status === 404) return tc("ไม่พบข้อมูลที่ต้องการ");
  if (status === 408 || status === 504) return tc("การเชื่อมต่อใช้เวลานานเกินไป กรุณาลองใหม่");
  if (status === 429) return tc("ทำรายการบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่");
  if (status >= 500) return tc("ระบบขัดข้อง กรุณาลองใหม่ภายหลัง");
  return tc("ทำรายการไม่สำเร็จ (รหัส {status})", { status });
}

/**
 * Endpoints where a 401 means "you typed the wrong password", not "your session
 * expired". Redirecting to /login on those is destructive: the officer is asked
 * to re-enter their password mid-task to release a document bundle, and a typo
 * threw them out of the review workspace — losing the session roster, which is
 * what decides who is in the download. They then had to log in again and start
 * over, with no idea what they had done wrong, because the inline error the modal
 * is built to show never got the chance to render.
 *
 * `/auth/` is here for the original reason: a failed login is not an expired
 * session either. `/auth/heartbeat` is carved back OUT of that: its whole job
 * is to surface exactly this kind of 401 (see SessionActivityGuard), so it is
 * the one `/auth/*` path that must still redirect.
 *
 * Matched with `includes`, not `startsWith`: every OTHER caller of this goes
 * through req() with a path relative to apiPrefix (e.g. "/auth/login"), but
 * demoFetch (demoLogin) passes an ABSOLUTE path instead — "/api/demo/w/3
 * /auth/login" — since apiPrefix isn't set yet at that point in the demo
 * entry flow. `startsWith` alone never matches that, so a demo login's own
 * 401 fell through to the "session expired" branch below and hard-navigated
 * the tab away before the entry page's own catch block could show the
 * user why their login actually failed.
 */
const REAUTH_PATHS = [
  "/auth/",
  "/ta-review/download-all-token",
  // MFAHandler.Enable/Disable/RegenerateRecoveryCodes (internal/handler/mfa.go)
  // return 401 for a wrong TOTP/recovery code or a wrong password — the exact
  // same "not a dead session" shape as the two entries above, found live: a
  // mistyped enrolment code hard-navigated straight to /login instead of
  // showing the inline FieldError /setup-2fa is built to render, discarding
  // the in-progress QR scan.
  "/me/2fa/",
  "/me/password",
  "/me/citizen-id/reveal",
  "/staff/worklogs",
  "/settings/backup/export",
  "/settings/backup/restore",
];
function isReauthPath(path: string): boolean {
  if (path.endsWith("/auth/heartbeat")) return false;
  // zip-token carries a user id in the middle, hence the suffix test.
  // /2fa/reset (POST /users/:id/2fa/reset, MFAHandler.AdminReset) is the same
  // shape again, with the target user's id in the middle the same way
  // zip-token's is — a staff member mistyping their OWN confirming password
  // must not be logged out of /staff/users over it.
  // The ปะหน้าจ่ายตรง downloads re-ask the officer's password too (the file
  // carries full citizen IDs) — a typo there must stay in the picker.
  return REAUTH_PATHS.some(p => path.startsWith(p) || path.includes(p))
    || /\/submission-periods\/.*\/worklog-batch(?:\?|$)/.test(path)
    || path.endsWith("/zip-token") || path.endsWith("/2fa/reset")
    // Staff rebuilding a TA's creditor form re-type their own password: a typo
    // must stay in the users screen, not log them out.
    || path.endsWith("/creditor-form/regenerate")
    // A rejected action-confirmation TOTP must stay in the role dialog.
    || /\/users\/[^/?]+\/roles(?:\?|$)/.test(path)
    || /\/transfer-cover(-bundle\.zip|\.xlsx|\/[^/?]+\/reprint)(\?|$)/.test(path)
    // The Suppliers file (full citizen IDs and bank accounts) re-asks too.
    || /\/ta-review\/suppliers\.xlsx(\?|$)/.test(path);
}

/** Handle auth-related statuses with a client-side redirect where appropriate. */
function handleAuthRedirect(path: string, status: number, code?: string) {
  if (typeof window === "undefined") return;
  if (isReauthPath(path)) return;
  const here = window.location.pathname + window.location.search;
  // A demo session that idles out or gets superseded must land back on
  // /demo, never /login — /login authenticates against production, which a
  // sandbox visitor almost certainly has no real account for, and sending
  // them there reads as "you got logged out of the real system".
  const authPage = isDemoMode() ? "/demo" : "/login";
  if (status === 401 && !here.startsWith(authPage)) {
    const reason = code && (SESSION_REASONS as readonly string[]).includes(code) ? `&reason=${code}` : "";
    window.location.assign(`${authPage}?next=${encodeURIComponent(here)}${reason}`);
    return;
  }
  if (status === 403 && code === "password_change_required" && !here.startsWith("/change-password")) {
    window.location.assign("/change-password");
    return;
  }
  if (status === 403 && code === "mfa_setup_required" && !here.startsWith("/setup-2fa")) {
    window.location.assign("/setup-2fa");
  }
}

/** Build an ApiError from a status and a raw (possibly non-JSON) body string. */
function toApiError(path: string, status: number, body: string): ApiError {
  let raw = "";
  try {
    raw = (JSON.parse(body) as ApiErrorBody)?.error ?? "";
  } catch {
    /* non-JSON error body */
  }
  handleAuthRedirect(path, status, raw || undefined);
  return new ApiError(status, humanMessage(status, raw), raw || undefined);
}

async function parseError(path: string, res: Response): Promise<ApiError> {
  const err = toApiError(path, res.status, await res.text().catch(() => ""));
  err.reference = responseReference(res.headers);
  const retry = Number(res.headers.get("retry-after"));
  if (res.status === 429 && Number.isFinite(retry) && retry > 0) err.retryAfter = retry;
  return err;
}

// /auth/heartbeat fires silently in the background on user activity (see
// SessionActivityGuard) — it never reflects something the user is waiting
// on, so it must not flash the top loading bar.
const SILENT_PATHS = ["/auth/heartbeat", "/support/attention", "/me/notifications/unread-count"];

/** Shared transport for JSON, uploads, and locking downloads. */
export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = String(input);
  const own = url.startsWith(apiPrefix + "/") || (!!UPLOAD_ORIGIN && url.startsWith(UPLOAD_ORIGIN + apiPrefix + "/"));
  if (!own) return fetch(input, init);
  const path = url.slice(url.indexOf(apiPrefix) + apiPrefix.length);
  const protocol = await editRequestHeaders(apiPrefix, path, init);
  const headers = new Headers(init.headers);
  for (const [key,value] of Object.entries(protocol)) headers.set(key,value);
  const started = performance.now();
  let response: Response;
  try {
    response = await fetch(input, {...init, headers});
  } catch (error) {
    recordAPI(path, init.method ?? "GET", started, undefined, requestFailure(error, init.signal));
    throw error;
  }
  recordAPI(path, init.method ?? "GET", started, response);
  if (response.ok && (/^\/auth\/(login|logout|sso\/(exchange|confirm))/.test(path))) resetEditViews();
  rememberEditViews(apiPrefix, response, !["GET","HEAD"].includes((init.method ?? "GET").toUpperCase()));
  return response;
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const tracked = !SILENT_PATHS.includes(path);
  if (tracked) beginRequest();
  const read = startPageRead(init.method, init.signal);
  const timeout = requestTimeout(path.startsWith("/settings/backup/") ? 80000 : TIMEOUT_MS, read?.signal ?? init.signal);
  try {
    let res: Response;
    try {
      res = await apiFetch(`${apiPrefix}${path}`, {
        ...init,
        credentials: "include",
        signal: timeout.signal,
        headers: {
          "Content-Type": "application/json",
          ...(init.headers as Record<string, string> | undefined),
        },
      });
    } catch (e) {
      // Network failure or timeout — no HTTP status.
      if (timeout.timedOut() || (e instanceof DOMException && e.name === "TimeoutError")) {
        throw new ApiError(408, humanMessage(408, ""));
      }
      throw new ApiError(0, humanMessage(0, ""));
    }
    if (!res.ok) throw await parseError(path, res);

    const ct = res.headers.get("content-type") ?? "";
    if (res.status === 204) return undefined as unknown as T;
    if (ct.includes("application/json")) return (await res.json()) as T;
    return (await res.blob()) as unknown as T;
  } catch (error) {
    // Abandoned reads must not open the global dialog over the next page.
    if (read?.signal.reason instanceof ObsoleteReadError) throw read.signal.reason;
    if (read?.signal.aborted || init.signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
    // Cover a response body that stalls after its headers have arrived too.
    if (timeout.timedOut()) throw new ApiError(408, humanMessage(408, ""));
    throw error;
  } finally {
    timeout.dispose();
    read?.dispose();
    if (tracked) endRequest();
  }
}

/**
 * BETA-only: the two calls app/demo/page.tsx makes before setDemoApiPrefix
 * has anything to point at, so they cannot go through req() (which always
 * targets apiPrefix — see its doc comment). Both live outside /api/v1
 * entirely: /api/demo/enter claims a workspace and returns where its routes
 * live; the returned base_path is then what api.ts prefixes for every OTHER
 * call for the rest of the demo session, including the actual login below.
 */
export interface DemoAccount { email: string; label: string; roles: string[] }
/** tier is the caller's OWN resolved permission tier (see internal/demo/tiers.go)
 *  — accounts is already filtered to what that tier may log into; nothing
 *  client-side needs to filter again. */
export interface DemoEnterResult { base_path: string; accounts: DemoAccount[]; tier: DemoTester["tier"]; demo_password: string }

async function demoFetch<T>(path: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      credentials: "include",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, humanMessage(0, ""));
  }
  if (!res.ok) throw await parseError(path, res);
  if (path.endsWith("/auth/login")) resetEditViews();
  return (await res.json()) as T;
}

export const demoEnter = (email: string) =>
  demoFetch<DemoEnterResult>("/api/demo/enter", { email });

// DEMO-01: there used to be a demoResetWorkspace() here calling the
// unauthenticated POST /api/demo/reset — removed on both ends. The real
// "เริ่มใหม่ทั้งหมด" button already went through the authenticated
// <base_path>/scenario/reset route instead (see useScenarioEngine.ts), so
// this was dead code pointing at a route that is now also gone.

export const demoLogin = (basePath: string, email: string, password: string) =>
  demoFetch<{ user: Me }>(`${basePath}/auth/login`, { email, password });

/**
 * Switch which seeded account is logged in, from anywhere in the app —
 * reuses demoLogin verbatim with the password persisted by setDemoPassword
 * above, so nothing (not the tester, not this code) types it in a form a
 * second time. There is no dedicated switch/impersonate endpoint on the
 * backend — this is a full re-login against the SAME workspace's
 * base_path, exactly like the very first pick on /demo (see
 * internal/demo/auth.go's LoginHandler.Login: it treats "already logged in
 * as another seeded account in this slot" no differently from a fresh
 * login). Throws (via demoFetch) if getDemoPassword() is null — that only
 * happens if sessionStorage was cleared or blocked mid-session, in which
 * case the caller's catch should send the tester back through /demo.
 */
export const demoSwitchAccount = (email: string) => {
  const basePath = getDemoBasePath();
  const password = getDemoPassword();
  if (!basePath || !password) {
    // Left as the Thai key: errMessage() passes Thai Error text through and
    // the toast translates it.
    return Promise.reject(new Error(msg("ไม่พบข้อมูลห้องทดลอง กรุณาเข้าห้องทดลองใหม่อีกครั้ง")));
  }
  return demoLogin(basePath, email, password);
};

// The simulator panel's own two endpoints — unlike demoEnter/demoLogin
// above, these run AFTER login, under the claimed slot's own prefix, so
// they go through the normal api.get/post (apiPrefix-aware) below rather
// than demoFetch.
/** Matches internal/demo's tiers.go — which seeded account's point of view a
 *  scenario/problem step is written from. See DemoScenarioEvent.actor_role. */
export type DemoActorRole = "staff" | "lecturer" | "ta";

export interface DemoScenarioEvent {
  key: string;
  label: string;
  description: string;
  /** Whether this step's effect is already present — a cheap DB read, not a
   *  guarantee the step can be re-run without error (see internal/demo's
   *  ScenarioEventStatus doc comment). */
  done: boolean;
  /** Staff page that shows this step's real effect, if it has one — see
   *  internal/demo's ScenarioEvent.RelatedPath doc comment. */
  related_path?: string;
  /** Which seeded role this step is written from the POV of — see
   *  internal/demo's ScenarioEvent.ActorRole doc comment. Used to decide
   *  whether to offer navigating to related_path at all: a lecturer/TA
   *  tester has no access to a staff-actor step's (always staff-only)
   *  related_path, so offering that link would just send them into a 403. */
  actor_role: DemoActorRole;
  /** The real page ActorRole itself would use, for the 2 guided
   *  TA/lecturer-actor events with no per-course URL (ta_schedules,
   *  ta_docs) — see internal/demo's ScenarioEvent.ActorPath doc comment.
   *  Distinct from related_path, which is always a staff-viewing screen. */
  actor_path?: string;
  /** DB-verified checkpoints within this event — present for every event
   *  that creates more than one record (see internal/demo's
   *  ScenarioEventStatus.SubSteps doc comment). `key` matches an entry in
   *  demoStepGuides.ts, which owns the field-level "what to click/type"
   *  copy this type deliberately does NOT carry — that's unverified guide
   *  text, not something the backend can confirm mid-form. */
  sub_steps?: DemoSubStep[];
}

export interface DemoSubStep {
  key: string;
  label: string;
  done: boolean;
  /** Seeded account email this specific record needs — only set for the 5
   *  TA/lecturer-actor events' sub-steps (different records genuinely need
   *  different logins). See internal/demo's SubStep.Actor doc comment. */
  actor?: string;
  /** This record's own real page — set only for the 3 course-scoped
   *  TA/lecturer events; falls back to the parent DemoScenarioEvent's own
   *  actor_path for ta_schedules/ta_docs. See internal/demo's
   *  SubStep.ActorPath doc comment. */
  actor_path?: string;
}

export const demoScenarioEvents = () => api.get<{ items: DemoScenarioEvent[] }>("/scenario/events");
export const demoRunScenarioEvent = (key: string) => api.post<{ message: string }>(`/scenario/events/${key}`);

/** Problem-case events have no `done` flag — see internal/demo/scenario_problems.go:
 *  they're repeatable demonstrations, not one-time setup steps. */
export interface DemoProblemEvent {
  key: string;
  label: string;
  description: string;
  related_path?: string;
  actor_role: DemoActorRole;
}

export const demoProblemEvents = () => api.get<{ items: DemoProblemEvent[] }>("/scenario/problems");
export const demoRunProblemEvent = (key: string) => api.post<{ message: string }>(`/scenario/problems/${key}`);

/** "ชุดข้อมูลนำเสนอผู้บริหาร" — see internal/demo/scenario_presentation.go.
 *  Loads a separate, fully fictional term for presenting the dashboard. */
export const demoPresentationStatus = () => api.get<{ loaded: boolean; term_label: string }>("/scenario/presentation");
export const demoLoadPresentation = () => api.post<{ message: string }>("/scenario/presentation");

/** "บันทึกจุดตรวจสอบ" / "ย้อนกลับไปจุดตรวจสอบ" — see internal/demo/checkpoint.go.
 *  One checkpoint per workspace; saving overwrites whatever was there before. */
export const demoCheckpointStatus = () => api.get<{ saved_at: string | null }>("/scenario/checkpoint");
export const demoSaveCheckpoint = () => api.post<{ ok: true }>("/scenario/checkpoint");
export const demoRestoreCheckpoint = () => api.post<{ ok: true }>("/scenario/checkpoint/restore");

/**
 * Who may enter the demo sandbox, and at what tier — managed from
 * /staff/settings (DemoTestersSection), unlike everything else on this page
 * which runs from INSIDE a claimed demo slot. These calls go through the
 * normal api.get/post/del (production /api/v1 prefix, real staff session),
 * not demoFetch — see internal/demo/admin.go's own doc comment for why these
 * endpoints live on the production router instead of under /api/demo.
 */
export interface DemoTester {
  email: string;
  tier: "staff" | "lecturer" | "ta";
  note: string;
  added_by: string;
  created_at: string;
}
export const demoTesters = () => api.get<{ items: DemoTester[] }>("/demo-testers");
export const demoAddTester = (email: string, tier: DemoTester["tier"], note: string) =>
  api.post<{ ok: true }>("/demo-testers", { email, tier, note });
export const demoRemoveTester = (email: string) =>
  api.del<{ ok: true }>(`/demo-testers/${encodeURIComponent(email)}`);

export const api = {
  get: <T>(path: string, options?: { signal?: AbortSignal }) => req<T>(path, options),
  post: <T>(path: string, body?: unknown) => req<T>(path, { method: "POST", body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) => req<T>(path, { method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown) => req<T>(path, { method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  del: <T>(path: string) => req<T>(path, { method: "DELETE" }),
  upload: async <T>(path: string, form: FormData): Promise<T> => {
    beginRequest();
    try {
      let res: Response;
      try {
        res = await apiFetch(`${UPLOAD_ORIGIN}${apiPrefix}${path}`, {
          method: "POST",
          body: form,
          // Required both ways: same-origin through the rewrite, and cross-origin
          // when UPLOAD_ORIGIN is set — without it the cookie is dropped and every
          // upload 401s.
          credentials: "include",
          // Deliberately not setting Content-Type: the browser has to generate the
          // multipart boundary. Setting it by hand also turns this into a
          // preflighted request for no benefit.
          signal: AbortSignal.timeout(path.startsWith("/settings/backup/") ? 80000 : TIMEOUT_MS * 3), // uploads may be large
        });
      } catch (e) {
        if (e instanceof DOMException && e.name === "TimeoutError") {
          throw new ApiError(408, humanMessage(408, ""));
        }
        throw new ApiError(0, humanMessage(0, ""));
      }
      if (!res.ok) throw await parseError(path, res);
      const ct = res.headers.get("content-type") ?? "";
      if (res.status === 204 || !ct.includes("application/json")) return undefined as unknown as T;
      return (await res.json()) as T;
    } finally {
      endRequest();
    }
  },
  uploadWithProgress,
};

/**
 * What the client can honestly say an upload is doing.
 *
 * "sending" is measured — the browser reports bytes flushed to the socket.
 * "processing" is inferred, and the inference is sound: the request body is
 * fully sent and no response byte has arrived, so the server is inside the
 * handler. On the document endpoints that window is dominated by the virus
 * scan (see service.scanUpload), which is why it is worth showing at all — a
 * 10 MB PDF can sit there for seconds with nothing else to explain the wait.
 *
 * There is no progress WITHIN "processing". clamd reports no percentage, and
 * inventing a creeping bar would be a lie that also erodes trust in the real
 * one above it. An indeterminate indicator is the honest rendering.
 */
export type UploadPhase = "sending" | "processing";

export interface UploadProgress {
  phase: UploadPhase;
  /** 0–100 while sending. Meaningless (and left at 100) once processing. */
  percent: number;
  loaded: number;
  total: number;
}

/**
 * Upload with progress reporting. Uses XMLHttpRequest, not fetch, for one
 * reason: fetch cannot report REQUEST progress. (Streaming request bodies can,
 * but they force HTTP/2, disable the browser's own multipart encoding, and are
 * unsupported in Safari — far too much to give up for a progress bar.)
 *
 * Behaviour is otherwise identical to api.upload, including the cross-origin
 * UPLOAD_ORIGIN and the credentials, so the two can be used interchangeably.
 */
async function uploadWithProgress<T>(
  path: string,
  form: FormData,
  onProgress?: (p: UploadProgress) => void,
  signal?: AbortSignal,
): Promise<T> {
  const protocol = await editRequestHeaders(apiPrefix,path,{method:"POST",body:form});
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const started = performance.now();
    xhr.open("POST", `${UPLOAD_ORIGIN}${apiPrefix}${path}`, true);
    // The XHR spelling of credentials: "include".
    for (const [key,value] of Object.entries(protocol)) xhr.setRequestHeader(key,value);
    xhr.withCredentials = true;
    xhr.timeout = TIMEOUT_MS * 3;
    // Ask for text so error bodies are readable regardless of content type;
    // JSON parsing is ours to do (see toApiError).
    xhr.responseType = "text";

    let phase: UploadPhase = "sending";
    const report = (p: UploadProgress) => { try { onProgress?.(p); } catch { /* never fail an upload over UI */ } };

    xhr.upload.onprogress = e => {
      if (phase !== "sending") return;
      // lengthComputable is false when the body length is unknown; a FormData
      // of files always has one, but don't divide by zero if it doesn't.
      const total = e.lengthComputable ? e.total : 0;
      const percent = total > 0 ? Math.min(99, Math.round((e.loaded / total) * 100)) : 0;
      report({ phase: "sending", percent, loaded: e.loaded, total });
    };
    // The last byte is out; everything from here is the server working.
    xhr.upload.onload = () => {
      phase = "processing";
      report({ phase: "processing", percent: 100, loaded: 0, total: 0 });
    };

    xhr.onload = () => {
      const body = xhr.responseText ?? "";
      const headers = new Headers();
      for (const key of ["X-Request-Id", "X-Trace-Id", "X-Edge-Request-Id"]) {
        const value = xhr.getResponseHeader(key);
        if (value) headers.set(key, value);
      }
      const diagnostic = new Response(null, { status: xhr.status || 502, headers });
      recordAPI(path, "POST", started, diagnostic);
      if (xhr.status < 200 || xhr.status >= 300) {
        const error = toApiError(path, xhr.status, body);
        error.reference = responseReference(headers);
        reject(error);
        return;
      }
      rememberEditViews(apiPrefix,new Response(null,{status:xhr.status,headers:{"X-Edit-Views":xhr.getResponseHeader("X-Edit-Views") ?? "{}"}}),true);
      const ct = xhr.getResponseHeader("content-type") ?? "";
      if (xhr.status === 204 || !ct.includes("application/json") || body === "") {
        resolve(undefined as unknown as T);
        return;
      }
      try {
        resolve(JSON.parse(body) as T);
      } catch {
        reject(new ApiError(xhr.status, tc("อ่านคำตอบจากเซิร์ฟเวอร์ไม่ได้")));
      }
    };
    // A CORS rejection also lands here with status 0 — indistinguishable from
    // an offline browser by design, so the generic "cannot connect" is right.
    xhr.onerror = () => { recordAPI(path, "POST", started, undefined, new Error("network")); reject(new ApiError(0, humanMessage(0, ""))); };
    xhr.ontimeout = () => { recordAPI(path, "POST", started, undefined, new DOMException("timeout", "TimeoutError")); reject(new ApiError(408, humanMessage(408, ""))); };
    xhr.onabort = () => reject(new ApiError(0, tc("ยกเลิกการอัปโหลดแล้ว")));

    const abort = () => xhr.abort();
    xhr.onloadend = () => signal?.removeEventListener("abort", abort);
    if (signal?.aborted) { reject(new DOMException("Aborted", "AbortError")); return; }
    signal?.addEventListener("abort", abort, { once: true });
    xhr.send(form);
  });
}

// The same error is often formatted again during rerenders (inline banners).
// Offer reporting once per thrown object; a real retry creates a new error.
const presentedErrors = new WeakSet<object>();

/** Format an error and offer the shared report dialog in the browser. */
export function errMessage(e: unknown): string {
  if (e instanceof Error && e.name === "AbortError") return "";
  const message = errorText(e);
  const fresh = typeof e !== "object" || e === null || !presentedErrors.has(e);
  if (typeof e === "object" && e !== null) presentedErrors.add(e);
  if (typeof window !== "undefined" && fresh) queueMicrotask(() => showProblem(message,
    e instanceof ApiError ? e.reference?.requestId ?? e.reference?.edgeRequestId : undefined,
    e instanceof ApiError ? { status: e.status, code: e.code } : undefined));
  return message;
}

function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    const reference = e.reference?.requestId ?? e.reference?.edgeRequestId;
    return reference && e.status >= 500 ? `${e.message} (${tc("รหัสอ้างอิง")}: ${reference})` : e.message;
  }
  // A non-API Error is a browser/JS failure ("Failed to fetch", "Cannot read
  // properties of undefined") — meaningless to a user. Only pass through a
  // message someone wrote in Thai for them.
  if (e instanceof Error && /[฀-๿]/.test(e.message)) return tc(e.message);
  return tc("เกิดข้อผิดพลาดที่ไม่คาดคิด กรุณาลองใหม่ หากยังพบปัญหาให้รีเฟรชหน้านี้");
}

// SWR-compatible fetcher — typed for direct use as `useSWR(key, fetcher)`.
export const fetcher = <T>(path: string): Promise<T> => api.get<T>(path);

/** One period from GET /users/:id/enrollments — see migration 0094
 *  (ta_enrollments) and internal/service/enrollment.go. `ended_at` unset
 *  means this is the TA's current, active period. */
export interface Enrollment {
  id: string;
  user_id: string;
  student_id: string;
  study_level: string;
  started_at: string;
  ended_at?: string;
  created_by?: string;
  note?: string;
}

export interface Me {
  id: string;
  email: string;
  title?: string;
  first_name: string;
  last_name: string;
  phone?: string;
  study_level?: string;
  study_year?: number;
  student_id?: string;
  is_active: boolean;
  profile_completed: boolean;
  /** API path that streams the profile picture, carrying a ?v= cache-buster.
   *  Absent when the user has not set one — draw initials instead. */
  avatar_url?: string | null;
  must_change_password?: boolean;
  /** Read-only executive dashboard (/executive). A flag staff tick per user —
   *  not a value in `roles`. */
  is_executive?: boolean;
  /** Free-text administrative position (e.g. "หัวหน้าสาขาวิชา...") shown next
   *  to the role label. Display-only — staff set it, nothing reads it back. */
  admin_position?: string | null;
  roles: string[];
  /** Whether this account has completed 2FA enrolment. Mandatory for
   *  admin/staff/executive — see AccountGuard's mfa_setup_required. */
  totp_enabled: boolean;
  /** AccountGuard's verdict (honours MFA_MANDATORY_ENFORCED); absent on older APIs. */
  mfa_setup_required?: boolean;
  /** 0 when totp_enabled is false. Shown on /account so a user notices
   *  before they run out. */
  recovery_codes_remaining: number;
  /** When this TA accepted the current PDPA notice version, or absent if
   *  never. app/ta/(home)/documents/page.tsx gates the profile form (Step 1)
   *  behind PdpaConsentModal until this is set. */
  pdpa_consented_at?: string | null;
  /** Which ta_enrollments period THIS session is viewing (migration 0096) —
   *  a display filter only, set via setEnrollmentScope. Absent/undefined
   *  means no selection yet (or the TA has 0-1 periods and was never asked)
   *  — EnrollmentScopeModal in app/ta/layout.tsx watches this. */
  selected_enrollment_id?: string | null;
  /** Display preferences saved on the account (migration 0153); absent on
   *  older APIs. See app/lib/preferences.ts. */
  ui_theme?: "light" | "dark" | "system";
  ui_locale?: "th" | "en";
}

/**
 * Two-factor authentication. Login is now two steps — see
 * internal/handler/auth.go's AuthHandler.Login/LoginTwoFactor: step 1
 * (password) returns either {user} directly (2FA off) or {mfa_required,
 * challenge} (2FA on, no session/cookie yet); step 2 redeems the challenge
 * with a TOTP or recovery code and returns {user}, same shape either path
 * used to return alone.
 */
export type LoginResult = { user: Me } | { mfa_required: true; challenge: string };
export const login = (email: string, password: string) =>
  api.post<LoginResult>("/auth/login", { email, password });
export const loginTwoFactor = (challenge: string, code: string) =>
  api.post<{ user: Me }>("/auth/login/2fa", { challenge, code });

/**
 * KKU SSONext login — see internal/service/sso.go. KKU sends the browser
 * back to /login/sso?code=…; exchange turns that code into a confirm ticket
 * plus whose account it resolved to (no session yet), and confirm is the
 * "yes, sign me in as that account" click. Confirm's result has the same
 * shape as login(): either {user} or an MFA challenge to redeem via
 * loginTwoFactor.
 */
export interface SSOPending {
  avatar_url?: string | null;
  ticket: string;
  email: string;
  first_name: string;
  last_name: string;
}
export const ssoExchange = (code: string) =>
  api.post<SSOPending>("/auth/sso/exchange", { code });
export const ssoConfirm = (ticket: string) =>
  api.post<LoginResult>("/auth/sso/confirm", { ticket });

/** What /me/2fa/setup renders on the enrolment screen. secret is included so
 *  the page can offer "can't scan? type this instead" — the same secret is
 *  embedded in otpauth_url/the QR image, not additional exposure. */
export interface MFASetupResult {
  secret: string;
  otpauth_url: string;
  qr_png_base64: string;
}
export const mfaSetup = () => api.post<MFASetupResult>("/me/2fa/setup");
export const mfaEnable = (code: string) =>
  api.post<{ recovery_codes: string[] }>("/me/2fa/enable", { code });
export const mfaDisable = (code: string) =>
  api.post<{ ok: true }>("/me/2fa/disable", { code });
export const mfaRegenerateRecoveryCodes = (code: string) =>
  api.post<{ recovery_codes: string[] }>("/me/2fa/recovery-codes", { code });
/** Admin-only — see router.go's RequireRole(rbac.RoleAdmin) on this route and
 *  MFAService.AdminReset's doc comment for why staff cannot call this. */
export const mfaAdminReset = (userId: string, code: string) =>
  api.post<{ ok: true }>(`/users/${userId}/2fa/reset`, { code });

/** Records that the TA accepted the PDPA notice shown by PdpaConsentModal
 *  before the profile form unlocks — see internal/service/pdpa_consent.go. */
export const pdpaConsent = () => api.post<{ ok: true }>("/me/pdpa-consent");

/** Sets which ta_enrollments period this session is viewing — see
 *  EnrollmentService.SetSessionScope and migration 0096. Takes effect on the
 *  next request; callers should `mutate("/me")` after this resolves so
 *  Me.selected_enrollment_id reflects the change immediately. */
export const setEnrollmentScope = (enrollmentId: string) =>
  api.post<{ ok: true }>("/me/enrollment-scope", { enrollment_id: enrollmentId });

/**
 * PDPA self-service data access/erasure — see internal/service/data_export.go
 * and data_deletion.go. Mirrors those Go types field-for-field.
 */
export interface MyDataExport {
  profile: {
    email: string;
    title?: string;
    first_name: string;
    last_name: string;
    phone?: string;
    student_id?: string;
    department?: string;
    roles: string[];
    totp_enabled: boolean;
  };
  ta_profile?: { citizen_id_last4?: string; status: string };
  pdpa_consent?: { version: number; consented_at: string };
  sessions: Array<{
    id: string; created_at: string; last_activity_at: string;
    ip?: string; user_agent?: string; revoked_at?: string; revoke_reason?: string;
  }>;
  documents: Array<{ kind: string; filename: string; status: string; uploaded_at: string }>;
  recent_activity: Array<{ at: string; action: string; entity: string; entity_id?: string; ip?: string }>;
}
export const dataExport = () => api.get<MyDataExport>("/me/data-export");

/** Password-gated — reuses DocsService.RevealCitizenID's audited decrypt
 *  path with actor == target == the caller. */
export const citizenIdReveal = (code: string) =>
  api.post<{ national_id: string }>("/me/citizen-id/reveal", { code });

export interface DataDeletionRequest {
  id: string;
  user_id: string;
  reason?: string;
  status: "pending" | "approved" | "rejected";
  requested_at: string;
  reviewed_at?: string;
  reviewed_by?: string;
  review_note?: string;
  executed_at?: string;
  /** PDPA-01: NULL even after status is "approved" when the document/avatar
   * blob delete has not finished successfully yet — see migration 0109. */
  scrub_completed_at?: string;
  scrub_error?: string;
}
export interface DataDeletionRequestForReview extends DataDeletionRequest {
  requester_email: string;
  requester_name: string;
  has_payment_history: boolean;
}
export const requestDataDeletion = (reason: string) =>
  api.post<{ ok: true }>("/me/data-deletion-request", { reason });
/** null when the TA has never submitted a request. */
export const myDeletionRequest = () =>
  api.get<DataDeletionRequest | null>("/me/data-deletion-request");
/** Admin-only — see router.go's RequireRole(rbac.RoleAdmin) on this route. */
export const listDeletionRequests = (status?: string) =>
  api.get<DataDeletionRequestForReview[]>(
    `/staff/data-deletion-requests${status ? `?status=${status}` : ""}`);
export const reviewDeletionRequest = (id: string, approve: boolean, note: string) =>
  api.post<{ ok: true }>(`/staff/data-deletion-requests/${id}/review`, { approve, note });

export interface Term {
  id: string;
  academic_year: number;
  semester: number;
  starts_on?: string;
  ends_on?: string;
  is_active: boolean;
  /** เพดานงบรายวิชาที่ทุกวิชาในภาคใช้ร่วมกัน (null = ไม่กำหนด) — migration 0144. */
  course_budget_cap_baht?: number | null;
}
