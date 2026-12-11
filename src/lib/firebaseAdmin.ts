/**
 * Firebase Admin SDK — ใช้เฉพาะฝั่ง Server (API Route)
 * สำหรับตรวจสอบ ID Token และอ่านข้อมูลสิทธิ์ผู้ใช้จาก Firestore
 */
import "server-only";
import { cert, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type DecodedIdToken } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import type { AppUser } from "@/types/ita";

function normalizePrivateKey(key?: string): string | undefined {
  if (!key) return undefined;
  // รองรับคีย์ที่ถูกห่อด้วยเครื่องหมายคำพูด และ \n แบบ escape (เช่นบน Vercel)
  return key.replace(/^"|"$/g, "").replace(/\\n/g, "\n");
}

let _adminApp: App | null = null;

export function getAdminApp(): App {
  if (_adminApp) return _adminApp;
  if (getApps().length) {
    _adminApp = getApp();
    return _adminApp;
  }

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

  if (!projectId || !clientEmail || !privateKey) {
    throw new Error(
      "ยังไม่ได้ตั้งค่า Firebase Admin — ต้องกำหนด NEXT_PUBLIC_FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL, FIREBASE_PRIVATE_KEY"
    );
  }

  _adminApp = initializeApp({
    credential: cert({ projectId, clientEmail, privateKey }),
  });
  return _adminApp;
}

export function getAdminAuth() {
  return getAuth(getAdminApp());
}

export function getAdminDb() {
  return getFirestore(getAdminApp());
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.status = status;
  }
}

/**
 * ตรวจสอบ Bearer Token จาก Header "Authorization" และคืนค่าข้อมูลผู้ใช้จาก Firestore
 */
export async function verifyRequestUser(
  request: Request
): Promise<{ token: DecodedIdToken; user: AppUser }> {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new AuthError("ไม่พบ Token การเข้าสู่ระบบ", 401);

  let token: DecodedIdToken;
  try {
    token = await getAdminAuth().verifyIdToken(match[1]);
  } catch {
    throw new AuthError("Token ไม่ถูกต้องหรือหมดอายุ", 401);
  }

  const snap = await getAdminDb().collection("users").doc(token.uid).get();
  if (!snap.exists) {
    throw new AuthError("บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งานระบบ", 403);
  }
  const data = snap.data() as Omit<AppUser, "uid">;
  return { token, user: { uid: token.uid, ...data } };
}
