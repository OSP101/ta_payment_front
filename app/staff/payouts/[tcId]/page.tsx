"use client";
import ExportFormatPicker, { exportFormatQuery, exportFormatFilename, type ExportFormat } from "../../../components/ExportFormatPicker";
import { use, useState } from "react";
import useSWR, { mutate } from "swr";
import Link from "next/link";
import { ArrowLeft, ClipboardEdit, Download, History } from "lucide-react";
import { api } from "../../../lib/api";
import { notify } from "../../../lib/notify";
import { PageHeader, Panel, Button, Modal, Chip, Tip } from "../../../components/ui";
import { CourseApprovalHistory } from "../../../components/CourseApprovalHistory";
import { StaffWorklogEditor } from "../../../components/StaffWorklogEditor";
import { ExportPreviewBody } from "../../../components/ExportPreviewBody";
import { SkelRows, SkelValue } from "../../../components/Skeletons";
import { useTerm } from "../../TermContext";
import { ReviewGrid } from "./ReviewGrid";
import { courseCodeLabel } from "../../../lib/courseCode";
import { useTitleScope } from "../../../components/Shell";
import { useI18n } from "../../../lib/i18n/client";

/**
 * One course, top to bottom: check the months, then send the package.
 *
 * The previous workspace put review and export behind two tabs of two different
 * menus, so finishing a review left the officer on a screen with no way forward
 * — they had to remember that a separate export menu existed and find the course
 * there a second time. Here the export panel sits directly under the grid that
 * unlocks it: when the last cell turns green the button below is already live.
 *
 * Editing the raw worklog is the rare case (a staff correction on a TA's behalf)
 * and stays folded away rather than competing with the two normal ones.
 */

interface TC { id: string; code: string; alt_codes?: string[]; name_th: string; exported_at?: string | null }

interface ExportBatch {
  id: string;
  ta_count: number;
  total_baht: number;
  generated_at: string;
  generated_by_name?: string;
  // file_name is what to save the re-download as. Empty only for a batch
  // whose file failed to persist at generation time (or predates file
  // retention) — see ExportHandler.BatchDownload's "no file" response.
  file_name?: string;
  /** 1 = first document of these months; n+1 = a corrected document issued
   *  after a send-back or unlock ("ฉบับแก้ไข ครั้งที่ n"). */
  version?: number;
  months?: string[];
  previous_batch_id?: string | null;
  /** A later corrected document replaced this one. Kept in the history. */
  superseded_by?: string | null;
}

export default function CoursePayoutWorkspace({ params }: { params: Promise<{ tcId: string }> }) {
  const { tcId } = use(params);
  const { t } = useI18n();
  const { termId } = useTerm();
  const { data: tc } = useSWR<TC>(`/teaching-courses/${tcId}`);
  useTitleScope(tc ? `${courseCodeLabel(tc)} ${tc.name_th}` : undefined);
  const [showEditor, setShowEditor] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  // Every key the review/export/send-back flows can affect, so the page stays
  // consistent without a reload — including the list this page was opened from
  // and the sidebar badge, which are both derived from the same rows.
  const revalidateAll = () => {
    mutate(`/staff/courses/${tcId}/worklogs`);
    mutate(`/teaching-courses/${tcId}/approval-history`);
    // Matcher, not one exact key: the export panel reads the preview with a
    // month-scope query (?months=...) and its coverage strip from a sibling
    // key, and both change when a month is approved, edited or exported.
    mutate(key => typeof key === "string" && key.startsWith(`/exports/course/${tcId}/`));
    mutate(`/teaching-courses/${tcId}`);
    mutate(`/teaching-courses/${tcId}/submission-timeline`);
    if (termId) {
      mutate(`/submission-periods/review-queue?term_id=${termId}`);
      mutate(`/exports/summary?term_id=${termId}`);
      mutate(`/teaching-courses?term_id=${termId}`);
      mutate(`/dashboard/executive?term_id=${termId}`);
    }
  };

  return (
    <div>
      <Link
        href="/staff/payouts"
        className="mb-2 inline-flex items-center gap-1.5 text-sm text-ink-3 transition-colors hover:text-[var(--tone-brand-ink)]"
      >
        <ArrowLeft size={16} /> {t("กลับไปรายการวิชา")}
      </Link>

      <PageHeader
        title={tc ? `${courseCodeLabel(tc)} - ${tc.name_th}` : <SkelValue className="h-7 w-72 max-w-full" />}
        description={t("ตรวจรายเดือนด้านบน แล้วส่งออกด้านล่าง")}
      />

      <Panel
        data-tour="payout-grid"
        title={t("ตรวจรายเดือน")}
        description={t("แต่ละช่องคือ TA หนึ่งคนในหนึ่งเดือน กดปุ่ม “ดู” เพื่อเปิดรายการรายวัน")}
        className="mb-3"
      >
        <ReviewGrid tcId={tcId} onChanged={revalidateAll} />
      </Panel>

      <div className="mb-3"><CourseApprovalHistory tcId={tcId} /></div>

      <Panel data-tour="payout-export" className="mb-3">
        <ExportPreviewBody key={tcId} tcId={tcId} exportedAt={tc?.exported_at} onExported={revalidateAll} />
      </Panel>

      <div data-tour="payout-extras" className="mt-3 flex flex-wrap gap-2">
        <Button variant="ghost" size="sm" onPress={() => setShowEditor(v => !v)}>
          <ClipboardEdit size={14} /> {showEditor ? t("ซ่อนบันทึกเวลา") : t("ดู/แก้ไขบันทึกเวลา")}
        </Button>
        <Button variant="ghost" size="sm" onPress={() => setShowHistory(true)}>
          <History size={14} /> {t("ประวัติการส่งออก")}
        </Button>
      </div>

      {showEditor && (
        <Panel padded={false} className="mt-2">
          <StaffWorklogEditor tcId={tcId} onDataChange={revalidateAll} />
        </Panel>
      )}

      {showHistory && <HistoryDialog tcId={tcId} onClose={() => setShowHistory(false)} />}
    </div>
  );
}

function HistoryDialog({ tcId, onClose }: { tcId: string; onClose: () => void }) {
  const { t, intl, monthName, year } = useI18n();
  const { data } = useSWR<ExportBatch[]>(`/exports/course/${tcId}/history`);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [formats, setFormats] = useState<ExportFormat[]>(["xlsx"]);

  // Re-serves the exact ZIP that export produced (ExportHandler.BatchDownload)
  // — no re-export, so it does not re-lock anything already locked.
  async function download(b: ExportBatch) {
    if (!formats.length) return;
    setDownloading(b.id);
    try {
      const blob = await api.get<Blob>(`/exports/batch/${b.id}/download?${exportFormatQuery(formats)}`);
      const url = URL.createObjectURL(blob);
      const el = document.createElement("a");
      el.href = url;
      el.download = exportFormatFilename(b.file_name || "export.zip", formats);
      el.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      notify.error(e, t("ดาวน์โหลดไม่สำเร็จ"));
    } finally {
      setDownloading(null);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t("ประวัติการส่งออก")}
      icon={<History size={20} />}
      size="xl"
      footer={<Button variant="ghost" onClick={onClose}>{t("ปิด")}</Button>}
    >
      <div className="mb-4"><ExportFormatPicker value={formats} onChange={setFormats} disabled={downloading !== null} /></div>
      {!data ? (
        <SkelRows rows={4} columns={5} />
      ) : data.length === 0 ? (
        <p className="text-sm text-muted">{t("ยังไม่เคยส่งออกวิชานี้")}</p>
      ) : (
        <div className="max-h-[28rem] overflow-y-auto overflow-x-auto rounded-lg border border-border">
          <table className="data-table w-full text-sm">
            <thead className="sticky top-0 bg-surface-secondary text-ink-2">
              <tr>
                <th className="px-3 py-2 text-left">{t("เวลา")}</th>
                <th className="px-3 py-2 text-left">{t("ผู้ส่งออก")}</th>
                <th className="px-3 py-2 text-left">{t("เดือนที่ส่งออก")}</th>
                <th className="px-3 py-2 text-left">{t("ฉบับ")}</th>
                <th className="px-3 py-2 text-right">{t("จำนวน TA")}</th>
                <th className="px-3 py-2 text-right">{t("ยอดรวม")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {data.map(b => (
                <tr key={b.id} className="border-t border-hairline">
                  <td className="px-3 py-2 tabular">{new Intl.DateTimeFormat(intl, { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "medium" }).format(new Date(b.generated_at))}</td>
                  <td className="px-3 py-2">{b.generated_by_name}</td>
                  <td className="px-3 py-2">{b.months?.length ? b.months.map(ym => `${monthName(Number(ym.slice(5, 7)), false)} ${year(Number(ym.slice(0, 4)))}`).join(", ") : t("เอกสารเดิมทั้งภาคเรียน")}</td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {(b.version ?? 1) > 1 ? (
                        <Chip tone="info">{t("ฉบับแก้ไข ครั้งที่ {n}", { n: (b.version ?? 1) - 1 })}</Chip>
                      ) : (
                        <Chip tone="neutral">{t("ฉบับแรก")}</Chip>
                      )}
                      {b.superseded_by && (
                        <Tip content={t("เดือนในเอกสารนี้ถูกส่งกลับแก้ไขและออกฉบับใหม่แทนแล้ว ใช้ฉบับใหม่ในการเบิกจ่าย")}>
                          <span><Chip tone="warn">{t("ถูกแทนที่แล้ว")}</Chip></span>
                        </Tip>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right tabular">{b.ta_count}</td>
                  <td className="px-3 py-2 text-right tabular">{b.total_baht.toLocaleString()}</td>
                  <td className="px-3 py-2 text-right">
                    {/* Whether a re-download actually succeeds depends on
                        server-side file retention (older rows may predate
                        it) — resolved by trying, with a clear error toast
                        on failure, rather than guessing client-side. */}
                    <button
                      type="button"
                      onClick={() => void download(b)}
                      disabled={downloading !== null || !formats.length}
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 text-xs text-ink-2 transition-colors hover:border-brand hover:text-brand disabled:opacity-40"
                    >
                      <Download size={12} />
                      {downloading === b.id ? t("กำลังดาวน์โหลด…") : t("ดาวน์โหลด")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
