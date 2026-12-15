export type RoleId = "ceo" | "employee";
export interface AppUser {
  id: string; login_code: string; full_name: string; email: string | null; phone: string | null;
  role_id: RoleId; branch_id: string; active: boolean; last_login_at: string | null; created_at: string;
}
export interface BusinessInfo {
  business_name: string; short_name: string; tagline: string | null; phone: string | null; whatsapp: string | null;
  email: string | null; address: string | null; currency: string; timezone: string; receipt_footer: string | null;
  allow_pay_on_delivery: boolean; default_delivery_fee: number; session_idle_minutes: number;
}
export interface PermRow { key: string; module: string; label: string; description: string | null; sensitive: boolean; role_default: boolean; override: boolean | null; effective: boolean }
export interface Notice { id: string; kind: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string }
export interface AuditRow { id: number; at: string; user_name: string | null; action: string; table_name: string | null; record_id: string | null; summary: string | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null }
export interface Category { id: string; parent_id: string | null; name: string; slug: string; description: string | null; active: boolean; show_online: boolean; sort_order: number }
export interface Branch { id: string; code: string; name: string; address: string | null; phone: string | null; is_main: boolean; active: boolean }
