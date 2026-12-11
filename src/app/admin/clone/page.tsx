"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Copy,
  ExternalLink,
  Layers,
  ListChecks,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import AdminNav from "@/components/AdminNav";
import { ToastViewport, useToast } from "@/components/ui";
import { isFirebaseConfigured } from "@/lib/firebase";
import {
  cloneFiscalYear,
  fetchFiscalYears,
  fetchIndicators,
  fetchItems,
  type CarryOverMode,
  type CloneResult,
} from "@/lib/itaData";
import { useAuthUser } from "@/lib/useAuth";
import { isReusableItem, type FiscalYear } from "@/types/ita";

interface SourcePreview {
  year: string;
  indicatorCount: number;
  itemCount: number;
  reusableCount: number;
  reusableWithEvidenceCount: number;
}

export default function CloneYearPage() {
  return (
    <Suspense fallback={<Spinner text="กำลังเปิดเครื่องมือคัดลอกข้อมูล…" />}>
      <CloneYearInner />
    </Suspense>
  );
}

function CloneYearInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialFrom = searchParams.get("from")?.trim() ?? "";

  const auth = useAuthUser();
  const { toasts, show } = useToast();

  const [years, setYears] = useState<FiscalYear[] | null>(null);
  const [manualSource, setManualSource] = useState("");
  const [preview, setPreview] = useState<SourcePreview | null>(null);

  const [targetYear, setTargetYear] = useState(() => {
    const base = /^\d{4}$/.test(initialFrom) ? Number(initialFrom) : new Date().getFullYear() + 543;
    return String(base + 1);
  });
  const [targetTitle, setTargetTitle] = useState(() => {
    const base = /^\d{4}$/.test(initialFrom) ? Number(initialFrom) : new Date().getFullYear() + 543;
    return `ปีงบประมาณ พ.ศ. ${base + 1}`;
  });
  const [carryOverMode, setCarryOverMode] = useState<CarryOverMode>("REUSABLE_ONLY");
  const [autoPublishCarried, setAutoPublishCarried] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ targetYear: string; counts: CloneResult } | null>(null);

  const profile = auth.profile;
  const isSuper = profile?.role === "SUPER_ADMIN";

  useEffect(() => {
    if (!auth.loading && !auth.firebaseUser && isFirebaseConfigured) {
      router.replace("/login");
    }
  }, [auth.loading, auth.firebaseUser, router]);

  useEffect(() => {
    if (!isFirebaseConfigured || !isSuper) return;
    let cancelled = false;
    fetchFiscalYears()
      .then((list) => {
        if (!cancelled) setYears(list);
      })
      .catch(() => {
        if (!cancelled) setYears([]);
      });
    return () => {
      cancelled = true;
    };
  }, [isSuper]);

  const sourceYear = useMemo(() => {
    if (!years || years.length === 0) return "";
    if (manualSource && years.some((y) => y.year === manualSource)) return manualSource;
    if (initialFrom && years.some((y) => y.year === initialFrom)) return initialFrom;
    return years.find((y) => y.isActive)?.year ?? years[0].year;
  }, [years, manualSource, initialFrom]);

  useEffect(() => {
    if (!isFirebaseConfigured || !isSuper || !sourceYear) return;
    let cancelled = false;
    Promise.all([fetchIndicators(sourceYear), fetchItems(sourceYear)])
      .then(([inds, items]) => {
        if (!cancelled) {
          const reusableItems = items.filter((it) => isReusableItem(it));
          const reusableWithEv = reusableItems.filter((it) => it.evidences.length > 0);
          setPreview({
            year: sourceYear,
            indicatorCount: inds.length,
            itemCount: items.length,
            reusableCount: reusableItems.length,
            reusableWithEvidenceCount: reusableWithEv.length,
          });
        }
      })
      .catch(() => {
        if (!cancelled)
          setPreview({
            year: sourceYear,
            indicatorCount: 0,
            itemCount: 0,
            reusableCount: 0,
            reusableWithEvidenceCount: 0,
          });
      });
    return () => {
      cancelled = true;
    };
  }, [isSuper, sourceYear]);

  const loadingPreview = Boolean(sourceYear && (!preview || preview.year !== sourceYear));
  const targetExists = Boolean(years?.some((y) => y.year === targetYear.trim()));

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setError(null);

    const cleanTarget = targetYear.trim();
    if (!sourceYear) {
      setError("กรุณาเลือกปีงบประมาณต้นทาง");
      return;
    }
    if (!/^\d{4}$/.test(cleanTarget)) {
      setError("กรุณาระบุปีงบประมาณปลายทางเป็นตัวเลข พ.ศ. 4 หลัก เช่น 2570");
      return;
    }
    if (cleanTarget === sourceYear) {
      setError("ปีงบประมาณปลายทางต้องไม่ซ้ำกับปีต้นทาง");
      return;
    }
    if (
      targetExists &&
      !window.confirm(
        `ปีงบประมาณ ${cleanTarget} มีอยู่ในระบบแล้ว ต้องการคัดลอกตัวชี้วัดและหัวข้อเพิ่มเข้าไปในปี ${cleanTarget} หรือไม่?`
      )
    ) {
      return;
    }

    setRunning(true);
    try {
      const counts = await cloneFiscalYear({
        sourceYear,
        targetYear: cleanTarget,
        targetTitle: targetTitle.trim() || `ปีงบประมาณ พ.ศ. ${cleanTarget}`,
        carryOverMode,
        autoPublishCarried,
        updatedBy: profile.displayName || profile.email,
      });
      setResult({ targetYear: cleanTarget, counts });
      show(`คัดลอกข้อมูลไปยังปีงบประมาณ ${cleanTarget} สำเร็จแล้ว`);
      const updatedYears = await fetchFiscalYears();
      setYears(updatedYears);
    } catch (err) {
      setError(err instanceof Error ? err.message : "คัดลอกข้อมูลไม่สำเร็จ");
    } finally {
      setRunning(false);
    }
  };

  if (auth.loading || (!auth.firebaseUser && isFirebaseConfigured)) {
    return <Spinner text="กำลังตรวจสอบสิทธิ์…" />;
  }

  if (!profile || !isSuper) {
    return (
      <main className="grid min-h-screen place-items-center px-4">
        <div className="card max-w-md p-6 text-center animate-fade-up">
          <ShieldAlert className="mx-auto size-11 text-amber-500" />
          <h1 className="mt-3 font-display text-lg font-semibold text-slate-900">
            เฉพาะผู้ดูแลระบบ (SUPER_ADMIN)
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            เครื่องมือคัดลอกหัวข้อข้ามปีงบประมาณสงวนสิทธิ์เฉพาะผู้ดูแลระบบเท่านั้น
          </p>
          <Link href="/admin" className="btn-primary mt-5">
            <ArrowLeft className="size-4" /> กลับหน้า Dashboard
          </Link>
        </div>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen flex-col">
      <AdminNav profile={profile} selectedYear={sourceYear} />

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-6 animate-fade-up">
          <h1 className="font-display text-2xl font-bold text-slate-900">
            คัดลอกโครงสร้าง ITA ข้ามปีงบประมาณ
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            คัดลอกหมวดหมู่ตัวชี้วัดหลักและหัวข้อย่อย (O1–O43) จากปีเดิมไปยังปีใหม่โดยอัตโนมัติ
            ลดเวลาการกรอกข้อมูลซ้ำทุกปี
          </p>
        </div>

        {result ? (
          <section className="card p-6 text-center animate-pop sm:p-8">
            <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="size-8" />
            </span>
            <h2 className="mt-4 font-display text-xl font-bold text-slate-900">
              คัดลอกข้อมูลไปยังปีงบประมาณ {result.targetYear} เรียบร้อยแล้ว
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              สร้างหมวดหมู่ตัวชี้วัด <strong>{result.counts.indicators}</strong> หมวด, หัวข้อ O-Item{" "}
              <strong>{result.counts.items}</strong> รายการ และดึงหลักฐานปีเดิมมาให้อัตโนมัติ{" "}
              <strong className="text-emerald-700">{result.counts.carriedOverItems}</strong> ข้อ
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Link href={`/admin?year=${result.targetYear}`} className="btn-primary">
                ไปจัดการปีงบประมาณ {result.targetYear} <ArrowRight className="size-4" />
              </Link>
              <Link
                href={`/${result.targetYear}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
              >
                <ExternalLink className="size-4" /> ดูหน้าสาธารณะ
              </Link>
              <button
                type="button"
                onClick={() => setResult(null)}
                className="btn-ghost"
              >
                คัดลอกรายการอื่นเพิ่ม
              </button>
            </div>
          </section>
        ) : years !== null && years.length === 0 ? (
          <div className="card p-8 text-center text-slate-500">
            <AlertTriangle className="mx-auto size-10 text-amber-400" />
            <p className="mt-3 font-medium text-slate-700">ยังไม่มีปีงบประมาณต้นทางสำหรับคัดลอก</p>
            <Link href="/admin" className="btn-primary mt-4">
              <ArrowLeft className="size-4" /> กลับไปสร้างปีงบประมาณแรก
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="card space-y-6 p-5 sm:p-6 animate-fade-up">
            {/* Source Year */}
            <div>
              <label htmlFor="clone-source" className="label">
                ปีงบประมาณต้นทาง
              </label>
              <select
                id="clone-source"
                value={sourceYear}
                onChange={(e) => {
                  const y = e.target.value;
                  setManualSource(y);
                  if (/^\d{4}$/.test(y)) {
                    const next = String(Number(y) + 1);
                    setTargetYear(next);
                    setTargetTitle(`ปีงบประมาณ พ.ศ. ${next}`);
                  }
                }}
                disabled={!years}
                className="input cursor-pointer"
              >
                {!years ? (
                  <option value="">กำลังโหลดปีงบประมาณ…</option>
                ) : (
                  years.map((y) => (
                    <option key={y.id} value={y.year}>
                      ปีงบประมาณ {y.year} — {y.title}
                    </option>
                  ))
                )}
              </select>

              {sourceYear && (
                <div className="mt-3 grid grid-cols-2 gap-3 rounded-2xl bg-slate-50 p-3.5">
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-9 place-items-center rounded-xl bg-gov-50 text-gov-600">
                      <Layers className="size-4" />
                    </span>
                    <div>
                      <p className="text-xs text-slate-500">หมวดหมู่ตัวชี้วัด</p>
                      <p className="font-display text-lg font-bold tabular-nums text-slate-900">
                        {loadingPreview ? "…" : preview?.indicatorCount ?? 0}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="grid size-9 place-items-center rounded-xl bg-gov-50 text-gov-600">
                      <ListChecks className="size-4" />
                    </span>
                    <div>
                      <p className="text-xs text-slate-500">หัวข้อ O-Item</p>
                      <p className="font-display text-lg font-bold tabular-nums text-slate-900">
                        {loadingPreview ? "…" : preview?.itemCount ?? 0}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Target Year */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="clone-target" className="label">
                  ปีงบประมาณปลายทาง (พ.ศ.) <span className="text-rose-500">*</span>
                </label>
                <input
                  id="clone-target"
                  value={targetYear}
                  onChange={(e) => {
                    const v = e.target.value;
                    setTargetYear(v);
                    if (/^\d{4}$/.test(v.trim())) {
                      setTargetTitle(`ปีงบประมาณ พ.ศ. ${v.trim()}`);
                    }
                  }}
                  placeholder="เช่น 2570"
                  className="input"
                  required
                />
              </div>
              <div>
                <label htmlFor="clone-title" className="label">
                  ชื่อแสดงผลปีปลายทาง
                </label>
                <input
                  id="clone-title"
                  value={targetTitle}
                  onChange={(e) => setTargetTitle(e.target.value)}
                  placeholder="ปีงบประมาณ พ.ศ. 2570"
                  className="input"
                />
              </div>
            </div>

            {targetExists && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>
                  ปีงบประมาณ <strong>{targetYear.trim()}</strong> มีอยู่ในระบบแล้ว
                  การคัดลอกจะเป็นการเพิ่มตัวชี้วัดและหัวข้อเข้าไปในปีนั้น (ไม่ลบของเดิม)
                </span>
              </div>
            )}

            {/* Carry-Over Options */}
            <fieldset className="space-y-2.5">
              <legend className="label">การดึงหลักฐานจากปี {sourceYear || "ต้นทาง"} ไปใช้ต่อ</legend>
              {(
                [
                  {
                    value: "REUSABLE_ONLY" as const,
                    title: "ดึงหลักฐานอัตโนมัติเฉพาะข้อมูลพื้นฐาน/ข้อมูลถาวร (แนะนำ)",
                    desc: `ดึงหลักฐานจากข้อที่ใช้ต่อได้ (เช่น โครงสร้าง ข้อมูลติดต่อ กฎหมาย คู่มือ ช่องทางร้องเรียน) — พร้อมดึงตอนนี้ ${
                      loadingPreview ? "…" : preview?.reusableWithEvidenceCount ?? 0
                    } ข้อ (จากทั้งหมด ${loadingPreview ? "…" : preview?.reusableCount ?? 0} ข้อพื้นฐาน) ส่วนข้อประจำปีจะล้างว่างไว้ให้อัปโหลดใหม่`,
                  },
                  {
                    value: "NONE" as const,
                    title: "ไม่ดึงหลักฐานเดิม (เริ่มใหม่ทั้งหมด)",
                    desc: "คัดลอกเฉพาะโครงสร้างตัวชี้วัดและชื่อหัวข้อ ล้างหลักฐานเดิมออกทุกข้อ",
                  },
                  {
                    value: "ALL" as const,
                    title: "คัดลอกหลักฐานเดิมทั้งหมดทุกข้อ",
                    desc: "คัดลอกไฟล์และลิงก์ทั้งหมดจากปีต้นทางมาทุกข้อ",
                  },
                ] as const
              ).map((opt) => (
                <label
                  key={opt.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition ${
                    carryOverMode === opt.value
                      ? "border-gov-400 bg-gov-50/40"
                      : "border-slate-200 hover:border-gov-200"
                  }`}
                >
                  <input
                    type="radio"
                    name="carry-over-mode"
                    checked={carryOverMode === opt.value}
                    onChange={() => setCarryOverMode(opt.value)}
                    className="mt-0.5 size-4 accent-gov-600"
                  />
                  <span className="text-sm">
                    <span className="block font-medium text-slate-800">{opt.title}</span>
                    <span className="mt-0.5 block text-xs text-slate-500">{opt.desc}</span>
                  </span>
                </label>
              ))}

              {carryOverMode !== "NONE" && (
                <label className="flex cursor-pointer items-center gap-2.5 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={autoPublishCarried}
                    onChange={(e) => setAutoPublishCarried(e.target.checked)}
                    className="size-4 accent-gov-600"
                  />
                  ตั้งสถานะเป็น &ldquo;เผยแพร่แล้ว&rdquo; ทันทีสำหรับข้อที่ดึงหลักฐานมาจากปีเดิม (หากไม่ติ๊ก จะตั้งเป็น &ldquo;รอดำเนินการ&rdquo; ให้เจ้าหน้าที่ตรวจทานก่อน 1 คลิก)
                </label>
              )}
            </fieldset>

            {error && (
              <p className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
                <AlertCircle className="size-4 shrink-0" /> {error}
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:justify-end">
              <Link href="/admin" className="btn-secondary">
                ยกเลิก
              </Link>
              <button
                id="start-clone-button"
                type="submit"
                disabled={running || loadingPreview || !sourceYear}
                className="btn-primary"
              >
                {running ? <Loader2 className="size-4 animate-spin" /> : <Copy className="size-4" />}
                {running ? "กำลังคัดลอกข้อมูล…" : `เริ่มคัดลอก ${sourceYear} → ${targetYear.trim() || "…"}`}
              </button>
            </div>
          </form>
        )}
      </main>

      <ToastViewport toasts={toasts} />
    </div>
  );
}

function Spinner({ text }: { text: string }) {
  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="flex flex-col items-center gap-3">
        <div className="size-10 animate-spin rounded-full border-4 border-gov-100 border-t-gov-600" />
        <p className="text-sm text-slate-500">{text}</p>
      </div>
    </main>
  );
}
