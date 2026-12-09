"use client";

import { useState } from "react";
import { mutate } from "swr";
import { api, errMessage } from "../../lib/api";
import { useI18n } from "../../lib/i18n/client";
import { notify } from "../../lib/notify";
import { Alert, Button, ConfirmDialog } from "../../components/ui";

export default function ScheduleResubmission({ termId, resetId, unsaved, hasClasses }: {
  termId: string;
  resetId: string;
  unsaved: boolean;
  hasClasses: boolean;
}) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await api.post("/support/schedule-resubmission", { term_id: termId, reset_id: resetId });
      await mutate(k => typeof k === "string" && (
        k.startsWith("/me/schedule") || k.startsWith("/me/ta-requests") ||
        k.startsWith("/me/assignments") || k.startsWith("/ta-requests") ||
        k === "/dashboard/ta/me" || k.includes("budget")
      ));
      setConfirm(false);
      notify.success(t("ส่งตารางเรียนเพื่อพิจารณาคำขอ TA ใหม่แล้ว"));
    } catch (e) {
      setError(errMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-4 space-y-3" aria-label={t("ยืนยันตารางเรียนหลังรีเซ็ต")}>
      <Alert status="warning"
        title={t("คำขอ TA กลับเป็นรออนุมัติหลังรีเซ็ตตารางเรียน")}
        description={t("กรุณากรอกตารางเรียนใหม่ให้ครบตามข้อมูลปัจจุบัน คำขอจะยังไม่ถูกอนุมัติระหว่างบันทึกอัตโนมัติ เมื่อกรอกครบแล้วให้กดยืนยันเพื่อให้ระบบตรวจและพิจารณาใหม่")} />
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" disabled={busy || unsaved || !hasClasses}
          onClick={() => { setError(""); setConfirm(true); }}>
          {t("ยืนยันตารางเรียนเพื่อพิจารณาคำขอ TA ใหม่")}
        </Button>
        <p className="text-sm text-muted">{t(unsaved
          ? "รอให้ระบบบันทึกตารางเรียนล่าสุดก่อนยืนยัน"
          : !hasClasses ? "กรุณาเพิ่มคาบเรียนให้ครบก่อนยืนยัน" : "กดยืนยันเมื่อกรอกตารางเรียนครบทุกวิชาแล้ว")}</p>
      </div>
      <ConfirmDialog open={confirm} onClose={() => { if (!busy) setConfirm(false); }}
        title={t("ยืนยันว่ากรอกตารางเรียนครบแล้ว")}
        message={<div className="space-y-2">
          <p>{t("ระบบจะใช้ตารางเรียนที่บันทึกไว้พิจารณาคำขอ TA ใหม่ และตรวจเวลาชนกับชั่วโมงที่ได้รับมอบหมาย กรุณายืนยันเมื่อกรอกครบทุกวิชาแล้ว")}</p>
          {error && <p role="alert" className="text-danger-soft-foreground">{error}</p>}
        </div>}
        confirmLabel={t("ยืนยันและส่งพิจารณาใหม่")} isPending={busy} onConfirm={submit} />
    </section>
  );
}
