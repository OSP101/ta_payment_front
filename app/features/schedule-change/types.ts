import type { Block } from "../../components/ScheduleGrid";
export interface ScheduleChange {
 id: string; requester_id: string; term_id: string; ticket_id: string;
 course_code: string; action: "edit" | "delete"; reason: string;
 original_blocks: Block[]; proposed_blocks: Block[]; evidence_id: string;
 status: "pending" | "approved" | "rejected" | "cancelled";
 decision_reason: string; change_lock_reason?: string;
}
export interface ChangeAccess {
 appointment_issued: boolean; can_request_change: boolean; can_cancel_change?: boolean; change_lock_reason: string;
}
