"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR, { mutate } from "swr";
import { Accordion } from "@heroui/react";
import {
  AlertTriangle, Save, Upload, Download, CheckCircle2, Circle, XCircle, Clock3,
  IdCard, Wallet, FileSignature, CreditCard, BookOpen, FileText, Eye, EyeOff,
} from "lucide-react";
import { api, apiUrl, ApiError, errMessage, type Me, type UploadProgress } from "../../../lib/api";
import { notify } from "../../../lib/notify";
import {
  THAI_BANKS, findBank, normalizeAccountNo, normalizeNationalID, STUDENT_ID_PATTERN,
} from "../../../lib/banks";
import { THAI_PREFIXES, isThaiPrefix } from "../../../lib/prefixes";
import { isForeign, passportNumber, passportError } from "../../../lib/nationality";
import Signature from "../../../components/Signature";
import PdfFrame from "../../../components/PdfFrame";
import UploadProgressModal from "../../../components/UploadProgressModal";
import PdpaConsentModal from "../../../components/PdpaConsentModal";
import { ThaiAddressPicker } from "../../../components/ThaiAddressPicker";
import {
  PageHeader, Panel, Button, TextInput, FieldGroup, StatusChip, Alert, Chip,
  SelectField, Tip,
} from "../../../components/ui";
import { Skel, SkelForm, SkelList, SkelRegion, SkelValue } from "../../../components/Skeletons";
import { msg, useI18n, type TFn } from "../../../lib/i18n/client";
/* -------------------------------------------------------------------------- */
/* Upload constraints — enforced in the browser so users get instant feedback  */
/* and again on the server (see maxDocBytes / kind checks) for real safety.    */
/* -------------------------------------------------------------------------- */

// Must match maxDocBytes in internal/service/docs.go. This copy only exists so
// the user gets told before the upload starts; the server is the enforcer.
const MAX_UPLOAD_MB = 10;
const MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
// PDF only, matching the server (see acceptedDocMIMEs / sniffAllowedDoc).
// Photos were previously allowed; they are the commonest form a misfiled
// upload takes, and the officer's combined download has to be one PDF.
const ACCEPT_MIME = ["application/pdf"];
const ACCEPT_ATTR = ".pdf,application/pdf";

// Returns null if OK, otherwise a Thai reason describing why the file is
// rejected. Matches the server-side kinds/limits so the user never uploads
// something the server will reject anyway.
function validateUploadFile(f: File, t: TFn): string | null {
  if (f.size === 0) return t("ไฟล์ว่าง กรุณาเลือกไฟล์ใหม่");
  if (f.size > MAX_UPLOAD_BYTES) {
    const mb = (f.size / (1024 * 1024)).toFixed(2);
    return t("ไฟล์ใหญ่เกิน {max} MB ({mb} MB) โปรดย่อขนาดก่อนอัปโหลด", { max: MAX_UPLOAD_MB, mb });
  }
  // Some browsers omit type for uncommon files; fall back to extension.
  const ext = f.name.toLowerCase().split(".").pop() ?? "";
  const looksPDF = f.type ? ACCEPT_MIME.includes(f.type) : ext === "pdf";
  if (!looksPDF) {
    // Name the likely cause: a phone photo is what people actually try first.
    if (["jpg", "jpeg", "png", "heic", "heif", "webp"].includes(ext)) {
      return t("ตอนนี้รับเฉพาะไฟล์ PDF ถ้าถ่ายรูปมา ให้แปลงเป็น PDF ก่อน (แอปกล้อง/สแกนบนมือถือส่วนใหญ่บันทึกเป็น PDF ได้)");
    }
    return t("รองรับเฉพาะไฟล์ PDF เท่านั้น");
  }
  return null;
}

// One PDF picker for every upload on this page: click (or Enter/Space) opens
// the file dialog, or a file can be dragged onto the box. Validation happens
// here so both paths reject the same files with the same message.
function PdfDropZone({
  file, onPick, disabled, label,
}: {
  file: File | null;
  onPick: (f: File | null) => void;
  disabled?: boolean;
  label: string;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  // dragenter/dragleave fire for every child the pointer crosses; a counter
  // keeps the highlight from flickering off while still over the box.
  const depth = useRef(0);
  const [over, setOver] = useState(false);

  function take(f: File | undefined) {
    if (!f || disabled) return;
    const err = validateUploadFile(f, t);
    if (err) { notify.error(err); return; }
    onPick(f);
  }

  return (
    <div>
      <div className="label">{label}</div>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-label={t("{label}: ลากไฟล์ PDF มาวาง หรือกดเพื่อเลือกไฟล์", { label })}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={e => {
          if (!disabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault(); inputRef.current?.click();
          }
        }}
        onDragEnter={e => { e.preventDefault(); if (disabled) return; depth.current++; setOver(true); }}
        onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = disabled ? "none" : "copy"; }}
        onDragLeave={() => { depth.current = Math.max(0, depth.current - 1); if (depth.current === 0) setOver(false); }}
        onDrop={e => {
          e.preventDefault();
          depth.current = 0; setOver(false);
          if (e.dataTransfer.files.length > 1) { notify.error(t("วางได้ครั้งละ 1 ไฟล์")); return; }
          take(e.dataTransfer.files?.[0]);
        }}
        className={
          "flex flex-wrap items-center gap-3 rounded-xl border-2 border-dashed px-4 py-5 transition outline-none " +
          "focus-visible:ring-2 focus-visible:ring-[var(--brand)] " +
          (disabled
            ? "cursor-not-allowed opacity-60 border-[var(--hairline)]"
            : over
              ? "cursor-copy border-[var(--brand)] bg-[var(--brand-soft)]"
              : file
                ? "cursor-pointer border-[var(--brand)]/40 bg-surface-secondary hover:bg-[var(--brand-soft)]"
                : "cursor-pointer border-[var(--brand)] bg-[var(--brand-soft)] hover:bg-surface-secondary")
        }
      >
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--tone-brand-ink)]">
          {file ? <FileText size={20} /> : <Upload size={20} />}
        </div>
        <div className="min-w-0 flex-1 basis-40">
          {over ? (
            <div className="text-sm font-medium text-[var(--tone-brand-ink)]">{t("ปล่อยเพื่อเลือกไฟล์นี้")}</div>
          ) : file ? (
            <>
              <div className="truncate text-sm font-medium">{file.name}</div>
              <div className="text-xs text-muted">
                {t("{kb} KB · กดหรือลากไฟล์อื่นมาวางเพื่อเปลี่ยน", { kb: (file.size / 1024).toFixed(0) })}
              </div>
            </>
          ) : (
            <>
              <div className="text-sm font-medium">{t("เลือกเอกสารจากเครื่อง หรือลากไฟล์มาวางที่นี่")}</div>
              <div className="text-xs text-muted">{t("รับเฉพาะไฟล์ PDF · ขนาดไม่เกิน {max} MB", { max: MAX_UPLOAD_MB })}</div>
            </>
          )}
        </div>
        <span className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-[var(--brand)] px-4 py-2 text-sm font-semibold text-[var(--brand-fg)]">
          <Upload size={18} aria-hidden="true" />
          {file ? t("เปลี่ยนไฟล์ PDF") : t("เลือกไฟล์ PDF")}
        </span>
        {file && !disabled && (
          <Tip content={t("เอาไฟล์ที่เลือกออก")}><button
            type="button"
            onClick={e => { e.stopPropagation(); onPick(null); }}
            className="shrink-0 rounded-md p-1 text-muted hover:bg-surface-secondary hover:text-foreground"
            aria-label={t("เอาไฟล์ที่เลือกออก")}
          >
            <XCircle size={18} />
          </button></Tip>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT_ATTR}
        disabled={disabled}
        className="hidden"
        onChange={e => {
          take(e.target.files?.[0]);
          // Reset so picking the same file again still fires onChange.
          e.target.value = "";
        }}
      />
    </div>
  );
}

interface Profile {
  student_id: string;
  prefix: string;
  phone: string;
  national_id: string; bank_name: string; bank_branch: string; branch_code: string;
  account_no: string; account_name: string;
  /** For the finance office's Suppliers sheet only (not the PDF): the typed
   *  part (บ้านเลขที่ หมู่ ถนน) plus the picked ตำบล code. */
  address_line: string; sub_district_id: number; postal_code: string;
  signature_svg: string; signature_png_b64: string;
  status: string; reject_reason?: string;
  /** "thai" | "foreign", set by staff on the account (output only). A foreign
   *  TA gives the tax ID instead of the citizen ID and attaches the tax-ID
   *  card and the passport instead of the citizen-ID card. */
  nationality?: string;
}
interface Doc {
  id: string; kind: string; filename: string; status: string; reject_reason?: string;
  uploaded_at?: string; expires_at?: string; file_deleted_at?: string;
}

const emptyProfile: Profile = {
  student_id: "", prefix: "", phone: "",
  national_id: "", bank_name: "", bank_branch: "", branch_code: "",
  account_no: "", account_name: "", address_line: "", sub_district_id: 0, postal_code: "",
  signature_svg: "", signature_png_b64: "", status: "pending",
};

// PDPA: none of these come back from the server on reload — bank details and
// the signature are never persisted at all (migration 0047 dropped those
// columns; they live in this form only, long enough to be printed into the
// creditor-form PDF). The national ID (migration 0076) and the bank account +
// address (migration 0152) ARE persisted now, encrypted (citizen_id.go,
// payee.go), but GetProfile never selects them back out, so they're
// session-only here too. Anything that re-syncs from the server must therefore preserve
// the local value instead of adopting the blank one — see the merge in
// ProfilePage.
const SESSION_ONLY_FIELDS = [
  "national_id", "bank_name", "bank_branch", "branch_code",
  "account_no", "account_name", "address_line", "sub_district_id", "postal_code", "signature_svg", "signature_png_b64",
] as const satisfies readonly (keyof Profile)[];

type DocKind = "creditor_form" | "national_id" | "passport" | "bank_book";

type StepMeta = {
  id: string;
  n: number;
  title: string;
  subtitle: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
};

// Every step either nationality can have, in page order. `n` is assigned by
// stepsFor once the list is filtered.
const ALL_STEPS: Array<Omit<StepMeta, "n"> & { only?: "thai" | "foreign" }> = [
  { id: "profile",       title: msg("ข้อมูลส่วนตัว + บัญชี + ลายเซ็น"), subtitle: msg("รหัสนักศึกษา, เลขบัตรประชาชน, บัญชีรับเงิน, ลายเซ็น"),         icon: IdCard, only: "thai" },
  { id: "profile",       title: msg("ข้อมูลส่วนตัว + บัญชี + ลายเซ็น"), subtitle: msg("รหัสนักศึกษา, เลข Passport, บัญชีรับเงิน, ลายเซ็น"),           icon: IdCard, only: "foreign" },
  { id: "creditor_form", title: msg("แบบแจ้งเจ้าหนี้ (PDF)"),           subtitle: msg("ตรวจฟอร์มที่ระบบกรอกจากข้อมูลขั้นตอนที่ 1 แล้วยืนยัน"),       icon: FileSignature },
  { id: "national_id",   title: msg("สำเนาบัตรประชาชน"),                subtitle: msg("รับรอง “สำเนาถูกต้อง” พร้อมเซ็นชื่อบนสำเนา ก่อนอัปโหลด"),          icon: CreditCard, only: "thai" },
  // ชาวต่างชาติ: สำเนา Passport แทนสำเนาบัตรประชาชน (เจ้าหน้าที่, 06/10/2026)
  { id: "passport",      title: msg("สำเนา Passport"),                  subtitle: msg("หน้าที่มีรูปถ่ายและข้อมูลส่วนตัว รับรอง “สำเนาถูกต้อง” พร้อมเซ็นชื่อ"), icon: IdCard, only: "foreign" },
  { id: "bank_book",     title: msg("หน้าสมุดบัญชี"),                    subtitle: msg("ต้องเขียน “สำเนาถูกต้อง” และเซ็นชื่อบนสำเนา · เห็นเลขที่บัญชีและชื่อบัญชีชัดเจน · ต้องผูกพร้อมเพย์กับเลขบัตร ปชช."), icon: BookOpen, only: "thai" },
  { id: "bank_book",     title: msg("หน้าสมุดบัญชี"),                    subtitle: msg("ต้องเขียน “สำเนาถูกต้อง” และเซ็นชื่อบนสำเนา · เห็นเลขที่บัญชีและชื่อบัญชีชัดเจน · ต้องผูกพร้อมเพย์กับเลข Passport"), icon: BookOpen, only: "foreign" },
];

/** The steps this TA works through, numbered. Mirrors ta_required_doc_kinds. */
function stepsFor(nationality: string | undefined): StepMeta[] {
  const mine = isForeign(nationality) ? "foreign" : "thai";
  return ALL_STEPS
    .filter(s => !s.only || s.only === mine)
    .map((s, i) => ({ id: s.id, title: s.title, subtitle: s.subtitle, icon: s.icon, n: i + 1 }));
}

// Step titles by doc kind, for messages that name a specific document. Derived
// from ALL_STEPS so a rename cannot leave the two spellings disagreeing.
const DOC_LABEL: Record<string, string> = Object.fromEntries(
  ALL_STEPS.map(s => [s.id, s.title]),
);

// A step is "done" enough to unlock the next when the user has taken the
// concrete on-page action for it — regardless of staff review status,
// which is a separate signal (StatusChip) shown alongside.
// Step 1 is complete once the TA has SUBMITTED a valid form — which is what
// `status` records. It cannot be judged from the field values any more: bank
// details and the signature are never stored (migration 0047), and the
// national ID — though stored encrypted since migration 0076 — is never
// selected back out by GetProfile either (see that function's own comment),
// so on the next page load those boxes come back empty by design either way.
// Judging completeness from them would mark a finished step as unfinished
// forever, which is exactly the bug this replaced.
function isProfileStepDone(p: Profile | undefined) {
  return !!p && p.status !== "pending" && p.status !== "";
}

// Thai national-ID checksum (mod-11). The 13th digit is a check digit derived
// from the first 12, so a single-digit typo is caught before submit.
function isValidThaiID(id: string): boolean {
  const d = (id ?? "").replace(/[^0-9]/g, "");
  if (d.length !== 13) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (13 - i);
  const check = (11 - (sum % 11)) % 10;
  return check === Number(d[12]);
}

// Returns null when the profile is submittable, otherwise the reason (Thai).
// Kept as a single function so the Save button and the "step done" indicator
// use identical rules — otherwise we'd have UX drift between the two.
function validateProfile(p: Profile, t: TFn): string | null {
  const foreign = isForeign(p.nationality);
  const sid = (p.student_id ?? "").trim();
  if (!STUDENT_ID_PATTERN.test(sid)) {
    return t("รหัสนักศึกษาต้องอยู่ในรูป XXXXXXXXX-X (11 อักษรรวมขีด)");
  }
  if (!isThaiPrefix(p.prefix)) {
    return t("โปรดเลือกคำนำหน้าชื่อ (นาย / นาง / นางสาว)");
  }
  const phone = (p.phone ?? "").replace(/[^0-9]/g, "");
  if (foreign ? phone.length < 9 || phone.length > 15 : phone.length !== 9 && phone.length !== 10) {
    return foreign ? t("เบอร์โทรศัพท์ต้องมี 9-15 หลัก") : t("เบอร์โทรศัพท์ต้องมี 9-10 หลัก");
  }
  if (foreign) {
    const ppErr = passportError(p.national_id);
    if (ppErr) return t(ppErr);
  }
  const nid = normalizeNationalID(p.national_id);
  if (!foreign && nid.length !== 13) {
    return t("เลขบัตรประชาชนต้องมี 13 หลัก");
  }
  // The backend refuses a check-digit mismatch (validateProfileInput), so the
  // form must too — a soft warning here promised a save the server rejects.
  // A foreign TA gives a passport number instead (validateIDNumber).
  if (!foreign && !isValidThaiID(nid)) {
    return t("เลขบัตรประชาชนไม่ถูกต้อง (หลักตรวจสอบไม่ตรง) กรุณาตรวจสอบอีกครั้ง");
  }
  const line = (p.address_line ?? "").trim();
  if (!line) {
    return t("โปรดกรอกบ้านเลขที่");
  }
  if (line.length > 200) {
    return t("บ้านเลขที่ หมู่ ถนน ยาวเกิน 200 ตัวอักษร");
  }
  if (!p.sub_district_id) {
    return t("โปรดเลือกจังหวัด อำเภอ และตำบล");
  }
  if ((p.postal_code ?? "").replace(/[^0-9]/g, "").length !== 5) {
    return t("รหัสไปรษณีย์ต้องเป็นตัวเลข 5 หลัก");
  }
  const bank = findBank(p.bank_name);
  if (!bank) {
    return t("โปรดเลือกธนาคารจากรายการ");
  }
  if (!p.bank_branch.trim()) {
    return t("โปรดกรอกสาขาของธนาคาร");
  }
  const branchCode = (p.branch_code ?? "").replace(/[^0-9]/g, "");
  if (branchCode.length !== 4) {
    return t("รหัสสาขาต้องเป็นตัวเลข 4 หลัก");
  }
  const acct = normalizeAccountNo(p.account_no);
  if (!bank.accountLen.includes(acct.length)) {
    const expected = bank.accountLen.join(" " + t("หรือ") + " ");
    return t("เลขที่บัญชี{bank} ต้องมี {expected} หลัก (กรอกมา {got} หลัก)", { bank: bank.name, expected, got: acct.length });
  }
  if (!p.account_name.trim()) {
    return t("โปรดกรอกชื่อบัญชี");
  }
  if (!p.signature_svg) {
    return t("โปรดวาดลายเซ็นก่อนบันทึก");
  }
  return null;
}
function findDoc(docs: Doc[] | undefined, kind: DocKind): Doc | undefined {
  return (docs ?? []).find(d => d.kind === kind);
}

/* -------------------------------------------------------------------------- */
/* Input formatters                                                           */
/*                                                                            */
/* Digits-only vs letters-only is enforced onChange so the field can never    */
/* hold a value that would fail validation on submit. Paste, IME, and mobile  */
/* keyboards all funnel through onChange, so a single filter is enough — we   */
/* don't need onKeyDown blocking (which breaks paste and Cmd+A).              */
/* -------------------------------------------------------------------------- */

function onlyDigits(s: string): string {
  return s.replace(/[^0-9]/g, "");
}

// Keep letters (Thai + Latin), spaces, and a few name punctuation marks. No
// digits, no ASCII symbols like @ or #. Thai block is U+0E00-U+0E7F.
function onlyLetters(s: string): string {
  return s.replace(/[^A-Za-z฀-๿\s.'\-]/g, "");
}

// Student ID renders as `XXXXXXXXX-X`. We keep digits only, cap at 10, and
// auto-insert the dash after the 9th digit so the user can type straight
// through without worrying about punctuation.
function formatStudentID(s: string): string {
  const d = onlyDigits(s).slice(0, 10);
  if (d.length <= 9) return d;
  return d.slice(0, 9) + "-" + d.slice(9);
}

// National ID renders as `X-XXXX-XXXXX-XX-X`. Same auto-formatting so users
// can paste `1101800123456` or `1-1018-00123-45-6` and both display cleanly.
function formatNationalID(s: string): string {
  const d = onlyDigits(s).slice(0, 13);
  const parts = [
    d.slice(0, 1),
    d.slice(1, 5),
    d.slice(5, 10),
    d.slice(10, 12),
    d.slice(12, 13),
  ].filter(Boolean);
  return parts.join("-");
}

export default function ProfilePage() {
  const { t } = useI18n();
  const { data } = useSWR<Profile>(
    "/me/profile",
    (p: string) => api.get<Profile>(p).catch(error => {
      if (error instanceof ApiError && error.status === 404) return emptyProfile;
      throw error; // Let SWR offer reporting instead of hiding a failed read.
    }),
  );
  const { data: docs } = useSWR<Doc[]>("/me/documents");
  const { data: me } = useSWR<Me>("/me");
  const [form, setForm] = useState<Profile>(emptyProfile);
  const [expanded, setExpanded] = useState<Set<string>>(new Set(["profile"]));

  // A PDF dropped beside a drop zone would otherwise be opened by the browser
  // in this tab, discarding everything typed into the form above. Swallow
  // drops page-wide; the drop zones handle their own.
  useEffect(() => {
    const block = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", block);
    window.addEventListener("drop", block);
    return () => {
      window.removeEventListener("dragover", block);
      window.removeEventListener("drop", block);
    };
  }, []);

  // Merge, never replace. GET /me/profile CANNOT return these fields — they are
  // not stored anywhere (migration 0047), so the server copy is structurally
  // blank for them. save() refetches right after the PUT, so replacing the form
  // wholesale erased the national ID / bank details the TA had just typed:
  // step 1 reported "ไม่ครบ" seconds after saving it, and retyping looped
  // forever. Local value wins when it has one; the server's is used only to
  // seed an empty field (GetProfile pre-fills account_name from the user's
  // name).
  useEffect(() => {
    if (!data) return;
    setForm(prev => {
      const next = { ...prev, ...data };
      const blank = next as unknown as Record<string, string | number>;
      for (const k of SESSION_ONLY_FIELDS) blank[k] = prev[k] || data[k] || (k === "sub_district_id" ? 0 : "");
      return next;
    });
  }, [data]);

  // A doc step is "done" only when a file exists AND staff hasn't sent it
  // back for fixes. Otherwise the step is either untouched or needs the TA's
  // attention — we surface those distinctly so a rejected doc doesn't parade
  // as complete alongside its red "ไม่ผ่าน" chip.
  const isDocDone = (d: Doc | undefined) =>
    !!d && d.status !== "rejected" && d.status !== "needs_fix";
  const isDocNeedsFix = (d: Doc | undefined) =>
    !!d && (d.status === "rejected" || d.status === "needs_fix");

  // ONLY 'rejected' is a verdict on step 1.
  //
  // 'needs_fix' on the profile row is written by the officer's DOCUMENT rejection
  // (service.RejectBatch) purely so the TA gets bounced back to this page with a
  // reason attached — it is a carrier, not a judgement on the profile data.
  // Treating it as one marked step 1 "ต้องแก้ไข" whenever any document was sent
  // back, which told the TA to redo the form that produced the creditor-form PDF
  // the officer had just APPROVED. Nothing they did there was wrong, and re-saving
  // it bumps the submission round for no reason.
  const profileNeedsFix = data?.status === "rejected";
  // Step 1 supplies the creditor form. A rejection of another attachment
  // must not reopen the bank details/signature behind an approved form.
  const profileLocked = data?.status === "approved" || findDoc(docs, "creditor_form")?.status === "approved";

  // Steps follow nationality: a foreign TA sends the tax-ID card and passport
  // in place of the citizen-ID card (ta_required_doc_kinds on the server).
  const STEP_META = useMemo(() => stepsFor(data?.nationality), [data?.nationality]);

  // What the TA actually has to fix, read off the documents themselves. The
  // profile's own reject_reason is not reliable for this: it is only rewritten by
  // RejectBatch, so a document rejected on its own afterwards never appears in it
  // (observed: profile said "บัตรประชาชน: …" while the bank book was rejected too).
  const rejectedDocs = useMemo(
    // /me/documents only returns current rows (superseded_at IS NULL), so a
    // replaced file cannot linger here as a stale complaint.
    () => (docs ?? []).filter(d =>
      (d.status === "rejected" || d.status === "needs_fix") && STEP_META.some(s => s.id === d.kind)),
    [docs, STEP_META],
  );

  const doneMap = useMemo(() => Object.fromEntries(STEP_META.map(s => [s.id,
    s.id === "profile"
      ? isProfileStepDone(data ?? undefined) && !profileNeedsFix
      : isDocDone(findDoc(docs, s.id as DocKind)),
  ])) as Record<string, boolean>, [STEP_META, data, docs, profileNeedsFix]);

  const needsFixMap = useMemo(() => Object.fromEntries(STEP_META.map(s => [s.id,
    s.id === "profile" ? profileNeedsFix : isDocNeedsFix(findDoc(docs, s.id as DocKind)),
  ])) as Record<string, boolean>, [STEP_META, docs, profileNeedsFix]);

  // Open the step the TA actually has to act on. "profile" is the right default
  // for a first visit, but for someone sent back on their ID copy it opened the
  // one step that was already accepted — which is most of why being bounced back
  // read as "redo everything". Runs once per mount, after the first data arrives,
  // so it never yanks a panel closed while the TA is typing in it.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !data || !docs) return;
    autoOpened.current = true;
    const first =
      STEP_META.find(s => needsFixMap[s.id as keyof typeof needsFixMap]) ??
      STEP_META.find(s => !doneMap[s.id as keyof typeof doneMap]);
    if (first) setExpanded(new Set([first.id]));
  }, [STEP_META, data, docs, doneMap, needsFixMap]);

  // Profile and documents are separate requests; until both answer, the step
  // ticks and the n/total count would claim "nothing done" and then jump.
  const loaded = data !== undefined && docs !== undefined;
  const doneCount = Object.values(doneMap).filter(Boolean).length;
  const total = STEP_META.length;
  const allDone = doneCount === total;
  const anyNeedsFix = Object.values(needsFixMap).some(Boolean);

  return (
    <div>
      <PageHeader
        title={t("เอกสารสำหรับการเบิกจ่าย")}
        description={t("กรอกข้อมูลบัญชี ลายเซ็น และอัปโหลดเอกสารประกอบให้ครบตามลำดับ")}
        actions={data?.status ? <ProfileStatusBadge status={data.status} /> : undefined}
      />

      {data?.status === "rejected" && (
        <div className="mb-4">
          <Alert
            status="danger"
            icon={<AlertTriangle size={18} />}
            title={t("ไม่ผ่านการตรวจสอบ กรุณาแก้ไขและส่งใหม่")}
            description={t("เหตุผล: {reason}\nแก้ไขข้อมูล/อัปโหลดไฟล์ที่ถูกตีกลับ แล้วกด “บันทึกและทำขั้นตอนถัดไป” เพื่อส่งอีกครั้ง ประวัติการส่งเดิมยังเก็บไว้ให้เจ้าหน้าที่ตรวจสอบย้อนหลังได้", { reason: data.reject_reason ?? "-" })}
          />
        </div>
      )}
      {/* Driven by the documents, not by profile.status: the officer may reject a
          document one at a time, and only a batch rejection rewrites the profile
          row — so the profile's copy of "what to fix" goes stale. Listing each
          rejected file with its own reason is also more actionable than one
          concatenated string. */}
      {data?.status !== "rejected" && rejectedDocs.length > 0 && (
        <div className="mb-4">
          <Alert
            status="warning"
            icon={<AlertTriangle size={18} />}
            title={t("เจ้าหน้าที่ขอให้แก้ไข {n} รายการ เฉพาะรายการที่ระบุ ส่วนอื่นที่ผ่านแล้วไม่ต้องทำใหม่", { n: rejectedDocs.length })}
            description={rejectedDocs
              .map(d => `• ${DOC_LABEL[d.kind] ? t(DOC_LABEL[d.kind]) : d.kind}: ${d.reject_reason ?? "-"}`)
              .join("\n")}
          />
        </div>
      )}

      {/* Progress summary */}
      <Panel className="mb-4" data-tour="doc-progress">
        <div className="flex items-center gap-4">
          <div className="flex-1">
            <div className="flex items-baseline justify-between mb-2">
              <div className="text-sm font-semibold text-foreground">
                {t("ขั้นตอนการเริ่มต้นสำหรับ TA")}
              </div>
              <div className="text-sm tabular text-muted">
                {loaded ? `${doneCount}/${total}` : <SkelValue className="h-4 w-8" />}
              </div>
            </div>
            <div className="h-2 rounded-full bg-surface-secondary overflow-hidden">
              <div
                className="h-full bg-accent transition-[width]"
                style={{ width: `${loaded ? (doneCount / total) * 100 : 0}%` }}
              />
            </div>
            <div className="mt-2 text-xs text-muted">
              {!loaded ? <SkelValue className="h-3 w-72 max-w-full" /> : anyNeedsFix
                ? t("มีบางขั้นตอนถูกตีกลับให้แก้ไข โปรดตรวจสอบและส่งใหม่")
                : allDone
                  ? t("ครบทุกขั้นตอนแล้ว รอเจ้าหน้าที่ตรวจสอบและอนุมัติ")
                  : t("ทำแต่ละขั้นตอนตามลำดับ เมื่อครบทั้งหมด เจ้าหน้าที่จะตรวจสอบและอนุมัติภายในภายหลัง")}
            </div>
          </div>
        </div>
      </Panel>

      <div data-tour="doc-steps">
      <Accordion
        allowsMultipleExpanded={false}
        expandedKeys={expanded}
        onExpandedChange={(keys) => setExpanded(new Set(Array.from(keys, String)))}
        variant="surface"
        className="mb-4"
      >
        {STEP_META.map(step => (
          <Accordion.Item key={step.id} id={step.id}>
            <Accordion.Heading>
              <Accordion.Trigger className="hover:bg-surface-secondary">
                <StepHead
                  n={step.n}
                  title={t(step.title)}
                  subtitle={t(step.subtitle)}
                  done={doneMap[step.id as keyof typeof doneMap]}
                  needsFix={needsFixMap[step.id as keyof typeof needsFixMap]}
                  loading={!loaded}
                  isNext={!doneMap[step.id as keyof typeof doneMap] && Object.entries(doneMap).every(
                    ([k, v]) => (STEP_META.find(s => s.id === k)!.n < step.n ? v : true)
                  )}
                />
                <Accordion.Indicator />
              </Accordion.Trigger>
            </Accordion.Heading>
            <Accordion.Panel>
              <Accordion.Body className="pb-4">
                {/* The form seeds from /me/profile and the doc steps read
                    /me/documents — an empty form (or "not uploaded") shown
                    first and then overwritten reads as a flicker. */}
                {step.id === "profile" && (!data || !docs) ? (
                  <SkelForm fields={6} />
                ) : step.id !== "profile" && !docs ? (
                  <SkelList items={1} icon bordered />
                ) : step.id === "profile" && profileLocked ? (
                  <Alert
                    status="success"
                    icon={<CheckCircle2 size={18} />}
                    title={t("ข้อมูลส่วนตัว บัญชี และลายเซ็นได้รับการอนุมัติแล้ว")}
                    description={t("ไม่สามารถแก้ไขข้อมูลส่วนนี้ได้ หากต้องการแก้ไข กรุณาติดต่อเจ้าหน้าที่เพื่อตีกลับแบบแจ้งเจ้าหนี้ก่อน")}
                  />
                ) : step.id === "profile" ? (
                  <ProfileStep
                    form={form}
                    setForm={setForm}
                    saved={data?.status && data.status !== "pending"}
                    onSaved={() => {
                      // Auto-advance to the next step after a successful save.
                      setExpanded(new Set(["creditor_form"]));
                    }}
                    pdpaConsented={me ? !!me.pdpa_consented_at : undefined}
                    // PdpaConsentModal already revalidates the shared "/me"
                    // SWR key on accept — this callback exists only so the
                    // gate above re-evaluates on the next render, which the
                    // mutate()-triggered re-fetch causes on its own.
                    onPdpaAccepted={() => {}}
                  />
                ) : data?.status === "approved" || findDoc(docs, step.id as DocKind)?.status === "approved" ? (
                  findDoc(docs, step.id as DocKind) ? <SubmittedDoc doc={findDoc(docs, step.id as DocKind)!} /> : null
                ) : step.id === "creditor_form" ? (
                  <CreditorFormStep
                    form={form}
                    doc={findDoc(docs, "creditor_form")}
                    active={expanded.has("creditor_form")}
                    profileReady={validateProfile(form, t) === null}
                    onDone={() => {
                      const next = STEP_META.find(s => s.n === step.n + 1)?.id;
                      if (next) setExpanded(new Set([next]));
                    }}
                  />
                ) : (
                  <DocStep
                    kind={step.id as DocKind}
                    doc={findDoc(docs, step.id as DocKind)}
                    onUploaded={() => {
                      const next = STEP_META.find(s => s.n === step.n + 1)?.id;
                      if (next) setExpanded(new Set([next]));
                    }}
                  />
                )}
              </Accordion.Body>
            </Accordion.Panel>
          </Accordion.Item>
        ))}
      </Accordion>
      </div>

      {allDone && !anyNeedsFix && data?.status !== "approved" && (
        <Alert
          status="success"
          icon={<CheckCircle2 size={18} />}
          title={t("ส่งเอกสารครบแล้ว รอเจ้าหน้าที่ตรวจสอบ")}
          description={t("ระบบจะปลดล็อกเมนูอื่น ๆ ให้อัตโนมัติเมื่อเจ้าหน้าที่กด “อนุมัติ”")}
        />
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Step header                                                                */
/* -------------------------------------------------------------------------- */

function StepHead({
  n, title, subtitle, done, needsFix, isNext, loading,
}: { n: number; title: string; subtitle: string; done: boolean; needsFix: boolean; isNext: boolean; loading?: boolean }) {
  const { t } = useI18n();
  if (loading) {
    // Title and subtitle are static; only the verdict circle and chip wait.
    return (
      <div className="flex items-center gap-3 flex-1 text-start">
        <Skel className="w-9 h-9 rounded-full shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="font-medium text-sm text-foreground">{title}</div>
          </div>
          <div className="text-xs text-muted mt-0.5">{subtitle}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 flex-1 text-start">
      <div
        className={
          "w-9 h-9 rounded-full flex items-center justify-center shrink-0 font-semibold text-sm " +
          (needsFix
            ? "bg-rose-100 text-rose-700 ring-2 ring-rose-400"
            : done
              ? "bg-emerald-100 text-emerald-700"
              : isNext
                ? "bg-accent-soft text-accent-soft-foreground ring-2 ring-accent"
                : "bg-slate-100 text-slate-500")
        }
      >
        {needsFix ? <XCircle size={18} /> : done ? <CheckCircle2 size={18} /> : n}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="font-medium text-sm text-foreground">{title}</div>
          {needsFix && <Chip tone="danger">{t("ต้องแก้ไข")}</Chip>}
          {!needsFix && done && <Chip tone="success">{t("เสร็จแล้ว")}</Chip>}
          {!needsFix && !done && isNext && <Chip tone="brand">{t("ถัดไป")}</Chip>}
        </div>
        <div className="text-xs text-muted mt-0.5">{subtitle}</div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Step 1: profile + bank + signature                                         */
/* -------------------------------------------------------------------------- */

function ProfileStep({
  form, setForm, saved, onSaved, pdpaConsented, onPdpaAccepted,
}: {
  form: Profile;
  // The functional form too: the address picker sets the ตำบล and the postal
  // code in one event, and two plain sets would drop the first.
  setForm: React.Dispatch<React.SetStateAction<Profile>>;
  saved: string | boolean | undefined;
  onSaved: () => void;
  /** From Me.pdpa_consented_at — undefined while /me is still loading. */
  pdpaConsented: boolean | undefined;
  onPdpaAccepted: () => void;
}) {
  const { t } = useI18n();
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const bank = useMemo(() => findBank(form.bank_name), [form.bank_name]);
  const acctDigits = useMemo(() => normalizeAccountNo(form.account_no), [form.account_no]);
  const nidDigits  = useMemo(() => normalizeNationalID(form.national_id), [form.national_id]);
  const phoneDigits = useMemo(() => (form.phone ?? "").replace(/[^0-9]/g, ""), [form.phone]);
  const formErr    = useMemo(() => validateProfile(form, t), [form, t]);
  const foreign = isForeign(form.nationality);
  const phoneMax = foreign ? 15 : 10;

  // Field-level errors only surface after the user has interacted with that
  // field — new-form users shouldn't see red before they've typed anything.
  const sidErr =
    touched.student_id && form.student_id && !STUDENT_ID_PATTERN.test(form.student_id.trim())
      ? t("รูปแบบต้องเป็น XXXXXXXXX-X (11 อักษรรวมขีด)")
      : undefined;
  const phoneErr =
    touched.phone && phoneDigits.length > 0 && (foreign
      ? phoneDigits.length < 9 || phoneDigits.length > 15
      : phoneDigits.length !== 9 && phoneDigits.length !== 10)
      ? t("กรอก {n} หลัก (ต้องมี {range} หลัก)", { n: phoneDigits.length, range: foreign ? "9-15" : "9-10" })
      : undefined;
  // Both are hard errors: the backend rejects a mod-11 mismatch as well as a
  // wrong length.
  const nidErr = foreign
    ? (touched.national_id && form.national_id ? (passportError(form.national_id) ? t(passportError(form.national_id)!) : undefined) : undefined)
    : touched.national_id && nidDigits.length > 0 && nidDigits.length !== 13
      ? t("กรอก {n}/13 หลัก", { n: nidDigits.length })
      : touched.national_id && nidDigits.length === 13 && !isValidThaiID(nidDigits)
        ? t("หลักสุดท้าย (หลักตรวจสอบ) ไม่ตรงกับ 12 หลักแรก โปรดตรวจว่าพิมพ์ถูกทุกหลัก")
        : undefined;
  const branchCodeErr =
    touched.branch_code && form.branch_code.length > 0 && form.branch_code.length !== 4
      ? t("กรอก {n}/4 หลัก", { n: form.branch_code.length })
      : undefined;
  const addressErr =
    touched.address_line && !form.address_line.trim() ? t("โปรดกรอกบ้านเลขที่") : undefined;
  const placeErr = touched.sub_district_id && !form.sub_district_id ? t("โปรดเลือกให้ครบ") : undefined;
  const postalErr =
    touched.postal_code && form.postal_code.length > 0 && form.postal_code.length !== 5
      ? t("กรอก {n}/5 หลัก", { n: form.postal_code.length })
      : undefined;
  const acctErr =
    touched.account_no && bank && acctDigits.length > 0 && !bank.accountLen.includes(acctDigits.length)
      ? t("{bank}ต้องมี {expected} หลัก (กรอก {got})", { bank: bank.name, expected: bank.accountLen.join(" " + t("หรือ") + " "), got: acctDigits.length })
      : undefined;

  async function save() {
    if (formErr) {
      // Ensure the offending field's error message is visible.
      setTouched({
        student_id: true, phone: true, national_id: true, bank_name: true,
        bank_branch: true, branch_code: true, account_no: true, account_name: true,
        address_line: true, sub_district_id: true, postal_code: true,
      });
      notify.error(formErr);
      return;
    }
    setSaving(true);
    try {
      await api.put("/me/profile", form);
      notify.success(t("บันทึกข้อมูลเรียบร้อย"));
      await mutate("/me/profile");
      onSaved();
    } catch (e) { notify.error(e); }
    finally { setSaving(false); }
  }

  const bankOptions = useMemo(
    () => THAI_BANKS.map(b => ({ id: b.name, label: `${b.name} (${b.short})`, textValue: `${b.name} ${b.short}` })),
    []
  );
  const prefixOptions = useMemo(
    () => THAI_PREFIXES.map(p => ({ id: p, label: p, textValue: p })),
    []
  );

  // Nothing in this form is fillable until the TA has accepted the PDPA
  // notice — see PdpaConsentModal and DocsService.UpsertProfile's own
  // server-side check of the same fact. Rendered in place of the field grid,
  // not layered on top of it, so there is no way to type into a field before
  // accepting. Skipped while pdpaConsented is still undefined (first /me
  // load) to avoid a one-frame flash of the notice for someone who already
  // consented. This must stay AFTER every hook above — an early return
  // before them would call fewer hooks on the gated render than the
  // unlocked one, which React rejects.
  if (pdpaConsented === false) {
    return <PdpaConsentModal onAccepted={onPdpaAccepted} />;
  }

  return (
    <div>
      <p className="mb-3 text-xs text-muted">
        {t.rich("ช่องที่มีเครื่องหมาย {star} ต้องกรอกทุกช่อง", { star: <span className="text-danger-soft-foreground">*</span> })}
      </p>
      <div className="grid md:grid-cols-2 gap-3">
        <FieldGroup required label={t("คำนำหน้าชื่อ")} hint={t("ระบบใช้ค่านี้วงกลมในแบบแจ้งเจ้าหนี้อัตโนมัติ")}>
          <SelectField
            placeholder={t("เลือกคำนำหน้า")}
            value={form.prefix}
            onChange={v => setForm({ ...form, prefix: v })}
            options={prefixOptions}
          />
        </FieldGroup>
        <FieldGroup required label={t("รหัสนักศึกษา")} hint={t("รูปแบบ XXXXXXXXX-X (เช่น 653020123-4)")} error={sidErr}>
          <TextInput value={form.student_id}
            onChange={e => setForm({ ...form, student_id: formatStudentID(e.target.value) })}
            onBlur={() => setTouched(prev => ({ ...prev, student_id: true }))}
            inputMode="numeric"
            maxLength={11}
            placeholder={t("เช่น 653020123-4")} />
        </FieldGroup>
        <FieldGroup required label={t("เบอร์โทรศัพท์")}
          hint={foreign
            ? t("9-15 หลัก ใส่รหัสประเทศได้ ไม่ต้องใส่ + (ใช้กรอกในแบบแจ้งเจ้าหนี้)")
            : t("9-10 หลัก (ใช้กรอกในแบบแจ้งเจ้าหนี้)")}
          error={phoneErr}>
          <TextInput value={form.phone}
            onChange={e => setForm({ ...form, phone: onlyDigits(e.target.value).slice(0, phoneMax) })}
            onBlur={() => setTouched(prev => ({ ...prev, phone: true }))}
            inputMode="tel"
            maxLength={phoneMax}
            placeholder={t("เช่น 0812345678")} />
        </FieldGroup>
        {foreign ? (
          <FieldGroup required
            label={t("เลข Passport")}
            hint={t("ตามหน้าข้อมูลใน Passport ใช้พิมพ์ลงแบบฟอร์มเจ้าหนี้และเป็นเลขพร้อมเพย์สำหรับรับเงิน ระบบจัดเก็บแบบเข้ารหัส")}
            error={nidErr}
          >
            <TextInput value={form.national_id}
              onChange={e => setForm({ ...form, national_id: passportNumber(e.target.value) })}
              onBlur={() => setTouched(prev => ({ ...prev, national_id: true }))}
              autoCapitalize="characters"
              maxLength={12}
              placeholder={t("เช่น AB1234567")} />
          </FieldGroup>
        ) : (
          <FieldGroup required
            label={t("เลขบัตรประชาชน (13 หลัก)")}
            hint={
              nidDigits.length > 0 && !nidErr
                ? t("กรอกครบ {n}/13", { n: nidDigits.length })
                : t("ระบบจัดเก็บเลขบัตรนี้แบบเข้ารหัส ใช้เพื่อพิมพ์ลงแบบฟอร์มเจ้าหนี้และยืนยันตัวตนกับธนาคารเท่านั้น")
            }
            error={nidErr}
          >
            <TextInput value={form.national_id}
              onChange={e => setForm({ ...form, national_id: formatNationalID(e.target.value) })}
              onBlur={() => setTouched(prev => ({ ...prev, national_id: true }))}
              inputMode="numeric"
              maxLength={17}
              placeholder="X-XXXX-XXXXX-XX-X" />
          </FieldGroup>
        )}
        <FieldGroup required label={t("ที่อยู่ปัจจุบัน (บ้านเลขที่ หมู่ ซอย ถนน)")}
          hint={t("ใช้ลงทะเบียนผู้รับเงินกับการเงิน ระบบจัดเก็บแบบเข้ารหัส")}
          error={addressErr}>
          <TextInput value={form.address_line}
            onChange={e => setForm({ ...form, address_line: e.target.value.slice(0, 200) })}
            onBlur={() => setTouched(prev => ({ ...prev, address_line: true }))}
            maxLength={200}
            placeholder={t("เช่น 123 ม.4 ซ.มิตรภาพ 5 ถ.มิตรภาพ")} />
        </FieldGroup>
        <ThaiAddressPicker
          subDistrictId={form.sub_district_id}
          onChange={id => {
            // A cleared ตำบล (province/district changed) takes its postal
            // code with it, or the old one would be sent with the new place.
            setForm(f => ({ ...f, sub_district_id: id, ...(id ? {} : { postal_code: "" }) }));
            // No setTouched here: "เลือกให้ครบ" mid-way through a correct
            // pick reads as a mistake. save() marks it when it matters.
          }}
          onZip={zip => setForm(f => ({ ...f, postal_code: zip }))}
          error={placeErr}
        />
        <FieldGroup required label={t("รหัสไปรษณีย์")} hint={t("เติมให้เมื่อเลือกตำบล แก้ได้ถ้าไม่ตรง")} error={postalErr}>
          <TextInput value={form.postal_code}
            onChange={e => setForm({ ...form, postal_code: onlyDigits(e.target.value).slice(0, 5) })}
            onBlur={() => setTouched(prev => ({ ...prev, postal_code: true }))}
            inputMode="numeric"
            maxLength={5}
            placeholder={t("เช่น 40002")} />
        </FieldGroup>
        <FieldGroup required label={t("ชื่อบัญชี")} hint={t("ตัวอักษรและช่องว่างเท่านั้น (ห้ามใส่ตัวเลข)")}>
          <TextInput value={form.account_name}
            onChange={e => setForm({ ...form, account_name: onlyLetters(e.target.value) })}
            onBlur={() => setTouched(prev => ({ ...prev, account_name: true }))}
            placeholder={foreign ? t("เช่น MR. JOHN SMITH (ตามหน้าสมุดบัญชี)") : t("เช่น นายสมชาย ใจดี")} />
        </FieldGroup>
        <FieldGroup required
          label={t("ธนาคาร")}
          hint={bank ? t("เลขที่บัญชีของ{bank}ต้องมี {expected} หลัก", { bank: bank.name, expected: bank.accountLen.join(" " + t("หรือ") + " ") }) : t("เลือกจากรายการ เพื่อให้ระบบตรวจสอบความยาวเลขที่บัญชีให้อัตโนมัติ")}
        >
          <SelectField
            placeholder={t("เลือกธนาคาร")}
            value={form.bank_name}
            onChange={v => setForm({ ...form, bank_name: v })}
            options={bankOptions}
          />
        </FieldGroup>
        <FieldGroup required label={t("สาขา")} hint={t("สาขาของธนาคารที่ไปเปิดบัญชี")}>
          <TextInput value={form.bank_branch}
            onChange={e => setForm({ ...form, bank_branch: e.target.value })}
            placeholder={t("เช่น ขอนแก่น")} />
        </FieldGroup>
        <FieldGroup required label={t("รหัสสาขา")} hint={t("ตัวเลข 4 หลัก")} error={branchCodeErr}>
          <TextInput value={form.branch_code}
            onChange={e => setForm({ ...form, branch_code: onlyDigits(e.target.value).slice(0, 4) })}
            onBlur={() => setTouched(prev => ({ ...prev, branch_code: true }))}
            inputMode="numeric"
            maxLength={4}
            placeholder={t("เช่น 0555")} />
        </FieldGroup>
        <FieldGroup required
          label={t("เลขที่บัญชี")}
          hint={bank
            ? (acctDigits.length && !acctErr
                ? t("กรอกครบ {n}/{max}", { n: acctDigits.length, max: Math.max(...bank.accountLen) })
                : t("{expected} หลัก (ไม่ต้องใส่ขีด)", { expected: bank.accountLen.join(" " + t("หรือ") + " ") }))
            : t("โปรดเลือกธนาคารก่อน")}
          error={acctErr}
        >
          <TextInput value={form.account_no}
            onChange={e => setForm({ ...form, account_no: onlyDigits(e.target.value) })}
            onBlur={() => setTouched(prev => ({ ...prev, account_no: true }))}
            inputMode="numeric"
            maxLength={bank ? Math.max(...bank.accountLen) : 16}
            placeholder={t("เฉพาะตัวเลข")} />
        </FieldGroup>
      </div>

      {/* The transfer cover's PromptPay column takes the citizen ID, or a
          foreign TA's passport number (the office, 06/10/2026). */}
      <div className="mt-4">
        <Alert
          status="warning"
          icon={<Wallet size={16} />}
          title={foreign
            ? t("บัญชีที่แนบต้องผูกพร้อมเพย์กับเลข Passport ที่กรอก")
            : t("บัญชีที่แนบต้องผูกพร้อมเพย์กับเลขบัตรประชาชน 13 หลักที่กรอก")}
        />
      </div>

      <div className="mt-5">
        <FieldGroup required label={t("ลายเซ็น")}>
          <Signature
            value={form.signature_svg}
            onChange={(svg, png) => setForm({ ...form, signature_svg: svg, signature_png_b64: png })}
          />
        </FieldGroup>
      </div>

      {/* Inline error summary — pinned right above the save button so users
          don't need to hunt for a top-right toast when a field is missing.
          Only shown after the user has interacted with at least one field. */}
      {formErr && Object.values(touched).some(Boolean) && (
        <div className="mt-4">
          <Alert
            status="danger"
            icon={<AlertTriangle size={16} />}
            title={t("กรอกข้อมูลไม่ครบถ้วน")}
            description={formErr}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-2 items-center mt-4 pt-4 border-t border-[var(--hairline)]">
        <Button variant="primary" onClick={save} disabled={saving} isPending={saving}>
          <Save size={14} /> {saving ? t("กำลังบันทึก…") : t("บันทึกและทำขั้นตอนถัดไป")}
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Step 2: creditor form — PDF overlay preview + confirm-attach + fallback    */
/*                                                                            */
/* The server stamps the TA's step-1 data onto the official PDF template and  */
/* streams the result inline. On "ยืนยัน" the server generates it again and   */
/* attaches it as the creditor_form document (superseding any prior one), so  */
/* review flows through the normal pipeline. If the overlay looks wrong the   */
/* TA can download a blank form, fill by hand, and upload manually below.     */
/* -------------------------------------------------------------------------- */

function CreditorFormStep({
  form, doc, profileReady, active, onDone,
}: { form: Profile; doc: Doc | undefined; profileReady: boolean; active: boolean; onDone: () => void }) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const submitting = useRef(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [previewURL, setPreviewURL] = useState<string | null>(null);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const [previewAttempt, setPreviewAttempt] = useState(0);

  // The preview is POSTed, not linked: the server has nothing stored to render
  // from, so the data travels in the body. That also keeps the national ID and
  // account number out of the URL, browser history and access logs.
  //
  // The blob URL is revoked whenever it is replaced and on unmount — an
  // un-revoked object URL keeps a PDF full of PII alive in memory for the life
  // of the tab.
  const formKey = JSON.stringify(form);
  useEffect(() => {
    setPreviewURL(null);
    setPreviewErr(null);
    if (!profileReady || !active) return;
    let url: string | null = null;
    let cancelled = false;
    // Accordion panels stay mounted: never spend the PDF quota on signature
    // strokes or edits in step 1. Coalesce hydration/rapid edits before sending.
    const timer = setTimeout(async () => {
      try {
        const blob = await api.post<Blob>(
          `/me/creditor-form/preview.pdf${showGrid ? "?grid=1" : ""}`, form);
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPreviewURL(url);
      } catch (e) {
        if (!cancelled) setPreviewErr(errMessage(e) || t("สร้างตัวอย่างไม่สำเร็จ"));
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
    // formKey (not form) so an identical object identity change doesn't refetch.
  }, [formKey, profileReady, active, showGrid, previewAttempt]);  // eslint-disable-line react-hooks/exhaustive-deps

  async function confirm() {
    if (submitting.current || !previewURL || previewErr) return;
    submitting.current = true;
    setConfirming(true);
    try {
      await api.post("/me/creditor-form/confirm", form);
      notify.success(t("บันทึกเอกสารที่ระบบสร้างเรียบร้อย"));
      await mutate("/me/documents");
      onDone();
    } catch (e) {
      notify.error(e);
    } finally {
      submitting.current = false;
      setConfirming(false);
    }
  }

  async function upload() {
    if (!file || submitting.current) return;
    submitting.current = true;
    setUploading(true);
    const name = file.name;
    setUploadProgress({ phase: "sending", percent: 0, loaded: 0, total: file.size });
    try {
      const fd = new FormData();
      fd.append("kind", "creditor_form");
      fd.append("file", file);
      await api.uploadWithProgress("/me/documents", fd, setUploadProgress);
      setFile(null);
      notify.success(t("อัปโหลด {name} เรียบร้อย ไฟล์ผ่านการสแกนไวรัสแล้ว", { name }));
      await mutate("/me/documents");
      onDone();
    } catch (e) {
      notify.error(e);
    } finally {
      submitting.current = false;
      setUploading(false);
      setUploadProgress(null);
    }
  }

  if (!profileReady) {
    return (
      <Alert
        status="warning"
        icon={<AlertTriangle size={16} />}
        title={doc ? t("กรอกข้อมูลขั้นตอนที่ 1 อีกครั้งเพื่อสร้างฟอร์มใหม่") : t("กรอกข้อมูลในขั้นตอนที่ 1 ให้ครบก่อน")}
        description={doc
          ? t("ระบบจัดเก็บเฉพาะเลขบัตรประชาชน (หรือเลข Passport) แบบเข้ารหัส ส่วนข้อมูลธนาคารและลายเซ็นไม่ถูกบันทึกไว้ในฐานข้อมูล (PDPA) ไฟล์ที่สร้างไว้แล้วยังใช้ได้ตามปกติ หากต้องการสร้างใหม่ต้องกรอกข้อมูลอีกครั้ง")
          : t("ระบบจะสร้างฟอร์มจากข้อมูลที่กรอก โดยข้อมูลธนาคารและลายเซ็นจะไม่ถูกบันทึกลงฐานข้อมูล")}
      />
    );
  }

  return (
    <div>
      <div className="mb-3">
        <div className="flex items-center gap-2 mb-2">
          <div className="text-sm text-muted flex-1">
            {t.rich("ตรวจดูฟอร์มที่ระบบกรอกให้ล่วงหน้าด้านล่าง หากถูกต้อง กด {button}", {
              button: <span className="font-medium">“{t("ยืนยันและบันทึกเอกสารนี้")}”</span>,
            })}
          </div>
          <button
            type="button"
            onClick={() => setShowGrid(g => !g)}
            className="text-xs text-slate-500 hover:text-slate-800"
          >
            {showGrid ? t("ซ่อนตาราง") : t("ตาราง (debug)")}
          </button>
        </div>
        <div className="border border-[var(--hairline)] rounded-md overflow-hidden bg-slate-100">
          {previewErr ? (
            <div className="p-4 space-y-3">
              <p role="alert" className="text-sm text-danger-soft-foreground">{previewErr}</p>
              <Button variant="secondary" onClick={() => setPreviewAttempt(attempt => attempt + 1)}>
                {t("กรุณาลองใหม่อีกครั้ง")}
              </Button>
            </div>
          ) : previewURL ? (
            <PdfFrame
              src={previewURL}
              title={t("แบบแจ้งข้อมูลเจ้าหนี้บุคลากร (ล่วงหน้า)")}
            />
          ) : (
            // Same A4 box PdfFrame will occupy, so the page below doesn't jump.
            <SkelRegion label={t("กำลังสร้างตัวอย่าง")}>
              <Skel className="aspect-[210/297] w-full rounded-none" />
            </SkelRegion>
          )}
        </div>
      </div>

      {doc && <SubmittedDoc doc={doc} />}

      <div className="flex flex-wrap gap-2 items-center">
        <Button variant="primary" onClick={confirm} disabled={confirming || uploading || !previewURL || !!previewErr} isPending={confirming}>
          <CheckCircle2 size={14} /> {confirming ? t("กำลังบันทึก…") : t("ยืนยันและบันทึกเอกสารนี้")}
        </Button>
        {/* The button IS the anchor. Nested inside one, the press handler eats
            the click and target="_blank" never applies — the PDF would replace
            this page instead of opening beside it, losing the form in progress. */}
        <Button
          variant="secondary"
          render={props => (
            <a
              {...(props as unknown as React.ComponentProps<"a">)}
              href={apiUrl("/creditor-form/blank.pdf")}
              target="_blank"
              rel="noopener noreferrer"
            />
          )}
        >
          <Download size={14} /> {t("ดาวน์โหลดฟอร์มเปล่า")}
        </Button>
      </div>

      <div className="mt-4 pt-4 border-t border-[var(--hairline)]">
        <div className="text-xs text-muted mb-2">
          {t("หากระบบกรอกไม่ตรง คุณกรอกลงในฟอร์มเปล่าเอง แล้วสแกนเป็นไฟล์ PDF มาแนบที่นี่แทนได้")}
        </div>
        <div className="grid grid-cols-1 gap-3">
          <PdfDropZone
            label={doc ? t("เลือกเอกสารใหม่เพื่อแทนที่ไฟล์เดิม") : t("เลือกแบบแจ้งเจ้าหนี้ที่กรอกและลงนามแล้ว")}
            file={file}
            onPick={setFile}
            disabled={uploading || confirming}
          />
          <Button variant="primary" size="lg" className="min-h-12 w-full whitespace-normal sm:w-auto sm:justify-self-end" onClick={upload} disabled={!file || uploading || confirming} isPending={uploading}>
            <Upload size={20} aria-hidden="true" /> {uploading ? t("กำลังส่งเอกสาร…") : t("ส่งแบบแจ้งเจ้าหนี้ให้เจ้าหน้าที่ตรวจ")}
          </Button>
        </div>
      </div>

      <UploadProgressModal progress={uploadProgress} filename={file?.name} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Steps 3–4: document uploaders                                              */
/* -------------------------------------------------------------------------- */

function DocStep({
  kind, doc, onUploaded,
}: { kind: DocKind; doc: Doc | undefined; onUploaded: () => void }) {
  const { t } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const submitting = useRef(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  // Blob URL for the chosen file so the TA can SEE what they are about to
  // send. Uploading the wrong document is the mistake this catches — an
  // officer three days later is a slow and embarrassing way to find out.
  const [previewURL, setPreviewURL] = useState<string | null>(null);

  // Blob URLs are held by the document until explicitly released.
  useEffect(() => () => { if (previewURL) URL.revokeObjectURL(previewURL); }, [previewURL]);

  function setChosen(f: File | null) {
    setPreviewURL(prev => {
      if (prev) URL.revokeObjectURL(prev);
      return f ? URL.createObjectURL(f) : null;
    });
    setFile(f);
  }

  async function upload() {
    if (!file || submitting.current) return;
    submitting.current = true;
    setUploading(true);
    const name = file.name;
    setUploadProgress({ phase: "sending", percent: 0, loaded: 0, total: file.size });
    try {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file);
      await api.uploadWithProgress("/me/documents", fd, setUploadProgress);
      setChosen(null);
      notify.success(t("อัปโหลด {name} เรียบร้อย ไฟล์ผ่านการสแกนไวรัสแล้ว", { name }));
      await mutate("/me/documents");
      onUploaded();
    } catch (e) {
      notify.error(e);
    }
    finally { submitting.current = false; setUploading(false); setUploadProgress(null); }
  }

  return (
    <div>
      {doc ? (
        <SubmittedDoc doc={doc} />
      ) : (
        <div className="flex items-center gap-2 mb-3 text-sm text-muted">
          <Circle size={14} /> {t("ยังไม่ได้อัปโหลด")}
        </div>
      )}

      {kind === "bank_book" && (
        <div className="mb-3">
          <Alert
            status="warning"
            title={t("รับรอง “สำเนาถูกต้อง” พร้อมเซ็นชื่อบนสำเนา ก่อนอัปโหลด")}
            description={t("ต้องเขียน “สำเนาถูกต้อง” และลงลายมือชื่อบนสำเนาหน้าสมุดบัญชี ก่อนสแกนเป็น PDF และอัปโหลด")}
          />
        </div>
      )}

      <PdfDropZone
        label={doc ? t("เลือกเอกสารใหม่เพื่อแทนที่ไฟล์เดิม") : t("เลือกเอกสารที่ต้องการส่ง")}
        file={file}
        onPick={setChosen}
        disabled={uploading}
      />
      <div className="mt-4 flex flex-col gap-3 rounded-xl bg-surface-secondary p-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted" role="status">
          {file
            ? t("เลือกไฟล์แล้ว ตรวจตัวอย่างด้านล่าง แล้วกดส่งเอกสารให้เจ้าหน้าที่ตรวจ")
            : t("เลือกไฟล์ PDF ก่อน แล้วกดส่งเอกสารให้เจ้าหน้าที่ตรวจ")}
        </p>
        <Button
          variant="primary"
          size="lg"
          className="min-h-12 w-full shrink-0 whitespace-normal px-6 sm:w-auto"
          onClick={upload}
          disabled={!file || uploading}
          isPending={uploading}
        >
          <Upload size={20} aria-hidden="true" />
          {uploading ? t("กำลังส่งเอกสาร…") : doc ? t("ส่งเอกสารใหม่แทนไฟล์เดิม") : t("ส่งเอกสารให้เจ้าหน้าที่ตรวจ")}
        </Button>
      </div>

      {/* Check-before-send. Rendered from a local blob, so nothing has left
          the device yet and a wrong pick costs one more click instead of a
          rejection days later. */}
      {file && previewURL && (
        <div className="mt-3 rounded-lg border border-[var(--hairline)] overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hairline)] bg-surface-secondary px-3 py-2">
            <FileText size={14} className="text-muted" />
            <span className="text-xs font-medium">{t("ตรวจเอกสารก่อนกดส่ง")}</span>
            <span className="truncate text-xs text-muted">{file.name}</span>
            <span className="text-xs text-muted">
              · {(file.size / 1024).toFixed(0)} KB
            </span>
            <button
              type="button"
              onClick={() => setChosen(null)}
              disabled={uploading}
              className="ml-auto text-xs text-muted underline underline-offset-2 hover:text-foreground"
            >
              {t("เลือกไฟล์ใหม่")}
            </button>
          </div>
          <PdfFrame
            src={previewURL}
            title={t("ตรวจก่อนอัปโหลด {name}", { name: file.name })}
          />
          <p className="border-t border-[var(--hairline)] px-3 py-2 text-xs text-muted">
            {t("ตรวจว่าเป็นเอกสารที่ถูกต้องและอ่านออกชัดเจน ถ้าอัปผิดไฟล์ เจ้าหน้าที่จะตีกลับและต้องส่งใหม่")}
          </p>
        </div>
      )}

      <UploadProgressModal progress={uploadProgress} filename={file?.name} />
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* The file already sent, with a way to look at it again                      */
/* -------------------------------------------------------------------------- */

const shortDate = (iso: string, intl: string) =>
  new Date(iso).toLocaleDateString(intl, { day: "numeric", month: "short", year: "numeric" });

/**
 * The current file of one step, and "ดูไฟล์ที่ส่ง" to open it again.
 *
 * A TA who wonders whether they sent the right scan can check it themselves
 * instead of waiting days for an officer to send it back (office, 03/10/2026).
 * The file is there until the retention job removes it, 7 days after the
 * officer approves it; after that only the verdict is left to show.
 *
 * Fetched as a blob, not linked: a removed file answers 410 with a Thai
 * message, which an <iframe src> would show as raw JSON. The blob URL is
 * revoked on close and unmount so the ID card does not stay in memory.
 */
function SubmittedDoc({ doc }: { doc: Doc }) {
  const { t, intl } = useI18n();
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const removed = !!doc.file_deleted_at;

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  // A replacement upload is a different file: close the old one.
  useEffect(() => { setUrl(null); }, [doc.id]);

  async function toggle() {
    if (url) { setUrl(null); return; }
    setLoading(true);
    try {
      const blob = await api.get<Blob>(`/documents/${doc.id}/download`);
      setUrl(URL.createObjectURL(blob));
    } catch (e) {
      notify.error(e);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mb-3 rounded-lg border border-[var(--hairline)] overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-surface-secondary">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium truncate">{doc.filename}</div>
          {doc.uploaded_at && (
            <div className="text-xs text-muted mt-0.5">{t("ส่งเมื่อ {date}", { date: shortDate(doc.uploaded_at, intl) })}</div>
          )}
          {doc.reject_reason && (
            <div className="text-xs text-danger-soft-foreground mt-0.5">{t("เหตุผล: {reason}", { reason: doc.reject_reason })}</div>
          )}
          {removed && (
            <div className="text-xs text-muted mt-0.5">
              {t("ไฟล์ถูกลบตามระยะเวลาเก็บรักษาที่กำหนดแล้ว")}
            </div>
          )}
        </div>
        {!removed && (
          <Button variant="secondary" size="sm" onClick={toggle} disabled={loading} isPending={loading}>
            {url ? <EyeOff size={14} /> : <Eye size={14} />} {url ? t("ปิดไฟล์") : t("ดูไฟล์ที่ส่ง")}
          </Button>
        )}
        <StatusChip status={doc.status} />
      </div>
      {url && (
        <div className="border-t border-[var(--hairline)]">
          <PdfFrame src={url} title={t("ไฟล์ที่ส่ง {name}", { name: doc.filename })} />
          <p className="border-t border-[var(--hairline)] px-3 py-2 text-xs text-muted">
            {doc.status === "approved"
              ? t("ไฟล์นี้ผ่านการตรวจสอบแล้ว")
              : t("ถ้าพบว่าส่งผิดไฟล์หรืออ่านไม่ชัด อัปโหลดไฟล์ใหม่ด้านล่างแทนได้เลย ไม่ต้องรอเจ้าหน้าที่ตีกลับ")}
          </p>
        </div>
      )}
    </div>
  );
}

/** The page's overall status, larger than a table StatusChip and with an icon,
 *  so a TA can tell at a glance where their documents stand. Same tones as
 *  StatusChip; the wording is the TA's point of view. */
function ProfileStatusBadge({ status }: { status: string }) {
  const { t } = useI18n();
  // A plain span, not HeroUI Chip: Chip pins its label to 12px, and the point
  // here is to be bigger than every other chip on the page. Colours are the
  // soft-chip pair (soft bg + *-soft-foreground) so contrast matches Chip.
  const map: Record<string, {
    cls: string;
    icon: React.ComponentType<{ size?: number; className?: string; "aria-hidden"?: boolean }>;
    label: string;
  }> = {
    approved:  { cls: "bg-success-soft text-[var(--success-soft-foreground)]", icon: CheckCircle2,  label: msg("อนุมัติแล้ว") },
    submitted: { cls: "bg-accent-soft text-[var(--accent-soft-foreground)]",   icon: Clock3,        label: msg("รอเจ้าหน้าที่ตรวจ") },
    pending:   { cls: "bg-warning-soft text-[var(--warning-soft-foreground)]", icon: Circle,        label: msg("ยังไม่ส่งเอกสาร") },
    needs_fix: { cls: "bg-warning-soft text-[var(--warning-soft-foreground)]", icon: AlertTriangle, label: msg("ต้องแก้ไข") },
    rejected:  { cls: "bg-danger-soft text-[var(--danger-soft-foreground)]",   icon: XCircle,       label: msg("ไม่ผ่าน") },
  };
  const m = map[status] ?? { cls: "bg-default text-foreground", icon: Circle, label: status };
  const Icon = m.icon;
  return (
    <span
      role="status"
      className={`inline-flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-2 text-base font-semibold ${m.cls}`}
    >
      <Icon size={20} className="shrink-0" aria-hidden />
      <span><span className="sr-only">{t("สถานะเอกสาร:")} </span>{t(m.label)}</span>
    </span>
  );
}
