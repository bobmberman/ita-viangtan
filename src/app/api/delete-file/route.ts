import { NextResponse } from "next/server";
import { AuthError, getAdminDb, verifyRequestUser } from "@/lib/firebaseAdmin";
import { deleteFileFromDrive } from "@/lib/googleDrive";
import type { DeleteFileResponse } from "@/types/ita";

function fail(error: string, status: number) {
  return NextResponse.json<DeleteFileResponse>({ success: false, error }, { status });
}

/**
 * POST /api/delete-file
 * JSON: { driveFileId: string, itemId?: string }
 * Header: Authorization: Bearer <Firebase ID Token>
 */
export async function POST(request: Request) {
  try {
    const { user } = await verifyRequestUser(request);

    let body: { driveFileId?: string; itemId?: string; department?: string };
    try {
      body = await request.json();
    } catch {
      return fail("รูปแบบข้อมูลไม่ถูกต้อง", 400);
    }

    const driveFileId = String(body.driveFileId || "").trim();
    if (!driveFileId || !/^[A-Za-z0-9_-]+$/.test(driveFileId)) {
      return fail("driveFileId ไม่ถูกต้อง", 400);
    }

    if (user.role !== "SUPER_ADMIN") {
      let targetDept = String(body.department || "");
      if (body.itemId) {
        const snap = await getAdminDb().collection("ita_items").doc(body.itemId).get();
        if (snap.exists) targetDept = String(snap.data()?.department || "");
      }
      if (!targetDept || targetDept !== user.department) {
        return fail("คุณไม่มีสิทธิ์ลบหลักฐานในข้อของกองอื่น", 403);
      }
    }

    await deleteFileFromDrive(driveFileId);
    return NextResponse.json<DeleteFileResponse>({ success: true });
  } catch (err) {
    if (err instanceof AuthError) return fail(err.message, err.status);
    console.error("[api/delete-file]", err);
    const message = err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการลบไฟล์";
    return fail(message, 500);
  }
}
