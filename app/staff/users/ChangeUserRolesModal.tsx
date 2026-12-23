"use client";

import { useState } from "react";
import useSWR from "swr";
import { api } from "../../lib/api";
import { useI18n, msg } from "../../lib/i18n/client";
import { notify } from "../../lib/notify";
import { Alert, Button, FieldGroup, Modal, TextArea } from "../../components/ui";
import TotpField from "../../components/TotpField";

export interface RoleChangeContext {
  roles: string[];
  is_active: boolean;
  active_admin_count: number;
  blockers: Record<string, string[]>;
}

const roles = [
  { id: "admin", label: msg("ผู้ดูแลระบบ"), description: msg("จัดการบัญชี สิทธิ์ และการตั้งค่าระบบ") },
  { id: "staff", label: msg("เจ้าหน้าที่"), description: msg("ตรวจสอบข้อมูลและดำเนินการเบิกจ่าย") },
  { id: "lecturer", label: msg("อาจารย์"), description: msg("จัดการรายวิชาและอนุมัติงานผู้ช่วยสอนที่รับผิดชอบ") },
  { id: "ta", label: msg("ผู้ช่วยสอน"), description: msg("บันทึกงานและติดตามค่าตอบแทนของตนเอง") },
];

export default function ChangeUserRolesModal({ user, onClose, onSaved }: {
  user: { id: string; first_name: string; last_name: string; is_active: boolean };
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  // Fetch the exact account before editing; the paginated list may be stale.
  const { data: liveData, error, isLoading } = useSWR<RoleChangeContext>(`/users/${user.id}/role-change`);
  const [reviewed, setReviewed] = useState<RoleChangeContext | null>(null);
  // Freeze the reviewed roles once editing starts. A background refresh must
  // not silently replace expected_roles and permit overwriting another edit.
  const data = reviewed ?? liveData;
  const [picked, setPicked] = useState<string[] | null>(null);
  const [reason, setReason] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const selected = picked ?? data?.roles ?? [];
  const removed = (data?.roles ?? []).filter(role => !selected.includes(role));
  const added = selected.filter(role => !data?.roles.includes(role));
  const lastAdmin = !!data && data.is_active && data.roles.includes("admin") && data.active_admin_count <= 1;
  const blockers = removed.flatMap(role => data?.blockers[role] ?? []);
  const blocked = (lastAdmin && removed.includes("admin")) || blockers.length > 0;
  const label = (role: string) => t(roles.find(r => r.id === role)?.label ?? role);
  const canSubmit = !!data && !error && !blocked && data.is_active && selected.length > 0 &&
    (removed.length > 0 || added.length > 0) && Array.from(reason.trim()).length >= 5 && /^\d{6}$/.test(code);

  async function submit() {
    if (!canSubmit || pending || !data) return;
    setPending(true); setErr(null);
    try {
      await api.post(`/users/${user.id}/roles`, { roles: selected, expected_roles: data.roles, reason: reason.trim(), code });
      onSaved();
      notify.success(t("เปลี่ยนสิทธิ์เรียบร้อยแล้ว ผู้ใช้งานต้องเข้าสู่ระบบใหม่"));
      onClose();
    } catch (e) {
      setErr((e as Error).message);
      setCode("");
    } finally { setPending(false); }
  }

  return (
    <Modal open title={t("เปลี่ยนสิทธิ์การใช้งาน")} size="md" onClose={() => { if (!pending) onClose(); }}
      footer={<>
        <Button variant="ghost" disabled={pending} onClick={onClose}>{t("ยกเลิก")}</Button>
        <Button variant="primary" disabled={pending || !canSubmit} isPending={pending} onClick={submit}>{t("ยืนยันเปลี่ยนสิทธิ์")}</Button>
      </>}>
      <div className="space-y-4">
        <p className="font-medium">{user.first_name} {user.last_name}</p>
        {isLoading && <p role="status">{t("กำลังโหลดสิทธิ์ปัจจุบัน")}</p>}
        {error && <Alert status="danger" title={t("โหลดสิทธิ์ไม่สำเร็จ")} description={(error as Error).message} />}
        {data && <>
          <p className="text-sm">{t("สิทธิ์ปัจจุบัน")}: {data.roles.map(label).join(", ")}</p>
          {lastAdmin && <Alert status="warning" title={t("บัญชีนี้เป็นผู้ดูแลระบบที่ใช้งานอยู่คนสุดท้าย")}
            description={t("ต้องคงสิทธิ์ผู้ดูแลระบบไว้ กรุณาเพิ่มผู้ดูแลระบบอีกคนก่อนถอดสิทธิ์ ปิดใช้งาน หรือลบบัญชีนี้")} />}
          {!data.is_active && <Alert status="warning" title={t("กรุณาเปิดใช้งานบัญชีก่อนเปลี่ยนสิทธิ์")} />}
          <fieldset disabled={pending || !data.is_active} className="space-y-2">
            <legend className="mb-2 text-sm font-medium">{t("สิทธิ์ใหม่ (เลือกอย่างน้อย 1 บทบาท)")}</legend>
            {roles.map(role => <label key={role.id} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
              <input type="checkbox" className="mt-1 size-4" checked={selected.includes(role.id)}
                disabled={role.id === "admin" && lastAdmin}
                onChange={e => { setReviewed(data); setPicked(e.target.checked ? [...selected, role.id] : selected.filter(r => r !== role.id)); }} />
              <span><span className="text-sm font-medium">{t(role.label)}</span><span className="block text-xs text-muted">{t(role.description)}</span></span>
            </label>)}
          </fieldset>
          {(added.length > 0 || removed.length > 0) && <div className="rounded-lg bg-surface-secondary p-3 text-sm" aria-live="polite">
            {added.length > 0 && <p>{t("เพิ่มสิทธิ์")}: {added.map(label).join(", ")}</p>}
            {removed.length > 0 && <p>{t("ถอดสิทธิ์")}: {removed.map(label).join(", ")}</p>}
          </div>}
          {blockers.map(message => <Alert key={message} status="warning" title={t(message)} />)}
          <p className="text-sm text-muted">{t("ประวัติงานและเอกสารเดิมยังผูกกับบัญชีนี้ การเปลี่ยนสิทธิ์จะยกเลิกการเข้าสู่ระบบเดิมทั้งหมด ผู้ใช้งานต้องเข้าสู่ระบบใหม่")}</p>
          <FieldGroup label={t("เหตุผลในการเปลี่ยนสิทธิ์")}>
            <TextArea aria-label={t("เหตุผลในการเปลี่ยนสิทธิ์")} value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} disabled={pending} />
          </FieldGroup>
          <TotpField label={t("รหัส TOTP 6 หลักของผู้ดูแลระบบ")} value={code} onChange={setCode} isDisabled={pending} />
        </>}
        {err && <Alert status="danger" title={t("เปลี่ยนสิทธิ์ไม่สำเร็จ")} description={err} />}
      </div>
    </Modal>
  );
}
