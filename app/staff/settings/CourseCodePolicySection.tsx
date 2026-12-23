"use client";
import { useState } from "react";
import useSWR from "swr";
import { api } from "@/app/lib/api";
import { useI18n } from "@/app/lib/i18n/client";
import { Alert, Button, FieldGroup, Modal, Panel, Select, TextArea, TextInput } from "@/app/components/ui";
import { useCourseCodePolicy } from "@/app/components/useCourseCodePolicy";
import { type CourseCodePolicy, type CourseCodeRule, validCourseCodeRule, courseCodeExample, normalizeCourseCode } from "@/app/lib/courseCodePolicy";
type History = { version: number; rules: CourseCodeRule[]; reason: string; actor_name: string; at: string };
export default function CourseCodePolicySection() {
  const { t, intl } = useI18n();
  const timestamp = (value: string) => new Intl.DateTimeFormat(intl, { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "medium" }).format(new Date(value));
  const policy = useCourseCodePolicy();
  const [offset, setOffset] = useState(0);
  const history = useSWR<{ items: History[]; has_more: boolean }>(`/settings/course-codes/history?offset=${offset}`, { onError: () => {} });
  const [edit, setEdit] = useState<CourseCodeRule | null>(null), [remove, setRemove] = useState<CourseCodeRule | null>(null);
  const [base, setBase] = useState<CourseCodePolicy | null>(null), [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [sample, setSample] = useState("");
  const close = () => { if (!busy) { setEdit(null); setRemove(null); setBase(null); setReason(""); setError(""); } };
  function start(rule: CourseCodeRule | null, deleting = false) {
    if (!policy.data) return;
    setBase(structuredClone(policy.data));setReason("");setError("");setMessage("");
    if (deleting) setRemove(rule);
    else setEdit(rule ? { ...rule } : { id: crypto.randomUUID(), name: "", kind: "prefix", prefix: "", letters: 0, digits: 6 });
  }
  async function save() {
    if (!base || busy || reason.trim().length < 3 || (!remove && (!edit || !validCourseCodeRule(edit)))) return;
    const rules = remove ? base.rules.filter(r => r.id !== remove.id)
      : base.rules.some(r => r.id === edit!.id) ? base.rules.map(r => r.id === edit!.id ? edit! : r) : [...base.rules, edit!];
    setBusy(true);setError("");
    try {
      const saved = await api.put<CourseCodePolicy>("/settings/course-codes", { version: base.version, rules, reason: reason.trim() });
      await policy.mutate(saved, { revalidate: false });setOffset(0);await history.mutate();
      setEdit(null);setRemove(null);setBase(null);setReason("");setMessage(t("บันทึกเงื่อนไขรหัสวิชาแล้ว"));
    } catch (e) { setError(e instanceof Error ? e.message : t("บันทึกเงื่อนไขไม่สำเร็จ")); }
    finally { setBusy(false); }
  }
  const formValid = reason.trim().length >= 3 && reason.trim().length <= 500 && (remove ? !!base && base.rules.length > 1 : !!edit && validCourseCodeRule(edit));
  return <div className="space-y-6">
    <Panel title={t("เงื่อนไขรหัสวิชา")} description={t("เจ้าหน้าที่เพิ่ม แก้ไข หรือลบรูปแบบได้ ใช้ร่วมกันในการสร้าง แก้ไข รวมรหัส และนำเข้ารายวิชา")}>
      <div className="space-y-4">
        <Alert status="accent" title={t("รหัสวิชาผ่านเมื่อเข้าเงื่อนไขใดเงื่อนไขหนึ่ง")} description={t("ระบบไม่อนุญาตให้ลบเงื่อนไขสุดท้าย หรือเปลี่ยนจนรหัสวิชาเดิมไม่ผ่านเงื่อนไข กรุณาเพิ่มรูปแบบรองรับก่อนลบรูปแบบเดิม")} />
        {policy.error ? <><Alert status="danger" title={t("โหลดเงื่อนไขรหัสวิชาไม่สำเร็จ")} description={policy.error instanceof Error ? policy.error.message : undefined} /><Button onClick={() => void policy.mutate()}>{t("ลองใหม่")}</Button></> : !policy.data ? <p role="status">{t("กำลังโหลดเงื่อนไขรหัสวิชา")}</p> : <>
          <p className="text-sm text-muted">{t("รุ่นเงื่อนไข {version}", { version: policy.data.version })} — {policy.data.updated_by_name} — {timestamp(policy.data.updated_at)}</p>
          <ul className="space-y-3">{policy.data.rules.map(rule => <li key={rule.id} className="rounded-xl border border-default p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 break-words"><p className="font-medium">{rule.name}</p><p className="text-sm text-muted">{t("ตัวอย่างรหัส: {code}", { code: courseCodeExample(rule) })}</p></div>
            <div className="flex gap-2"><Button variant="secondary" onClick={() => start(rule)} aria-label={t("แก้ไขเงื่อนไข {name}", { name: rule.name })}>{t("แก้ไข")}</Button><Button variant="danger" disabled={policy.data!.rules.length <= 1} onClick={() => start(rule, true)} aria-label={t("ลบเงื่อนไข {name}", { name: rule.name })}>{t("ลบ")}</Button></div>
          </li>)}</ul>
          <Button variant="primary" disabled={policy.data.rules.length >= 50} onClick={() => start(null)}>{t("เพิ่มเงื่อนไขรหัสวิชา")}</Button>
          <FieldGroup label={t("ทดสอบรหัสวิชา")} hint={t("กรอกรหัสเพื่อตรวจสอบกับเงื่อนไขปัจจุบัน โดยไม่บันทึกรายวิชา")}><TextInput aria-label={t("ทดสอบรหัสวิชา")} maxLength={24} value={sample} onChange={e => setSample(normalizeCourseCode(e.target.value))} /></FieldGroup>
          {sample && <Alert status={policy.matches(sample) ? "success" : "warning"} title={policy.matches(sample) ? t("รหัสนี้ผ่านเงื่อนไขปัจจุบัน") : t("รหัสนี้ไม่ผ่านเงื่อนไขปัจจุบัน")} />}
        </>}
        {message && <Alert status="success" title={message} />}
      </div>
    </Panel>
    <Panel title={t("ประวัติการแก้ไขเงื่อนไขรหัสวิชา")}>
      {history.error ? <><Alert status="danger" title={t("โหลดประวัติไม่สำเร็จ")} /><Button onClick={() => void history.mutate()}>{t("ลองใหม่")}</Button></> : !history.data ? <p>{t("กำลังโหลด...")}</p> : <div className="space-y-4">
        {history.data.items.map(item => <div key={item.version} className="border-b border-default pb-3 break-words"><p className="font-medium">{t("รุ่นเงื่อนไข {version}", { version: item.version })} — {item.actor_name}</p><p className="text-sm text-muted">{timestamp(item.at)} ({t("เวลาไทย")})</p><p>{item.reason}</p><p className="text-sm text-muted">{item.rules.map(r => `${r.name}: ${courseCodeExample(r)}`).join(" / ")}</p></div>)}
        <div className="flex flex-wrap gap-3"><Button disabled={offset === 0} onClick={() => setOffset(x => Math.max(0, x - 20))}>{t("ก่อนหน้า")}</Button><Button disabled={!history.data.has_more} onClick={() => setOffset(x => x + 20)}>{t("ถัดไป")}</Button></div>
      </div>}
    </Panel>
    <Modal open={!!edit || !!remove} onClose={close} title={remove ? t("ยืนยันลบเงื่อนไขรหัสวิชา") : base?.rules.some(r => r.id === edit?.id) ? t("แก้ไขเงื่อนไขรหัสวิชา") : t("เพิ่มเงื่อนไขรหัสวิชา")} size="lg"
      footer={<><Button variant="ghost" disabled={busy} onClick={close}>{t("ยกเลิก")}</Button><Button variant={remove ? "danger" : "primary"} disabled={!formValid || busy} isPending={busy} onClick={() => void save()}>{remove ? t("ยืนยันลบเงื่อนไข") : t("บันทึกเงื่อนไข")}</Button></>}>
      <div className="space-y-4">
        {remove ? <p>{t("ลบเงื่อนไข {name} ใช่หรือไม่", { name: remove.name })}</p> : edit && <>
          <FieldGroup label={t("ชื่อเงื่อนไข")}><TextInput aria-label={t("ชื่อเงื่อนไข")} value={edit.name} maxLength={100} disabled={busy} onChange={e => setEdit({ ...edit, name: e.target.value })} /></FieldGroup>
          <FieldGroup label={t("รูปแบบคำนำหน้า")}><Select aria-label={t("รูปแบบคำนำหน้า")} value={edit.kind} disabled={busy} onChange={e => setEdit({ ...edit, kind: e.target.value as CourseCodeRule["kind"], prefix: "", letters: e.target.value === "letters" ? 2 : 0 })}><option value="prefix">{t("ระบุคำนำหน้า เช่น CC")}</option><option value="letters">{t("ตัวอักษรใหญ่ A–Z ตามจำนวน")}</option><option value="digits">{t("ตัวเลขล้วน")}</option></Select></FieldGroup>
          {edit.kind === "prefix" && <FieldGroup label={t("คำนำหน้า A–Z")}><TextInput aria-label={t("คำนำหน้า A–Z")} value={edit.prefix} maxLength={8} disabled={busy} onChange={e => setEdit({ ...edit, prefix: e.target.value.toUpperCase() })} /></FieldGroup>}
          {edit.kind === "letters" && <FieldGroup label={t("จำนวนตัวอักษรนำหน้า")}><TextInput aria-label={t("จำนวนตัวอักษรนำหน้า")} type="number" min={1} max={8} value={edit.letters} disabled={busy} onChange={e => setEdit({ ...edit, letters: Number(e.target.value) })} /></FieldGroup>}
          <FieldGroup label={t("จำนวนตัวเลขท้ายรหัส")}><TextInput aria-label={t("จำนวนตัวเลขท้ายรหัส")} type="number" min={1} max={12} value={edit.digits} disabled={busy} onChange={e => setEdit({ ...edit, digits: Number(e.target.value) })} /></FieldGroup>
          {validCourseCodeRule(edit) && <p className="font-medium">{t("ตัวอย่างรหัส: {code}", { code: courseCodeExample(edit) })}</p>}
        </>}
        <FieldGroup label={t("เหตุผลในการเปลี่ยนเงื่อนไข")}><TextArea aria-label={t("เหตุผลในการเปลี่ยนเงื่อนไข")} value={reason} maxLength={500} disabled={busy} onChange={e => setReason(e.target.value)} /></FieldGroup>
        {error && <><Alert status="danger" title={t("บันทึกเงื่อนไขไม่สำเร็จ")} description={error} /><Button disabled={busy} onClick={async () => { await policy.mutate(); close(); }}>{t("โหลดข้อมูลใหม่")}</Button></>}
      </div>
    </Modal>
  </div>;
}
