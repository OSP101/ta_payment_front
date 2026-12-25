"use client";

import { useRef, useState } from "react";
import useSWR from "swr";
import { Archive, RotateCcw, ShieldCheck, Upload } from "lucide-react";
import { api, errMessage, type Me } from "@/app/lib/api";
import { useI18n } from "@/app/lib/i18n/client";
import { Alert, Button, FieldGroup, Modal, Panel, TextInput } from "@/app/components/ui";
import TotpField from "@/app/components/TotpField";

type BackupMetadata = {
  id: string; created_at: string; created_by: string; creator_email: string;
  source_host: string; source_url: string; client_ip: string; client_agent: string;
  data_bytes: number; log_days: number; table_rows: Record<string, number>;
};
type Preview = { metadata: BackupMetadata; zip_bytes: number };
type Status = { mail_enabled: boolean; restore_enabled: boolean; antivirus_enabled: boolean; max_zip_bytes: number };

function size(bytes: number) { return `${(bytes / 1024 / 1024).toFixed(2)} MiB`; }

export default function DatabaseBackupSection() {
  const { t, fmtDate } = useI18n();
  const { data: status, error: statusError } = useSWR<Status>("/settings/backup");
  const { data: me } = useSWR<Me>("/me");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState<"preview" | "export" | "restore" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const enabled = !!status?.mail_enabled && !busy && !restored;
  const canRestore = enabled && !!status?.restore_enabled && !!status?.antivirus_enabled;

  function close() {
    if (busy) return;
    setPreview(null); setFile(null); setExportOpen(false); setCode(""); setPassword(""); setError(null);
    if (input.current) input.current.value = "";
  }

  async function inspect(selected?: File) {
    setPreview(null); setFile(null); setPassword(""); setCode(""); setError(null); setMessage(null);
    if (!selected) return;
    if (!status || selected.size > status.max_zip_bytes || !selected.name.toLowerCase().endsWith(".zip")) {
      setError(t("กรุณาเลือกไฟล์ ZIP สำรองข้อมูลขนาดไม่เกิน 18 MiB")); return;
    }
    setBusy("preview");
    try {
      const form = new FormData(); form.append("file", selected);
      const result = await api.upload<Preview>("/settings/backup/preview", form);
      setFile(selected); setPreview(result);
    } catch (e) { setError(errMessage(e)); }
    finally { setBusy(null); }
  }

  async function exportData() {
    if (busy || !/^\d{6}$/.test(code)) return;
    setBusy("export"); setError(null); setMessage(null);
    try {
      const result = await api.post<{ sent_to: string }>("/settings/backup/export", { code });
      setExportOpen(false); setCode("");
      setMessage(t("ส่งไฟล์ ZIP รายละเอียด และรหัสไปยัง {email} แล้ว กรุณาตรวจสอบกล่องจดหมายและจดหมายขยะ", { email: result.sent_to }));
    } catch (e) { setError(errMessage(e)); setCode(""); }
    finally { setBusy(null); }
  }

  async function restoreData() {
    if (!file || !preview || busy || !password || !/^\d{6}$/.test(code)) return;
    setBusy("restore"); setError(null); setMessage(null);
    try {
      const form = new FormData();
      form.append("file", file); form.append("password", password); form.append("code", code);
      form.append("backup_id", preview.metadata.id);
      const result = await api.upload<{ sent_to: string }>("/settings/backup/restore", form);
      setPreview(null); setFile(null); setPassword(""); setCode(""); setRestored(true);
      setMessage(t("กู้คืนข้อมูลสำเร็จ ส่งสำเนาข้อมูลก่อนกู้คืนไปยัง {email} แล้ว กรุณาเข้าสู่ระบบใหม่", { email: result.sent_to }));
    } catch (e) { setError(errMessage(e)); setCode(""); }
    finally { setBusy(null); }
  }

  const details = preview?.metadata;
  return (
    <div className="space-y-6">
      <Alert status="warning" title={t("สำรองเฉพาะฐานข้อมูล")}
        description={t("เก็บข้อมูลเบิกจ่ายและบันทึกเวลาทำงานครบ พร้อม Log ระบบ 3 วันล่าสุด ไม่รวมไฟล์เอกสารแนบและการตั้งค่าเซิร์ฟเวอร์ ควรสำรองไฟล์เอกสารแยกต่างหาก ไฟล์กู้คืนต้องสร้างจากระบบเดิมและรุ่นฐานข้อมูลเดียวกัน")} />
      {!status?.mail_enabled && status && <Alert status="warning" title={t("ยังไม่ได้ตั้งค่าเซิร์ฟเวอร์อีเมล")} description={t("ต้องตั้งค่าและทดสอบอีเมลก่อนสำรองหรือกู้คืนข้อมูล")} />}
      {status && status.antivirus_enabled && !status.restore_enabled && <Alert status="warning" title={t("ยังไม่เปิดสิทธิ์กู้คืนข้อมูล")} description={t("กรุณาให้ผู้ดูแลระบบตรวจสอบสิทธิ์บัญชีฐานข้อมูลก่อนใช้งาน")} />}
      {status && !status.antivirus_enabled && <Alert status="warning" title={t("ยังไม่ได้ตั้งค่าระบบสแกนไวรัส")} description={t("ต้องเปิดใช้งานระบบสแกนไวรัสก่อนนำเข้าไฟล์สำรองข้อมูล")} />}
      {statusError && <Alert status="danger" title={t("โหลดการตั้งค่าไม่สำเร็จ")} description={errMessage(statusError)} />}
      {message && <Alert status="success" title={restored ? t("กู้คืนข้อมูลสำเร็จ") : t("สำรองข้อมูลสำเร็จ")} description={message} />}
      {restored && <Button variant="primary" onClick={() => { window.location.href = "/login"; }}>{t("เข้าสู่ระบบใหม่")}</Button>}
      {error && !preview && !exportOpen && <Alert status="danger" title={t("ดำเนินการไม่สำเร็จ")} description={error} />}
      <Panel title={t("สำรองข้อมูล")} description={t("กด Export เพื่อสร้างไฟล์ ZIP เข้ารหัส แล้วส่งไฟล์ รายละเอียด และรหัสไปยังอีเมลของคุณ")}>
        <div className="space-y-4">
          <p className="text-sm text-muted">{t("ผู้รับ: {email}", { email: me?.email ?? "…" })}</p>
          <p className="text-sm text-muted">{t("ไฟล์ ZIP สูงสุด 18 MiB รหัสจะส่งทางอีเมลเท่านั้น โปรดเก็บอีเมลนี้เป็นความลับ")}</p>
          <Button variant="primary" disabled={!enabled} onClick={() => { setError(null); setCode(""); setExportOpen(true); }}><Archive size={16} />{t("Export สำรองข้อมูล")}</Button>
        </div>
      </Panel>
      <Panel title={t("กู้คืนข้อมูล")} description={t("เลือกไฟล์ ZIP ที่เคยสำรอง ระบบจะสแกนไวรัสก่อนแสดงรายละเอียด และสแกนข้อมูลภายในอีกครั้งหลังถอดรหัสก่อนกู้คืน")}>
        <div className="space-y-4">
          <p className="text-sm text-muted">{t("ก่อนกู้คืน ระบบจะส่งสำเนาข้อมูลปัจจุบันพร้อมรหัสไปยังอีเมลของคุณ หากส่งไม่สำเร็จจะยกเลิกการกู้คืน ผู้ใช้ทุกคนต้องเข้าสู่ระบบใหม่หลังกู้คืน")}</p>
          <input ref={input} type="file" accept=".zip,application/zip" className="sr-only" aria-label={t("เลือกไฟล์ ZIP สำรองข้อมูล")} disabled={!canRestore} onChange={e => void inspect(e.target.files?.[0])} />
          <Button variant="secondary" disabled={!canRestore} isPending={busy === "preview"} onClick={() => { if (input.current) input.current.value = ""; input.current?.click(); }}><Upload size={16} />{t("เลือกไฟล์เพื่อกู้คืน")}</Button>
          {busy === "preview" && <p role="status" className="text-sm text-muted">{t("กำลังอัปโหลด สแกนไวรัส และตรวจสอบไฟล์สำรองข้อมูล")}</p>}
        </div>
      </Panel>
      <Modal open={exportOpen} onClose={close} title={t("ยืนยันสำรองข้อมูล")} size="md" icon={<ShieldCheck size={20} />}
        footer={<><Button variant="ghost" disabled={!!busy} onClick={close}>{t("ยกเลิก")}</Button><Button variant="primary" disabled={!!busy || !/^\d{6}$/.test(code)} isPending={busy === "export"} onClick={() => void exportData()}>{t("สำรองและส่งอีเมล")}</Button></>}>
        <div className="space-y-4">
          <p className="text-sm">{t("ข้อมูลสำรองมีข้อมูลส่วนบุคคล กรุณายืนยัน TOTP ของคุณก่อนส่งไฟล์ไปยัง {email}", { email: me?.email ?? "" })}</p>
          <TotpField label={t("รหัส TOTP 6 หลักของคุณ")} value={code} onChange={setCode} isDisabled={!!busy} />
          {error && <Alert status="danger" title={t("สำรองข้อมูลไม่สำเร็จ")} description={error} />}
        </div>
      </Modal>
      <Modal open={!!preview} onClose={close} title={t("ตรวจสอบและยืนยันการกู้คืน")} size="lg" icon={<RotateCcw size={20} />}
        footer={<><Button variant="ghost" disabled={!!busy} onClick={close}>{t("ยกเลิก")}</Button><Button variant="danger" disabled={!!busy || !password || !/^\d{6}$/.test(code)} isPending={busy === "restore"} onClick={() => void restoreData()}>{t("แทนที่ข้อมูลและกู้คืน")}</Button></>}>
        <div className="space-y-4">
          <p className="text-sm text-muted">{t("สแกนไฟล์ ZIP สำเร็จแล้ว ข้อมูลภายในยังเข้ารหัสอยู่ ระบบจะถอดรหัสและสแกนอีกครั้งก่อนกู้คืน หากพบไวรัสหรือสแกนไม่สำเร็จจะหยุดดำเนินการ")}</p>
          {details && <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm break-words">
            <dt className="text-muted">{t("ชื่อไฟล์")}</dt><dd>{file?.name}</dd>
            <dt className="text-muted">{t("ขนาด ZIP / ข้อมูล")}</dt><dd>{size(preview!.zip_bytes)} / {size(details.data_bytes)}</dd>
            <dt className="text-muted">{t("สร้างเมื่อ")}</dt><dd>{fmtDate(details.created_at)} · {new Date(details.created_at).toLocaleTimeString()}</dd>
            <dt className="text-muted">{t("สร้างโดย")}</dt><dd>{details.created_by} ({details.creator_email})</dd>
            <dt className="text-muted">{t("เครื่องเซิร์ฟเวอร์")}</dt><dd>{details.source_host}</dd>
            <dt className="text-muted">{t("ระบบต้นทาง")}</dt><dd>{details.source_url}</dd>
            <dt className="text-muted">{t("IP ผู้สร้าง")}</dt><dd>{details.client_ip}</dd>
            <dt className="text-muted">{t("เบราว์เซอร์ผู้สร้าง")}</dt><dd className="min-w-0 break-all">{details.client_agent}</dd>
            <dt className="text-muted">{t("จำนวนรายการ")}</dt><dd>{Object.values(details.table_rows).reduce((a, b) => a + b, 0).toLocaleString()}</dd>
            <dt className="text-muted">{t("Log ระบบ")}</dt><dd>{t("3 วันล่าสุด ณ เวลาสำรอง")}</dd>
          </dl>}
          <Alert status="warning" title={t("ข้อมูลปัจจุบันจะถูกแทนที่")}
            description={t("ระบบจะส่งไฟล์สำรองก่อนกู้คืนไปยังอีเมลของคุณก่อนเริ่มแทนที่ข้อมูล หากกู้คืนไม่สำเร็จจะย้อนกลับข้อมูลอัตโนมัติ หลังสำเร็จต้องเข้าสู่ระบบใหม่และสร้างรหัสกู้คืน 2FA ชุดใหม่")} />
          <FieldGroup label={t("รหัสผ่านไฟล์ ZIP")}><TextInput aria-label={t("รหัสผ่านไฟล์ ZIP")} type="password" autoComplete="off" value={password} maxLength={256} disabled={!!busy} onChange={e => setPassword(e.target.value)} /></FieldGroup>
          <TotpField label={t("รหัส TOTP 6 หลักของผู้กู้คืน")} value={code} onChange={setCode} isDisabled={!!busy} />
          {busy === "restore" && <p role="status" className="text-sm text-muted">{t("กำลังสแกน ZIP และข้อมูลหลังถอดรหัส จากนั้นสำรองข้อมูลปัจจุบันและกู้คืน กรุณารอจนเสร็จและอย่าปิดหน้านี้")}</p>}
          {error && <Alert status="danger" title={t("กู้คืนข้อมูลไม่สำเร็จ")} description={error} />}
        </div>
      </Modal>
    </div>
  );
}
