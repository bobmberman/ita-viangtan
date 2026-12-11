"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Award,
  BarChart3,
  Building2,
  Copy,
  ExternalLink,
  Eye,
  FileScan,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  UserCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Emblem } from "@/components/ui";
import { logout } from "@/lib/useAuth";
import type { AppUser } from "@/types/ita";

interface AdminNavProps {
  profile: AppUser;
  selectedYear?: string;
}

interface NavItem {
  href: string;
  match: string;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  superOnly?: boolean;
  activeClass: string;
  iconClass: string;
}

const NAV_ITEMS: NavItem[] = [
  {
    href: "/admin",
    match: "/admin",
    label: "ภาพรวมและหัวข้อ",
    shortLabel: "หัวข้อ ITA",
    icon: LayoutDashboard,
    activeClass: "bg-gov-600 text-white shadow-soft",
    iconClass: "text-gov-600 bg-gov-50",
  },
  {
    href: "/admin/scan",
    match: "/admin/scan",
    label: "สแกนหัวข้อ AI",
    shortLabel: "สแกน AI",
    icon: FileScan,
    superOnly: true,
    activeClass: "bg-linear-to-r from-violet-600 to-indigo-600 text-white shadow-soft",
    iconClass: "text-violet-600 bg-violet-50",
  },
  {
    href: "/admin/clone",
    match: "/admin/clone",
    label: "คัดลอกข้ามปี",
    shortLabel: "คัดลอกปี",
    icon: Copy,
    superOnly: true,
    activeClass: "bg-linear-to-r from-sky-500 to-cyan-600 text-white shadow-soft",
    iconClass: "text-sky-600 bg-sky-50",
  },
  {
    href: "/admin/users",
    match: "/admin/users",
    label: "เจ้าหน้าที่กอง",
    shortLabel: "เจ้าหน้าที่",
    icon: Users,
    superOnly: true,
    activeClass: "bg-linear-to-r from-emerald-500 to-teal-600 text-white shadow-soft",
    iconClass: "text-emerald-600 bg-emerald-50",
  },
];

/** แถบเมนูนำทางหลักของระบบหลังบ้าน แบ่งหมวดหมู่พร้อมสีสันชัดเจน */
export default function AdminNav({ profile, selectedYear }: AdminNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const isSuper = profile.role === "SUPER_ADMIN";

  const visibleItems = NAV_ITEMS.filter((item) => !item.superOnly || isSuper);

  const buildHref = (item: NavItem) => {
    if (!selectedYear) return item.href;
    if (item.href === "/admin/scan") return `/admin/scan?year=${selectedYear}`;
    if (item.href === "/admin/clone") return `/admin/clone?from=${selectedYear}`;
    if (item.href === "/admin") return `/admin?year=${selectedYear}`;
    return item.href;
  };

  const isActive = (item: NavItem) =>
    item.match === "/admin" ? pathname === "/admin" : pathname.startsWith(item.match);

  const handleLogout = async () => {
    await logout();
    router.replace("/login");
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur-xl">
      {/* แถวบน: โลโก้ + เมนูหลักบน Desktop + ข้อมูลผู้ใช้ */}
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2.5 sm:px-6">
        <Link href="/admin" className="flex min-w-0 items-center gap-2.5">
          <Emblem className="size-10 shrink-0" />
          <div className="min-w-0">
            <p className="truncate font-display text-sm font-bold text-slate-900 sm:text-base">
              ITA เวียงตาล
            </p>
            <p className="truncate text-[11px] font-medium text-gov-600">
              ระบบจัดการข้อมูลหลังบ้าน
            </p>
          </div>
        </Link>

        {/* Desktop Pill Navigation */}
        <nav
          aria-label="เมนูจัดการระบบ"
          className="mx-auto hidden items-center gap-1 rounded-2xl border border-slate-200/80 bg-slate-100/75 p-1 lg:flex"
        >
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const active = isActive(item);
            return (
              <Link
                key={item.href}
                href={buildHref(item)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                  active
                    ? item.activeClass
                    : "text-slate-600 hover:bg-white hover:text-slate-900 hover:shadow-xs"
                }`}
              >
                <Icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right Actions */}
        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          {selectedYear && (
            <Link
              href={`/${selectedYear}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary hidden border-gov-200 bg-gov-50/60 px-3 py-1.5 text-xs text-gov-700 hover:bg-gov-100 sm:inline-flex"
            >
              <ExternalLink className="size-3.5" /> หน้าสาธารณะ
            </Link>
          )}
          <div className="hidden items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 xl:flex">
            <span
              className={`grid size-7 place-items-center rounded-lg ${
                isSuper ? "bg-gov-100 text-gov-700" : "bg-emerald-100 text-emerald-700"
              }`}
            >
              {isSuper ? <ShieldCheck className="size-4" /> : <UserCheck className="size-4" />}
            </span>
            <div className="text-left leading-tight">
              <p className="max-w-32 truncate text-xs font-semibold text-slate-800">
                {profile.displayName || profile.email}
              </p>
              <p className="text-[10px] font-medium text-slate-500">
                {isSuper ? "SUPER_ADMIN" : profile.department}
              </p>
            </div>
          </div>
          <button
            id="logout-button"
            type="button"
            onClick={handleLogout}
            className="btn-ghost px-2.5 py-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
            title="ออกจากระบบ"
          >
            <LogOut className="size-4" />
            <span className="hidden sm:inline">ออก</span>
          </button>
        </div>
      </div>

      {/* Mobile / Tablet Scrollable Categorized Pill Bar */}
      <nav
        aria-label="เมนูจัดการระบบ (มือถือ)"
        className="flex gap-1.5 overflow-x-auto border-t border-slate-100 bg-slate-50/80 px-4 py-2 lg:hidden"
      >
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const active = isActive(item);
          return (
            <Link
              key={item.href}
              href={buildHref(item)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                active
                  ? item.activeClass
                  : "border border-slate-200 bg-white text-slate-600 hover:border-gov-200 hover:text-slate-900"
              }`}
            >
              <Icon className="size-3.5" />
              {item.shortLabel}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

/** ชุดสีหมวดหมู่ตัวชี้วัด (หมุนเวียนตามลำดับเพื่อให้แยกหมวดหมู่ได้ชัดเจน) */
export const INDICATOR_ACCENTS = [
  {
    badge: "bg-linear-to-br from-gov-500 to-gov-700 text-white shadow-soft",
    headerBg: "bg-linear-to-r from-gov-50/95 via-blue-50/50 to-white hover:from-gov-100/80",
    pill: "bg-gov-100/90 text-gov-800 ring-1 ring-gov-200",
    bar: "bg-gov-500",
    border: "border-l-4 border-l-gov-500",
    label: "text-gov-700",
  },
  {
    badge: "bg-linear-to-br from-indigo-500 to-violet-600 text-white shadow-soft",
    headerBg: "bg-linear-to-r from-indigo-50/95 via-violet-50/50 to-white hover:from-indigo-100/80",
    pill: "bg-indigo-100/90 text-indigo-800 ring-1 ring-indigo-200",
    bar: "bg-indigo-500",
    border: "border-l-4 border-l-indigo-500",
    label: "text-indigo-700",
  },
  {
    badge: "bg-linear-to-br from-sky-500 to-cyan-600 text-white shadow-soft",
    headerBg: "bg-linear-to-r from-sky-50/95 via-cyan-50/50 to-white hover:from-sky-100/80",
    pill: "bg-sky-100/90 text-sky-800 ring-1 ring-sky-200",
    bar: "bg-sky-500",
    border: "border-l-4 border-l-sky-500",
    label: "text-sky-700",
  },
  {
    badge: "bg-linear-to-br from-emerald-500 to-teal-600 text-white shadow-soft",
    headerBg: "bg-linear-to-r from-emerald-50/95 via-teal-50/50 to-white hover:from-emerald-100/80",
    pill: "bg-emerald-100/90 text-emerald-800 ring-1 ring-emerald-200",
    bar: "bg-emerald-500",
    border: "border-l-4 border-l-emerald-500",
    label: "text-emerald-700",
  },
  {
    badge: "bg-linear-to-br from-amber-500 to-orange-500 text-white shadow-soft",
    headerBg: "bg-linear-to-r from-amber-50/95 via-orange-50/50 to-white hover:from-amber-100/80",
    pill: "bg-amber-100/90 text-amber-800 ring-1 ring-amber-200",
    bar: "bg-amber-500",
    border: "border-l-4 border-l-amber-500",
    label: "text-amber-700",
  },
  {
    badge: "bg-linear-to-br from-rose-500 to-pink-600 text-white shadow-soft",
    headerBg: "bg-linear-to-r from-rose-50/95 via-pink-50/50 to-white hover:from-rose-100/80",
    pill: "bg-rose-100/90 text-rose-800 ring-1 ring-rose-200",
    bar: "bg-rose-500",
    border: "border-l-4 border-l-rose-500",
    label: "text-rose-700",
  },
  {
    badge: "bg-linear-to-br from-purple-500 to-fuchsia-600 text-white shadow-soft",
    headerBg: "bg-linear-to-r from-purple-50/95 via-fuchsia-50/50 to-white hover:from-purple-100/80",
    pill: "bg-purple-100/90 text-purple-800 ring-1 ring-purple-200",
    bar: "bg-purple-500",
    border: "border-l-4 border-l-purple-500",
    label: "text-purple-700",
  },
] as const;

export function getIndicatorAccent(index: number) {
  return INDICATOR_ACCENTS[index % INDICATOR_ACCENTS.length];
}

/** เลือกไอคอนให้เชื่อมโยงกับชื่อหมวดหมู่ตัวชี้วัดอัตโนมัติ */
export function getIndicatorIcon(title: string): LucideIcon {
  const t = title.toLowerCase();
  if (/จัดซื้อจัดจ้าง|พัสดุ/.test(t)) return ShoppingCart;
  if (/ทรัพยากรบุคคล|บุคลากร|งานบุคคล/.test(t)) return Users;
  if (/ความเสี่ยง/.test(t)) return ShieldAlert;
  if (/มาตรการ|คุณธรรม|ป้องกันการทุจริต/.test(t)) return Award;
  if (/โปร่งใส|เปิดเผย|ร้องเรียน|มีส่วนร่วม/.test(t)) return Eye;
  if (/บริหารงาน|แผน|งบประมาณ|บริการ/.test(t)) return BarChart3;
  if (/พื้นฐาน|ประชาสัมพันธ์|โครงสร้าง/.test(t)) return Building2;
  return FolderKanban;
}
