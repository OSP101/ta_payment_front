"use client";

import useSWR from "swr";
import type { Me } from "../../lib/api";
import { requiresClassSchedule } from "../../lib/studyLevel";
import { msg } from "../../lib/i18n/core";
import TourLauncher from "../../lib/tour/TourLauncher";
import { TA_TOURS } from "./definitions";

/** TA-area wrapper around the shared tour launcher (see app/lib/tour/). */
export default function TaTourLauncher() {
  const { data: me } = useSWR<Me>("/me");
  const tours = requiresClassSchedule(me?.study_level) ? TA_TOURS : TA_TOURS
    .filter(tour => tour.key !== "ta-schedule")
    .map(tour => tour.key !== "ta-home" ? tour : {
      ...tour,
      steps: tour.steps.map((step, index) => index !== 1 && index !== 2 ? step : {
        ...step,
        popover: { ...step.popover, description: index === 1
          ? msg("เริ่มจากส่งเอกสารให้ครบ จากนั้นลงเวลาปฏิบัติงานและส่งอนุมัติให้อาจารย์ทุกเดือน นักศึกษาปริญญาโท–เอกไม่ต้องกรอกตารางเรียน")
          : msg("ส่งเอกสารให้ครบเพื่อเตรียมพร้อมใช้งาน เมื่อเจ้าหน้าที่อนุมัติเอกสารแล้วจึงจะลงเวลาปฏิบัติงานได้") },
      }),
    });
  return <TourLauncher tours={tours} autoStartKey="ta-home" />;
}
