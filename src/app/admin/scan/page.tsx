"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  FileScan,
  FileText,
  Layers,
  Loader2,
  RotateCcw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from "lucide-react";
import AdminNav from "@/components/AdminNav";
import { ToastViewport, useToast } from "@/components/ui";
import { scanItaDocument } from "@/lib/apiClient";
import { isFirebaseConfigured } from "@/lib/firebase";
import {
  applyScannedItaPlan,
  fetchFiscalYears,
  fetchItems,
  type ApplyScanPlanResult,
} from "@/lib/itaData";
import { useAuthUser } from "@/lib/useAuth";
import {
  DEPARTMENTS,
  isReusableItem,
  normalizeTitleKey,
  type Evidence,
  type FiscalYear,
  type ItaItem,
  type ScannedIndicator,
  type ScannedItem,
} from "@/types/ita";

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,text/plain,text/csv,.txt,.csv,.md";

type DiffStatus = "NEW" | "UPDATE" | "UNCHANGED";

interface DraftScannedItem extends ScannedItem {
  _rowId: string;
  selected: boolean;
  reusable: boolean;
  carryOverEnabled: boolean;
  carryOverSourceCode?: string;
  carryOverEvidences?: Evidence[];
}

export default function ScanDocumentPage() {
  return (
    <Suspense fallback={<Spinner text="กำลังเปิดระบบสแกนเอกสารหัวข้อ…" />}>
      <ScanDocumentInner />
    </Suspense>
  );
}

function ScanDocumentInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialYear = searchParams.get("year")?.trim() ?? "";

  const auth = useAuthUser();
  const { toasts, show } = useToast();

  const [years, setYears] = useState<FiscalYear[]>([]);
  const [targetYear, setTargetYear] = useState(
    /^\d{4}$/.test(initialYear) ? initialYear : String(new Date().getFullYear() + 543)
  );
  const [targetTitle, setTargetTitle] = useState(
    `ปีงบประมาณ พ.ศ. ${/^\d{4}$/.test(initialYear) ? initialYear : new Date().getFullYear() + 543}`
  );
  const [existingState, setExistingState] = useState<{ year: string; items: ItaItem[] }>({
    year: "",
    items: [],
  });
  const [carrySourceYear, setCarrySourceYear] = useState<string>("AUTO");
  const [autoPublishCarried, setAutoPublishCarried] = useState(false);

  // Input state
  const [tab, setTab] = useState<"file" | "text">("file");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [rawText, setRawText] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Scan result state
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanMode, setScanMode] = useState<"GEMINI" | "TEXT_PARSER" | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [indicators, setIndicators] = useState<ScannedIndicator[]>([]);
  const [draftItems, setDraftItems] = useState<DraftScannedItem[]>([]);
  const [removeIds, setRemoveIds] = useState<Set<string>>(new Set());

  // Apply state
  const [applying, setApplying] = useState(false);
  const [applyResult, setApplyResult] = useState<ApplyScanPlanResult | null>(null);

  const profile = auth.profile;
  const isSuper = profile?.role === "SUPER_ADMIN";

  useEffect(() => {
    if (!auth.loading && !auth.firebaseUser && isFirebaseConfigured) {
      router.replace("/login");
    }
  }, [auth.loading, auth.firebaseUser, router]);

  useEffect(() => {
    if (!isFirebaseConfigured || !isSuper) return;
    fetchFiscalYears()
      .then((list) => {
        setYears(list);
        if (!initialYear && list.length > 0) {
          const active = list.find((y) => y.isActive) ?? list[0];
          setTargetYear(active.year);
          setTargetTitle(active.title || `ปีงบประมาณ พ.ศ. ${active.year}`);
        }
      })
      .catch(() => setYears([]));
  }, [isSuper, initialYear]);

  // โหลดรายการเดิมของปีปลายทางเพื่อเทียบ Diff
  useEffect(() => {
    const cleanYear = targetYear.trim();
    if (!isFirebaseConfigured || !isSuper || !/^\d{4}$/.test(cleanYear)) return;
    let cancelled = false;
    fetchItems(cleanYear)
      .then((list) => {
        if (!cancelled) setExistingState({ year: cleanYear, items: list });
      })
      .catch(() => {
        if (!cancelled) setExistingState({ year: cleanYear, items: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [isSuper, targetYear]);

  const cleanTargetYear = targetYear.trim();
  const loadingExisting =
    /^\d{4}$/.test(cleanTargetYear) && existingState.year !== cleanTargetYear;
  const existingItems = useMemo(
    () => (existingState.year === cleanTargetYear ? existingState.items : []),
    [existingState, cleanTargetYear]
  );

  // ปีต้นทางสำหรับดึงหลักฐานพื้นฐานมาใช้ต่อ (ค่าเริ่มต้น: ปีที่น้อยกว่า targetYear ล่าสุด เช่น 2569)
  const resolvedCarrySourceYear = useMemo(() => {
    if (carrySourceYear === "NONE") return "";
    if (carrySourceYear !== "AUTO") return carrySourceYear;
    const prevCandidates = years
      .map((y) => y.year)
      .filter((y) => y !== cleanTargetYear && y < cleanTargetYear)
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    return prevCandidates[0] ?? "";
  }, [carrySourceYear, years, cleanTargetYear]);

  const findCarryOverMatch = (
    sourceList: ItaItem[],
    itemCode: string,
    title: string,
    description: string
  ): ItaItem | null => {
    if (sourceList.length === 0) return null;
    const normCode = itemCode.trim().toUpperCase();
    const normTitle = normalizeTitleKey(title);

    // 1) จับคู่จากชื่อหัวข้อที่เหมือนกันก่อน (กรณี ป.ป.ช. สลับเลขข้อ O ข้ามปี)
    const byTitle = sourceList.find(
      (s) => s.evidences.length > 0 && normalizeTitleKey(s.title) === normTitle && normTitle.length > 0
    );
    if (byTitle && isReusableItem(byTitle)) return byTitle;

    // 2) จับคู่จากรหัสข้อ O เดียวกัน (หากข้อเดิมเป็นข้อมูลพื้นฐานและข้อใหม่ไม่ขัดแย้ง)
    const byCode = sourceList.find(
      (s) => s.evidences.length > 0 && s.itemCode.trim().toUpperCase() === normCode
    );
    if (
      byCode &&
      isReusableItem(byCode) &&
      isReusableItem({ title, description })
    ) {
      return byCode;
    }

    // 3) จับคู่จากรหัสข้อ O เดียวกันที่ปีเดิมถูกทำเครื่องหมาย reusable=true ไว้ชัดเจน
    if (byCode && byCode.reusable === true && isReusableItem({ title, description: "" })) {
      return byCode;
    }
    return null;
  };

  useEffect(() => {
    if (!isFirebaseConfigured || !isSuper || !resolvedCarrySourceYear) return;
    let cancelled = false;
    fetchItems(resolvedCarrySourceYear)
      .then((list) => {
        if (cancelled) return;
        // หากมีรายการที่สแกนไว้แล้ว ให้จับคู่ดึงหลักฐานปีเดิมใหม่อัตโนมัติทันที
        setDraftItems((prevList) => {
          if (prevList.length === 0) return prevList;
          return prevList.map((d) => {
            const carryMatch = findCarryOverMatch(list, d.itemCode, d.title, d.description);
            return {
              ...d,
              carryOverEnabled: Boolean(carryMatch),
              carryOverSourceCode: carryMatch?.itemCode,
              carryOverEvidences: carryMatch?.evidences,
              selected: d.selected || Boolean(carryMatch),
            };
          });
        });
      })
      .catch(() => {
        /* ignore */
      });
    return () => {
      cancelled = true;
    };
  }, [isSuper, resolvedCarrySourceYear]);

  const existingByCode = useMemo(() => {
    const map = new Map<string, ItaItem>();
    existingItems.forEach((it) => map.set(it.itemCode.trim().toUpperCase(), it));
    return map;
  }, [existingItems]);

  const computeDiffStatus = (draft: DraftScannedItem): DiffStatus => {
    const prev = existingByCode.get(draft.itemCode.trim().toUpperCase());
    if (!prev) return "NEW";
    if (
      prev.title.trim() !== draft.title.trim() ||
      prev.description.trim() !== draft.description.trim() ||
      prev.department !== draft.department
    ) {
      return "UPDATE";
    }
    return "UNCHANGED";
  };

  const summary = useMemo(() => {
    let added = 0;
    let updated = 0;
    let unchanged = 0;
    let selectedCount = 0;
    let carryOverCount = 0;
    for (const d of draftItems) {
      const st = computeDiffStatus(d);
      if (st === "NEW") added++;
      else if (st === "UPDATE") updated++;
      else unchanged++;
      if (d.selected) {
        selectedCount++;
        if (d.carryOverEnabled && (d.carryOverEvidences?.length ?? 0) > 0) carryOverCount++;
      }
    }
    const scannedCodes = new Set(draftItems.map((d) => d.itemCode.trim().toUpperCase()));
    const missingFromDoc = existingItems.filter(
      (it) => !scannedCodes.has(it.itemCode.trim().toUpperCase())
    );
    return { added, updated, unchanged, selectedCount, carryOverCount, missingFromDoc };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftItems, existingItems, existingByCode]);

  const handleScan = async (preferMode: "auto" | "text" = "auto") => {
    setScanError(null);
    if (tab === "file" && !selectedFile) {
      setScanError("กรุณาเลือกไฟล์เอกสาร (PDF / รูปภาพ / TXT / CSV) ก่อนกดสแกน");
      return;
    }
    if (tab === "text" && !rawText.trim()) {
      setScanError("กรุณาวางข้อความรายการหัวข้อ ITA ก่อนกดสแกน");
      return;
    }

    setScanning(true);
    try {
      const res = await scanItaDocument({
        file: tab === "file" ? selectedFile : null,
        rawText: tab === "text" ? rawText : undefined,
        preferMode,
      });

      if (!res.success || !res.items || !res.indicators) {
        setScanError(res.error ?? "สแกนเอกสารไม่สำเร็จ");
        return;
      }

      // โหลดข้อมูลปีต้นทางและปีปลายทางล่าสุดเสมอ เพื่อป้องกัน state ยังโหลดไม่ทันตอนกดสแกน
      const [freshExisting, freshSource] = await Promise.all([
        /^\d{4}$/.test(cleanTargetYear) ? fetchItems(cleanTargetYear) : Promise.resolve([]),
        resolvedCarrySourceYear ? fetchItems(resolvedCarrySourceYear) : Promise.resolve([]),
      ]);
      if (/^\d{4}$/.test(cleanTargetYear)) {
        setExistingState({ year: cleanTargetYear, items: freshExisting });
      }
      const freshExistingByCode = new Map(
        freshExisting.map((it) => [it.itemCode.trim().toUpperCase(), it])
      );

      setScanMode(res.mode ?? "TEXT_PARSER");
      setWarnings(res.warnings ?? []);
      setIndicators(res.indicators);

      // ตั้งค่าติ๊กเลือกอัตโนมัติเฉพาะข้อที่ NEW หรือ UPDATE + จับคู่ดึงหลักฐานพื้นฐานจากปีเดิม
      const drafts: DraftScannedItem[] = res.items.map((it, idx) => {
        const prev = freshExistingByCode.get(it.itemCode.trim().toUpperCase());
        const changed =
          !prev ||
          prev.title.trim() !== it.title.trim() ||
          prev.description.trim() !== it.description.trim();
        const carryMatch =
          !prev || prev.evidences.length === 0
            ? findCarryOverMatch(freshSource, it.itemCode, it.title, it.description)
            : null;
        const reusable = isReusableItem({
          title: it.title,
          description: it.description,
          reusable: carryMatch?.reusable,
        });
        return {
          ...it,
          // ถ้ามีของเดิมอยู่แล้ว หรือจับคู่ปีเก่าได้ ให้คงกองรับผิดชอบเดิมไว้เป็นค่าเริ่มต้น
          department: prev?.department || carryMatch?.department || it.department,
          _rowId: `row_${idx}_${it.itemCode}`,
          selected: changed || Boolean(carryMatch),
          reusable,
          carryOverEnabled: Boolean(carryMatch),
          carryOverSourceCode: carryMatch?.itemCode,
          carryOverEvidences: carryMatch?.evidences,
        };
      });

      setDraftItems(drafts);
      setRemoveIds(new Set());
      show(`สแกนพบ ${drafts.length} หัวข้อ (${res.mode === "GEMINI" ? "Gemini AI" : "โหมดอ่านข้อความ"})`);
    } finally {
      setScanning(false);
    }
  };

  const patchIndicator = (key: string, patch: Partial<ScannedIndicator>) =>
    setIndicators((list) => list.map((ind) => (ind.key === key ? { ...ind, ...patch } : ind)));

  const patchDraft = (rowId: string, patch: Partial<DraftScannedItem>) =>
    setDraftItems((list) => list.map((d) => (d._rowId === rowId ? { ...d, ...patch } : d)));

  const removeDraftRow = (rowId: string) =>
    setDraftItems((list) => list.filter((d) => d._rowId !== rowId));

  const toggleAllSelected = (checked: boolean) =>
    setDraftItems((list) => list.map((d) => ({ ...d, selected: checked })));

  const toggleRemoveExisting = (id: string) =>
    setRemoveIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const handleApply = async () => {
    if (!profile) return;
    const cleanYear = targetYear.trim();
    if (!/^\d{4}$/.test(cleanYear)) {
      show("กรุณาระบุปีงบประมาณปลายทางเป็นตัวเลข 4 หลัก", "error");
      return;
    }

    const chosen = draftItems.filter((d) => d.selected && d.itemCode.trim() && d.title.trim());
    if (chosen.length === 0 && removeIds.size === 0) {
      show("กรุณาเลือกอย่างน้อย 1 รายการเพื่อนำเข้าหรืออัปเดต", "error");
      return;
    }

    setApplying(true);
    try {
      const result = await applyScannedItaPlan({
        fiscalYear: cleanYear,
        fiscalYearTitle: targetTitle.trim() || `ปีงบประมาณ พ.ศ. ${cleanYear}`,
        indicators,
        items: chosen.map((d, idx) => ({
          itemCode: d.itemCode.trim().toUpperCase(),
          indicatorKey: d.indicatorKey,
          title: d.title.trim(),
          description: d.description.trim(),
          department: d.department,
          sortOrder: idx + 1,
          reusable: d.reusable,
          carryOverEvidences: d.carryOverEnabled ? d.carryOverEvidences : undefined,
          autoPublish: autoPublishCarried,
        })),
        removeItemIds: [...removeIds],
        updatedBy: profile.displayName || profile.email,
      });
      setApplyResult(result);
      show(`อัปเดตหัวข้อปีงบประมาณ ${cleanYear} เรียบร้อยแล้ว`);
    } catch (err) {
      show(err instanceof Error ? err.message : "บันทึกข้อมูลไม่สำเร็จ", "error");
    } finally {
      setApplying(false);
    }
  };

  const resetScan = () => {
    setDraftItems([]);
    setIndicators([]);
    setWarnings([]);
    setScanMode(null);
    setApplyResult(null);
    setRemoveIds(new Set());
    setScanError(null);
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
            เครื่องมือสแกนเอกสารปรับปรุงหัวข้อสงวนสิทธิ์เฉพาะผู้ดูแลระบบเท่านั้น
          </p>
          <Link href="/admin" className="btn-primary mt-5">
            <ArrowLeft className="size-4" /> กลับหน้า Dashboard
          </Link>
        </div>
      </main>
    );
  }

  const hasPreview = draftItems.length > 0;

  return (
    <div className="flex min-h-screen flex-col">
      <AdminNav profile={profile} selectedYear={cleanTargetYear} />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        <div className="animate-fade-up">
          <span className="chip bg-gov-50 text-gov-700 ring-1 ring-gov-100">
            <Sparkles className="size-3.5" /> AI Document Scanner + Diff Preview
          </span>
          <h1 className="mt-2 font-display text-2xl font-bold text-slate-900">
            สแกนเอกสารคู่มือ ITA เพื่อเพิ่มหรือปรับปรุงหัวข้ออัตโนมัติ
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            แนบไฟล์ PDF/รูปภาพคู่มือ ป.ป.ช. หรือวางข้อความ ระบบจะสกัดหัวข้อทั้งหมดและแสดงตารางเปรียบเทียบก่อนบันทึก
            โดย<strong>เก็บไฟล์หลักฐานและสถานะเดิมของแต่ละข้อไว้ไม่ให้สูญหาย</strong>
          </p>
        </div>

        {/* ---------- Success Card ---------- */}
        {applyResult ? (
          <section className="card p-6 text-center animate-pop sm:p-8">
            <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="size-8" />
            </span>
            <h2 className="mt-4 font-display text-xl font-bold text-slate-900">
              นำเข้าและอัปเดตหัวข้อปีงบประมาณ {targetYear} เรียบร้อยแล้ว
            </h2>
            <div className="mx-auto mt-4 grid max-w-lg grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div className="rounded-xl bg-emerald-50 p-3">
                <p className="text-xs text-emerald-700">เพิ่มข้อใหม่</p>
                <p className="font-display text-xl font-bold text-emerald-700">
                  {applyResult.createdItems}
                </p>
              </div>
              <div className="rounded-xl bg-amber-50 p-3">
                <p className="text-xs text-amber-700">อัปเดตข้อเดิม</p>
                <p className="font-display text-xl font-bold text-amber-700">
                  {applyResult.updatedItems}
                </p>
              </div>
              <div className="rounded-xl bg-gov-50 p-3">
                <p className="text-xs text-gov-700">ตัวชี้วัดเพิ่ม/แก้</p>
                <p className="font-display text-xl font-bold text-gov-700">
                  {applyResult.createdIndicators + applyResult.updatedIndicators}
                </p>
              </div>
              <div className="rounded-xl bg-slate-100 p-3">
                <p className="text-xs text-slate-600">ดึงหลักฐานปีเดิม</p>
                <p className="font-display text-xl font-bold text-indigo-700">
                  {applyResult.carriedOverItems}
                </p>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Link href={`/admin?year=${targetYear}`} className="btn-primary">
                ไปจัดการปีงบประมาณ {targetYear} <ArrowRight className="size-4" />
              </Link>
              <Link
                href={`/${targetYear}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-secondary"
              >
                <ExternalLink className="size-4" /> ดูหน้าสาธารณะ
              </Link>
              <button type="button" onClick={resetScan} className="btn-ghost">
                <RotateCcw className="size-4" /> สแกนเอกสารอื่นต่อ
              </button>
            </div>
          </section>
        ) : (
          <>
            {/* ---------- Target Fiscal Year Selector ---------- */}
            <section className="card p-4 sm:p-5">
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <label htmlFor="scan-year" className="label">
                    ปีงบประมาณปลายทาง (พ.ศ.)
                  </label>
                  <input
                    id="scan-year"
                    list="existing-years-list"
                    value={targetYear}
                    onChange={(e) => {
                      const v = e.target.value;
                      setTargetYear(v);
                      const found = years.find((y) => y.year === v.trim());
                      if (found) setTargetTitle(found.title);
                      else if (/^\d{4}$/.test(v.trim())) setTargetTitle(`ปีงบประมาณ พ.ศ. ${v.trim()}`);
                    }}
                    placeholder="เช่น 2570"
                    className="input font-semibold"
                  />
                  <datalist id="existing-years-list">
                    {years.map((y) => (
                      <option key={y.id} value={y.year}>
                        {y.title}
                      </option>
                    ))}
                  </datalist>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="scan-title" className="label">
                    ชื่อแสดงผลปีงบประมาณ
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="scan-title"
                      value={targetTitle}
                      onChange={(e) => setTargetTitle(e.target.value)}
                      placeholder="ปีงบประมาณ พ.ศ. 2570"
                      className="input"
                    />
                    <span className="chip shrink-0 bg-slate-100 text-slate-600">
                      {loadingExisting
                        ? "กำลังเช็กข้อมูลเดิม…"
                        : existingItems.length > 0
                          ? `มีเดิม ${existingItems.length} ข้อ`
                          : "ปีใหม่ (0 ข้อ)"}
                    </span>
                  </div>
                </div>
              </div>

              {years.length > 0 && (
                <div className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="text-xs text-slate-600">
                    <strong className="text-slate-800">ดึงหลักฐานข้อมูลพื้นฐานจากปีเดิมอัตโนมัติ:</strong>{" "}
                    ช่วยดึงไฟล์/ลิงก์ของข้อที่ไม่เปลี่ยนทุกปี (เช่น โครงสร้าง ข้อมูลติดต่อ กฎหมาย คู่มือ) มาให้ทันที
                  </div>
                  <select
                    id="scan-carry-source"
                    value={carrySourceYear}
                    onChange={(e) => setCarrySourceYear(e.target.value)}
                    aria-label="เลือกปีต้นทางสำหรับดึงหลักฐานอัตโนมัติ"
                    className="input cursor-pointer py-1.5 text-xs sm:w-56"
                  >
                    <option value="AUTO">
                      อัตโนมัติ {resolvedCarrySourceYear ? `(จากปี ${resolvedCarrySourceYear})` : "(ไม่มีปีก่อนหน้า)"}
                    </option>
                    {years
                      .filter((y) => y.year !== cleanTargetYear)
                      .map((y) => (
                        <option key={y.id} value={y.year}>
                          ดึงจากปีงบประมาณ {y.year}
                        </option>
                      ))}
                    <option value="NONE">ไม่ดึงหลักฐานจากปีเดิม</option>
                  </select>
                </div>
              )}
            </section>

            {/* ---------- Step 1: Upload or Paste ---------- */}
            {!hasPreview && (
              <section className="card overflow-hidden animate-fade-up">
                <div className="flex border-b border-slate-100 bg-slate-50/70 p-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTab("file");
                      setScanError(null);
                    }}
                    className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition ${
                      tab === "file"
                        ? "bg-white text-gov-700 shadow-soft"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <FileScan className="size-4" /> อัปโหลดไฟล์ PDF / รูปภาพ (AI)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("text");
                      setScanError(null);
                    }}
                    className={`flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition ${
                      tab === "text"
                        ? "bg-white text-gov-700 shadow-soft"
                        : "text-slate-500 hover:text-slate-800"
                    }`}
                  >
                    <ClipboardPaste className="size-4" /> วางข้อความจากคู่มือ (Copy-Paste)
                  </button>
                </div>

                <div className="space-y-4 p-5 sm:p-6">
                  {tab === "file" ? (
                    <>
                      <div
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDragOver(true);
                        }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOver(false);
                          const f = e.dataTransfer.files?.[0];
                          if (f) setSelectedFile(f);
                        }}
                        onClick={() => fileInputRef.current?.click()}
                        className={`flex cursor-pointer flex-col items-center gap-2.5 rounded-2xl border-2 border-dashed px-4 py-12 text-center transition ${
                          dragOver
                            ? "border-gov-400 bg-gov-50"
                            : selectedFile
                              ? "border-emerald-300 bg-emerald-50/40"
                              : "border-slate-200 bg-slate-50/60 hover:border-gov-300"
                        }`}
                      >
                        {selectedFile ? (
                          <>
                            <FileText className="size-10 text-emerald-600" />
                            <p className="text-sm font-semibold text-slate-800">
                              {selectedFile.name}
                            </p>
                            <p className="text-xs text-slate-500">
                              {(selectedFile.size / 1024 / 1024).toFixed(2)} MB — คลิกเพื่อเปลี่ยนไฟล์
                            </p>
                          </>
                        ) : (
                          <>
                            <UploadCloud className="size-10 text-gov-400" />
                            <p className="text-sm font-medium text-slate-700">
                              ลากไฟล์คู่มือ ITA มาวางที่นี่ หรือคลิกเพื่อเลือกไฟล์
                            </p>
                            <p className="text-xs text-slate-400">
                              รองรับ PDF, รูปภาพ (JPG, PNG, WEBP) หรือไฟล์ข้อความ (TXT, CSV) สูงสุด 4.5 MB
                            </p>
                          </>
                        )}
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept={ACCEPT}
                          hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0] ?? null;
                            if (f) setSelectedFile(f);
                            e.target.value = "";
                          }}
                        />
                      </div>
                      <p className="text-xs text-slate-500">
                        💡 การสแกนไฟล์ PDF และรูปภาพใช้ <strong>Gemini AI</strong> (ตั้งค่า{" "}
                        <code className="font-mono">GEMINI_API_KEY</code> ฟรีใน{" "}
                        <code className="font-mono">.env.local</code>) หากยังไม่มี API Key สามารถสลับไปแท็บ{" "}
                        <strong>&ldquo;วางข้อความจากคู่มือ&rdquo;</strong> เพื่อสแกนได้ทันที
                      </p>
                    </>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="scan-raw-text" className="label">
                          วางข้อความรายการตัวชี้วัดและหัวข้อ O-Item
                        </label>
                        <textarea
                          id="scan-raw-text"
                          rows={10}
                          value={rawText}
                          onChange={(e) => setRawText(e.target.value)}
                          placeholder={`ตัวอย่างรูปแบบข้อความ:\nตัวชี้วัดที่ 9 การเปิดเผยข้อมูล\nO1 โครงสร้าง — แสดงแผนผังโครงสร้างการแบ่งส่วนราชการ\nO2 ข้อมูลผู้บริหาร — แสดงรายชื่อ ตำแหน่ง และช่องทางติดต่อ\n\nตัวชี้วัดที่ 10 การป้องกันการทุจริต\nO26 การดำเนินการตามนโยบายการบริหารทรัพยากรบุคคล`}
                          className="input font-mono text-xs leading-relaxed"
                        />
                      </div>
                      <p className="text-xs text-slate-500">
                        💡 รองรับทั้งโหมด <strong>Gemini AI</strong> (หากตั้งค่าคีย์ไว้) และโหมด{" "}
                        <strong>อ่านข้อความอัตโนมัติ (ออฟไลน์)</strong> โดยไม่ต้องใช้ API Key
                      </p>
                    </>
                  )}

                  {scanError && (
                    <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
                      <AlertCircle className="mt-0.5 size-4 shrink-0" />
                      <span>{scanError}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4">
                    {tab === "text" && (
                      <button
                        type="button"
                        onClick={() => handleScan("text")}
                        disabled={scanning || !rawText.trim()}
                        className="btn-secondary"
                      >
                        สแกนแบบออฟไลน์ (ไม่ใช้ AI)
                      </button>
                    )}
                    <button
                      id="start-scan-button"
                      type="button"
                      onClick={() => handleScan("auto")}
                      disabled={scanning || (tab === "file" ? !selectedFile : !rawText.trim())}
                      className="btn-primary"
                    >
                      {scanning ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : (
                        <Sparkles className="size-4" />
                      )}
                      {scanning ? "กำลังสแกนและวิเคราะห์หัวข้อ…" : "เริ่มสแกนเอกสาร"}
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* ---------- Step 2: Diff Preview & Inline Editor ---------- */}
            {hasPreview && (
              <div className="space-y-5 animate-fade-up">
                {/* Summary Bar */}
                <section className="card p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="chip bg-gov-50 text-gov-700 ring-1 ring-gov-200">
                        <Sparkles className="size-3.5" />
                        {scanMode === "GEMINI" ? "สแกนด้วย Gemini AI" : "สแกนด้วยตัวอ่านข้อความ"}
                      </span>
                      <span className="chip bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                        เพิ่มใหม่ {summary.added} ข้อ
                      </span>
                      <span className="chip bg-amber-50 text-amber-700 ring-1 ring-amber-200">
                        อัปเดตหัวข้อเดิม {summary.updated} ข้อ
                      </span>
                      <span className="chip bg-slate-100 text-slate-600">
                        เหมือนเดิม {summary.unchanged} ข้อ
                      </span>
                    </div>
                    <button type="button" onClick={resetScan} className="btn-ghost px-3 py-1.5 text-xs">
                      <RotateCcw className="size-3.5" /> สแกนไฟล์ใหม่
                    </button>
                  </div>

                  {warnings.length > 0 && (
                    <div className="mt-3 space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                      {warnings.map((w, i) => (
                        <p key={i} className="flex items-start gap-1.5">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {w}
                        </p>
                      ))}
                    </div>
                  )}
                </section>

                {/* Indicators Preview */}
                <section className="card p-4 sm:p-5">
                  <h2 className="mb-3 flex items-center gap-2 font-display text-base font-semibold text-slate-900">
                    <Layers className="size-4 text-gov-600" />
                    หมวดหมู่ตัวชี้วัดที่พบ ({indicators.length} หมวด)
                  </h2>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {indicators.map((ind) => (
                      <div
                        key={ind.key}
                        className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:flex-row"
                      >
                        <input
                          value={ind.code}
                          onChange={(e) => patchIndicator(ind.key, { code: e.target.value })}
                          className="input py-1.5 text-xs font-semibold sm:w-36"
                          aria-label="รหัสตัวชี้วัด"
                        />
                        <input
                          value={ind.title}
                          onChange={(e) => patchIndicator(ind.key, { title: e.target.value })}
                          className="input py-1.5 text-xs"
                          aria-label="ชื่อตัวชี้วัด"
                        />
                      </div>
                    ))}
                  </div>
                </section>

                {/* Items Diff Table */}
                <section className="card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3.5 sm:px-5">
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      ตารางเปรียบเทียบหัวข้อ O-Item ({draftItems.length} ข้อ • เลือก{" "}
                      <span className="text-gov-700">{summary.selectedCount}</span> ข้อ)
                    </h2>
                    <div className="flex items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => toggleAllSelected(true)}
                        className="font-medium text-gov-600 hover:underline"
                      >
                        เลือกทั้งหมด
                      </button>
                      <span className="text-slate-300">|</span>
                      <button
                        type="button"
                        onClick={() => toggleAllSelected(false)}
                        className="font-medium text-slate-500 hover:underline"
                      >
                        ไม่เลือกทั้งหมด
                      </button>
                    </div>
                  </div>

                  <ul className="divide-y divide-slate-100">
                    {draftItems.map((d) => {
                      const diff = computeDiffStatus(d);
                      const prev = existingByCode.get(d.itemCode.trim().toUpperCase());
                      return (
                        <li
                          key={d._rowId}
                          className={`p-4 transition sm:px-5 ${
                            d.selected ? "bg-white" : "bg-slate-50/50 opacity-70"
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <input
                              type="checkbox"
                              checked={d.selected}
                              onChange={(e) => patchDraft(d._rowId, { selected: e.target.checked })}
                              className="mt-2 size-4 shrink-0 accent-gov-600"
                              aria-label={`เลือก ${d.itemCode}`}
                            />
                            <div className="min-w-0 flex-1 space-y-2.5">
                              {/* Top badges */}
                              <div className="flex flex-wrap items-center gap-1.5">
                                {diff === "NEW" && (
                                  <span className="chip bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
                                    เพิ่มใหม่
                                  </span>
                                )}
                                {diff === "UPDATE" && (
                                  <span className="chip bg-amber-50 text-amber-700 ring-1 ring-amber-200">
                                    อัปเดตหัวข้อเดิม
                                  </span>
                                )}
                                {diff === "UNCHANGED" && (
                                  <span className="chip bg-slate-100 text-slate-500">
                                    เหมือนเดิม
                                  </span>
                                )}
                                {prev && (
                                  <span className="chip bg-gov-50 text-gov-700">
                                    <ShieldCheck className="size-3" /> เก็บหลักฐานเดิม (
                                    {prev.evidences.length} รายการ)
                                  </span>
                                )}
                                {d.carryOverEvidences && d.carryOverEvidences.length > 0 && (
                                  <label className="chip cursor-pointer bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200">
                                    <input
                                      type="checkbox"
                                      checked={d.carryOverEnabled}
                                      onChange={(e) =>
                                        patchDraft(d._rowId, { carryOverEnabled: e.target.checked })
                                      }
                                      className="size-3 accent-indigo-600"
                                    />
                                    ดึงหลักฐานจากปี {resolvedCarrySourceYear}
                                    {d.carryOverSourceCode && d.carryOverSourceCode !== d.itemCode
                                      ? ` (${d.carryOverSourceCode})`
                                      : ""}{" "}
                                    ({d.carryOverEvidences.length} รายการ)
                                  </label>
                                )}
                              </div>

                              {/* Old title comparison if updated */}
                              {prev && prev.title.trim() !== d.title.trim() && (
                                <p className="text-xs text-slate-500">
                                  ชื่อเดิม:{" "}
                                  <span className="line-through decoration-rose-400">
                                    {prev.title}
                                  </span>
                                </p>
                              )}

                              {/* Editable fields */}
                              <div className="grid gap-2 sm:grid-cols-12">
                                <input
                                  value={d.itemCode}
                                  onChange={(e) =>
                                    patchDraft(d._rowId, { itemCode: e.target.value.toUpperCase() })
                                  }
                                  className="input py-1.5 text-xs font-bold uppercase sm:col-span-2"
                                  aria-label="รหัสข้อ"
                                />
                                <input
                                  value={d.title}
                                  onChange={(e) => patchDraft(d._rowId, { title: e.target.value })}
                                  className="input py-1.5 text-xs font-medium sm:col-span-5"
                                  aria-label="ชื่อหัวข้อ"
                                />
                                <select
                                  value={d.indicatorKey}
                                  onChange={(e) =>
                                    patchDraft(d._rowId, { indicatorKey: e.target.value })
                                  }
                                  className="input cursor-pointer py-1.5 text-xs sm:col-span-3"
                                  aria-label="ตัวชี้วัด"
                                >
                                  {indicators.map((ind) => (
                                    <option key={ind.key} value={ind.key}>
                                      {ind.code}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={d.department}
                                  onChange={(e) =>
                                    patchDraft(d._rowId, { department: e.target.value })
                                  }
                                  className="input cursor-pointer py-1.5 text-xs sm:col-span-2"
                                  aria-label="กองรับผิดชอบ"
                                >
                                  {DEPARTMENTS.map((dept) => (
                                    <option key={dept} value={dept}>
                                      {dept}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <input
                                value={d.description}
                                onChange={(e) =>
                                  patchDraft(d._rowId, { description: e.target.value })
                                }
                                placeholder="คำอธิบาย / แนวทางหลักฐาน"
                                className="input py-1.5 text-xs text-slate-600"
                                aria-label="คำอธิบาย"
                              />
                            </div>

                            <button
                              type="button"
                              onClick={() => removeDraftRow(d._rowId)}
                              className="btn-ghost p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              aria-label={`นำ ${d.itemCode} ออกจากรายการ`}
                              title="นำออกจากรายการนำเข้า"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>

                {/* Existing items not found in scanned document */}
                {summary.missingFromDoc.length > 0 && (
                  <section className="card border-amber-200/80 p-4 sm:p-5">
                    <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-amber-800">
                      <AlertTriangle className="size-4" />
                      หัวข้อเดิมในปี {targetYear} ที่ไม่ปรากฏในเอกสารใหม่ (
                      {summary.missingFromDoc.length} ข้อ)
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      โดยค่าเริ่มต้นระบบจะ<strong>เก็บข้อเหล่านี้ไว้ทั้งหมด</strong>{" "}
                      ติ๊กเลือกเฉพาะข้อที่ถูกยกเลิกในปีนี้และต้องการลบออกจากระบบ
                    </p>
                    <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                      {summary.missingFromDoc.map((it) => (
                        <li key={it.id}>
                          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 p-2.5 text-xs transition hover:border-rose-200">
                            <input
                              type="checkbox"
                              checked={removeIds.has(it.id)}
                              onChange={() => toggleRemoveExisting(it.id)}
                              className="mt-0.5 size-4 accent-rose-600"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="font-semibold text-slate-800">
                                {it.itemCode} {it.title}
                              </span>
                              <span className="mt-0.5 block text-slate-400">
                                {it.department} • {it.evidences.length} หลักฐาน
                              </span>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Sticky Confirm Footer */}
                <div className="sticky bottom-3 z-30">
                  <div className="card space-y-3 border-gov-200 bg-white/95 p-4 shadow-lift backdrop-blur-xl">
                    {summary.carryOverCount > 0 && (
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-indigo-700">
                        <input
                          type="checkbox"
                          checked={autoPublishCarried}
                          onChange={(e) => setAutoPublishCarried(e.target.checked)}
                          className="size-3.5 accent-indigo-600"
                        />
                        ตั้งสถานะเป็น &ldquo;เผยแพร่แล้ว&rdquo; ทันทีสำหรับ {summary.carryOverCount}{" "}
                        ข้อที่ดึงหลักฐานมาจากปี {resolvedCarrySourceYear}
                      </label>
                    )}
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="text-xs text-slate-600">
                        พร้อมนำเข้า/อัปเดต{" "}
                        <strong className="text-gov-700">{summary.selectedCount}</strong> หัวข้อ
                        {summary.carryOverCount > 0 && (
                          <>
                            {" "}
                            • ดึงหลักฐานปีเดิม{" "}
                            <strong className="text-indigo-700">{summary.carryOverCount}</strong> ข้อ
                          </>
                        )}
                        {removeIds.size > 0 && (
                          <>
                            {" "}
                            • ลบข้อที่เลือก{" "}
                            <strong className="text-rose-600">{removeIds.size}</strong> ข้อ
                          </>
                        )}{" "}
                        ลงปีงบประมาณ <strong>{targetYear}</strong>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={resetScan}
                          disabled={applying}
                          className="btn-secondary"
                        >
                          ยกเลิก
                        </button>
                        <button
                          id="apply-scan-button"
                          type="button"
                          onClick={handleApply}
                          disabled={applying || (summary.selectedCount === 0 && removeIds.size === 0)}
                          className="btn-primary"
                        >
                          {applying ? (
                            <Loader2 className="size-4 animate-spin" />
                          ) : (
                            <Save className="size-4" />
                          )}
                          {applying ? "กำลังบันทึก…" : "ยืนยันนำเข้าและอัปเดตหัวข้อ"}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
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
