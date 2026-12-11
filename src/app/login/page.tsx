"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck } from "lucide-react";
import { Emblem } from "@/components/ui";
import { getClientAuth, isFirebaseConfigured } from "@/lib/firebase";
import { logout, useAuthUser } from "@/lib/useAuth";

function mapAuthError(code: string): string {
  switch (code) {
    case "auth/invalid-email":
      return "รูปแบบอีเมลไม่ถูกต้อง";
    case "auth/user-disabled":
      return "บัญชีนี้ถูกระงับการใช้งาน";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "อีเมลหรือรหัสผ่านไม่ถูกต้อง";
    case "auth/too-many-requests":
      return "พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่";
    case "auth/network-request-failed":
      return "ไม่สามารถเชื่อมต่ออินเทอร์เน็ตได้";
    default:
      return "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่";
  }
}

export default function LoginPage() {
  const router = useRouter();
  const auth = useAuthUser();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ถ้าเข้าสู่ระบบและมีสิทธิ์อยู่แล้ว ไปหน้า Admin ทันที
  useEffect(() => {
    if (!auth.loading && auth.profile) router.replace("/admin");
  }, [auth.loading, auth.profile, router]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signInWithEmailAndPassword(getClientAuth(), email.trim(), password);
      // useAuthUser จะโหลดสิทธิ์และ redirect ให้อัตโนมัติ
    } catch (err) {
      const code = (err as { code?: string })?.code ?? "";
      setError(mapAuthError(code));
    } finally {
      setSubmitting(false);
    }
  };

  const noPermission = !auth.loading && auth.firebaseUser && !auth.profile;

  return (
    <main className="relative grid min-h-screen lg:grid-cols-2">
      {/* ฝั่งซ้าย: แบรนด์ */}
      <section className="relative hidden overflow-hidden bg-linear-to-br from-gov-700 via-gov-800 to-gov-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-20 top-10 size-96 rounded-full bg-gov-400/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-10 size-80 rounded-full bg-gold-400/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <Emblem className="size-12" />
          <div>
            <p className="font-display font-semibold">เทศบาลตำบลเวียงตาล</p>
            <p className="text-sm text-gov-200">อำเภอห้างฉัตร จังหวัดลำปาง</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h2 className="font-display text-4xl font-bold leading-tight">
            ระบบจัดการข้อมูล
            <span className="block text-gold-300">ITA สำหรับเจ้าหน้าที่</span>
          </h2>
          <p className="mt-4 text-gov-100">
            เพิ่ม แก้ไข และแนบหลักฐานการเปิดเผยข้อมูลสาธารณะของแต่ละกองได้ด้วยตนเอง
            อัปโหลดไฟล์ขึ้น Google Drive พร้อมเปิดสิทธิ์อ่านสาธารณะให้อัตโนมัติ
          </p>
        </div>
        <p className="relative flex items-center gap-2 text-sm text-gov-200">
          <ShieldCheck className="size-4" /> เข้าสู่ระบบอย่างปลอดภัยด้วย Firebase Authentication
        </p>
      </section>

      {/* ฝั่งขวา: ฟอร์ม */}
      <section className="flex items-center justify-center px-4 py-12 sm:px-8">
        <div className="w-full max-w-sm animate-fade-up">
          <Link href="/" className="btn-ghost -ml-3 mb-6 px-3 py-1.5 text-xs">
            <ArrowLeft className="size-4" /> กลับหน้าเปิดเผยข้อมูล
          </Link>
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Emblem className="size-12" />
            <div>
              <p className="font-display font-semibold text-slate-900">เทศบาลตำบลเวียงตาล</p>
              <p className="text-xs text-slate-500">ระบบจัดการข้อมูล ITA</p>
            </div>
          </div>
          <h1 className="font-display text-2xl font-bold text-slate-900">เข้าสู่ระบบเจ้าหน้าที่</h1>
          <p className="mt-1 text-sm text-slate-500">ใช้อีเมลและรหัสผ่านที่ได้รับจากผู้ดูแลระบบ</p>

          {!isFirebaseConfigured && (
            <div className="mt-6 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              ยังไม่ได้ตั้งค่า Firebase ใน .env.local
            </div>
          )}

          {noPermission && (
            <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <p className="flex gap-2">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                {auth.error}
              </p>
              <button
                type="button"
                onClick={() => logout()}
                className="mt-2 font-medium text-amber-900 underline"
              >
                ออกจากระบบ
              </button>
            </div>
          )}

          <form onSubmit={onSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="label">
                อีเมล
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input pl-10"
                  placeholder="name@viangtan.go.th"
                />
              </div>
            </div>
            <div>
              <label htmlFor="password" className="label">
                รหัสผ่าน
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="password"
                  type={showPw ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input px-10"
                  placeholder="••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  aria-label={showPw ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
                >
                  {showPw ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            {error && (
              <p className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
                <AlertCircle className="size-4 shrink-0" /> {error}
              </p>
            )}

            <button
              id="login-submit"
              type="submit"
              disabled={submitting || !email || !password || !isFirebaseConfigured}
              className="btn-primary w-full py-3"
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
              {submitting ? "กำลังเข้าสู่ระบบ…" : "เข้าสู่ระบบ"}
            </button>
          </form>
        </div>
      </section>
    </main>
  );
}
