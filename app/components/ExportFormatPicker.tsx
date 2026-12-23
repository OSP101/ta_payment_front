"use client";
import { useI18n } from "../lib/i18n/client";

export type ExportFormat = "xlsx" | "docx";
export function exportFormatQuery(formats: ExportFormat[]) {
  return `formats=${encodeURIComponent(formats.join(","))}`;
}
export function exportFormatFilename(name: string, formats: ExportFormat[]) {
  if (!formats.includes("docx")) return name;
  return name.replace(/\.zip$/i, formats.includes("xlsx") ? "-xlsx-docx.zip" : "-docx.zip");
}
export default function ExportFormatPicker({ value, onChange, disabled = false }: {
  value: ExportFormat[]; onChange: (formats: ExportFormat[]) => void; disabled?: boolean;
}) {
  const { t } = useI18n();
  return <fieldset disabled={disabled} className="space-y-2">
    <legend className="mb-2 text-sm font-medium">{t("รูปแบบเอกสารที่ต้องการ")}</legend>
    <div className="flex flex-wrap gap-x-6 gap-y-3">
      {(["xlsx", "docx"] as const).map(format => <label key={format} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-brand" checked={value.includes(format)} onChange={e => onChange(e.target.checked ? [...value, format] : value.filter(f => f !== format))} />
        {format === "xlsx" ? "Excel (.xlsx)" : "Word (.docx)"}
      </label>)}
    </div>
    <p className={`text-xs ${value.length ? "text-muted" : "text-danger-soft-foreground"}`} role={value.length ? undefined : "alert"}>
      {value.length ? t("เลือกได้ทั้งสองแบบ เอกสาร Word ใช้ข้อมูลและยอดเดียวกับ Excel และแก้ไขข้อความได้") : t("กรุณาเลือกรูปแบบเอกสารอย่างน้อยหนึ่งแบบ")}
    </p>
  </fieldset>;
}
