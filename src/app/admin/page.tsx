"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CalendarPlus,
  CalendarRange,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Copy,
  Edit3,
  ExternalLink,
  FileScan,
  Filter,
  FolderPlus,
  Layers,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Paperclip,
  Plus,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import AdminNav, { getIndicatorAccent, getIndicatorIcon } from "@/components/AdminNav";
import ItemEditorModal from "@/components/ItemEditorModal";
import ProgressHeader from "@/components/ProgressHeader";
import {
  copyToClipboard,
  DepartmentChip,
  formatThaiDateTime,
  StatusBadge,
  ToastViewport,
  useEscapeKey,
  useToast,
} from "@/components/ui";
import { deleteDriveFile } from "@/lib/apiClient";
import { isFirebaseConfigured } from "@/lib/firebase";
import {
  createFiscalYear,
  deleteFiscalYear,
  deleteIndicator,
  deleteItem,
  fetchFiscalYears,
  fetchIndicators,
  fetchItems,
  saveIndicator,
  setFiscalYearActive,
  updateItemStatus,
} from "@/lib/itaData";
import { canEditItem, logout, useAuthUser } from "@/lib/useAuth";
import {
  computeProgress,
  DEPARTMENTS,
  type AppUser,
  type FiscalYear,
  type Indicator,
  type ItaItem,
  type ItemStatus,
} from "@/types/ita";

const UNGROUPED_ID = "__ungrouped__";

interface YearPayload {
  year: string;
  revision: number;
  indicators: Indicator[];
  items: ItaItem[];
  error: string | null;
}

export default function AdminPage() {
  return (
    <Suspense fallback={<FullScreenSpinner text="กำลังเตรียมระบบจัดการข้อมูล…" />}>
      <AdminDashboard />
    </Suspense>
  );
}

function AdminDashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedYear = searchParams.get("year")?.trim() ?? "";

  const auth = useAuthUser();
  const { toasts, show } = useToast();

  const [years, setYears] = useState<FiscalYear[] | null>(null);
  const [manualYear, setManualYear] = useState<string>("");
  const [revision, setRevision] = useState(0);
  const [payload, setPayload] = useState<YearPayload | null>(null);

  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"" | ItemStatus>("");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());

  // Modals
  const [editorState, setEditorState] = useState<{
    open: boolean;
    item: ItaItem | null;
    defaultIndicatorId?: string;
  }>({ open: false, item: null });
  const [yearModalOpen, setYearModalOpen] = useState(false);
  const [deleteYearModalOpen, setDeleteYearModalOpen] = useState(false);
  const [indicatorModal, setIndicatorModal] = useState<{
    open: boolean;
    indicator: Indicator | null;
  }>({ open: false, indicator: null });

  const [busyId, setBusyId] = useState<string | null>(null);
  const [togglingActive, setTogglingActive] = useState(false);

  const profile = auth.profile;
  const isSuper = profile?.role === "SUPER_ADMIN";

  // หากยังไม่ได้เข้าสู่ระบบ ให้กลับไปหน้า /login
  useEffect(() => {
    if (!auth.loading && !auth.firebaseUser && isFirebaseConfigured) {
      router.replace("/login");
    }
  }, [auth.loading, auth.firebaseUser, router]);

  const reloadYears = useCallback(async () => {
    const list = await fetchFiscalYears();
    setYears(list);
    return list;
  }, []);

  // โหลดรายการปีงบประมาณเมื่อยืนยันสิทธิ์แล้ว
  useEffect(() => {
    if (!isFirebaseConfigured || !profile) return;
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
  }, [profile]);

  const selectedYear = useMemo(() => {
    if (!years || years.length === 0) return "";
    if (manualYear && years.some((y) => y.year === manualYear)) return manualYear;
    if (requestedYear && years.some((y) => y.year === requestedYear)) return requestedYear;
    return years.find((y) => y.isActive)?.year ?? years[0].year;
  }, [years, manualYear, requestedYear]);

  // โหลดตัวชี้วัดและหัวข้อของปีที่เลือก
  useEffect(() => {
    if (!isFirebaseConfigured || !profile || !selectedYear) return;
    let cancelled = false;
    Promise.all([fetchIndicators(selectedYear), fetchItems(selectedYear)])
      .then(([indicators, items]) => {
        if (cancelled) return;
        setPayload({ year: selectedYear, revision, indicators, items, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPayload({
          year: selectedYear,
          revision,
          indicators: [],
          items: [],
          error: err instanceof Error ? err.message : "โหลดข้อมูลไม่สำเร็จ",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [profile, selectedYear, revision]);

  const currentYearObj = useMemo(
    () => years?.find((y) => y.year === selectedYear) ?? null,
    [years, selectedYear]
  );

  const loadingYearData = Boolean(
    selectedYear && (!payload || payload.year !== selectedYear || payload.revision !== revision)
  );

  const indicators = useMemo(
    () => (payload?.year === selectedYear ? payload.indicators : []),
    [payload, selectedYear]
  );
  const items = useMemo(
    () => (payload?.year === selectedYear ? payload.items : []),
    [payload, selectedYear]
  );

  // ค่าเริ่มต้นของตัวกรองกอง: STAFF เห็นเฉพาะกองตนเองก่อน (สลับดูทุกกองได้)
  const effectiveDeptFilter =
    deptFilter !== null ? deptFilter : profile && !isSuper ? profile.department : "";

  const departmentOptions = useMemo(() => {
    const set = new Set<string>(DEPARTMENTS);
    if (profile?.department) set.add(profile.department);
    items.forEach((i) => i.department && set.add(i.department));
    return [...set];
  }, [items, profile]);

  const stats = useMemo(() => computeProgress(items), [items]);
  const myDeptStats = useMemo(() => {
    if (!profile || isSuper) return null;
    return computeProgress(items.filter((i) => i.department === profile.department));
  }, [items, profile, isSuper]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (effectiveDeptFilter && i.department !== effectiveDeptFilter) return false;
      if (statusFilter && i.status !== statusFilter) return false;
      if (!q) return true;
      return (
        i.itemCode.toLowerCase().includes(q) ||
        i.title.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q)
      );
    });
  }, [items, search, effectiveDeptFilter, statusFilter]);

  const filterActive = Boolean(search.trim() || effectiveDeptFilter || statusFilter);

  const groups = useMemo(() => {
    const known = new Set(indicators.map((ind) => ind.id));
    const list = indicators.map((ind) => ({
      id: ind.id,
      indicator: ind as Indicator | null,
      code: ind.code,
      title: ind.title,
      all: items.filter((i) => i.indicatorId === ind.id),
      shown: filteredItems.filter((i) => i.indicatorId === ind.id),
    }));
    const orphanAll = items.filter((i) => !known.has(i.indicatorId));
    if (orphanAll.length > 0) {
      list.push({
        id: UNGROUPED_ID,
        indicator: null,
        code: "อื่น ๆ",
        title: "หัวข้อที่ยังไม่ได้จัดหมวดหมู่",
        all: orphanAll,
        shown: filteredItems.filter((i) => !known.has(i.indicatorId)),
      });
    }
    return list;
  }, [indicators, items, filteredItems]);

  const triggerReload = () => setRevision((r) => r + 1);

  const toggleGroup = (id: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleActiveYear = async () => {
    if (!currentYearObj || !isSuper) return;
    setTogglingActive(true);
    try {
      const nextActive = !currentYearObj.isActive;
      await setFiscalYearActive(currentYearObj.year, nextActive);
      await reloadYears();
      show(
        nextActive
          ? `เปิดใช้งานปีงบประมาณ ${currentYearObj.year} เป็นปีหลักแล้ว`
          : `ปิดสถานะ Active ของปีงบประมาณ ${currentYearObj.year} แล้ว`
      );
    } catch (err) {
      show(err instanceof Error ? err.message : "อัปเดตสถานะปีงบประมาณไม่สำเร็จ", "error");
    } finally {
      setTogglingActive(false);
    }
  };

  const handleDeleteIndicator = async (ind: Indicator, count: number) => {
    const msg =
      count > 0
        ? `ยืนยันลบ "${ind.code} ${ind.title}"?\nมีหัวข้อ O-Item อยู่ ${count} รายการ (หัวข้อจะไม่ถูกลบ แต่จะย้ายไปอยู่หมวด "อื่น ๆ")`
        : `ยืนยันลบตัวชี้วัด "${ind.code} ${ind.title}"?`;
    if (!window.confirm(msg)) return;
    setBusyId(`ind:${ind.id}`);
    try {
      await deleteIndicator(ind.id);
      show(`ลบ ${ind.code} เรียบร้อยแล้ว`);
      triggerReload();
    } catch (err) {
      show(err instanceof Error ? err.message : "ลบตัวชี้วัดไม่สำเร็จ", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickStatus = async (item: ItaItem) => {
    if (!profile || !canEditItem(profile, item.department)) return;
    const nextStatus: ItemStatus = item.status === "PUBLISHED" ? "PENDING" : "PUBLISHED";
    setBusyId(`item:${item.id}`);
    try {
      await updateItemStatus(item.id, nextStatus, profile.displayName || profile.email);
      show(
        nextStatus === "PUBLISHED"
          ? `เผยแพร่ ${item.itemCode} แล้ว`
          : `เปลี่ยน ${item.itemCode} เป็นรอดำเนินการแล้ว`
      );
      triggerReload();
    } catch (err) {
      show(err instanceof Error ? err.message : "เปลี่ยนสถานะไม่สำเร็จ", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteItem = async (item: ItaItem) => {
    if (!profile || !canEditItem(profile, item.department)) return;
    const fileCount = item.evidences.filter((e) => e.type === "DRIVE_FILE" && e.driveFileId).length;
    const warn =
      fileCount > 0
        ? `ยืนยันลบข้อ ${item.itemCode} "${item.title}"?\nไฟล์หลักฐานบน Google Drive จำนวน ${fileCount} ไฟล์จะถูกลบไปด้วย`
        : `ยืนยันลบข้อ ${item.itemCode} "${item.title}"?`;
    if (!window.confirm(warn)) return;

    setBusyId(`item:${item.id}`);
    try {
      const driveIds = item.evidences
        .map((e) => (e.type === "DRIVE_FILE" ? e.driveFileId : undefined))
        .filter((id): id is string => Boolean(id));
      await Promise.allSettled(
        driveIds.map((driveFileId) =>
          deleteDriveFile({ driveFileId, itemId: item.id, department: item.department })
        )
      );
      await deleteItem(item.id);
      show(`ลบข้อ ${item.itemCode} เรียบร้อยแล้ว`);
      triggerReload();
    } catch (err) {
      show(err instanceof Error ? err.message : "ลบหัวข้อไม่สำเร็จ", "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleCopyLink = async (itemCode: string) => {
    if (!selectedYear) return;
    const url = `${window.location.origin}/${selectedYear}#${encodeURIComponent(itemCode)}`;
    const ok = await copyToClipboard(url);
    show(ok ? `คัดลอกลิงก์ ${itemCode} แล้ว` : "คัดลอกไม่สำเร็จ", ok ? "success" : "error");
  };

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  // ---------- States ก่อนพร้อมใช้งาน ----------
  if (!isFirebaseConfigured) {
    return (
      <main className="grid min-h-screen place-items-center px-4">
        <div className="card max-w-md p-6 text-center">
          <AlertTriangle className="mx-auto size-10 text-amber-500" />
          <h1 className="mt-3 font-display text-lg font-semibold text-slate-900">
            ยังไม่ได้ตั้งค่า Firebase
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            กรุณากำหนดค่าตัวแปรสภาพแวดล้อมในไฟล์ <code className="font-mono">.env.local</code> ก่อนใช้งานระบบหลังบ้าน
          </p>
          <Link href="/" className="btn-secondary mt-5">
            กลับหน้าหลัก
          </Link>
        </div>
      </main>
    );
  }

  if (auth.loading || (!auth.firebaseUser && !auth.error)) {
    return <FullScreenSpinner text="กำลังตรวจสอบสิทธิ์การเข้าใช้งาน…" />;
  }

  if (auth.firebaseUser && !profile) {
    return (
      <main className="grid min-h-screen place-items-center px-4">
        <div className="card max-w-md p-6 text-center animate-fade-up">
          <AlertCircle className="mx-auto size-10 text-amber-500" />
          <h1 className="mt-3 font-display text-lg font-semibold text-slate-900">
            บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งาน
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {auth.error ?? "กรุณาติดต่อผู้ดูแลระบบเพื่อเพิ่มข้อมูลสิทธิ์ในฐานข้อมูล"}
          </p>
          <div className="mt-5 flex justify-center gap-2">
            <Link href="/" className="btn-secondary">
              หน้าเปิดเผยข้อมูล
            </Link>
            <button type="button" onClick={handleLogout} className="btn-danger">
              <LogOut className="size-4" /> ออกจากระบบ
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (!profile) return null;

  const yearLabel = currentYearObj?.title || (selectedYear ? `ปีงบประมาณ พ.ศ. ${selectedYear}` : "");

  return (
    <div className="flex min-h-screen flex-col">
      {/* ---------- Unified Modern Admin Navigation ---------- */}
      <AdminNav profile={profile} selectedYear={selectedYear} />

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        {/* ---------- User banner on mobile ---------- */}
        <div className="card flex items-center justify-between gap-3 p-3.5 xl:hidden">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`grid size-9 shrink-0 place-items-center rounded-xl ${
                isSuper ? "bg-gov-50 text-gov-600" : "bg-emerald-50 text-emerald-600"
              }`}
            >
              {isSuper ? <ShieldCheck className="size-5" /> : <UserCheck className="size-5" />}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {profile.displayName || profile.email}
              </p>
              <p className="text-xs text-slate-500">
                {isSuper ? "ผู้ดูแลระบบสูงสุด (SUPER_ADMIN)" : `เจ้าหน้าที่ • ${profile.department}`}
              </p>
            </div>
          </div>
          {selectedYear && (
            <Link
              href={`/${selectedYear}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary shrink-0 px-3 py-1.5 text-xs sm:hidden"
            >
              <ExternalLink className="size-3.5" /> หน้าเว็บ
            </Link>
          )}
        </div>

        {/* ---------- หมวดที่ 1: จัดการปีงบประมาณ ---------- */}
        <section className="card overflow-hidden">
          <div className="h-1.5 bg-linear-to-r from-gov-500 via-violet-500 to-emerald-500" />
          <div className="flex flex-col gap-3 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              <label className="relative flex-1 sm:flex-none">
                <span className="sr-only">เลือกปีงบประมาณ</span>
                <CalendarRange className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gov-500" />
                <select
                  id="admin-year-select"
                  value={selectedYear}
                  onChange={(e) => {
                    setManualYear(e.target.value);
                    setCollapsedGroups(new Set());
                  }}
                  disabled={!years || years.length === 0}
                  className="input min-w-52 cursor-pointer py-2 pl-9 pr-8 font-semibold"
                >
                  {!years ? (
                    <option value="">กำลังโหลดปีงบประมาณ…</option>
                  ) : years.length === 0 ? (
                    <option value="">ยังไม่มีปีงบประมาณ</option>
                  ) : (
                    years.map((y) => (
                      <option key={y.id} value={y.year}>
                        ปีงบประมาณ {y.year} {y.isActive ? "(Active)" : ""}
                      </option>
                    ))
                  )}
                </select>
              </label>

              {currentYearObj && (
                <span
                  className={`chip ${
                    currentYearObj.isActive
                      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {currentYearObj.isActive ? "กำลังแสดงเป็นปีหลัก" : "ยังไม่เปิดเป็นปีหลัก"}
                </span>
              )}
            </div>

            {isSuper && (
              <div className="flex flex-wrap items-center gap-2">
                {currentYearObj && (
                  <button
                    type="button"
                    onClick={handleToggleActiveYear}
                    disabled={togglingActive}
                    className="btn-secondary border-amber-200 bg-amber-50/70 px-3 py-1.5 text-xs text-amber-800 hover:bg-amber-100"
                  >
                    {togglingActive ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="size-3.5 text-amber-600" />
                    )}
                    {currentYearObj.isActive ? "ปิดสถานะ Active" : "ตั้งเป็นปี Active"}
                  </button>
                )}
                <button
                  id="create-year-button"
                  type="button"
                  onClick={() => setYearModalOpen(true)}
                  className="btn-secondary border-gov-200 bg-gov-50/70 px-3 py-1.5 text-xs text-gov-700 hover:bg-gov-100"
                >
                  <CalendarPlus className="size-3.5" /> สร้างปีใหม่
                </button>
                {currentYearObj && (
                  <button
                    id="delete-year-button"
                    type="button"
                    onClick={() => setDeleteYearModalOpen(true)}
                    className="btn-danger px-3 py-1.5 text-xs"
                    title={`ลบปีงบประมาณ ${currentYearObj.year}`}
                  >
                    <Trash2 className="size-3.5" /> ลบปีนี้
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* ---------- หมวดที่ 2: เมนูลัดเครื่องมือจัดการ (SUPER_ADMIN) ---------- */}
        {isSuper && (
          <section aria-label="เครื่องมือจัดการระบบ">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Link
                id="scan-doc-link"
                href={selectedYear ? `/admin/scan?year=${selectedYear}` : "/admin/scan"}
                className="group card flex items-center gap-3.5 p-4 transition-all hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-lift"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-violet-500 to-indigo-600 text-white shadow-soft transition group-hover:scale-105">
                  <FileScan className="size-5.5" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-slate-900 group-hover:text-violet-700">
                    สแกนหัวข้อด้วย AI
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    อัปโหลด PDF/รูป อัปเดตข้ออัตโนมัติ
                  </p>
                </div>
              </Link>

              <Link
                id="clone-year-link"
                href={selectedYear ? `/admin/clone?from=${selectedYear}` : "/admin/clone"}
                className="group card flex items-center gap-3.5 p-4 transition-all hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-lift"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-sky-500 to-cyan-600 text-white shadow-soft transition group-hover:scale-105">
                  <Copy className="size-5.5" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-slate-900 group-hover:text-sky-700">
                    คัดลอกข้ามปีงบประมาณ
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    ดึงหลักฐานพื้นฐานปีเดิมมาใช้ต่อ
                  </p>
                </div>
              </Link>

              <Link
                id="manage-users-link"
                href="/admin/users"
                className="group card flex items-center gap-3.5 p-4 transition-all hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-lift"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-emerald-500 to-teal-600 text-white shadow-soft transition group-hover:scale-105">
                  <Users className="size-5.5" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-slate-900 group-hover:text-emerald-700">
                    จัดการเจ้าหน้าที่กอง
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    เพิ่มบัญชีและกำหนดสิทธิ์แต่ละกอง
                  </p>
                </div>
              </Link>

              <button
                id="quick-add-indicator-card"
                type="button"
                disabled={!selectedYear}
                onClick={() => setIndicatorModal({ open: true, indicator: null })}
                className="group card flex items-center gap-3.5 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-amber-300 hover:shadow-lift disabled:opacity-50"
              >
                <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-linear-to-br from-amber-500 to-orange-500 text-white shadow-soft transition group-hover:scale-105">
                  <FolderPlus className="size-5.5" />
                </span>
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-slate-900 group-hover:text-amber-700">
                    เพิ่มหมวดหมู่ตัวชี้วัด
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">
                    จัดกลุ่มตัวชี้วัดใหม่ในปี {selectedYear || "…"}
                  </p>
                </div>
              </button>
            </div>
          </section>
        )}

        {/* ---------- กรณียังไม่มีปีงบประมาณเลย ---------- */}
        {years !== null && years.length === 0 ? (
          <section className="card flex flex-col items-center gap-3 p-12 text-center animate-fade-up">
            <CalendarPlus className="size-12 text-gov-400" />
            <h2 className="font-display text-lg font-semibold text-slate-900">
              ยังไม่มีปีงบประมาณในระบบ
            </h2>
            <p className="max-w-md text-sm text-slate-500">
              {isSuper
                ? "เริ่มต้นด้วยการสร้างปีงบประมาณ (เช่น 2569) จากนั้นเพิ่มหมวดหมู่ตัวชี้วัดและหัวข้อ O1–O43"
                : "กรุณารอผู้ดูแลระบบสร้างปีงบประมาณและหมวดหมู่ตัวชี้วัดก่อนเริ่มแนบหลักฐาน"}
            </p>
            {isSuper && (
              <button
                type="button"
                onClick={() => setYearModalOpen(true)}
                className="btn-primary mt-2"
              >
                <CalendarPlus className="size-4" /> สร้างปีงบประมาณแรก
              </button>
            )}
          </section>
        ) : (
          selectedYear && (
            <>
              {/* ---------- Progress Summary ---------- */}
              <div className="grid gap-4 lg:grid-cols-[1fr_auto]">
                <ProgressHeader stats={stats} yearLabel={yearLabel} compact />
                {myDeptStats && (
                  <section className="card flex flex-col justify-between p-4 sm:min-w-64">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">
                        ความคืบหน้ากองของคุณ
                      </p>
                      <p className="mt-0.5 font-display text-base font-semibold text-slate-900">
                        {profile.department}
                      </p>
                    </div>
                    <div className="my-3 flex items-baseline gap-1">
                      <span className="font-display text-3xl font-bold tabular-nums text-emerald-700">
                        {myDeptStats.percent}
                      </span>
                      <span className="text-sm font-semibold text-emerald-500">%</span>
                      <span className="ml-auto text-xs text-slate-500">
                        {myDeptStats.published}/{myDeptStats.total} ข้อ
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-[width] duration-700"
                        style={{ width: `${myDeptStats.percent}%` }}
                      />
                    </div>
                  </section>
                )}
              </div>

              {/* ---------- Actions & Filter Toolbar ---------- */}
              <section className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <div className="flex flex-1 flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                    <input
                      id="admin-search-input"
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="ค้นหารหัสข้อ เช่น O1 หรือชื่อหัวข้อ…"
                      className="input pl-10 pr-9 shadow-soft"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch("")}
                        aria-label="ล้างคำค้นหา"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:bg-slate-100"
                      >
                        <X className="size-4" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:flex">
                    <label className="relative">
                      <span className="sr-only">กรองตามกอง</span>
                      <Filter className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                      <select
                        id="admin-dept-filter"
                        value={effectiveDeptFilter}
                        onChange={(e) => setDeptFilter(e.target.value)}
                        className="input cursor-pointer pl-9 shadow-soft sm:w-44"
                      >
                        <option value="">ทุกกอง</option>
                        {departmentOptions.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </label>
                    <select
                      id="admin-status-filter"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value as "" | ItemStatus)}
                      aria-label="กรองตามสถานะ"
                      className="input cursor-pointer shadow-soft sm:w-40"
                    >
                      <option value="">ทุกสถานะ</option>
                      <option value="PUBLISHED">เผยแพร่แล้ว</option>
                      <option value="PENDING">รอดำเนินการ</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {isSuper && (
                    <button
                      id="add-indicator-button"
                      type="button"
                      onClick={() => setIndicatorModal({ open: true, indicator: null })}
                      className="btn-secondary"
                    >
                      <FolderPlus className="size-4" /> เพิ่มตัวชี้วัดหลัก
                    </button>
                  )}
                  <button
                    id="add-item-button"
                    type="button"
                    onClick={() =>
                      setEditorState({
                        open: true,
                        item: null,
                        defaultIndicatorId: indicators[0]?.id,
                      })
                    }
                    className="btn-primary"
                  >
                    <Plus className="size-4" /> เพิ่มหัวข้อ O-Item
                  </button>
                </div>
              </section>

              {/* ---------- Filter Notice ---------- */}
              {filterActive && !loadingYearData && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span>
                    แสดง <strong className="text-gov-700">{filteredItems.length}</strong> จาก{" "}
                    {items.length} รายการ
                  </span>
                  {!isSuper && effectiveDeptFilter === profile.department && (
                    <span className="chip bg-gov-50 text-gov-700">
                      กรองเฉพาะกองของคุณ ({profile.department})
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setDeptFilter("");
                      setStatusFilter("");
                    }}
                    className="font-medium text-gov-600 hover:underline"
                  >
                    แสดงทั้งหมด
                  </button>
                </div>
              )}

              {/* ---------- Error / Loading / Indicator Groups ---------- */}
              {loadingYearData && (
                <div className="space-y-4">
                  {[0, 1].map((k) => (
                    <div key={k} className="card p-5">
                      <div className="skeleton h-5 w-48" />
                      <div className="mt-4 space-y-2.5">
                        <div className="skeleton h-14" />
                        <div className="skeleton h-14" />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {!loadingYearData && payload?.error && (
                <div className="card flex items-start gap-3 border-rose-200 bg-rose-50 p-5 text-rose-700">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0" />
                  <div>
                    <p className="font-semibold">ไม่สามารถโหลดข้อมูลได้</p>
                    <p className="text-sm">{payload.error}</p>
                  </div>
                </div>
              )}

              {!loadingYearData && !payload?.error && groups.length === 0 && (
                <div className="card flex flex-col items-center gap-3 p-12 text-center text-slate-500">
                  <Layers className="size-10 text-slate-300" />
                  <p className="font-medium text-slate-700">
                    ยังไม่มีตัวชี้วัดและหัวข้อในปีงบประมาณ {selectedYear}
                  </p>
                  <p className="max-w-md text-xs text-slate-500">
                    {isSuper
                      ? "เพิ่มหมวดหมู่ตัวชี้วัดหลัก (เช่น ตัวชี้วัดที่ 9 การเปิดเผยข้อมูล) หรือคัดลอกโครงสร้างจากปีงบประมาณก่อนหน้า"
                      : "ยังไม่มีรายการสำหรับปีนี้ กรุณาติดต่อผู้ดูแลระบบหรือกดเพิ่มหัวข้อของกองตนเอง"}
                  </p>
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    {isSuper && (
                      <>
                        <button
                          type="button"
                          onClick={() => setIndicatorModal({ open: true, indicator: null })}
                          className="btn-secondary"
                        >
                          <FolderPlus className="size-4" /> เพิ่มตัวชี้วัดหลัก
                        </button>
                        <Link href="/admin/clone" className="btn-secondary">
                          <Copy className="size-4" /> คัดลอกข้ามปี
                        </Link>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditorState({ open: true, item: null })}
                      className="btn-primary"
                    >
                      <Plus className="size-4" /> เพิ่มหัวข้อ O-Item
                    </button>
                  </div>
                </div>
              )}

              {!loadingYearData && !payload?.error && groups.length > 0 && (
                <div className="space-y-4">
                  {groups.map((g, gi) => {
                    const isOpen = !collapsedGroups.has(g.id);
                    const gStats = computeProgress(g.all);
                    const indBusy = g.indicator ? busyId === `ind:${g.indicator.id}` : false;
                    const accent = getIndicatorAccent(gi);
                    const GroupIcon = getIndicatorIcon(g.title);
                    const badgeText = g.code.replace(/[^\d.]+/g, "") || "•";
                    const showCodeLabel = g.code.trim() && g.code.trim() !== badgeText;
                    return (
                      <section key={g.id} className={`card overflow-hidden ${accent.border}`}>
                        {/* Group Header */}
                        <div
                          className={`flex flex-wrap items-center gap-2 px-4 py-3.5 transition sm:px-5 ${accent.headerBg}`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleGroup(g.id)}
                            aria-expanded={isOpen}
                            className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          >
                            <span
                              className={`grid size-10 shrink-0 place-items-center rounded-xl ${accent.badge}`}
                            >
                              <GroupIcon className="size-5" strokeWidth={2} />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`chip py-0.5 text-[11px] font-semibold ${accent.pill}`}
                                >
                                  {showCodeLabel ? g.code : `หมวด ${badgeText}`}
                                </span>
                              </div>
                              <h2 className="mt-0.5 truncate font-display text-base font-bold text-slate-900">
                                {g.title}
                              </h2>
                            </div>
                            <ChevronDown
                              className={`size-5 shrink-0 text-slate-400 transition-transform ${
                                isOpen ? "rotate-180" : ""
                              }`}
                            />
                          </button>

                          <div className="flex items-center gap-1.5">
                            <span className="chip bg-white text-slate-600 ring-1 ring-slate-200">
                              {gStats.published}/{gStats.total} เผยแพร่
                            </span>
                            {g.indicator && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditorState({
                                    open: true,
                                    item: null,
                                    defaultIndicatorId: g.indicator?.id,
                                  })
                                }
                                className="btn-ghost px-2.5 py-1.5 text-xs text-gov-700 hover:bg-gov-50"
                                title="เพิ่มหัวข้อในหมวดนี้"
                              >
                                <Plus className="size-3.5" />
                                <span className="hidden sm:inline">เพิ่มข้อ</span>
                              </button>
                            )}
                            {isSuper && g.indicator && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setIndicatorModal({ open: true, indicator: g.indicator })
                                  }
                                  disabled={indBusy}
                                  className="btn-ghost p-1.5 text-slate-500 hover:text-gov-700"
                                  aria-label={`แก้ไข ${g.code}`}
                                  title="แก้ไขตัวชี้วัด"
                                >
                                  <Edit3 className="size-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleDeleteIndicator(g.indicator as Indicator, g.all.length)
                                  }
                                  disabled={indBusy}
                                  className="btn-ghost p-1.5 text-rose-500 hover:bg-rose-50 hover:text-rose-600"
                                  aria-label={`ลบ ${g.code}`}
                                  title="ลบตัวชี้วัด"
                                >
                                  {indBusy ? (
                                    <Loader2 className="size-4 animate-spin" />
                                  ) : (
                                    <Trash2 className="size-4" />
                                  )}
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Items List */}
                        {isOpen && (
                          <div className="border-t border-slate-100">
                            {g.shown.length === 0 ? (
                              <p className="px-5 py-6 text-center text-sm text-slate-400">
                                {g.all.length === 0
                                  ? "ยังไม่มีหัวข้อ O-Item ในหมวดหมู่นี้"
                                  : "ไม่มีหัวข้อในหมวดนี้ที่ตรงกับตัวกรอง"}
                              </p>
                            ) : (
                              <ul className="divide-y divide-slate-100">
                                {g.shown.map((item) => (
                                  <AdminItemRow
                                    key={item.id}
                                    item={item}
                                    profile={profile}
                                    busy={busyId === `item:${item.id}`}
                                    onEdit={() => setEditorState({ open: true, item })}
                                    onToggleStatus={() => handleQuickStatus(item)}
                                    onCopyLink={() => handleCopyLink(item.itemCode)}
                                    onDelete={() => handleDeleteItem(item)}
                                  />
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              )}
            </>
          )
        )}
      </main>

      {/* ---------- ItemEditorModal (เพิ่ม/แก้ไข O-Item + หลายไฟล์/หลายลิงก์) ---------- */}
      {editorState.open && selectedYear && (
        <ItemEditorModal
          item={editorState.item}
          fiscalYear={selectedYear}
          indicators={indicators}
          profile={profile}
          defaultIndicatorId={editorState.defaultIndicatorId}
          suggestedSortOrder={items.length + 1}
          onClose={() => setEditorState({ open: false, item: null })}
          onSaved={(msg) => {
            setEditorState({ open: false, item: null });
            show(msg);
            triggerReload();
          }}
        />
      )}

      {/* ---------- Create Fiscal Year Modal (SUPER_ADMIN) ---------- */}
      {yearModalOpen && isSuper && (
        <CreateYearModal
          onClose={() => setYearModalOpen(false)}
          onCreated={async (newYear) => {
            setYearModalOpen(false);
            await reloadYears();
            setManualYear(newYear);
            show(`สร้างปีงบประมาณ ${newYear} เรียบร้อยแล้ว`);
          }}
        />
      )}

      {/* ---------- Delete Fiscal Year Modal (SUPER_ADMIN) ---------- */}
      {deleteYearModalOpen && isSuper && currentYearObj && (
        <DeleteYearModal
          yearObj={currentYearObj}
          indicatorCount={indicators.length}
          itemCount={items.length}
          onClose={() => setDeleteYearModalOpen(false)}
          onDeleted={async (deletedYear, counts) => {
            setDeleteYearModalOpen(false);
            setManualYear("");
            setPayload(null);
            await reloadYears();
            show(
              `ลบปีงบประมาณ ${deletedYear} เรียบร้อยแล้ว (ตัวชี้วัด ${counts.deletedIndicators} หมวด, หัวข้อ ${counts.deletedItems} ข้อ)`
            );
          }}
        />
      )}

      {/* ---------- Indicator Modal (SUPER_ADMIN) ---------- */}
      {indicatorModal.open && isSuper && selectedYear && (
        <IndicatorModal
          fiscalYear={selectedYear}
          indicator={indicatorModal.indicator}
          suggestedSortOrder={indicators.length + 1}
          onClose={() => setIndicatorModal({ open: false, indicator: null })}
          onSaved={(msg) => {
            setIndicatorModal({ open: false, indicator: null });
            show(msg);
            triggerReload();
          }}
        />
      )}

      <ToastViewport toasts={toasts} />
    </div>
  );
}

/* ================================================================ */

function AdminItemRow({
  item,
  profile,
  busy,
  onEdit,
  onToggleStatus,
  onCopyLink,
  onDelete,
}: {
  item: ItaItem;
  profile: AppUser;
  busy: boolean;
  onEdit: () => void;
  onToggleStatus: () => void;
  onCopyLink: () => void;
  onDelete: () => void;
}) {
  const editable = canEditItem(profile, item.department);
  return (
    <li className="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-slate-50/70 sm:px-5 lg:flex-row lg:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className="mt-0.5 inline-flex min-w-12 justify-center rounded-lg bg-linear-to-b from-gov-500 to-gov-700 px-2 py-1 font-display text-sm font-bold text-white shadow-soft">
          {item.itemCode}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-medium leading-snug text-slate-900">{item.title}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <StatusBadge status={item.status} />
            <DepartmentChip department={item.department} />
            <span className="chip bg-slate-100 text-slate-600">
              <Paperclip className="size-3" /> {item.evidences.length} หลักฐาน
            </span>
            {item.updatedAt && (
              <span className="text-xs text-slate-400">
                อัปเดต {formatThaiDateTime(item.updatedAt)}
                {item.updatedBy ? ` โดย ${item.updatedBy}` : ""}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pl-15 lg:shrink-0 lg:pl-0">
        <button
          type="button"
          onClick={onCopyLink}
          className="btn-ghost px-2.5 py-1.5 text-xs text-slate-600"
          title={`คัดลอกลิงก์ ${item.itemCode}`}
        >
          <Link2 className="size-3.5" /> ลิงก์
        </button>

        {editable ? (
          <>
            <button
              type="button"
              onClick={onToggleStatus}
              disabled={busy}
              className="btn-secondary px-2.5 py-1.5 text-xs"
              title={item.status === "PUBLISHED" ? "เปลี่ยนเป็นรอดำเนินการ" : "เผยแพร่ทันที"}
            >
              {busy ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : item.status === "PUBLISHED" ? (
                <Clock3 className="size-3.5 text-amber-600" />
              ) : (
                <CheckCircle2 className="size-3.5 text-emerald-600" />
              )}
              {item.status === "PUBLISHED" ? "ซ่อน" : "เผยแพร่"}
            </button>
            <button
              type="button"
              onClick={onEdit}
              disabled={busy}
              className="btn-primary px-3 py-1.5 text-xs"
            >
              <Edit3 className="size-3.5" /> แก้ไข / แนบหลักฐาน
            </button>
            <button
              type="button"
              onClick={onDelete}
              disabled={busy}
              className="btn-ghost p-1.5 text-rose-500 hover:bg-rose-50 hover:text-rose-600"
              aria-label={`ลบ ${item.itemCode}`}
              title="ลบหัวข้อ"
            >
              <Trash2 className="size-4" />
            </button>
          </>
        ) : (
          <span className="chip bg-slate-100 text-slate-500">
            <Lock className="size-3" /> เฉพาะ {item.department}
          </span>
        )}
      </div>
    </li>
  );
}

/* ================================================================ */

function CreateYearModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (year: string) => Promise<void>;
}) {
  const defaultYear = String(new Date().getFullYear() + 543);
  const [year, setYear] = useState(defaultYear);
  const [title, setTitle] = useState(`ปีงบประมาณ พ.ศ. ${defaultYear}`);
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEscapeKey(!saving, onClose);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanYear = year.trim();
    if (!/^\d{4}$/.test(cleanYear)) {
      setError("กรุณาระบุปีงบประมาณเป็นตัวเลข พ.ศ. 4 หลัก เช่น 2569");
      return;
    }
    setSaving(true);
    try {
      await createFiscalYear(
        cleanYear,
        title.trim() || `ปีงบประมาณ พ.ศ. ${cleanYear}`,
        isActive
      );
      await onCreated(cleanYear);
    } catch (err) {
      setError(err instanceof Error ? err.message : "สร้างปีงบประมาณไม่สำเร็จ");
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-year-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl animate-pop"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 id="create-year-title" className="font-display text-lg font-semibold text-slate-900">
            สร้างปีงบประมาณใหม่
          </h2>
          <button type="button" onClick={onClose} className="btn-ghost p-1.5" aria-label="ปิด">
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">
          <div>
            <label htmlFor="fy-year" className="label">
              ปีงบประมาณ (พ.ศ.) <span className="text-rose-500">*</span>
            </label>
            <input
              id="fy-year"
              value={year}
              onChange={(e) => {
                const v = e.target.value;
                setYear(v);
                if (/^\d{4}$/.test(v.trim())) setTitle(`ปีงบประมาณ พ.ศ. ${v.trim()}`);
              }}
              placeholder="เช่น 2569"
              className="input"
              required
            />
          </div>
          <div>
            <label htmlFor="fy-title" className="label">
              ชื่อแสดงผล
            </label>
            <input
              id="fy-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="ปีงบประมาณ พ.ศ. 2569"
              className="input"
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
              className="size-4 accent-gov-600"
            />
            ตั้งเป็นปีงบประมาณที่เปิดใช้งานหลัก (Active)
          </label>
          {error && (
            <p className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
              <AlertCircle className="size-4 shrink-0" /> {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={saving}>
            ยกเลิก
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <CalendarPlus className="size-4" />}
            สร้างปีงบประมาณ
          </button>
        </div>
      </form>
    </div>
  );
}

/* ================================================================ */

function IndicatorModal({
  fiscalYear,
  indicator,
  suggestedSortOrder,
  onClose,
  onSaved,
}: {
  fiscalYear: string;
  indicator: Indicator | null;
  suggestedSortOrder: number;
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const isEdit = Boolean(indicator);
  const [code, setCode] = useState(indicator?.code ?? "");
  const [title, setTitle] = useState(indicator?.title ?? "");
  const [sortOrder, setSortOrder] = useState<number>(indicator?.sortOrder ?? suggestedSortOrder);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEscapeKey(!saving, onClose);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!code.trim() || !title.trim()) {
      setError("กรุณากรอกรหัสตัวชี้วัดและชื่อหมวดหมู่ให้ครบถ้วน");
      return;
    }
    setSaving(true);
    try {
      await saveIndicator(
        {
          fiscalYear,
          code: code.trim(),
          title: title.trim(),
          sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
        },
        indicator?.id
      );
      onSaved(isEdit ? `แก้ไข ${code.trim()} เรียบร้อยแล้ว` : `เพิ่ม ${code.trim()} เรียบร้อยแล้ว`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกตัวชี้วัดไม่สำเร็จ");
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="indicator-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl animate-pop"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2
              id="indicator-modal-title"
              className="font-display text-lg font-semibold text-slate-900"
            >
              {isEdit ? "แก้ไขตัวชี้วัดหลัก" : "เพิ่มตัวชี้วัดหลัก"}
            </h2>
            <p className="text-xs text-slate-500">ปีงบประมาณ {fiscalYear}</p>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost p-1.5" aria-label="ปิด">
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">
          <div>
            <label htmlFor="ind-code" className="label">
              รหัสตัวชี้วัด <span className="text-rose-500">*</span>
            </label>
            <input
              id="ind-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="เช่น ตัวชี้วัดที่ 9"
              className="input"
              required
            />
          </div>
          <div>
            <label htmlFor="ind-title" className="label">
              ชื่อหมวดหมู่ตัวชี้วัด <span className="text-rose-500">*</span>
            </label>
            <input
              id="ind-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="เช่น การเปิดเผยข้อมูล"
              className="input"
              required
            />
          </div>
          <div>
            <label htmlFor="ind-sort" className="label">
              ลำดับการแสดงผล
            </label>
            <input
              id="ind-sort"
              type="number"
              value={sortOrder}
              onChange={(e) => setSortOrder(Number(e.target.value))}
              className="input"
            />
          </div>
          {error && (
            <p className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
              <AlertCircle className="size-4 shrink-0" /> {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={saving}>
            ยกเลิก
          </button>
          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? <Loader2 className="size-4 animate-spin" /> : <FolderPlus className="size-4" />}
            {isEdit ? "บันทึกการแก้ไข" : "เพิ่มตัวชี้วัด"}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ================================================================ */

function DeleteYearModal({
  yearObj,
  indicatorCount,
  itemCount,
  onClose,
  onDeleted,
}: {
  yearObj: FiscalYear;
  indicatorCount: number;
  itemCount: number;
  onClose: () => void;
  onDeleted: (
    year: string,
    counts: { deletedIndicators: number; deletedItems: number }
  ) => Promise<void>;
}) {
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEscapeKey(!deleting, onClose);

  const matched = confirmText.trim() === yearObj.year;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!matched || deleting) return;
    setError(null);
    setDeleting(true);
    try {
      const counts = await deleteFiscalYear(yearObj.year);
      await onDeleted(yearObj.year, counts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "ลบปีงบประมาณไม่สำเร็จ");
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-year-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl animate-pop"
      >
        <div className="flex items-center justify-between border-b border-rose-100 bg-rose-50/70 px-5 py-4">
          <div className="flex items-center gap-2.5 text-rose-700">
            <AlertTriangle className="size-5 shrink-0" />
            <h2 id="delete-year-title" className="font-display text-lg font-semibold">
              ยืนยันลบปีงบประมาณ {yearObj.year}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="btn-ghost p-1.5 text-rose-600 hover:bg-rose-100"
            aria-label="ปิด"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5 text-sm text-slate-600">
          <p>
            การดำเนินการนี้จะลบข้อมูลของ{" "}
            <strong className="text-slate-900">{yearObj.title || `ปีงบประมาณ ${yearObj.year}`}</strong>{" "}
            ออกจากฐานข้อมูลอย่างถาวร ไม่สามารถกู้คืนได้:
          </p>
          <ul className="space-y-1 rounded-xl border border-rose-200 bg-rose-50/50 px-3.5 py-2.5 text-xs text-rose-800">
            <li>• เอกสารปีงบประมาณ <strong>{yearObj.year}</strong></li>
            <li>• หมวดหมู่ตัวชี้วัดหลักทั้งหมด <strong>{indicatorCount}</strong> หมวด</li>
            <li>• หัวข้อ O-Item ทั้งหมด <strong>{itemCount}</strong> ข้อ</li>
          </ul>
          <p className="text-xs text-slate-500">
            หมายเหตุ: ไฟล์ที่อัปโหลดไว้บน Google Drive จะยังไม่ถูกลบอัตโนมัติ เพื่อป้องกันกระทบหลักฐานที่ใช้ร่วมกับปีงบประมาณอื่น
          </p>

          <div>
            <label htmlFor="confirm-delete-year" className="label">
              พิมพ์เลขปี <strong className="font-mono text-rose-600">{yearObj.year}</strong> เพื่อยืนยันการลบ
            </label>
            <input
              id="confirm-delete-year"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={`พิมพ์ ${yearObj.year}`}
              autoComplete="off"
              className="input font-mono font-semibold"
              required
            />
          </div>

          {error && (
            <p className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
              <AlertCircle className="size-4 shrink-0" /> {error}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3.5">
          <button type="button" onClick={onClose} className="btn-secondary" disabled={deleting}>
            ยกเลิก
          </button>
          <button
            id="confirm-delete-year-button"
            type="submit"
            disabled={!matched || deleting}
            className="btn bg-rose-600 text-white shadow-soft hover:bg-rose-700 focus-visible:ring-rose-200"
          >
            {deleting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
            {deleting ? "กำลังลบข้อมูล…" : `ลบปีงบประมาณ ${yearObj.year}`}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ================================================================ */

function FullScreenSpinner({ text }: { text: string }) {
  return (
    <main className="grid min-h-screen place-items-center px-4">
      <div className="flex flex-col items-center gap-3 text-center">
        <div className="size-10 animate-spin rounded-full border-4 border-gov-100 border-t-gov-600" />
        <p className="text-sm text-slate-500">{text}</p>
      </div>
    </main>
  );
}
