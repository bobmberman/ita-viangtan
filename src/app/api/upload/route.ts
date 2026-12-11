import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestUser } from "@/lib/firebaseAdmin";
import { buildDriveFileName, uploadFileToDrive } from "@/lib/googleDrive";
import type { UploadResponse } from "@/types/ita";

// หมายเหตุ: เปิด Cache Components อยู่ จึงห้ามใช้ export runtime/dynamic (POST ทำงานตอน request เสมอ)

const ALLOWED_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

// หมายเหตุ: Vercel จำกัดขนาด Request Body ของ Serverless Function ไว้ราว 4.5MB
const MAX_SIZE_BYTES = Number(process.env.UPLOAD_MAX_BYTES || 4.5 * 1024 * 1024);

function fail(error: string, status: number) {
  return NextResponse.json<UploadResponse>({ success: false, error }, { status });
}

/**
 * POST /api/upload
 * multipart/form-data: file, fiscalYear, itemCode, department, itemId?(ถ้ามี)
 * Header: Authorization: Bearer <Firebase ID Token>
 */
export async function POST(request: Request) {
  try {
    const { user } = await verifyRequestUser(request);

    const form = await request.formData();
    const file = form.get("file");
    const fiscalYear = String(form.get("fiscalYear") || "").trim();
    const itemCode = String(form.get("itemCode") || "").trim();
    const department = String(form.get("department") || "").trim();
    const itemId = String(form.get("itemId") || "").trim();

    if (!(file instanceof File)) return fail("ไม่พบไฟล์ที่อัปโหลด", 400);
    if (!fiscalYear || !itemCode) return fail("ต้องระบุปีงบประมาณและรหัสข้อ", 400);
    if (!ALLOWED_MIME.has(file.type)) {
      return fail("รองรับเฉพาะไฟล์ PDF หรือรูปภาพ (JPG, PNG, WEBP, GIF)", 415);
    }
    if (file.size > MAX_SIZE_BYTES) {
      return fail(`ไฟล์มีขนาดใหญ่เกิน ${(MAX_SIZE_BYTES / 1024 / 1024).toFixed(1)} MB`, 413);
    }

    // STAFF อัปโหลดได้เฉพาะข้อที่ตรงกับกองของตนเอง
    if (user.role !== "SUPER_ADMIN") {
      let targetDept = department;
      if (itemId) {
        const snap = await getAdminDb().collection("ita_items").doc(itemId).get();
        if (snap.exists) targetDept = String(snap.data()?.department || "");
      }
      if (!targetDept || targetDept !== user.department) {
        return fail("คุณไม่มีสิทธิ์แนบหลักฐานในข้อของกองอื่น", 403);
      }
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const fileName = buildDriveFileName(fiscalYear, itemCode, file.name);
    const uploaded = await uploadFileToDrive({
      buffer,
      fileName,
      mimeType: file.type,
    });

    return NextResponse.json<UploadResponse>({
      success: true,
      driveFileId: uploaded.id,
      fileName: uploaded.name,
      url: uploaded.webViewLink,
    });
  } catch (err) {
    if (err instanceof AuthError) return fail(err.message, err.status);
    console.error("[api/upload]", err);
    const message = err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการอัปโหลด";
    return fail(message, 500);
  }
}
