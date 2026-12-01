"use client";
import { useEffect, useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button, Modal } from "./ui";
import { diagnosticPath } from "../lib/diagnosticPath";
import { createIntentID } from "../lib/concurrentEdits";
import { api } from "../lib/api";
import { PROBLEM_EVENT, rememberDiagnostic, reportBody, type Problem } from "../lib/problemReport";
import { useI18n } from "../lib/i18n/client";

export default function ProblemReportModal({ canReport = true }: { canReport?: boolean }) {
  const { t } = useI18n();
  const [problem, setProblem] = useState<Problem | null>(null);
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [sent, setSent] = useState("");
  // Keep the same payload and IDs on retry, even if only the second call failed.
  const attempt = useRef<{ client: string; message: string; title: string; body: string; ticket?: string } | null>(null);
  const occupied = useRef(false);
  const sending = useRef(false);
  useEffect(() => {
    const receive = (event: Event) => {
      event.preventDefault();
      if (occupied.current) {
        const detail = (event as CustomEvent<Problem>).detail;
        if (!attempt.current && detail.error) setProblem(current => current && current.message === detail.message && !current.error ? { ...current, error: detail.error, reference: detail.reference } : current);
        return;
      }
      occupied.current = true;
      attempt.current = null;
      setProblem((event as CustomEvent<Problem>).detail);
      setDescription(""); setFailure(""); setSent("");
    };
    // Structural controls only: never read text, field values, IDs, or filenames.
    const interaction = (event: MouseEvent) => {
      if (occupied.current || !(event.target instanceof Element)) return;
      const control = event.target.closest("button,a,input[type=submit]");
      if (control) rememberDiagnostic({ at: new Date().toISOString(), action: control.tagName.toLowerCase(), page: diagnosticPath(window.location.pathname) });
    };
    window.addEventListener(PROBLEM_EVENT, receive);
    document.addEventListener("click", interaction, true);
    return () => { window.removeEventListener(PROBLEM_EVENT, receive); document.removeEventListener("click", interaction, true); };
  }, []);
  function close() {
    if (sending.current) return;
    occupied.current = false; setProblem(null);
  }
  async function send() {
    if (!problem || sending.current) return;
    sending.current = true; setBusy(true); setFailure("");
    try {
      const draft = attempt.current ??= { client: createIntentID(), message: createIntentID(), title: t("รายงานข้อผิดพลาดจากระบบ"), body: reportBody(problem, description) };
      if (!draft.ticket) {
        const ticket = await api.post<{ id: string }>("/support/tickets", {
          client_id: draft.client, title: draft.title, context_path: problem.page,
        });
        draft.ticket = ticket.id;
      }
      await api.post(`/support/tickets/${draft.ticket}/messages`, { client_id: draft.message, body: draft.body, attachments: [], problem_report: true });
      setSent(draft.ticket);
      window.dispatchEvent(new Event("support:changed"));
    } catch {
      setFailure(t("ส่งรายงานไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อและลองส่งอีกครั้ง หรือปิดหน้าต่างนี้ได้"));
    } finally { sending.current = false; setBusy(false); }
  }
  return <Modal open={!!problem} onClose={close} dismissible={!busy} placement="center" size="lg"
    title={sent ? t("ส่งรายงานปัญหาแล้ว") : t("เกิดข้อผิดพลาด")}
    icon={<TriangleAlert className="size-5" />}
    footer={sent ? <><Button variant="secondary" onPress={close}>{t("ปิด")}</Button><Button variant="primary" onPress={() => window.location.assign(`/support/tickets/${sent}`)}>{t("ติดตามรายงาน")}</Button></> : <>
      <Button variant="secondary" disabled={busy} onPress={close}>{t("ปิดโดยไม่ส่ง")}</Button>
      {canReport && <Button variant="primary" disabled={busy} onPress={send}>{busy ? t("กำลังส่งรายงาน…") : failure ? t("ลองส่งอีกครั้ง") : t("ส่งรายงานปัญหา")}</Button>}
    </>}>
    {sent ? <p role="status" className="text-sm leading-6">{t("เจ้าหน้าที่ได้รับรายงานพร้อมข้อมูลตรวจสอบแล้ว คุณติดตามและให้ข้อมูลเพิ่มเติมในเรื่องนี้ได้")}</p> : problem && <div className="space-y-4">
      <p className="whitespace-pre-wrap break-words text-foreground leading-6">{problem.message}</p>
      {canReport ? <>
        <p className="text-sm leading-6 text-muted">{t("คุณเลือกส่งรายงานให้เจ้าหน้าที่ตรวจสอบได้ โดยแนบหน้าที่พบปัญหา เวลา รุ่นระบบ และลำดับ API ล่าสุด ไม่แนบข้อมูลในแบบฟอร์ม รหัสผ่าน หรือเนื้อหาไฟล์")}</p>
        <label className="block text-sm font-medium">{t("ก่อนเกิดปัญหา คุณกำลังทำอะไร? (ไม่บังคับ)")}
          <textarea className="mt-2 block w-full rounded-lg border border-border bg-surface px-3 py-2 text-base font-normal" rows={3} maxLength={1000} value={description} disabled={busy || !!attempt.current} onChange={e => setDescription(e.target.value)} />
        </label>
      </> : <p className="text-sm leading-6 text-muted">{t("หากยังพบปัญหา กรุณาเข้าสู่ระบบเพื่อติดต่อเจ้าหน้าที่ผ่านหน้าช่วยเหลือ")}</p>}
      {failure && <p role="alert" className="text-sm text-danger">{failure}</p>}
    </div>}
  </Modal>;
}
