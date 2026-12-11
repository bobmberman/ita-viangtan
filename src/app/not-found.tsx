import Link from "next/link";
import { Emblem } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="flex flex-col items-center gap-4 text-center">
        <Emblem className="size-16" />
        <h1 className="font-display text-2xl font-bold text-slate-900">ไม่พบหน้าที่ต้องการ</h1>
        <p className="text-sm text-slate-500">ลิงก์อาจไม่ถูกต้อง หรือปีงบประมาณนี้ไม่มีอยู่ในระบบ</p>
        <Link href="/" className="btn-primary">
          กลับหน้าหลัก
        </Link>
      </div>
    </main>
  );
}
