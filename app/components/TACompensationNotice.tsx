"use client";

import useSWR from "swr";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { useI18n } from "../lib/i18n/client";
import { Alert, Button } from "./ui";

export interface CompensationAmounts {
  earned_baht: number;
  claimable_baht: number;
  shortfall_baht: number;
}
export interface CompensationMonth {
  year_month: string;
  committed: CompensationAmounts | null;
  forecast: CompensationAmounts | null;
  status: string;
  finalized: boolean;
  unpaid_tracks?: string[];
}
export interface TACompensation {
  teaching_course_id: string;
  committed: CompensationAmounts | null;
  forecast: CompensationAmounts | null;
  months: CompensationMonth[];
  has_pending: boolean;
  unavailable_reason?: string;
  calculated_at: string;
}

export function useTACompensation(courseId: string) {
  return useSWR<TACompensation>(courseId ? `/me/teaching-courses/${courseId}/compensation` : null, {
    // This surface owns its visible error and retry. Keep a handled read
    // failure from opening the global report dialog over the retry button.
    onError: () => {}, shouldRetryOnError: false,
  });
}

export default function TACompensationNotice({ courseId, compact = false }: { courseId: string; compact?: boolean }) {
  const { t, locale, monthName, year } = useI18n();
  const { data, error, isLoading, mutate } = useTACompensation(courseId);
  const money = (amount: number) => amount.toLocaleString(locale === "th" ? "th-TH" : "en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const month = (ym: string) => `${monthName(Number(ym.slice(5, 7)))} ${year(Number(ym.slice(0, 4)))}`;
  if (isLoading || (!data && !error)) return <p role="status" className="mt-2 text-xs text-muted">{t("กำลังตรวจสอบยอดที่เบิกได้")}</p>;
  if (error) {
    if (compact) return <p role="status" className="mt-3 flex items-start gap-2 text-xs text-warning-soft-foreground"><AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />{t("ยังตรวจสอบยอดเบิกไม่ได้ เปิดรายวิชาเพื่อลองใหม่")}</p>;
    return <div className="mb-4"><Alert status="warning" title={t("ตรวจสอบยอดที่เบิกได้ไม่สำเร็จ")}
      description={t("ยังยืนยันไม่ได้ว่างบเพียงพอสำหรับคุณหรือไม่ กรุณาลองใหม่")}
      action={<Button size="sm" variant="secondary" onClick={() => void mutate().catch(() => undefined)}>{t("ตรวจสอบยอดอีกครั้ง")}</Button>} /></div>;
  }
  if (!data?.committed || !data.forecast || data.unavailable_reason) {
    if (compact) return <p className="mt-3 text-xs text-warning-soft-foreground">{t("ยอดจากเอกสารเดิมต้องให้เจ้าหน้าที่ตรวจสอบ")}</p>;
    return <div className="mb-4"><Alert status="warning" title={t("ยอดจากเอกสารเดิมต้องให้เจ้าหน้าที่ตรวจสอบ")}
      description={t("บางเดือนออกเอกสารก่อนเริ่มบันทึกยอดรายบุคคล จึงยังแสดงยอดของคุณให้ตรงเอกสารไม่ได้ กรุณาติดต่อเจ้าหน้าที่")} /></div>;
  }
  const confirmedShort = data.committed.shortfall_baht > 0;
  const forecastShort = data.forecast.shortfall_baht > 0;
  if (!confirmedShort && !forecastShort) return null;
  const showForecast = forecastShort;
  const amounts = showForecast ? data.forecast : data.committed;
  const title = confirmedShort ? t("งบไม่พอสำหรับค่าตอบแทนของคุณ") : t("ค่าตอบแทนของคุณมีแนวโน้มเบิกได้ไม่ครบ");
  if (compact) return (
    <div role="status" className="mt-3 flex items-start gap-2 text-warning-soft-foreground" data-testid="ta-compensation-warning">
      <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 text-xs leading-relaxed">
        <p className="font-semibold">{title}</p>
        <p>{t("คาดเบิกได้ {paid} บาท · ส่วนที่ขาด {short} บาท", { paid: money(amounts.claimable_baht), short: money(amounts.shortfall_baht) })}</p>
      </div>
    </div>
  );
  return (
    <section role="status" aria-label={t("คำเตือนค่าตอบแทนของคุณ")} className="mb-4 rounded-xl border border-warning-soft-border bg-warning-soft p-4 text-warning-soft-foreground sm:p-5" data-testid="ta-compensation-warning">
      <div className="flex items-start gap-3">
        <AlertTriangle size={22} className="mt-0.5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold sm:text-lg">{title}</h2>
          <p className="mt-1 text-sm">{showForecast && data.has_pending
            ? t("ประมาณการเมื่ออนุมัติงานที่บันทึกไว้ในวิชานี้ครบ")
            : t("คำนวณจากงานที่อนุมัติแล้ว")}</p>
          <dl className="mt-4 grid gap-3 sm:grid-cols-3 sm:gap-5">
            {[
              [t("ค่าตอบแทนก่อนปรับตามงบ"), amounts.earned_baht],
              [t("คาดว่าจะเบิกได้"), amounts.claimable_baht],
              [t("ส่วนที่เบิกไม่ได้"), amounts.shortfall_baht],
            ].map(([label, value]) => <div key={String(label)} className="flex min-w-0 flex-col items-baseline gap-1 min-[420px]:flex-row min-[420px]:justify-between min-[420px]:gap-3 sm:block">
              <dt className="text-sm">{label}</dt>
              <dd className="whitespace-nowrap text-base font-semibold tabular-nums sm:mt-1 sm:text-xl">{money(Number(value))} <span className="text-xs font-normal">{t("บาท")}</span></dd>
            </div>)}
          </dl>
          {data.has_pending && <p className="mt-4 text-sm leading-relaxed">
            {t("เฉพาะงานที่อนุมัติแล้ว: คำนวณได้ {earned} บาท คาดเบิกได้ {paid} บาท ส่วนที่ขาด {short} บาท", {
              earned: money(data.committed.earned_baht), paid: money(data.committed.claimable_baht), short: money(data.committed.shortfall_baht),
            })}
          </p>}
          <p className="mt-3 text-sm leading-relaxed">{t("ยอดที่ยังไม่ออกเอกสารอาจเปลี่ยนตามการอนุมัติงานและงบของวิชา หากมีข้อสงสัยให้ติดต่ออาจารย์หรือเจ้าหน้าที่")}</p>
          {data.months.length > 0 && <details className="mt-4 border-t border-warning-soft-border pt-3">
            <summary className="flex w-fit cursor-pointer list-none items-center gap-2 rounded-sm text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-4">
              <ChevronDown size={16} aria-hidden />{t("ดูยอดของคุณแยกตามเดือน")}
            </summary>
            <div className="mt-3 space-y-3">
              {data.months.map(m => {
                const figures = showForecast ? m.forecast : m.committed;
                if (!figures) return null;
                return <div key={m.year_month} className="border-t border-warning-soft-border pt-3 first:border-t-0 first:pt-0" data-testid={`compensation-${m.year_month}`}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <h3 className="text-sm font-semibold">{month(m.year_month)}</h3>
                    {m.finalized && <span className="text-xs">{t("ยอดตามเอกสารที่ออกแล้ว")}</span>}
                  </div>
                  <p className="mt-1 text-sm leading-relaxed">{t("คำนวณได้ {earned} บาท · เบิกได้ {paid} บาท · ส่วนที่ขาด {short} บาท", { earned: money(figures.earned_baht), paid: money(figures.claimable_baht), short: money(figures.shortfall_baht) })}</p>
                </div>;
              })}
            </div>
            <p className="mt-3 text-xs leading-relaxed">{t("ยอดตามเอกสารไม่ได้หมายความว่าโอนเงินแล้ว กรุณาตรวจสอบสถานะกับเจ้าหน้าที่")}</p>
          </details>}
        </div>
      </div>
    </section>
  );
}
