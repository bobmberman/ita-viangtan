import { NextResponse } from "next/server";
import { AuthError, verifyRequestUser } from "@/lib/firebaseAdmin";
import { isGeminiConfigured, parseItaFromText, scanWithGemini } from "@/lib/itaScanner";
import type { ScanDocumentResponse } from "@/types/ita";

const BINARY_MIME = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const TEXT_MIME = new Set(["text/plain", "text/csv", "application/csv", "text/markdown"]);

const MAX_SCAN_BYTES = Number(process.env.SCAN_MAX_BYTES || 4.5 * 1024 * 1024);

function fail(error: string, status: number) {
  return NextResponse.json<ScanDocumentResponse>({ success: false, error }, { status });
}

/**
 * POST /api/scan-ita
 * multipart/form-data: file?(PDF/JPG/PNG/WEBP/TXT/CSV), rawText?(string), preferMode?("auto" | "text")
 * Header: Authorization: Bearer <Firebase ID Token> (เฉพาะ SUPER_ADMIN)
 */
export async function POST(request: Request) {
  try {
    const { user } = await verifyRequestUser(request);
    if (user.role !== "SUPER_ADMIN") {
      return fail("เฉพาะผู้ดูแลระบบ (SUPER_ADMIN) เท่านั้นที่สแกนนำเข้าหัวข้อได้", 403);
    }

    const form = await request.formData();
    const file = form.get("file");
    const rawText = String(form.get("rawText") || "").trim();
    const preferMode = String(form.get("preferMode") || "auto").trim();

    const hasFile = file instanceof File && file.size > 0;
    if (!hasFile && !rawText) {
      return fail("กรุณาแนบไฟล์เอกสาร หรือวางข้อความที่ต้องการสแกน", 400);
    }

    if (hasFile) {
      if (file.size > MAX_SCAN_BYTES) {
        return fail(
          `ไฟล์มีขนาดใหญ่เกิน ${(MAX_SCAN_BYTES / 1024 / 1024).toFixed(1)} MB (แนะนำแบ่งไฟล์ PDF เฉพาะหน้าตาราง OIT หรือวางข้อความแทน)`,
          413
        );
      }

      const isTextFile =
        TEXT_MIME.has(file.type) || /\.(txt|csv|md)$/i.test(file.name);

      if (isTextFile) {
        const textContent = (await file.text()).trim();
        if (!textContent) return fail("ไฟล์ข้อความว่างเปล่า", 400);

        const result =
          preferMode !== "text" && isGeminiConfigured()
            ? await scanWithGemini({ rawText: textContent })
            : parseItaFromText(textContent);

        if (result.items.length === 0) {
          return fail("ไม่พบหัวข้อ O-Item (เช่น O1, O2) ในไฟล์นี้ กรุณาตรวจสอบรูปแบบข้อความ", 422);
        }
        return NextResponse.json<ScanDocumentResponse>({ success: true, ...result });
      }

      if (!BINARY_MIME.has(file.type)) {
        return fail("รองรับเฉพาะไฟล์ PDF, รูปภาพ (JPG, PNG, WEBP) หรือไฟล์ข้อความ (TXT, CSV)", 415);
      }

      if (!isGeminiConfigured()) {
        return fail(
          "ยังไม่ได้ตั้งค่า GEMINI_API_KEY ใน .env.local สำหรับสแกนไฟล์ PDF/รูปภาพ — คุณสามารถสร้างคีย์ฟรีได้ที่ https://aistudio.google.com/apikey หรือสลับไปใช้แท็บ \"วางข้อความ (Copy-Paste)\" ได้ทันทีโดยไม่ต้องใช้ API Key",
          503
        );
      }

      const buffer = Buffer.from(await file.arrayBuffer());
      const result = await scanWithGemini({
        file: { buffer, mimeType: file.type },
        rawText: rawText || undefined,
      });

      if (result.items.length === 0) {
        return fail("AI ไม่พบรายการหัวข้อ O-Item ในเอกสารนี้ กรุณาลองเลือกหน้าที่แสดงตาราง OIT โดยตรง", 422);
      }
      return NextResponse.json<ScanDocumentResponse>({ success: true, ...result });
    }

    // โหมดวางข้อความ (rawText)
    const result =
      preferMode !== "text" && isGeminiConfigured()
        ? await scanWithGemini({ rawText })
        : parseItaFromText(rawText);

    if (result.items.length === 0) {
      return fail(
        "ไม่พบหัวข้อรูปแบบ O1, O2 ในข้อความที่วาง กรุณาตรวจสอบให้มีรหัสข้อนำหน้า เช่น \"O1 โครงสร้าง\"",
        422
      );
    }

    return NextResponse.json<ScanDocumentResponse>({ success: true, ...result });
  } catch (err) {
    if (err instanceof AuthError) return fail(err.message, err.status);
    console.error("[api/scan-ita]", err);
    const message = err instanceof Error ? err.message : "เกิดข้อผิดพลาดในการสแกนเอกสาร";
    return fail(message, 500);
  }
}
