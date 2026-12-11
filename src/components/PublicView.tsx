"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarRange,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  ExternalLink,
  FileText,
  Filter,
  FolderOpen,
  Link2,
  LogIn,
  Paperclip,
  Search,
  SearchX,
  X,
} from "lucide-react";
import { getIndicatorAccent, getIndicatorIcon } from "@/components/AdminNav";
import ProgressHeader from "@/components/ProgressHeader";
import {
  copyToClipboard,
  DepartmentChip,
  Emblem,
  StatusBadge,
  ToastViewport,
  useToast,
} from "@/components/ui";
import { isFirebaseConfigured } from "@/lib/firebase";
import { fetchFiscalYears, fetchIndicators, fetchItems } from "@/lib/itaData";
import {
  computeProgress,
  DEPARTMENTS,
  type Evidence,
  type FiscalYear,
  type Indicator,
  type ItaItem,
  type ItemStatus,
} from "@/types/ita";

const UNGROUPED_ID = "__ungrouped__";

interface YearData {
  year: string;
  indicators: Indicator[];
  items: ItaItem[];
  error: string | null;
}

interface Props {
  year: string;
}

export default function PublicView({ year }: Props) {
  const router = useRouter();
  const { toasts, show } = useToast();

  const [years, setYears] = useState<FiscalYear[]>([]);
  const [data, setData] = useState<YearData | null>(null);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | ItemStatus>("");
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());
  const [highlightCode, setHighlightCode] = useState<string | null>(null);
  const itemsRef = useRef<ItaItem[]>([]);

  const loading = isFirebaseConfigured && (!data || data.year !== year);

  /** เปิดรายการตาม Hash (#O1) แล้วเลื่อนไปยังตำแหน่ง */
  const applyHash = useCallback((items: ItaItem[]) => {
    const raw = decodeURIComponent(window.location.hash.replace(/^#/, "")).trim();
    if (!raw) return;
    const target = items.find((i) => i.itemCode.toLowerCase() === raw.toLowerCase());
    if (!target) return;
    setSearch("");
    setDeptFilter("");
    setStatusFilter("");
    setOpenGroups((s) => new Set(s).add(target.indicatorId || UNGROUPED_ID));
    setOpenItems((s) => new Set(s).add(target.id));
    setHighlightCode(target.itemCode);
    // รอให้ DOM กางรายการก่อน แล้วค่อยเลื่อน
    window.setTimeout(() => {
      document
        .getElementById(target.itemCode)
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 120);
    window.setTimeout(() => setHighlightCode(null), 2600);
  }, []);

  // โหลดรายการปีงบประมาณ
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    fetchFiscalYears()
      .then(setYears)
      .catch(() => setYears([]));
  }, []);

  // โหลดข้อมูลตัวชี้วัด + หัวข้อของปีที่เลือก
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    let cancelled = false;
    Promise.all([fetchIndicators(year), fetchItems(year)])
      .then(([indicators, items]) => {
        if (cancelled) return;
        itemsRef.current = items;
        setData({ year, indicators, items, error: null });
        setOpenGroups(new Set([...indicators.map((i) => i.id), UNGROUPED_ID]));
        setOpenItems(new Set());
        applyHash(items);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setData({
          year,
          indicators: [],
          items: [],
          error: err instanceof Error ? err.message : "โหลดข้อมูลไม่สำเร็จ",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [year, applyHash]);

  // รองรับการเปลี่ยน Hash ระหว่างใช้งาน
  useEffect(() => {
    const onHash = () => applyHash(itemsRef.current);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [applyHash]);

  const items = useMemo(() => (data?.year === year ? data.items : []), [data, year]);
  const indicators = useMemo(
    () => (data?.year === year ? data.indicators : []),
    [data, year]
  );
  const stats = useMemo(() => computeProgress(items), [items]);
  const currentYear = years.find((y) => y.year === year);
  const yearLabel = currentYear?.title || `ปีงบประมาณ พ.ศ. ${year}`;

  const departmentOptions = useMemo(() => {
    const set = new Set<string>(DEPARTMENTS);
    items.forEach((i) => i.department && set.add(i.department));
    return [...set];
  }, [items]);

  const filterActive = Boolean(search.trim() || deptFilter || statusFilter);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((i) => {
      if (deptFilter && i.department !== deptFilter) return false;
      if (statusFilter && i.status !== statusFilter) return false;
      if (!q) return true;
      return (
        i.itemCode.toLowerCase().includes(q) ||
        i.title.toLowerCase().includes(q) ||
        i.description.toLowerCase().includes(q)
      );
    });
  }, [items, search, deptFilter, statusFilter]);

  const groups = useMemo(() => {
    const known = new Set(indicators.map((i) => i.id));
    const list = indicators.map((ind) => ({
      id: ind.id,
      code: ind.code,
      title: ind.title,
      all: items.filter((i) => i.indicatorId === ind.id),
      shown: filteredItems.filter((i) => i.indicatorId === ind.id),
    }));
    const orphanAll = items.filter((i) => !known.has(i.indicatorId));
    if (orphanAll.length) {
      list.push({
        id: UNGROUPED_ID,
        code: "อื่น ๆ",
        title: "หัวข้อที่ยังไม่ได้จัดหมวดหมู่",
        all: orphanAll,
        shown: filteredItems.filter((i) => !known.has(i.indicatorId)),
      });
    }
    return filterActive ? list.filter((g) => g.shown.length > 0) : list;
  }, [indicators, items, filteredItems, filterActive]);

  const toggle = (setter: typeof setOpenGroups, id: string) =>
    setter((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allExpanded = groups.length > 0 && groups.every((g) => openGroups.has(g.id));
  const toggleAll = () => {
    if (allExpanded) {
      setOpenGroups(new Set());
      setOpenItems(new Set());
    } else {
      setOpenGroups(new Set(groups.map((g) => g.id)));
    }
  };

  const handleCopy = async (code: string) => {
    const url = `${window.location.origin}/${year}#${encodeURIComponent(code)}`;
    const ok = await copyToClipboard(url);
    show(ok ? `คัดลอกลิงก์ ${code} แล้ว` : "คัดลอกไม่สำเร็จ", ok ? "success" : "error");
  };

  const clearFilters = () => {
    setSearch("");
    setDeptFilter("");
    setStatusFilter("");
  };

  return (
    <div className="flex min-h-screen flex-col">
      {/* ---------- Header ---------- */}
      <header className="sticky top-0 z-40 border-b border-white/60 bg-white/75 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:px-6">
          <Emblem className="size-10 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-sm font-semibold text-slate-900 sm:text-base">
              เทศบาลตำบลเวียงตาล
            </p>
            <p className="truncate text-xs text-slate-500">อำเภอห้างฉัตร จังหวัดลำปาง</p>
          </div>
          <label className="relative hidden sm:block">
            <span className="sr-only">เลือกปีงบประมาณ</span>
            <CalendarRange className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gov-500" />
            <select
              id="year-select-desktop"
              value={year}
              onChange={(e) => router.push(`/${e.target.value}`)}
              className="input w-auto cursor-pointer py-2 pl-9 pr-8 font-medium"
            >
              {(years.length ? years : [{ id: year, year } as FiscalYear]).map((y) => (
                <option key={y.id} value={y.year}>
                  ปีงบประมาณ {y.year}
                </option>
              ))}
            </select>
          </label>
          <Link href="/login" id="staff-login-link" className="btn-secondary px-3 py-2">
            <LogIn className="size-4" />
            <span className="hidden sm:inline">เจ้าหน้าที่</span>
          </Link>
        </div>
      </header>

      {/* ---------- Hero ---------- */}
      <section className="relative overflow-hidden bg-linear-to-br from-gov-700 via-gov-800 to-gov-950 text-white">
        <div className="pointer-events-none absolute -right-24 -top-24 size-96 rounded-full bg-gov-400/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 left-10 size-80 rounded-full bg-gold-400/20 blur-3xl" />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,.6) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.6) 1px, transparent 1px)",
            backgroundSize: "36px 36px",
          }}
        />
        <div className="relative mx-auto grid max-w-6xl gap-6 px-4 pb-24 pt-10 sm:px-6 lg:grid-cols-[1.3fr_1fr] lg:items-center lg:pb-28 lg:pt-14">
          <div className="animate-fade-up">
            <span className="chip bg-white/10 text-gold-300 ring-1 ring-white/20">
              Integrity &amp; Transparency Assessment
            </span>
            <h1 className="mt-4 font-display text-3xl font-bold leading-tight sm:text-4xl lg:text-5xl">
              การเปิดเผยข้อมูลสาธารณะ
              <span className="block bg-linear-to-r from-gold-300 to-gold-500 bg-clip-text text-transparent">
                ITA {year}
              </span>
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-gov-100 sm:text-base">
              การประเมินคุณธรรมและความโปร่งใสในการดำเนินงานของหน่วยงานภาครัฐ
              เทศบาลตำบลเวียงตาล — ประชาชนและคณะกรรมการ ป.ป.ช.
              สามารถตรวจสอบหลักฐานทุกข้อได้ที่หน้านี้
            </p>
            {/* ตัวเลือกปีบนมือถือ */}
            <label className="mt-5 block sm:hidden">
              <span className="sr-only">เลือกปีงบประมาณ</span>
              <select
                id="year-select-mobile"
                value={year}
                onChange={(e) => router.push(`/${e.target.value}`)}
                className="input bg-white/95 font-medium"
              >
                {(years.length ? years : [{ id: year, year } as FiscalYear]).map((y) => (
                  <option key={y.id} value={y.year}>
                    ปีงบประมาณ {y.year}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </section>

      <main className="relative z-10 mx-auto -mt-16 w-full max-w-6xl flex-1 px-4 pb-16 sm:px-6 lg:-mt-20">
        {!isFirebaseConfigured ? (
          <NotConfigured />
        ) : (
          <>
            <div className="animate-fade-up">
              {loading ? (
                <div className="card p-6">
                  <div className="skeleton h-5 w-40" />
                  <div className="skeleton mt-4 h-3 w-full" />
                  <div className="mt-4 grid grid-cols-3 gap-3">
                    <div className="skeleton h-14" />
                    <div className="skeleton h-14" />
                    <div className="skeleton h-14" />
                  </div>
                </div>
              ) : (
                <ProgressHeader stats={stats} yearLabel={yearLabel} />
              )}
            </div>

            {/* ---------- Toolbar ---------- */}
            <div className="sticky top-[65px] z-30 -mx-4 mt-6 px-4 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6 bg-slate-50/80">
              <div className="flex flex-col gap-2 md:flex-row md:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="search-input"
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="ค้นหาด่วน เช่น O1 หรือชื่อหัวข้อ…"
                    className="input pl-10 pr-10 shadow-soft"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      aria-label="ล้างคำค้นหา"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 md:flex">
                  <label className="relative">
                    <span className="sr-only">กรองตามกอง</span>
                    <Filter className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
                    <select
                      id="department-filter"
                      value={deptFilter}
                      onChange={(e) => setDeptFilter(e.target.value)}
                      className="input cursor-pointer pl-9 shadow-soft md:w-44"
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
                    id="status-filter"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as "" | ItemStatus)}
                    className="input cursor-pointer shadow-soft md:w-40"
                    aria-label="กรองตามสถานะ"
                  >
                    <option value="">ทุกสถานะ</option>
                    <option value="PUBLISHED">เผยแพร่แล้ว</option>
                    <option value="PENDING">รอดำเนินการ</option>
                  </select>
                </div>
                <button
                  id="toggle-all-button"
                  type="button"
                  onClick={toggleAll}
                  className="btn-secondary shadow-soft"
                  disabled={filterActive}
                  title={allExpanded ? "ยุบทั้งหมด" : "กางทั้งหมด"}
                >
                  {allExpanded ? (
                    <ChevronsDownUp className="size-4" />
                  ) : (
                    <ChevronsUpDown className="size-4" />
                  )}
                  <span className="md:hidden lg:inline">
                    {allExpanded ? "ยุบทั้งหมด" : "กางทั้งหมด"}
                  </span>
                </button>
              </div>
              {filterActive && !loading && (
                <div className="mt-2 flex items-center gap-2 text-xs text-slate-500">
                  พบ <strong className="text-gov-700">{filteredItems.length}</strong> รายการ
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="font-medium text-gov-600 underline-offset-2 hover:underline"
                  >
                    ล้างตัวกรอง
                  </button>
                </div>
              )}
            </div>

            {/* ---------- Content ---------- */}
            <div className="mt-3 space-y-4">
              {loading && <ListSkeleton />}

              {!loading && data?.error && (
                <div className="card flex items-start gap-3 border-rose-200 bg-rose-50 p-5 text-rose-700">
                  <AlertTriangle className="mt-0.5 size-5 shrink-0" />
                  <div>
                    <p className="font-semibold">ไม่สามารถโหลดข้อมูลได้</p>
                    <p className="text-sm">{data.error}</p>
                  </div>
                </div>
              )}

              {!loading && !data?.error && groups.length === 0 && (
                <div className="card flex flex-col items-center gap-3 p-10 text-center text-slate-500">
                  {filterActive ? (
                    <SearchX className="size-10 text-slate-300" />
                  ) : (
                    <FolderOpen className="size-10 text-slate-300" />
                  )}
                  <p className="font-medium">
                    {filterActive
                      ? "ไม่พบหัวข้อที่ตรงกับเงื่อนไข"
                      : `ยังไม่มีข้อมูลสำหรับปีงบประมาณ ${year}`}
                  </p>
                  {filterActive && (
                    <button type="button" onClick={clearFilters} className="btn-secondary">
                      ล้างตัวกรอง
                    </button>
                  )}
                </div>
              )}

              {!loading &&
                groups.map((g, gi) => {
                  const open = filterActive || openGroups.has(g.id);
                  const groupStats = computeProgress(g.all);
                  const accent = getIndicatorAccent(gi);
                  const GroupIcon = getIndicatorIcon(g.title);
                  const badgeText = g.code.replace(/[^\d.]+/g, "") || "•";
                  const showCodeLabel = g.code.trim() && g.code.trim() !== badgeText;
                  return (
                    <section
                      key={g.id}
                      className={`card overflow-hidden animate-fade-up ${accent.border}`}
                      style={{ animationDelay: `${Math.min(gi, 8) * 40}ms` }}
                    >
                      <button
                        type="button"
                        id={`group-${g.id}`}
                        onClick={() => toggle(setOpenGroups, g.id)}
                        aria-expanded={open}
                        className={`flex w-full items-center gap-3.5 px-4 py-4 text-left transition sm:px-5 ${accent.headerBg}`}
                      >
                        <span
                          className={`grid size-11 shrink-0 place-items-center rounded-xl ${accent.badge}`}
                        >
                          <GroupIcon className="size-5.5" strokeWidth={2} />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            {showCodeLabel ? (
                              <span
                                className={`chip py-0.5 text-[11px] font-semibold ${accent.pill}`}
                              >
                                {g.code}
                              </span>
                            ) : (
                              <span
                                className={`chip py-0.5 text-[11px] font-bold ${accent.pill}`}
                              >
                                หมวด {badgeText}
                              </span>
                            )}
                          </span>
                          <span className="mt-1 block font-display text-base font-bold text-slate-900 sm:text-lg">
                            {g.title}
                          </span>
                        </span>
                        <span className="hidden text-right text-xs text-slate-500 sm:block">
                          <span className="font-semibold text-slate-700">
                            {groupStats.published}/{groupStats.total}
                          </span>{" "}
                          ข้อ
                          <span className="mt-1 block h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                            <span
                              className={`block h-full rounded-full ${accent.bar}`}
                              style={{ width: `${groupStats.percent}%` }}
                            />
                          </span>
                        </span>
                        <ChevronDown
                          className={`size-5 shrink-0 text-slate-400 transition-transform duration-300 ${
                            open ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      <div
                        className={`grid transition-[grid-template-rows] duration-300 ease-out ${
                          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                        }`}
                      >
                        <div className="overflow-hidden">
                          <ul className="divide-y divide-slate-100 border-t border-slate-100">
                            {g.shown.map((item) => (
                              <ItemRow
                                key={item.id}
                                item={item}
                                open={openItems.has(item.id)}
                                highlighted={highlightCode === item.itemCode}
                                onToggle={() => toggle(setOpenItems, item.id)}
                                onCopy={() => handleCopy(item.itemCode)}
                              />
                            ))}
                          </ul>
                        </div>
                      </div>
                    </section>
                  );
                })}
            </div>
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-center text-xs text-slate-500 sm:flex-row sm:px-6 sm:text-left">
          <p>© เทศบาลตำบลเวียงตาล อำเภอห้างฉัตร จังหวัดลำปาง</p>
          <p>ระบบเปิดเผยข้อมูลสาธารณะ ITA</p>
        </div>
      </footer>

      <ToastViewport toasts={toasts} />
    </div>
  );
}

/* ================================================================ */

function ItemRow({
  item,
  open,
  highlighted,
  onToggle,
  onCopy,
}: {
  item: ItaItem;
  open: boolean;
  highlighted: boolean;
  onToggle: () => void;
  onCopy: () => void;
}) {
  return (
    <li
      id={item.itemCode}
      data-item-anchor
      className={`transition-colors ${highlighted ? "animate-highlight" : ""} ${
        open ? "bg-slate-50/70" : ""
      }`}
    >
      <div className="flex items-start gap-2 px-4 py-3 sm:gap-3 sm:px-5">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="group flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <span className="mt-0.5 inline-flex min-w-12 justify-center rounded-lg bg-linear-to-b from-gov-500 to-gov-700 px-2 py-1 font-display text-sm font-bold text-white shadow-soft">
            {item.itemCode}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium leading-snug text-slate-800 group-hover:text-gov-700">
              {item.title}
            </span>
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={item.status} />
              <DepartmentChip department={item.department} />
              <span className="chip bg-slate-100 text-slate-600">
                <Paperclip className="size-3" /> {item.evidences.length} หลักฐาน
              </span>
            </span>
          </span>
        </button>
        <button
          type="button"
          onClick={onCopy}
          title={`คัดลอกลิงก์ ${item.itemCode}`}
          aria-label={`คัดลอกลิงก์ ${item.itemCode}`}
          className="btn-ghost shrink-0 px-2.5 py-2 text-gov-600"
        >
          <Link2 className="size-4" />
          <span className="hidden text-xs lg:inline">คัดลอกลิงก์</span>
        </button>
        <button
          type="button"
          onClick={onToggle}
          aria-label={open ? "ยุบรายการ" : "กางรายการ"}
          className="btn-ghost shrink-0 p-2"
        >
          <ChevronDown
            className={`size-4 transition-transform duration-300 ${open ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      <div
        className={`grid transition-[grid-template-rows] duration-300 ease-out ${
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="overflow-hidden">
          <div className="px-4 pb-4 sm:pl-[5.5rem] sm:pr-5">
            {item.description && (
              <p className="mb-3 whitespace-pre-line text-sm leading-relaxed text-slate-600">
                {item.description}
              </p>
            )}
            {item.evidences.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-3 text-sm text-slate-400">
                ยังไม่มีหลักฐานแนบ
              </p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {item.evidences.map((ev, i) => (
                  <EvidenceLink key={ev.id || i} evidence={ev} index={i} />
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

function EvidenceLink({ evidence, index }: { evidence: Evidence; index: number }) {
  const isFile = evidence.type === "DRIVE_FILE";
  return (
    <li>
      <a
        href={evidence.url}
        target="_blank"
        rel="noopener noreferrer"
        className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 transition hover:-translate-y-0.5 hover:border-gov-300 hover:shadow-lift"
      >
        <span
          className={`grid size-9 shrink-0 place-items-center rounded-lg ${
            isFile ? "bg-rose-50 text-rose-600" : "bg-gov-50 text-gov-600"
          }`}
        >
          {isFile ? <FileText className="size-4.5" /> : <Link2 className="size-4.5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-slate-800 group-hover:text-gov-700">
            {evidence.label || evidence.fileName || `หลักฐานที่ ${index + 1}`}
          </span>
          <span className="block truncate text-xs text-slate-400">
            {isFile ? "ไฟล์เอกสาร (Google Drive)" : evidence.url.replace(/^https?:\/\//, "")}
          </span>
        </span>
        <ExternalLink className="size-4 shrink-0 text-slate-300 group-hover:text-gov-500" />
      </a>
    </li>
  );
}

function ListSkeleton() {
  return (
    <>
      {[0, 1, 2].map((k) => (
        <div key={k} className="card p-5">
          <div className="skeleton h-4 w-28" />
          <div className="skeleton mt-2 h-6 w-64 max-w-full" />
          <div className="mt-5 space-y-3">
            <div className="skeleton h-12" />
            <div className="skeleton h-12" />
          </div>
        </div>
      ))}
    </>
  );
}

function NotConfigured() {
  return (
    <div className="card flex items-start gap-3 border-amber-200 bg-amber-50 p-6 text-amber-800">
      <AlertTriangle className="mt-0.5 size-5 shrink-0" />
      <div>
        <p className="font-semibold">ยังไม่ได้เชื่อมต่อฐานข้อมูล</p>
        <p className="text-sm">
          กรุณากำหนดค่า <code className="font-mono">NEXT_PUBLIC_FIREBASE_*</code> ในไฟล์{" "}
          <code className="font-mono">.env.local</code> แล้วเริ่มระบบใหม่อีกครั้ง
        </p>
      </div>
    </div>
  );
}
