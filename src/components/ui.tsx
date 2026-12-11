"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock3, XCircle } from "lucide-react";
import type { ItemStatus } from "@/types/ita";

/** ตราสัญลักษณ์เทศบาลตำบลเวียงตาล */
export function Emblem({ className = "" }: { className?: string }) {
  return (
    <span
      className={`relative grid place-items-center overflow-hidden rounded-2xl bg-linear-to-br from-gov-500 via-gov-700 to-gov-900 p-1.5 shadow-lift ring-2 ring-white/70 ${className}`}
    >
      <Image
        src="/logo-viangtan.png"
        alt="ตราสัญลักษณ์เทศบาลตำบลเวียงตาล"
        width={64}
        height={64}
        className="size-full object-contain drop-shadow-xs"
        priority
      />
    </span>
  );
}

export function StatusBadge({ status }: { status: ItemStatus }) {
  return status === "PUBLISHED" ? (
    <span className="chip bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
      <CheckCircle2 className="size-3.5" /> เผยแพร่แล้ว
    </span>
  ) : (
    <span className="chip bg-amber-50 text-amber-700 ring-1 ring-amber-200">
      <Clock3 className="size-3.5" /> รอดำเนินการ
    </span>
  );
}

export function DepartmentChip({ department }: { department: string }) {
  if (!department) return null;
  return <span className="chip bg-gov-50 text-gov-700 ring-1 ring-gov-100">{department}</span>;
}

export interface ToastMessage {
  id: number;
  text: string;
  tone: "success" | "error";
}

/** Hook แสดง Toast แจ้งเตือนสั้น ๆ */
export function useToast() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const counter = useRef(0);

  const show = useCallback((text: string, tone: ToastMessage["tone"] = "success") => {
    const id = ++counter.current;
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 2800);
  }, []);

  return { toasts, show };
}

export function ToastViewport({ toasts }: { toasts: ToastMessage[] }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium text-white shadow-lift animate-pop ${
            t.tone === "success" ? "bg-slate-900" : "bg-rose-600"
          }`}
        >
          {t.tone === "success" ? (
            <CheckCircle2 className="size-4 text-emerald-400" />
          ) : (
            <XCircle className="size-4" />
          )}
          {t.text}
        </div>
      ))}
    </div>
  );
}

/** คัดลอกข้อความลง Clipboard (มี fallback สำหรับเบราว์เซอร์เก่า/HTTP) */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* ใช้ fallback ด้านล่าง */
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

/** ปิด Modal ด้วยปุ่ม Escape */
export function useEscapeKey(active: boolean, onEscape: () => void) {
  useEffect(() => {
    if (!active) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onEscape();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [active, onEscape]);
}

export function formatThaiDateTime(ms: number | null): string {
  if (!ms) return "-";
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms));
}
