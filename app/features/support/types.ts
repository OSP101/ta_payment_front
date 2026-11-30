import { msg } from "../../lib/i18n/core";

export interface SupportMeta { desk: boolean; admin: boolean }
export interface Ticket { category: string; priority: string; id: string; requester_id: string; requester: string; title: string; context_path: string; status: string; assignee_id: string | null; assignee: string; updated_at: string; preview: string; unread: number }
export interface Attachment { id: string; filename: string; mime: string; size: number }
export interface Reply { id: string; sender: string; body: string; deleted: boolean }
export interface Reaction { emoji: string; count: number; mine: boolean }
export interface Message { advice?: Advice; reply_to_id?: string; reply?: Reply; edited_at?: string; deleted_at?: string; revision?: number; change_seq?: number; reactions?: Reaction[]; id: string; ticket_id: string; sender_id: string; sender: string; client_id: string; seq: number; body: string; internal: boolean; created_at: string; attachments: Attachment[] }
export interface MessagePage { messages: Message[]; has_more: boolean; peer_read: number; sync_cursor?: number }
export interface PendingMessage extends Message { delivery: "sending" | "failed"; error?: string }
export interface Draft { advice?: Advice; reply?: Message; body: string; attachments: Attachment[] }
export const statuses: Record<string, string> = { new: msg("เข้าใหม่"), working: msg("กำลังดำเนินการ"), waiting: msg("รอข้อมูลผู้แจ้ง"), resolved: msg("เสนอวิธีแก้แล้ว"), closed: msg("ปิดเรื่อง") };
export interface AdviceStep { title: string; body: string; path: string }
export interface ArticleContent { title: string; summary: string; category: string; audience: "public" | "desk"; steps: AdviceStep[]; guide_path: string; owner: string; review_on: string; causes: string; verification: string; escalation: string }
export interface Article { id: string; content: ArticleContent; revision: number; published_revision?: number; published_at?: string; archived_at?: string; has_draft: boolean }
export interface ArticlePage { articles: Article[]; next: string }
export interface Advice extends ArticleContent { article_id: string; version: number }
