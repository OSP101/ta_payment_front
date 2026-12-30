"use client";
import { Chip } from "./ui";
import { useI18n } from "../lib/i18n/client";

export interface WorklogCounts {
  draft: number;
  submitted: number;
  rejected: number;
  approved: number;
  forfeited: number;
}

/** Each row stays in its own state, even when a month has several owners. */
export function WorklogStatusSummary({ counts }: { counts: WorklogCounts }) {
  const { t } = useI18n();
  return <div className="flex flex-wrap gap-1.5">
    {counts.draft > 0 && <Chip tone="neutral">{t("TA ยังไม่ส่งอนุมัติ {n} รายการ", { n: counts.draft })}</Chip>}
    {counts.submitted > 0 && <Chip tone="warn">{t("รออาจารย์ตรวจ {n} รายการ", { n: counts.submitted })}</Chip>}
    {counts.rejected > 0 && <Chip tone="warn">{t("ส่งกลับให้ TA แก้ไข {n} รายการ", { n: counts.rejected })}</Chip>}
    {counts.approved > 0 && <Chip tone="success">{t("อาจารย์อนุมัติแล้ว {n} รายการ", { n: counts.approved })}</Chip>}
    {counts.forfeited > 0 && <Chip tone="neutral">{t("ไม่ได้ส่งภายในกำหนด {n} รายการ", { n: counts.forfeited })}</Chip>}
  </div>;
}
