/**
 * TypeScript Interfaces ทั้งหมดของระบบ ITA เทศบาลตำบลเวียงตาล
 * อ้างอิงโครงสร้าง Firestore Schema ตาม BLUEPRINT.md หัวข้อที่ 4
 */

export type UserRole = "SUPER_ADMIN" | "STAFF";

export type ItemStatus = "PUBLISHED" | "PENDING";

export type EvidenceType = "DRIVE_FILE" | "URL";

/** รายชื่อกองที่รับผิดชอบ */
export const DEPARTMENTS = [
  "สำนักปลัด",
  "กองคลัง",
  "กองช่าง",
  "กองการศึกษา",
] as const;

export type Department = (typeof DEPARTMENTS)[number] | string;

/** users/{uid} */
export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  department: Department;
}

/** fiscal_years/{yearId} เช่น "2569" */
export interface FiscalYear {
  id: string;
  year: string;
  title: string;
  isActive: boolean;
  createdAt: number | null; // epoch ms (แปลงจาก Firestore Timestamp)
}

/** indicators/{indicatorId} หมวดหมู่ตัวชี้วัดหลัก */
export interface Indicator {
  id: string;
  fiscalYear: string;
  code: string; // เช่น "ตัวชี้วัดที่ 9"
  title: string; // เช่น "การเปิดเผยข้อมูล"
  sortOrder: number;
}

/** หลักฐานแต่ละรายการภายใน ita_items.evidences */
export interface Evidence {
  id: string;
  label: string;
  type: EvidenceType;
  url: string;
  driveFileId?: string;
  fileName?: string;
  createdAt: string; // ISO string
}

/** ita_items/{itemId} หัวข้อย่อย O1 - O43 */
export interface ItaItem {
  id: string;
  fiscalYear: string;
  indicatorId: string;
  itemCode: string; // เช่น "O1"
  title: string;
  description: string;
  department: Department;
  status: ItemStatus;
  sortOrder: number;
  /** ข้อมูลพื้นฐาน/ถาวรที่สามารถดึงหลักฐานไปใช้ต่อในปีงบประมาณถัดไปได้อัตโนมัติ */
  reusable?: boolean;
  updatedAt: number | null; // epoch ms
  updatedBy: string;
  evidences: Evidence[];
}

/** ข้อมูลสำหรับบันทึก (ไม่มี id) */
export type ItaItemInput = Omit<ItaItem, "id" | "updatedAt">;

/** ผลลัพธ์จาก /api/upload */
export interface UploadResponse {
  success: boolean;
  driveFileId?: string;
  fileName?: string;
  url?: string;
  error?: string;
}

/** ผลลัพธ์จาก /api/delete-file */
export interface DeleteFileResponse {
  success: boolean;
  error?: string;
}

/** หมวดหมู่ตัวชี้วัดที่สแกนได้จากเอกสาร */
export interface ScannedIndicator {
  key: string;
  code: string;
  title: string;
  sortOrder: number;
}

/** หัวข้อ O-Item ที่สแกนได้จากเอกสาร */
export interface ScannedItem {
  itemCode: string;
  indicatorKey: string;
  title: string;
  description: string;
  department: Department;
  sortOrder: number;
}

/** ผลลัพธ์จาก /api/scan-ita */
export interface ScanDocumentResponse {
  success: boolean;
  mode?: "GEMINI" | "TEXT_PARSER";
  indicators?: ScannedIndicator[];
  items?: ScannedItem[];
  warnings?: string[];
  error?: string;
}

/** ผลลัพธ์จาก /api/admin/users */
export interface AdminUsersListResponse {
  success: boolean;
  users?: AppUser[];
  error?: string;
}

export interface AdminUserMutationResponse {
  success: boolean;
  user?: AppUser;
  error?: string;
}

/** สถิติความครบถ้วน */
export interface ProgressStats {
  total: number;
  published: number;
  pending: number;
  percent: number;
}

export function computeProgress(items: Pick<ItaItem, "status">[]): ProgressStats {
  const total = items.length;
  const published = items.filter((i) => i.status === "PUBLISHED").length;
  return {
    total,
    published,
    pending: total - published,
    percent: total === 0 ? 0 : Math.round((published / total) * 100),
  };
}

/** เรียงรหัสข้อแบบธรรมชาติ เช่น O2 ก่อน O10 */
export function compareItemCode(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

const ANNUAL_KEYWORDS =
  /ประจำปี|รอบ\s*6\s*เดือน|รายเดือน|สขร|สถิติ|งบประมาณ|จัดซื้อจัดจ้าง|จัดหาพัสดุ|รายงานผล|รายงานจัดซื้อ|รายงานรับ|ความก้าวหน้า|ปีที่ผ่านมา|ประเมินความเสี่ยง|ความพึงพอใจ|ประชาคม|การมีส่วนร่วม|กิจกรรม|25\d{2}/;

const REUSABLE_KEYWORDS =
  /โครงสร้าง|ผู้บริหาร|อำนาจหน้าที่|ข้อมูลการติดต่อ|กฎหมาย|q&a|ถาม-ตอบ|social\s*network|ข่าวประชาสัมพันธ์|แผนยุทธศาสตร์|แผนพัฒนาท้องถิ่น|แผนพัฒนาหน่วยงาน|คู่มือ|มาตรฐานการปฏิบัติงาน|มาตรฐานการให้บริการ|e-service|บริการออนไลน์|แนวปฏิบัติ|แนวทางจัดการเรื่องร้องเรียน|ช่องทาง|หลักเกณฑ์|นโยบายการบริหารทรัพยากรบุคคล|จริยธรรม/;

/**
 * ตรวจสอบว่าหัวข้อ ITA นี้เป็นข้อมูลพื้นฐาน/ข้อมูลถาวรที่สามารถดึงหลักฐานจากปีเดิมมาใช้ต่อได้หรือไม่
 * - หากผู้ใช้ตั้งค่า item.reusable ไว้ชัดเจน จะยึดตามค่านั้นก่อน
 * - หากยังไม่ได้ตั้งค่า จะวิเคราะห์จากชื่อหัวข้อเป็นหลัก (ป้องกันคำในคำอธิบายที่ AI สร้างทำให้เพี้ยน)
 */
export function isReusableItem(
  item: Pick<ItaItem, "title" | "description" | "reusable">
): boolean {
  if (typeof item.reusable === "boolean") return item.reusable;
  const titleText = item.title.toLowerCase();
  if (ANNUAL_KEYWORDS.test(titleText)) return false;
  if (REUSABLE_KEYWORDS.test(titleText)) return true;
  const descText = (item.description || "").toLowerCase();
  if (ANNUAL_KEYWORDS.test(descText)) return false;
  return REUSABLE_KEYWORDS.test(descText);
}

/** แปลงชื่อหัวข้อเพื่อจับคู่ข้ามปีแม้เลขข้อ O-Item เปลี่ยน */
export function normalizeTitleKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/[\s\-–—.:/]+/g, "")
    .trim();
}
