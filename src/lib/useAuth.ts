"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, signOut, type User } from "firebase/auth";
import { getClientAuth, isFirebaseConfigured } from "@/lib/firebase";
import { fetchUserProfile } from "@/lib/itaData";
import type { AppUser } from "@/types/ita";

export interface AuthState {
  loading: boolean;
  firebaseUser: User | null;
  profile: AppUser | null;
  error: string | null;
}

/** ติดตามสถานะการเข้าสู่ระบบ + โหลดข้อมูลสิทธิ์จาก users/{uid} */
export function useAuthUser(): AuthState {
  const [state, setState] = useState<AuthState>(() => ({
    loading: isFirebaseConfigured,
    firebaseUser: null,
    profile: null,
    error: isFirebaseConfigured ? null : "ยังไม่ได้ตั้งค่า Firebase ใน .env.local",
  }));

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const unsub = onAuthStateChanged(getClientAuth(), async (user) => {
      if (!user) {
        setState({ loading: false, firebaseUser: null, profile: null, error: null });
        return;
      }
      try {
        const profile = await fetchUserProfile(user.uid);
        setState({
          loading: false,
          firebaseUser: user,
          profile,
          error: profile ? null : "บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งาน กรุณาติดต่อผู้ดูแลระบบ",
        });
      } catch (err) {
        setState({
          loading: false,
          firebaseUser: user,
          profile: null,
          error: err instanceof Error ? err.message : "โหลดข้อมูลผู้ใช้ไม่สำเร็จ",
        });
      }
    });
    return unsub;
  }, []);

  return state;
}

export async function logout() {
  await signOut(getClientAuth());
}

/** ดึง ID Token ปัจจุบันสำหรับเรียก API Route */
export async function getIdToken(): Promise<string> {
  const user = getClientAuth().currentUser;
  if (!user) throw new Error("กรุณาเข้าสู่ระบบใหม่");
  return user.getIdToken();
}

export function canEditItem(profile: AppUser | null, department: string): boolean {
  if (!profile) return false;
  if (profile.role === "SUPER_ADMIN") return true;
  return profile.department === department;
}
