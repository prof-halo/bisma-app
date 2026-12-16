export type RoleId = "admin" | "ceo" | "employee";
export const roleLabel = (r: string) => (r === "admin" ? "Administrator" : r === "ceo" ? "CEO" : "Employee");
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
export type StockStatus = "in_stock" | "low" | "critical" | "out_of_stock";
export interface InventoryItem {
  variant_id: string; product_id: string; product_sku: string; sku: string; product_name: string; variant_name: string; is_default: boolean;
  brand: string | null; category_id: string; category_name: string; subcategory_id: string | null; subcategory_name: string | null; supplier_id: string | null;
  size: string | null; colour: string | null; age_group: string | null; variant_type: string | null; barcode: string | null;
  retail_price: number; wholesale_price: number | null; min_stock: number; expiry_date: string | null; active: boolean; show_online: boolean;
  on_hand: number; reserved: number; damaged: number; available: number; stock_status: StockStatus; image_path: string | null; updated_at: string; deleted?: boolean;
}
export interface Product {
  id: string; sku: string; name: string; category_id: string; subcategory_id: string | null; brand: string | null; description: string | null;
  supplier_id: string | null; tracks_expiry: boolean; active: boolean; show_online: boolean; created_at: string; updated_at: string;
  deleted_at?: string | null; delete_reason?: string | null;
}
export interface Variant {
  id: string; product_id: string; sku: string; name: string; size: string | null; colour: string | null; age_group: string | null; variant_type: string | null;
  barcode: string | null; retail_price: number; wholesale_price: number | null; min_stock: number; expiry_date: string | null; is_default: boolean; active: boolean; sort_order: number;
}
export interface ProductImage { id: string; product_id: string; variant_id: string | null; storage_path: string; is_primary: boolean; sort_order: number }
export interface Movement {
  id: string; movement_no: string; variant_id: string; product_id: string; movement_type: string; prev_on_hand: number; qty_change: number; new_on_hand: number;
  reserved_change: number; new_reserved: number; damaged_change: number; new_damaged: number; reference_type: string; reference_no: string; reason: string | null;
  created_by_name: string | null; created_at: string;
}
export interface Adjustment {
  id: string; adjustment_no: string; variant_id: string; kind: string; quantity: number; reason: string; status: "pending" | "approved" | "rejected";
  requested_by_name: string | null; requested_at: string; decided_at: string | null; decision_note: string | null;
}
