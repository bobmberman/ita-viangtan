import { NextResponse } from "next/server";
import { AuthError, getAdminAuth, getAdminDb, verifyRequestUser } from "@/lib/firebaseAdmin";
import type {
  AdminUserMutationResponse,
  AdminUsersListResponse,
  AppUser,
  UserRole,
} from "@/types/ita";

function failList(error: string, status: number) {
  return NextResponse.json<AdminUsersListResponse>({ success: false, error }, { status });
}

function failMutation(error: string, status: number) {
  return NextResponse.json<AdminUserMutationResponse>({ success: false, error }, { status });
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  switch (code) {
    case "auth/email-already-exists":
      return "อีเมลนี้มีอยู่ในระบบแล้ว";
    case "auth/invalid-email":
      return "รูปแบบอีเมลไม่ถูกต้อง";
    case "auth/invalid-password":
      return "รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร";
    case "auth/user-not-found":
      return "ไม่พบบัญชีผู้ใช้นี้ในระบบ";
    default:
      return err instanceof Error ? err.message : "ดำเนินการไม่สำเร็จ";
  }
}

async function requireSuperAdmin(request: Request) {
  const { user } = await verifyRequestUser(request);
  if (user.role !== "SUPER_ADMIN") {
    throw new AuthError("เฉพาะผู้ดูแลระบบ (SUPER_ADMIN) เท่านั้นที่จัดการบัญชีเจ้าหน้าที่ได้", 403);
  }
  return user;
}

/**
 * GET /api/admin/users — ดึงรายชื่อผู้ใช้งานทั้งหมดใน Firestore users/{uid}
 */
export async function GET(request: Request) {
  try {
    await requireSuperAdmin(request);
    const snap = await getAdminDb().collection("users").get();
    const users: AppUser[] = snap.docs
      .map((d) => {
        const data = d.data();
        return {
          uid: d.id,
          email: String(data.email ?? ""),
          displayName: String(data.displayName ?? ""),
          role: (data.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "STAFF") as UserRole,
          department: String(data.department ?? ""),
        };
      })
      .sort((a, b) => {
        if (a.role !== b.role) return a.role === "SUPER_ADMIN" ? -1 : 1;
        return (
          a.department.localeCompare(b.department, "th") ||
          a.displayName.localeCompare(b.displayName, "th")
        );
      });

    return NextResponse.json<AdminUsersListResponse>({ success: true, users });
  } catch (err) {
    if (err instanceof AuthError) return failList(err.message, err.status);
    console.error("[GET /api/admin/users]", err);
    return failList("โหลดรายชื่อเจ้าหน้าที่ไม่สำเร็จ", 500);
  }
}

/**
 * POST /api/admin/users — สร้างบัญชีเจ้าหน้าที่ใหม่ (Firebase Auth + Firestore users/{uid})
 */
export async function POST(request: Request) {
  try {
    await requireSuperAdmin(request);

    let body: {
      email?: string;
      password?: string;
      displayName?: string;
      role?: UserRole;
      department?: string;
    };
    try {
      body = await request.json();
    } catch {
      return failMutation("รูปแบบข้อมูลไม่ถูกต้อง", 400);
    }

    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const displayName = String(body.displayName || "").trim();
    const role: UserRole = body.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "STAFF";
    const department = String(body.department || "").trim();

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return failMutation("กรุณากรอกอีเมลให้ถูกต้อง", 400);
    }
    if (password.length < 6) {
      return failMutation("รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร", 400);
    }
    if (!displayName) {
      return failMutation("กรุณากรอกชื่อ-นามสกุลเจ้าหน้าที่", 400);
    }
    if (!department) {
      return failMutation("กรุณาระบุกองที่สังกัด", 400);
    }

    const auth = getAdminAuth();
    const created = await auth.createUser({ email, password, displayName });

    const profile: AppUser = {
      uid: created.uid,
      email,
      displayName,
      role,
      department,
    };

    try {
      await getAdminDb().collection("users").doc(created.uid).set({
        email,
        displayName,
        role,
        department,
      });
    } catch (dbErr) {
      // Rollback Auth user หากบันทึก Firestore ไม่สำเร็จ
      await auth.deleteUser(created.uid).catch(() => {});
      throw dbErr;
    }

    return NextResponse.json<AdminUserMutationResponse>({ success: true, user: profile });
  } catch (err) {
    if (err instanceof AuthError) return failMutation(err.message, err.status);
    console.error("[POST /api/admin/users]", err);
    return failMutation(mapFirebaseAuthError(err), 400);
  }
}

/**
 * PATCH /api/admin/users — แก้ไขข้อมูลสิทธิ์/กอง/ชื่อ และเปลี่ยนรหัสผ่าน (ถ้ากรอก)
 */
export async function PATCH(request: Request) {
  try {
    const currentAdmin = await requireSuperAdmin(request);

    let body: {
      uid?: string;
      displayName?: string;
      role?: UserRole;
      department?: string;
      newPassword?: string;
    };
    try {
      body = await request.json();
    } catch {
      return failMutation("รูปแบบข้อมูลไม่ถูกต้อง", 400);
    }

    const uid = String(body.uid || "").trim();
    const displayName = String(body.displayName || "").trim();
    const role: UserRole = body.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "STAFF";
    const department = String(body.department || "").trim();
    const newPassword = String(body.newPassword || "");

    if (!uid) return failMutation("ไม่พบรหัสผู้ใช้ (uid)", 400);
    if (!displayName) return failMutation("กรุณากรอกชื่อ-นามสกุลเจ้าหน้าที่", 400);
    if (!department) return failMutation("กรุณาระบุกองที่สังกัด", 400);
    if (newPassword && newPassword.length < 6) {
      return failMutation("รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร", 400);
    }
    if (uid === currentAdmin.uid && role !== "SUPER_ADMIN") {
      return failMutation("ไม่สามารถลดสิทธิ์บัญชีของตนเองได้", 400);
    }

    const db = getAdminDb();
    const ref = db.collection("users").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) return failMutation("ไม่พบข้อมูลผู้ใช้นี้ในระบบ", 404);

    const authUpdate: { displayName?: string; password?: string } = { displayName };
    if (newPassword) authUpdate.password = newPassword;

    await getAdminAuth().updateUser(uid, authUpdate);
    await ref.set({ displayName, role, department }, { merge: true });

    const existingEmail = String(snap.data()?.email ?? "");
    return NextResponse.json<AdminUserMutationResponse>({
      success: true,
      user: { uid, email: existingEmail, displayName, role, department },
    });
  } catch (err) {
    if (err instanceof AuthError) return failMutation(err.message, err.status);
    console.error("[PATCH /api/admin/users]", err);
    return failMutation(mapFirebaseAuthError(err), 400);
  }
}

/**
 * DELETE /api/admin/users — ลบบัญชีเจ้าหน้าที่ (Firebase Auth + Firestore users/{uid})
 */
export async function DELETE(request: Request) {
  try {
    const currentAdmin = await requireSuperAdmin(request);

    let body: { uid?: string };
    try {
      body = await request.json();
    } catch {
      return failMutation("รูปแบบข้อมูลไม่ถูกต้อง", 400);
    }

    const uid = String(body.uid || "").trim();
    if (!uid) return failMutation("ไม่พบรหัสผู้ใช้ (uid)", 400);
    if (uid === currentAdmin.uid) {
      return failMutation("ไม่สามารถลบบัญชีของตนเองได้", 400);
    }

    try {
      await getAdminAuth().deleteUser(uid);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      if (code !== "auth/user-not-found") throw err;
    }

    await getAdminDb().collection("users").doc(uid).delete();
    return NextResponse.json<AdminUserMutationResponse>({ success: true });
  } catch (err) {
    if (err instanceof AuthError) return failMutation(err.message, err.status);
    console.error("[DELETE /api/admin/users]", err);
    return failMutation(mapFirebaseAuthError(err), 400);
  }
}
