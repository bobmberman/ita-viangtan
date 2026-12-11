/**
 * Google Drive API ผ่าน Service Account
 * - อัปโหลดไฟล์ไปยังโฟลเดอร์ ITA และเปิดสิทธิ์ anyone (reader) อัตโนมัติ
 * - ลบไฟล์ออกจาก Drive
 */
import "server-only";
import { Readable } from "node:stream";
import { google, type drive_v3 } from "googleapis";

function normalizePrivateKey(key?: string): string | undefined {
  if (!key) return undefined;
  return key.replace(/^"|"$/g, "").replace(/\\n/g, "\n");
}

let _drive: drive_v3.Drive | null = null;

export function getDrive(): drive_v3.Drive {
  if (_drive) return _drive;

  const clientEmail = process.env.GOOGLE_CLIENT_EMAIL;
  const privateKey = normalizePrivateKey(process.env.GOOGLE_PRIVATE_KEY);
  if (!clientEmail || !privateKey) {
    throw new Error(
      "ยังไม่ได้ตั้งค่า Google Service Account — ต้องกำหนด GOOGLE_CLIENT_EMAIL และ GOOGLE_PRIVATE_KEY"
    );
  }

  const auth = new google.auth.JWT({
    email: clientEmail,
    key: privateKey,
    scopes: ["https://www.googleapis.com/auth/drive"],
  });

  _drive = google.drive({ version: "v3", auth });
  return _drive;
}

export function getItaFolderId(): string {
  const id = process.env.GOOGLE_DRIVE_ITA_FOLDER_ID;
  if (!id) throw new Error("ยังไม่ได้ตั้งค่า GOOGLE_DRIVE_ITA_FOLDER_ID");
  return id;
}

/** ตัดอักขระที่ไม่ปลอดภัยสำหรับชื่อไฟล์ */
export function sanitizeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, " ").trim();
}

/** ตั้งชื่อไฟล์รูปแบบ [ปีงบประมาณ-รหัสข้อ]_ชื่อไฟล์เดิม */
export function buildDriveFileName(fiscalYear: string, itemCode: string, original: string): string {
  return `[${sanitizeFileName(fiscalYear)}-${sanitizeFileName(itemCode)}]_${sanitizeFileName(original)}`;
}

export interface UploadedDriveFile {
  id: string;
  name: string;
  webViewLink: string;
}

export async function uploadFileToDrive(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
}): Promise<UploadedDriveFile> {
  const drive = getDrive();
  const folderId = getItaFolderId();

  const created = await drive.files.create({
    requestBody: {
      name: params.fileName,
      parents: [folderId],
    },
    media: {
      mimeType: params.mimeType,
      body: Readable.from(params.buffer),
    },
    fields: "id, name, webViewLink",
    supportsAllDrives: true,
  });

  const id = created.data.id;
  if (!id) throw new Error("Google Drive ไม่ส่งคืน File ID");

  // เปิดสิทธิ์ให้ทุกคนที่มีลิงก์อ่านได้ (กรรมการ ป.ป.ช. เปิดดูได้ทันที)
  await drive.permissions.create({
    fileId: id,
    requestBody: { role: "reader", type: "anyone" },
    supportsAllDrives: true,
  });

  return {
    id,
    name: created.data.name || params.fileName,
    webViewLink: created.data.webViewLink || `https://drive.google.com/file/d/${id}/view`,
  };
}

export async function deleteFileFromDrive(fileId: string): Promise<void> {
  const drive = getDrive();
  try {
    await drive.files.delete({ fileId, supportsAllDrives: true });
  } catch (err: unknown) {
    // ถ้าไฟล์ถูกลบไปแล้ว (404) ให้ถือว่าสำเร็จ
    const e = err as { code?: number | string; status?: number; response?: { status?: number } };
    if (Number(e?.code) === 404 || e?.status === 404 || e?.response?.status === 404) return;
    throw err;
  }
}
