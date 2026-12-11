"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogIn } from "lucide-react";
import { Emblem } from "@/components/ui";
import { isFirebaseConfigured } from "@/lib/firebase";
import { fetchFiscalYears } from "@/lib/itaData";

/** ปีงบประมาณไทยปัจจุบัน (เริ่ม 1 ต.ค.) ใช้เป็นค่าสำรอง */
function currentThaiFiscalYear(): string {
  const now = new Date();
  const be = now.getFullYear() + 543;
  return String(now.getMonth() >= 9 ? be + 1 : be);
}

export default function RootRedirect() {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(
    isFirebaseConfigured ? null : "ยังไม่ได้ตั้งค่า Firebase ใน .env.local"
  );

  useEffect(() => {
    if (!isFirebaseConfigured) return;
    fetchFiscalYears()
      .then((years) => {
        // เลือกปีล่าสุดที่ Active ก่อน ถ้าไม่มีใช้ปีล่าสุด แล้วจึงใช้ปีงบปัจจุบัน
        const target = years.find((y) => y.isActive)?.year ?? years[0]?.year;
        router.replace(`/${target ?? currentThaiFiscalYear()}`);
      })
      .catch(() => {
        setMessage("ไม่สามารถโหลดปีงบประมาณได้ กำลังไปยังปีงบประมาณปัจจุบัน…");
        router.replace(`/${currentThaiFiscalYear()}`);
      });
  }, [router]);

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="flex flex-col items-center gap-4 text-center animate-fade-up">
        <Emblem className="size-16" />
        <h1 className="font-display text-xl font-semibold text-slate-900">
          ITA เทศบาลตำบลเวียงตาล
        </h1>
        {message ? (
          <>
            <p className="text-sm text-slate-500">{message}</p>
            <Link href="/login" className="btn-secondary">
              <LogIn className="size-4" /> เข้าสู่ระบบเจ้าหน้าที่
            </Link>
          </>
        ) : (
          <>
            <div className="size-8 animate-spin rounded-full border-4 border-gov-100 border-t-gov-600" />
            <p className="text-sm text-slate-500">กำลังเปิดปีงบประมาณล่าสุด…</p>
          </>
        )}
      </div>
    </main>
  );
}
