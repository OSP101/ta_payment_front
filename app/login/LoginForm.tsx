"use client";
import FooterCredit from "../components/FooterCredit";
import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import Image, { getImageProps } from "next/image";
import loginPhoto from "../../public/images/image-cp-login.jpg";
import {
  Avatar,
  Button,
  Chip,
  Description,
  Disclosure,
  FieldError,
  InputGroup,
  InputOTP,
  Label,
  Link,
  REGEXP_ONLY_DIGITS,
  Separator,
  Skeleton,
  Spinner,
  TextField,
} from "@heroui/react";
import { LogIn, Eye, EyeOff, Clock, MonitorSmartphone, LogOut, CheckCircle2, ShieldCheck, ArrowLeft, ArrowRight, BadgeCheck, UserRoundCog } from "lucide-react";
import { Alert, IconButton } from "../components/ui";
import { BetaBadge, BetaNoticeModal, hasSeenBetaNotice } from "../components/BetaNotice";
import {
  api, ApiError, errMessage, setDemoApiPrefix, login, loginTwoFactor, ssoExchange, ssoConfirm,
  type Me, type SSOPending,
} from "../lib/api";
import { notify } from "../lib/notify";
import { sameOriginPath } from "../lib/safePath";
import { rememberLoginMethod } from "./loginMethod";
import LoginNoticeCards, { hasLoginNotices, type LoginNotices } from "./LoginNotices";
import useDocumentTitle from "../lib/useDocumentTitle";
import LanguageSwitch from "../components/LanguageSwitch";
import { msg, useI18n } from "../lib/i18n/client";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const desktopPhoto = getImageProps({ src: loginPhoto, alt: "", fill: true, sizes: "46vw" }).props;
const THAI_RE = /[฀-๿]/;

/**
 * Why the login page loaded instead of somewhere the user was already on.
 * `session_idle`/`session_superseded`/`session_revoked` are set by api.ts's
 * handleAuthRedirect and by SessionActivityGuard's own client-side idle
 * timer — both funnel through the same ?reason= so this map is the one
 * place that turns a code into what the user actually reads.
 * `password_changed` is login-page-only: set by /change-password after a
 * successful change, which now also ends that session (see
 * AuthHandler.ChangePassword) rather than leaving the user signed in.
 */
const REASON_INFO: Record<
  string,
  { status: "warning" | "accent" | "success"; icon: React.ReactNode; title: string; description: string }
> = {
  session_idle: {
    status: "warning", icon: <Clock size={16} />,
    title: msg("ออกจากระบบอัตโนมัติ"),
    description: msg("เนื่องจากไม่มีการใช้งานเกิน 15 นาที เพื่อความปลอดภัยของบัญชีคุณ"),
  },
  session_superseded: {
    status: "warning", icon: <MonitorSmartphone size={16} />,
    title: msg("เข้าสู่ระบบจากอุปกรณ์อื่น"),
    description: msg("บัญชีนี้ใช้งานได้ครั้งละ 1 เครื่องเท่านั้น การเข้าสู่ระบบที่นี่จึงสิ้นสุดลง"),
  },
  session_revoked: {
    status: "accent", icon: <LogOut size={16} />,
    title: msg("เซสชันสิ้นสุดแล้ว"),
    description: msg("กรุณาเข้าสู่ระบบอีกครั้ง"),
  },
  signed_out: {
    status: "success", icon: <CheckCircle2 size={16} />,
    title: msg("ออกจากระบบเรียบร้อยแล้ว"),
    description: msg("ข้อมูลการเข้าสู่ระบบในเครื่องนี้ถูกล้างแล้ว หากใช้เครื่องสาธารณะ อย่าลืมออกจากระบบ KKU ด้วย"),
  },
  password_changed: {
    status: "success", icon: <CheckCircle2 size={16} />,
    title: msg("ตั้งรหัสผ่านใหม่สำเร็จ"),
    description: msg("กรุณาเข้าสู่ระบบด้วยรหัสผ่านใหม่ของคุณ"),
  },
};

/**
 * KKU SSO entry point, carrying the university seal instead of a generic
 * icon. A plain <a> styled as a button rather than a HeroUI Button wrapped
 * in <a> — that nested a button inside a link, which is invalid HTML and
 * gave two tab stops for one action.
 */
function KkuSsoButton({ href, children }: { href: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <a
      href={href}
      className="group flex items-center gap-3 w-full h-14 pl-2 pr-4 rounded-xl border border-border bg-surface text-foreground shadow-sm transition hover:border-[#A63A22]/50 hover:bg-[#A63A22]/[0.03] hover:shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <span className="grid place-items-center size-10 shrink-0 rounded-lg bg-white">
        <Image src="/images/kku-logo-mark.png" alt="" width={108} height={192} sizes="21px" priority className="h-9 w-auto" />
      </span>
      <span className="flex-1 min-w-0 text-left">
        <span className="block font-medium text-[15px] leading-tight">{children}</span>
        <span className="block text-xs text-muted leading-tight mt-0.5">{t("ใช้บัญชีเดียวกับระบบของมหาวิทยาลัยขอนแก่น")}</span>
      </span>
      <ArrowRight className="size-4 text-muted transition group-hover:translate-x-0.5 group-hover:text-foreground" />
    </a>
  );
}

/**
 * The letter in the confirm card's avatar. Thai leading vowels (เ แ โ ใ ไ)
 * are written before the consonant they follow in speech, so "เอกชัย" shows
 * อ rather than a lone เ. Falls back to the email when KKU sent no name.
 */
function accountInitial(firstName: string, email: string): string {
  const src = firstName.trim().replace(/^[เแโใไ]/, "") || email;
  return Array.from(src)[0]?.toUpperCase() ?? "?";
}

/**
 * KKU SSO as the server saw it when it rendered /login (see page.tsx):
 * null means SSO is off; undefined means the server could not tell — the
 * backend was slow or down — and this component asks for itself.
 */
export type SSOConfig = { url: string; logoutUrl: string | null };


/** sessionStorage key holding the ?next= target across SSO and first-login detours. */
const LOGIN_NEXT_KEY = "login-next";
export default function LoginForm({
  initialSso,
  emailFormOpen = true,
  notices,
}: {
  initialSso?: SSOConfig | null;
  /** Start with the email form expanded — see page.tsx for when. */
  emailFormOpen?: boolean;
  /** Announcement cards; absent or empty means none are shown. */
  notices?: LoginNotices | null;
}) {
  const router = useRouter();
  const { t } = useI18n();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [touched, setTouched] = useState<{ email: boolean; password: boolean }>({
    email: false,
    password: false,
  });
  const [loading, setLoading] = useState(false);
  const [ssoUrl, setSsoUrl] = useState<string | null>(initialSso?.url ?? null);
  // Whether we know if SSO is on. Normally the server already answered and
  // the KKU button renders with the form; only when it could not does a
  // skeleton hold the button's place so the form does not jump when the
  // client's own check lands.
  const [ssoChecked, setSsoChecked] = useState(initialSso !== undefined);
  const [emailOpen, setEmailOpen] = useState(emailFormOpen);
  // KKU's logout — the only real way to "use another KKU account". A plain
  // link back to /login leaves the KKU session alive, and the next KKU click
  // signs the same person straight back in (shared lab machines).
  const [ssoLogoutUrl, setSsoLogoutUrl] = useState<string | null>(initialSso?.logoutUrl ?? null);
  const [betaOpen, setBetaOpen] = useState(false);
  const [reason, setReason] = useState<string | null>(null);

  // Step 2 of login (see internal/handler/auth.go's AuthHandler.Login /
  // LoginTwoFactor). Deliberately rendered as a state change WITHIN this
  // same /login page rather than a navigation to a separate route — see
  // handleAuthRedirect/SessionActivityGuard: the user holds no session
  // cookie yet at this point, so navigating anywhere outside /login would
  // either trip the idle guard's heartbeat (401 → hard-redirect, destroying
  // the in-flight challenge) or, on a tab that once visited /demo, resolve
  // the code POST against a stale demo slot instead of production.
  const [challenge, setChallenge] = useState<string | null>(null);
  useDocumentTitle(challenge ? t("ยืนยันตัวตนสองขั้นตอน") : t("เข้าสู่ระบบ"));
  const [code, setCode] = useState("");
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  // KKU SSONext callback. KKU registers /login/sso (which renders this same
  // component) as our callback and lands here with ?code=. The code is
  // exchanged at once — that is the only way to learn WHOSE account it is —
  // but no session exists until the person reads the confirm card and
  // clicks; see service.SSOService for why that pause is a security
  // property and not decoration.
  type SSOState =
    | { status: "exchanging" }
    | { status: "confirm"; pending: SSOPending }
    // wrongAccount: KKU signed in someone this system has no account for —
    // retrying with KKU would just return the same person, so no "try
    // again" button. The way out is back to /login, not KKU's logout: that
    // logout is global (e-learning, REG, mail) and the user chose not to
    // send people through it from here.
    | { status: "error"; message: string; wrongAccount?: boolean };
  const [sso, setSso] = useState<SSOState | null>(null);

  // Landing on /login is an unambiguous signal that whatever happens next is
  // REAL production auth — clear any demo apiPrefix left over from an
  // earlier /demo visit in this same tab before this page's own API calls
  // (the SSO check right below, and the login submit further down) fire.
  // Without this, a tab that visited /demo and never clicked "ออกจากโหมด
  // ทดลอง" keeps routing every call here at the stale demo slot's own route
  // tree instead of production's /api/v1 — real credentials silently hit
  // the wrong backend.
  useEffect(() => {
    setDemoApiPrefix(null);
  }, []);

  useEffect(() => {
    if (initialSso !== undefined) return;
    api.get<{ enabled: boolean; url?: string; logout_url?: string }>("/auth/sso/url")
      .then(r => {
        if (r.enabled && r.url) setSsoUrl(r.url);
        if (r.enabled && r.logout_url) setSsoLogoutUrl(r.logout_url);
      })
      .catch(() => {})
      .finally(() => setSsoChecked(true));
  }, [initialSso]);

  useEffect(() => {
    setReason(new URLSearchParams(window.location.search).get("reason"));
  }, []);

  // Keep ?next= across the round trips that drop it: the KKU SSO callback
  // comes back to /login/sso with only its own code, and a first password
  // login detours through /change-password and a fresh /login. Without this,
  // a manual link sent to a new lecturer lands them on the home page instead.
  useEffect(() => {
    const next = new URLSearchParams(window.location.search).get("next");
    if (!next) return;
    try { sessionStorage.setItem(LOGIN_NEXT_KEY, next); } catch { /* storage blocked: plain ?next= still works */ }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ssoCode = params.get("code");
    if (!ssoCode) return;
    // A code is single use at KKU's end. Take it out of the address bar
    // right away so a reload or a bookmark does not re-submit a spent code
    // and show "หมดอายุ" for a login that already went through.
    params.delete("code");
    params.delete("ssoState");
    const rest = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : ""));
    setSso({ status: "exchanging" });
    ssoExchange(ssoCode)
      .then(pending => setSso({ status: "confirm", pending }))
      .catch(e => setSso({
        status: "error",
        message: errMessage(e),
        // 403 from exchange is only ever "no account for this KKU email".
        wrongAccount: e instanceof ApiError && e.status === 403,
      }));
  }, []);

  async function onConfirmSSO() {
    if (sso?.status !== "confirm") return;
    setLoading(true);
    try {
      const res = await ssoConfirm(sso.pending.ticket);
      rememberLoginMethod("sso");
      if ("mfa_required" in res) {
        // Same second step as a password login — a KKU assertion says who
        // this is, not that they hold the account's second factor.
        setChallenge(res.challenge);
        return;
      }
      finishLogin(res.user);
    } catch (e) {
      // The ticket is consumed either way; the only way forward is to start
      // over from the KKU button.
      setSso({ status: "error", message: errMessage(e) });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!hasSeenBetaNotice()) setBetaOpen(true);
  }, []);

  const fieldErrors = useMemo(() => {
    const e: { email?: string; password?: string } = {};
    const trimmed = email.trim();
    if (!trimmed) e.email = t("กรุณากรอกอีเมล");
    else if (!EMAIL_RE.test(trimmed)) e.email = t("รูปแบบอีเมลไม่ถูกต้อง");
    if (!password) e.password = t("กรุณากรอกรหัสผ่าน");
    return e;
  }, [email, password, t]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();

    if (fieldErrors.email || fieldErrors.password) {
      setShowErrors(true);
      notify.warning(
        fieldErrors.email && fieldErrors.password ? t("กรุณากรอกอีเมลและรหัสผ่านให้ครบก่อนเข้าสู่ระบบ")
          : fieldErrors.email ? t("กรุณากรอกอีเมลให้ครบก่อนเข้าสู่ระบบ")
          : fieldErrors.password ? t("กรุณากรอกรหัสผ่านให้ครบก่อนเข้าสู่ระบบ")
          : t("กรุณาตรวจสอบข้อมูลที่กรอก"));
      return;
    }

    setShowErrors(false);
    setLoading(true);
    try {
      const res = await login(email.trim(), password);
      rememberLoginMethod("email");
      if ("mfa_required" in res) {
        // Password verified, second factor still outstanding — no session,
        // no cookie yet. Switch this same page into step 2; nothing to
        // navigate to.
        setChallenge(res.challenge);
        return;
      }
      finishLogin(res.user);
    } catch (e) {
      notify.error(errMessage(e));
    } finally {
      setLoading(false);
    }
  }

  function finishLogin(user: Me) {
    if (user.must_change_password) {
      router.push("/change-password");
    } else {
      // Honour a ?next= redirect target set when the session expired mid-use.
      // It is attacker-controllable via a crafted /login?next=... link, so it is
      // resolved and origin-checked rather than prefix-matched.
      let next = new URLSearchParams(window.location.search).get("next");
      try {
        next = next ?? sessionStorage.getItem(LOGIN_NEXT_KEY);
        sessionStorage.removeItem(LOGIN_NEXT_KEY);
      } catch { /* storage blocked */ }
      router.push(sameOriginPath(next));
    }
    router.refresh();
  }

  async function onSubmit2FA(e: React.FormEvent) {
    e.preventDefault();
    if (!challenge) return;
    if (!code.trim()) {
      setCodeError(useRecoveryCode ? t("กรุณากรอกรหัสสำรอง") : t("กรุณากรอกรหัส 6 หลัก"));
      return;
    }
    setCodeError(null);
    setLoading(true);
    try {
      const res = await loginTwoFactor(challenge, code.trim());
      finishLogin(res.user);
    } catch (e) {
      // Wrong code, expired challenge, and a consumed challenge all return
      // the same message from the backend by design — see
      // service.ErrMFAChallengeInvalid's doc comment — so there is nothing
      // more specific to show here even on a lockout (429), which arrives
      // with its own distinct message already.
      setCode("");
      notify.error(errMessage(e));
    } finally {
      setLoading(false);
    }
  }

  // With SSO on, the email form sits folded inside a card under the KKU
  // button; without it, the form is the page and stands on its own.
  const emailInCard = !!ssoUrl || !ssoChecked;
  const emailForm = (
    <>
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <TextField
          name="email"
          type="email"
          isRequired
          value={email}
          onChange={setEmail}
          onBlur={() => setTouched(t => ({ ...t, email: true }))}
          isInvalid={(touched.email || showErrors) && !!fieldErrors.email}
        >
          <Label>{t("อีเมล")}</Label>
          <InputGroup variant={emailInCard ? "secondary" : undefined}>
            <InputGroup.Input
              placeholder="you@kkumail.com"
              autoComplete="email"
              lang="en"
            />
          </InputGroup>
          {(touched.email || showErrors) && fieldErrors.email && (
            <FieldError>{fieldErrors.email}</FieldError>
          )}
          {THAI_RE.test(email) && (
            <p className="text-xs text-warning-soft-foreground mt-1">
              {t("ตรวจพบอักษรไทย กด Alt+Shift (หรือ ~) เพื่อสลับคีย์บอร์ดเป็น EN")}
            </p>
          )}
        </TextField>

        <TextField
          name="password"
          isRequired
          value={password}
          onChange={setPassword}
          onBlur={() => setTouched(t => ({ ...t, password: true }))}
          isInvalid={(touched.password || showErrors) && !!fieldErrors.password}
        >
          <Label>{t("รหัสผ่าน")}</Label>
          <InputGroup variant={emailInCard ? "secondary" : undefined}>
            <InputGroup.Input
              type={showPw ? "text" : "password"}
              autoComplete="current-password"
              lang="en"
            />
            <InputGroup.Suffix className="pr-0">
              <IconButton
                size="sm"
                variant="ghost"
                label={showPw ? t("ซ่อนรหัสผ่าน") : t("แสดงรหัสผ่าน")}
                onPress={() => setShowPw(!showPw)}
              >
                {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </IconButton>
            </InputGroup.Suffix>
          </InputGroup>
          {(touched.password || showErrors) && fieldErrors.password && (
            <FieldError>{fieldErrors.password}</FieldError>
          )}
          {THAI_RE.test(password) && (
            <p className="text-xs text-warning-soft-foreground mt-1">
              {t("ตรวจพบอักษรไทยในรหัสผ่าน กด Alt+Shift (หรือ ~) เพื่อสลับคีย์บอร์ดเป็น EN")}
            </p>
          )}
        </TextField>

        {/* Outline while the KKU button is there, so it reads as the
          second way in rather than competing with it. */}
      <Button type="submit" size="lg" fullWidth isPending={loading} variant={emailInCard ? "outline" : "primary"}>
          {loading ? <Spinner color="current" size="sm" /> : <LogIn />}
          {loading ? t("กำลังเข้าสู่ระบบ…") : t("เข้าสู่ระบบ")}
        </Button>
      </form>

      <p className="text-center text-xs text-muted">
        {t("ลืมรหัสผ่าน? กรุณาติดต่อเจ้าหน้าที่วิทยาลัยการคอมพิวเตอร์เพื่อรีเซ็ตรหัสผ่าน")}
      </p>
    </>
  );

  return (
    <div className="min-h-screen grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] bg-background">
      <BetaNoticeModal open={betaOpen} onClose={() => setBetaOpen(false)} />

      {/* Photo panel — desktop only; phones go straight to the form. The
          photo is portrait (3:4), close to the panel's own shape, so it just
          covers it; the focal point keeps the sign in view when a narrow
          window crops the sides. */}
      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#171717] text-white px-10 py-8">
        {/* A hidden eager Image still downloads on phones. Let the browser
            choose a desktop-only source before it makes any image request. */}
        <picture className="absolute inset-0">
          <source media="(min-width: 1024px)" srcSet={desktopPhoto.srcSet} sizes="46vw" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
            alt={t("ป้ายวิทยาลัยการคอมพิวเตอร์ มหาวิทยาลัยขอนแก่น")}
            decoding="async"
            fetchPriority="high"
            className="absolute inset-0 h-full w-full object-cover object-[47%_60%]"
            style={{ backgroundImage: `url(${loginPhoto.blurDataURL})`, backgroundSize: "cover" }}
          />
        </picture>
        {/* Dark bands behind the top brand row and the bottom copyright so
            white text stays readable over sky and pavement. */}
        <div aria-hidden className="absolute inset-x-0 top-0 h-48 bg-gradient-to-b from-black/75 to-transparent" />
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/75 to-transparent" />

        <div className="relative flex items-center gap-3">
          <div className="grid place-items-center size-10 rounded-xl bg-white shadow-sm">
            <Image src="/images/logo-cp-1.png" alt="" width={28} height={28} priority className="size-7 object-contain" />
          </div>
          <div className="text-lg font-semibold tracking-wide">COCO TAS</div>
          {/* The badge's amber tint is built for a white header; over the
              photo it washes out without a white backing. */}
          <span className="inline-flex rounded-full bg-white">
            <BetaBadge onClick={() => setBetaOpen(true)} />
          </span>
        </div>

        <div className="relative flex flex-col gap-5">
          {hasLoginNotices(notices) && (
            <div className="max-w-[340px]">
              <LoginNoticeCards notices={notices} tone="dark" />
            </div>
          )}
          <p className="text-xs text-white/80">
            <FooterCredit onPhoto />
          </p>
        </div>
      </aside>

      <main className="flex flex-col min-h-screen">
        {/* Phone-only brand strip; the side panel carries this on desktop. */}
        <header className="lg:hidden border-b border-border px-4 h-14 flex items-center gap-2 bg-surface">
          <Image src="/images/logo-cp-1.png" alt="" width={28} height={28} priority className="size-7 object-contain" />
          <div className="font-semibold text-[15px] text-foreground">COCO TAS</div>
          <BetaBadge onClick={() => setBetaOpen(true)} />
          <div className="ml-auto"><LanguageSwitch signedIn={false} /></div>
        </header>
        <div className="hidden lg:flex justify-end gap-2 px-8 pt-5">
          <LanguageSwitch signedIn={false} />
        </div>

        <div className="flex-1 flex items-center justify-center px-4 sm:px-8 py-10">
        <div className="w-full max-w-[400px]">
          <div className="mb-7">
            <h1 className="text-[26px] leading-tight font-semibold text-foreground">
              {challenge
                ? t("ยืนยันตัวตนสองขั้นตอน")
                : sso?.status === "confirm"
                  ? t("ยืนยันบัญชีของคุณ")
                  : sso
                    ? t("เข้าสู่ระบบด้วย KKU Account")
                    : t("เข้าสู่ระบบ COCO TAS")}
            </h1>
            <p className="text-sm text-muted mt-1.5">
              {challenge
                ? (useRecoveryCode
                  ? t("กรอกรหัสสำรองหนึ่งชุดที่คุณบันทึกไว้ตอนตั้งค่า 2FA")
                  : t("กรอกรหัส 6 หลักจากแอปยืนยันตัวตนของคุณ"))
                : sso?.status === "confirm"
                  ? t("ตรวจสอบชื่อและอีเมลให้ถูกต้องก่อนเข้าสู่ระบบ")
                  : sso
                    ? t("ตรวจสอบบัญชีที่กำลังจะเข้าสู่ระบบก่อนดำเนินการต่อ")
                  : t("ระบบเบิกจ่ายค่าตอบแทนผู้ช่วยสอน วิทยาลัยการคอมพิวเตอร์")}
            </p>
          </div>

          {reason && REASON_INFO[reason] && (
            <div className="mb-5">
              <Alert
                status={REASON_INFO[reason].status}
                icon={REASON_INFO[reason].icon}
                title={t(REASON_INFO[reason].title)}
                description={t(REASON_INFO[reason].description)}
              />
            </div>
          )}

          <div className="flex flex-col gap-5">
              {challenge ? (
              <form onSubmit={onSubmit2FA} className="flex flex-col gap-4">
                <div className="flex flex-col gap-2 items-center">
                  <Label>{useRecoveryCode ? t("รหัสสำรอง") : t("รหัสยืนยันตัวตน")}</Label>
                  {useRecoveryCode ? (
                    <TextField
                      name="recovery-code"
                      isRequired
                      value={code}
                      onChange={v => { setCode(v); setCodeError(null); }}
                      isInvalid={!!codeError}
                      className="w-full"
                    >
                      <InputGroup>
                        <InputGroup.Input placeholder="XXXXX-XXXXX" autoComplete="one-time-code" lang="en" />
                      </InputGroup>
                    </TextField>
                  ) : (
                    <InputOTP
                      maxLength={6}
                      pattern={REGEXP_ONLY_DIGITS}
                      value={code}
                      onChange={v => { setCode(v); setCodeError(null); }}
                      isInvalid={!!codeError}
                      autoFocus
                    >
                      <InputOTP.Group>
                        <InputOTP.Slot index={0} />
                        <InputOTP.Slot index={1} />
                        <InputOTP.Slot index={2} />
                      </InputOTP.Group>
                      <InputOTP.Separator />
                      <InputOTP.Group>
                        <InputOTP.Slot index={3} />
                        <InputOTP.Slot index={4} />
                        <InputOTP.Slot index={5} />
                      </InputOTP.Group>
                    </InputOTP>
                  )}
                  {codeError && <FieldError>{codeError}</FieldError>}
                  <Description className="text-center">
                    {useRecoveryCode
                      ? t("แต่ละรหัสสำรองใช้ได้เพียงครั้งเดียว")
                      : t("เปิดแอปยืนยันตัวตน (เช่น Google Authenticator) เพื่อดูรหัส")}
                  </Description>
                </div>

                <Button type="submit" size="lg" fullWidth isPending={loading}>
                  {loading ? <Spinner color="current" size="sm" /> : <ShieldCheck />}
                  {loading ? t("กำลังตรวจสอบ…") : t("ยืนยัน")}
                </Button>

                <div className="flex items-center justify-center gap-4">
                  <Link
                    className="text-sm cursor-pointer"
                    onPress={() => { setUseRecoveryCode(u => !u); setCode(""); setCodeError(null); }}
                  >
                    {useRecoveryCode ? t("ใช้รหัสจากแอปยืนยันตัวตนแทน") : t("ใช้รหัสสำรองแทน")}
                  </Link>
                  <Link
                    className="text-sm cursor-pointer text-muted"
                    onPress={() => { setChallenge(null); setCode(""); setCodeError(null); setPassword(""); setSso(null); }}
                  >
                    {t("ยกเลิก")}
                  </Link>
                </div>
              </form>
              ) : sso ? (
              <div className="flex flex-col gap-4">
                {sso.status === "exchanging" && (
                  // Same footprint as the account card below, so the page
                  // does not jump when the exchange lands.
                  <div className="rounded-2xl border border-border bg-surface shadow-sm">
                    <div className="flex items-center gap-2 px-4 h-12 border-b border-border text-sm text-muted">
                      <Spinner size="sm" /> {t("กำลังตรวจสอบบัญชี KKU ของคุณ…")}
                    </div>
                    <div className="flex flex-col items-center gap-3 px-5 py-6">
                      <Skeleton className="size-16 rounded-full" />
                      <Skeleton className="h-5 w-40 rounded-md" />
                      <Skeleton className="h-4 w-52 rounded-md" />
                    </div>
                  </div>
                )}
                {sso.status === "error" && (
                  <>
                    <Alert status="danger" title={t("เข้าสู่ระบบด้วย KKU ไม่สำเร็จ")} description={sso.message} />
                    {ssoUrl && !sso.wrongAccount && (
                      <KkuSsoButton href={ssoUrl}>{t("ลองเข้าสู่ระบบด้วย KKU อีกครั้ง")}</KkuSsoButton>
                    )}
                  </>
                )}
                {sso.status === "confirm" && (() => {
                  const { email, first_name, last_name, avatar_url } = sso.pending;
                  const fullName = `${first_name} ${last_name}`.trim();
                  return (
                    <>
                      {/* The whole point of this pause is a human recognising
                          their own name and address, so those two lead the
                          card; everything else is quieter around them. */}
                      <div className="rounded-2xl border border-border bg-surface shadow-sm overflow-hidden">
                        <div className="flex items-center gap-2.5 px-4 h-12 border-b border-border">
                          <Image src="/images/kku-logo-mark.png" alt="" width={108} height={192} sizes="16px" className="h-7 w-auto" />
                          <span className="text-sm font-medium text-foreground">KKU Account</span>
                          <Chip color="success" variant="soft" size="sm" className="ml-auto">
                            <BadgeCheck className="size-3.5" />
                            <Chip.Label>{t("ยืนยันตัวตนแล้ว")}</Chip.Label>
                          </Chip>
                        </div>
                        <div className="flex flex-col items-center text-center px-5 pt-6 pb-5">
                          <Avatar className="size-16">
                            {avatar_url && (
                              <Avatar.Image
                                src={avatar_url}
                                alt={fullName ? t("รูปโปรไฟล์ของ {name}", { name: fullName }) : t("รูปโปรไฟล์")}
                              />
                            )}
                            <Avatar.Fallback className="bg-accent-soft text-link text-2xl font-semibold">
                              {accountInitial(first_name, email)}
                            </Avatar.Fallback>
                          </Avatar>
                          {fullName && (
                            <div className="mt-3 text-lg font-semibold text-foreground leading-snug">{fullName}</div>
                          )}
                          <div className={`${fullName ? "mt-0.5 text-sm text-muted" : "mt-3 font-semibold text-foreground"} break-all`} lang="en">
                            {email}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 px-4 py-3 border-t border-border bg-default/40 text-xs text-muted">
                          <ArrowRight className="size-3.5 shrink-0" />
                          <span>
                            {t.rich("กำลังเข้าสู่ {app} ระบบเบิกจ่ายค่าตอบแทนผู้ช่วยสอน", { app: <span className="font-medium text-foreground">COCO TAS</span> })}
                          </span>
                        </div>
                      </div>
                      <Button size="lg" fullWidth isPending={loading} onPress={onConfirmSSO}>
                        {loading ? <Spinner color="current" size="sm" /> : <LogIn />}
                        {loading
                          ? t("กำลังเข้าสู่ระบบ…")
                          : first_name ? t("เข้าสู่ระบบในชื่อ {name}", { name: first_name }) : t("ยืนยันและเข้าสู่ระบบ")}
                      </Button>
                    </>
                  );
                })()}
                {sso.status === "confirm" && (
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center gap-3">
                      <Separator className="flex-1" />
                      <span className="text-xs text-muted">{t("ไม่ใช่บัญชีของคุณ?")}</span>
                      <Separator className="flex-1" />
                    </div>
                    {/* Switching person must end the KKU session (it returns
                        to /login afterwards); only fall back to /login when
                        the logout URL is unknown. A plain <a> for the same
                        reason KkuSsoButton is one. */}
                    <a
                      href={ssoLogoutUrl ?? "/login"}
                      className="flex items-center justify-center gap-2 w-full h-11 rounded-xl border border-border bg-surface text-sm font-medium text-foreground transition hover:bg-default/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      <UserRoundCog className="size-4 text-muted" />
                      {t("ใช้บัญชี KKU อื่น")}
                    </a>
                    <p className="text-center text-xs text-muted">
                      {t("ระบบจะออกจากบัญชี KKU นี้ให้ก่อน แล้วค่อยเข้าสู่ระบบใหม่")}
                    </p>
                  </div>
                )}
                {sso.status === "error" && (
                  <div className="flex items-center justify-center">
                    <Link className="text-sm cursor-pointer text-muted" href="/login">
                      <ArrowLeft className="size-3.5 inline mr-1" />
                      {t("กลับไปหน้าเข้าสู่ระบบ")}
                    </Link>
                  </div>
                )}
              </div>
              ) : (
              <>
              {emailInCard ? (
                <>
                  {ssoUrl
                    ? <KkuSsoButton href={ssoUrl}>{t("เข้าสู่ระบบด้วย KKU Account")}</KkuSsoButton>
                    : <Skeleton className="h-14 w-full rounded-xl" />}
                  <div className="flex items-center gap-3">
                    <Separator className="flex-1" />
                    <span className="text-xs text-muted">{t("หรือ")}</span>
                    <Separator className="flex-1" />
                  </div>
                <Disclosure
                  isExpanded={emailOpen}
                  onExpandedChange={setEmailOpen}
                  className="rounded-xl border border-border bg-surface"
                >
                  <Disclosure.Heading>
                    <Disclosure.Trigger className="flex w-full items-center justify-between gap-2 px-4 h-12 text-sm font-medium text-foreground">
                      {t("เข้าสู่ระบบด้วยอีเมลและรหัสผ่าน")}
                      <Disclosure.Indicator />
                    </Disclosure.Trigger>
                  </Disclosure.Heading>
                  <Disclosure.Content>
                    <Disclosure.Body className="flex flex-col gap-4 px-4 pb-4 pt-1">
                      {emailForm}
                    </Disclosure.Body>
                  </Disclosure.Content>
                </Disclosure>
                </>
              ) : emailForm}
              </>
              )}
          </div>
          {/* Phones have no photo panel, so the cards sit under the form where
              they never push the sign-in button down; only on the plain
              sign-in view, not mid-2FA or while confirming a KKU account. */}
          {!challenge && !sso && hasLoginNotices(notices) && (
            <div className="lg:hidden mt-8">
              <LoginNoticeCards notices={notices} tone="light" />
            </div>
          )}
        </div>
        </div>

        <p className="lg:hidden px-4 text-center text-xs text-muted pb-6">
          <FooterCredit />
        </p>
      </main>
    </div>
  );
}
