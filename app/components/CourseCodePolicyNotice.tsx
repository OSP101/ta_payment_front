"use client";
import { Alert, Button } from "./ui";
import { useI18n } from "@/app/lib/i18n/client";
import type { useCourseCodePolicy } from "./useCourseCodePolicy";
export default function CourseCodePolicyNotice({ policy }: { policy: ReturnType<typeof useCourseCodePolicy> }) {
 const { t } = useI18n();
 if (policy.error) return <div className="space-y-2 mb-3"><Alert status="danger" title={t("โหลดเงื่อนไขรหัสวิชาไม่สำเร็จ")} /><Button onClick={() => void policy.mutate()}>{t("ลองใหม่")}</Button></div>;
 if (!policy.data) return <p role="status" className="text-sm text-muted mb-3">{t("กำลังโหลดเงื่อนไขรหัสวิชา")}</p>;
 return null;
}
