"use client";

import { getIdToken } from "@/lib/useAuth";
import type {
  AdminUserMutationResponse,
  AdminUsersListResponse,
  DeleteFileResponse,
  ScanDocumentResponse,
  UploadResponse,
  UserRole,
} from "@/types/ita";

/** อัปโหลดไฟล์ผ่าน /api/upload พร้อมรายงานความคืบหน้า (XHR) */
export async function uploadEvidenceFile(
  params: {
    file: File;
    fiscalYear: string;
    itemCode: string;
    department: string;
    itemId?: string;
  },
  onProgress?: (percent: number) => void
): Promise<UploadResponse> {
  const token = await getIdToken();
  const form = new FormData();
  form.append("file", params.file);
  form.append("fiscalYear", params.fiscalYear);
  form.append("itemCode", params.itemCode);
  form.append("department", params.department);
  if (params.itemId) form.append("itemId", params.itemId);

  return new Promise<UploadResponse>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/upload");
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      try {
        resolve(JSON.parse(xhr.responseText) as UploadResponse);
      } catch {
        resolve({
          success: false,
          error: xhr.status === 413 ? "ไฟล์มีขนาดใหญ่เกินกำหนด" : `อัปโหลดไม่สำเร็จ (HTTP ${xhr.status})`,
        });
      }
    };
    xhr.onerror = () => resolve({ success: false, error: "เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ" });
    xhr.send(form);
  });
}

export async function deleteDriveFile(params: {
  driveFileId: string;
  itemId?: string;
  department?: string;
}): Promise<DeleteFileResponse> {
  const token = await getIdToken();
  const res = await fetch("/api/delete-file", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(params),
  });
  try {
    return (await res.json()) as DeleteFileResponse;
  } catch {
    return { success: false, error: `ลบไฟล์ไม่สำเร็จ (HTTP ${res.status})` };
  }
}

/** สแกนเอกสาร PDF/รูปภาพ หรือข้อความผ่าน /api/scan-ita */
export async function scanItaDocument(params: {
  file?: File | null;
  rawText?: string;
  preferMode?: "auto" | "text";
}): Promise<ScanDocumentResponse> {
  const token = await getIdToken();
  const form = new FormData();
  if (params.file) form.append("file", params.file);
  if (params.rawText?.trim()) form.append("rawText", params.rawText.trim());
  if (params.preferMode) form.append("preferMode", params.preferMode);

  const res = await fetch("/api/scan-ita", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  try {
    return (await res.json()) as ScanDocumentResponse;
  } catch {
    return {
      success: false,
      error: res.status === 413 ? "ไฟล์มีขนาดใหญ่เกินกำหนด (4.5MB)" : `สแกนไม่สำเร็จ (HTTP ${res.status})`,
    };
  }
}

/* ---------------- Admin Users Management ---------------- */

export async function fetchAdminUsers(): Promise<AdminUsersListResponse> {
  const token = await getIdToken();
  const res = await fetch("/api/admin/users", {
    headers: { Authorization: `Bearer ${token}` },
  });
  try {
    return (await res.json()) as AdminUsersListResponse;
  } catch {
    return { success: false, error: `โหลดรายชื่อไม่สำเร็จ (HTTP ${res.status})` };
  }
}

export async function createAdminUser(payload: {
  email: string;
  password: string;
  displayName: string;
  role: UserRole;
  department: string;
}): Promise<AdminUserMutationResponse> {
  const token = await getIdToken();
  const res = await fetch("/api/admin/users", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  try {
    return (await res.json()) as AdminUserMutationResponse;
  } catch {
    return { success: false, error: `สร้างบัญชีไม่สำเร็จ (HTTP ${res.status})` };
  }
}

export async function updateAdminUser(payload: {
  uid: string;
  displayName: string;
  role: UserRole;
  department: string;
  newPassword?: string;
}): Promise<AdminUserMutationResponse> {
  const token = await getIdToken();
  const res = await fetch("/api/admin/users", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  });
  try {
    return (await res.json()) as AdminUserMutationResponse;
  } catch {
    return { success: false, error: `แก้ไขข้อมูลไม่สำเร็จ (HTTP ${res.status})` };
  }
}

export async function deleteAdminUser(uid: string): Promise<AdminUserMutationResponse> {
  const token = await getIdToken();
  const res = await fetch("/api/admin/users", {
    method: "DELETE",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ uid }),
  });
  try {
    return (await res.json()) as AdminUserMutationResponse;
  } catch {
    return { success: false, error: `ลบบัญชีไม่สำเร็จ (HTTP ${res.status})` };
  }
}
