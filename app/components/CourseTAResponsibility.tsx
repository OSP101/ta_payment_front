"use client";
import { useI18n } from "../lib/i18n/client";
import { Alert } from "./ui";

export interface TACourseResponsibility {
  can_manage_ta?: boolean;
  lecturers?: { id: string; first_name: string; last_name: string; is_primary: boolean }[];
}

export function CourseTAResponsibility({ course }: { course?: TACourseResponsibility }) {
  const { t } = useI18n();
  if (!course) return null;
  const primary = course.lecturers?.filter(l => l.is_primary) ?? [];
  return <div className="mb-4"><Alert
    status={primary.length === 1 ? "accent" : "warning"}
    title={primary.length === 1
      ? t("ผู้รับผิดชอบอนุมัติ TA: {name}", { name: `${primary[0].first_name} ${primary[0].last_name}` })
      : t("ยังไม่ได้กำหนดผู้รับผิดชอบอนุมัติ TA ที่ชัดเจน")}
    description={course.can_manage_ta
      ? t("อาจารย์หลักจัดการคำขอ TA และอนุมัติเวลา ผู้สอนร่วมดูข้อมูลและประวัติเดียวกัน เจ้าหน้าที่เปลี่ยนผู้รับผิดชอบได้")
      : t("คุณดูคำขอ TA บันทึกเวลา และประวัติได้ กรุณาติดต่ออาจารย์หลักเพื่อดำเนินการ หรือเจ้าหน้าที่หากต้องเปลี่ยนผู้รับผิดชอบ")}
  /></div>;
}
