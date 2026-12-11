"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Edit3,
  Eye,
  EyeOff,
  Filter,
  KeyRound,
  Loader2,
  Mail,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import AdminNav from "@/components/AdminNav";
import {
  DepartmentChip,
  ToastViewport,
  useEscapeKey,
  useToast,
} from "@/components/ui";
import {
  createAdminUser,
  deleteAdminUser,
  fetchAdminUsers,
  updateAdminUser,
} from "@/lib/apiClient";
import { isFirebaseConfigured } from "@/lib/firebase";
import { useAuthUser } from "@/lib/useAuth";
import { DEPARTMENTS, type AppUser, type UserRole } from "@/types/ita";

interface UsersState {
  revision: number;
  users: AppUser[];
  error: string | null;
}

export default function AdminUsersPage() {
  const router = useRouter();
  const auth = useAuthUser();
  const { toasts, show } = useToast();

  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<UsersState | null>(null);
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [modal, setModal] = useState<{ open: boolean; user: AppUser | null }>({
    open: false,
    user: null,
  });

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
    fetchAdminUsers()
      .then((res) => {
        if (cancelled) return;
        if (res.success && res.users) {
          setState({ revision, users: res.users, error: null });
        } else {
          setState({ revision, users: [], error: res.error ?? "โหลดรายชื่อไม่สำเร็จ" });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          revision,
          users: [],
          error: err instanceof Error ? err.message : "โหลดรายชื่อไม่สำเร็จ",
        });
      });
    return () => {
      cancelled = true;
    };
  }, [isSuper, revision]);

  const loadingList = !state || state.revision !== revision;
  const users = useMemo(() => (state ? state.users : []), [state]);

  const departmentOptions = useMemo(() => {
    const set = new Set<string>(DEPARTMENTS);
    users.forEach((u) => u.department && set.add(u.department));
    return [...set];
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (deptFilter && u.department !== deptFilter) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q)
      );
    });
  }, [users, search, deptFilter]);

  const stats = useMemo(() => {
    const admins = users.filter((u) => u.role === "SUPER_ADMIN").length;
    const byDept = new Map<string, number>();
    for (const d of DEPARTMENTS) byDept.set(d, 0);
    users.forEach((u) => {
      if (u.department) byDept.set(u.department, (byDept.get(u.department) ?? 0) + 1);
    });
    return { total: users.length, admins, staff: users.length - admins, byDept };
  }, [users]);

  const reload = () => setRevision((r) => r + 1);

  const handleDelete = async (target: AppUser) => {
    if (target.uid === profile?.uid) return;
    if (
      !window.confirm(
        `ยืนยันลบบัญชี "${target.displayName || target.email}" (${target.department})?\nผู้ใช้นี้จะไม่สามารถเข้าสู่ระบบได้อีก`
      )
    ) {
      return;
    }
    setBusyUid(target.uid);
    try {
      const res = await deleteAdminUser(target.uid);
      if (!res.success) {
        show(res.error ?? "ลบบัญชีไม่สำเร็จ", "error");
        return;
      }
      show(`ลบบัญชี ${target.displayName || target.email} เรียบร้อยแล้ว`);
      reload();
    } finally {
      setBusyUid(null);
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
            การจัดการบัญชีเจ้าหน้าที่สงวนสิทธิ์เฉพาะผู้ดูแลระบบเท่านั้น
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
      <AdminNav profile={profile} />

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between animate-fade-up">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">
              จัดการบัญชีเจ้าหน้าที่แต่ละกอง
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              สร้างบัญชีเข้าสู่ระบบและกำหนดกองรับผิดชอบ — เจ้าหน้าที่ (`STAFF`)
              จะเพิ่ม/แก้ไขและแนบหลักฐานได้เฉพาะข้อในกองของตนเอง
            </p>
          </div>
          <button
            id="add-user-button"
            type="button"
            onClick={() => setModal({ open: true, user: null })}
            className="btn-primary shrink-0"
          >
            <UserPlus className="size-4" /> เพิ่มเจ้าหน้าที่ใหม่
          </button>
        </div>

        {/* Summary Cards */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="card p-3.5">
            <p className="text-xs text-slate-500">ทั้งหมด</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-900">
              {loadingList ? "…" : stats.total}
            </p>
          </div>
          <div className="card p-3.5">
            <p className="text-xs text-gov-600">ผู้ดูแลระบบ</p>
            <p className="mt-1 font-display text-2xl font-bold tabular-nums text-gov-700">
              {loadingList ? "…" : stats.admins}
            </p>
          </div>
          {DEPARTMENTS.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDeptFilter((cur) => (cur === d ? "" : d))}
              className={`card p-3.5 text-left transition hover:border-gov-300 ${
                deptFilter === d ? "border-gov-400 bg-gov-50/50" : ""
              }`}
            >
              <p className="truncate text-xs text-slate-500">{d}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-slate-800">
                {loadingList ? "…" : stats.byDept.get(d) ?? 0}
              </p>
            </button>
          ))}
        </section>

        {/* Filter Toolbar */}
        <section className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <input
              id="users-search-input"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ค้นหาชื่อ อีเมล หรือชื่อกอง…"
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
          <label className="relative">
            <span className="sr-only">กรองตามกอง</span>
            <Filter className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="input cursor-pointer pl-9 shadow-soft sm:w-48"
            >
              <option value="">ทุกกอง</option>
              {departmentOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        </section>

        {/* Users List */}
        {loadingList ? (
          <div className="card space-y-3 p-5">
            <div className="skeleton h-14" />
            <div className="skeleton h-14" />
            <div className="skeleton h-14" />
          </div>
        ) : state?.error ? (
          <div className="card flex items-start gap-3 border-rose-200 bg-rose-50 p-5 text-rose-700">
            <AlertTriangle className="mt-0.5 size-5 shrink-0" />
            <div>
              <p className="font-semibold">ไม่สามารถโหลดรายชื่อเจ้าหน้าที่ได้</p>
              <p className="text-sm">{state.error}</p>
            </div>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="card flex flex-col items-center gap-2 p-12 text-center text-slate-500">
            <Users className="size-10 text-slate-300" />
            <p className="font-medium text-slate-700">ไม่พบบัญชีเจ้าหน้าที่ที่ตรงกับเงื่อนไข</p>
          </div>
        ) : (
          <section className="card overflow-hidden">
            <ul className="divide-y divide-slate-100">
              {filteredUsers.map((u) => {
                const isSelf = u.uid === profile.uid;
                const busy = busyUid === u.uid;
                return (
                  <li
                    key={u.uid}
                    className="flex flex-col gap-3 px-4 py-4 transition hover:bg-slate-50/70 sm:flex-row sm:items-center sm:px-5"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <span
                        className={`mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl ${
                          u.role === "SUPER_ADMIN"
                            ? "bg-gov-50 text-gov-600 ring-1 ring-gov-100"
                            : "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100"
                        }`}
                      >
                        {u.role === "SUPER_ADMIN" ? (
                          <ShieldCheck className="size-5" />
                        ) : (
                          <UserCheck className="size-5" />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-semibold text-slate-900">
                            {u.displayName || "(ไม่ระบุชื่อ)"}
                          </p>
                          {isSelf && (
                            <span className="chip bg-slate-900 text-white">บัญชีของคุณ</span>
                          )}
                        </div>
                        <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-slate-500">
                          <Mail className="size-3.5 shrink-0" />
                          {u.email || u.uid}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`chip ${
                              u.role === "SUPER_ADMIN"
                                ? "bg-gov-50 text-gov-700 ring-1 ring-gov-200"
                                : "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
                            }`}
                          >
                            {u.role === "SUPER_ADMIN"
                              ? "ผู้ดูแลระบบ (SUPER_ADMIN)"
                              : "เจ้าหน้าที่กอง (STAFF)"}
                          </span>
                          <DepartmentChip department={u.department} />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pl-13 sm:shrink-0 sm:pl-0">
                      <button
                        type="button"
                        onClick={() => setModal({ open: true, user: u })}
                        disabled={busy}
                        className="btn-secondary px-3 py-1.5 text-xs"
                      >
                        <Edit3 className="size-3.5" /> แก้ไข / รหัสผ่าน
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(u)}
                        disabled={busy || isSelf}
                        className="btn-ghost p-2 text-rose-500 hover:bg-rose-50 hover:text-rose-600"
                        title={isSelf ? "ไม่สามารถลบบัญชีของตนเองได้" : "ลบบัญชี"}
                        aria-label={`ลบบัญชี ${u.displayName || u.email}`}
                      >
                        {busy ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <Trash2 className="size-4" />
                        )}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </main>

      {modal.open && (
        <UserEditorModal
          user={modal.user}
          isSelf={modal.user?.uid === profile.uid}
          departmentOptions={departmentOptions}
          onClose={() => setModal({ open: false, user: null })}
          onSaved={(msg) => {
            setModal({ open: false, user: null });
            show(msg);
            reload();
          }}
        />
      )}

      <ToastViewport toasts={toasts} />
    </div>
  );
}

/* ================================================================ */

function UserEditorModal({
  user,
  isSelf,
  departmentOptions,
  onClose,
  onSaved,
}: {
  user: AppUser | null;
  isSelf: boolean;
  departmentOptions: string[];
  onClose: () => void;
  onSaved: (msg: string) => void;
}) {
  const isEdit = Boolean(user);
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [role, setRole] = useState<UserRole>(user?.role ?? "STAFF");
  const [department, setDepartment] = useState<string>(user?.department ?? DEPARTMENTS[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEscapeKey(!saving, onClose);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!displayName.trim()) {
      setError("กรุณากรอกชื่อ-นามสกุลเจ้าหน้าที่");
      return;
    }
    if (!isEdit && (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))) {
      setError("กรุณากรอกอีเมลให้ถูกต้อง");
      return;
    }
    if (!isEdit && password.length < 6) {
      setError("รหัสผ่านต้องมีความยาวอย่างน้อย 6 ตัวอักษร");
      return;
    }
    if (isEdit && password && password.length < 6) {
      setError("รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร");
      return;
    }

    setSaving(true);
    try {
      const res = isEdit
        ? await updateAdminUser({
            uid: (user as AppUser).uid,
            displayName: displayName.trim(),
            role,
            department,
            newPassword: password || undefined,
          })
        : await createAdminUser({
            email: email.trim(),
            password,
            displayName: displayName.trim(),
            role,
            department,
          });

      if (!res.success) {
        setError(res.error ?? "บันทึกข้อมูลไม่สำเร็จ");
        setSaving(false);
        return;
      }

      onSaved(
        isEdit
          ? `อัปเดตบัญชี ${displayName.trim()} เรียบร้อยแล้ว`
          : `สร้างบัญชี ${displayName.trim()} (${department}) เรียบร้อยแล้ว`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "บันทึกข้อมูลไม่สำเร็จ");
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-2xl animate-pop"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-gov-50 text-gov-600">
              {isEdit ? <Edit3 className="size-4.5" /> : <UserPlus className="size-4.5" />}
            </span>
            <h2 id="user-modal-title" className="font-display text-lg font-semibold text-slate-900">
              {isEdit ? "แก้ไขข้อมูลเจ้าหน้าที่" : "เพิ่มเจ้าหน้าที่ใหม่"}
            </h2>
          </div>
          <button type="button" onClick={onClose} className="btn-ghost p-1.5" aria-label="ปิด">
            <X className="size-5" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5">
          <div>
            <label htmlFor="u-name" className="label">
              ชื่อ-นามสกุล <span className="text-rose-500">*</span>
            </label>
            <input
              id="u-name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="เช่น นางสาวสมใจ ใจดี (นักวิชาการคลัง)"
              className="input"
              required
            />
          </div>

          <div>
            <label htmlFor="u-email" className="label">
              อีเมลสำหรับเข้าสู่ระบบ {!isEdit && <span className="text-rose-500">*</span>}
            </label>
            <input
              id="u-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isEdit}
              placeholder="finance@viangtan.go.th"
              className="input"
              required={!isEdit}
            />
          </div>

          <div>
            <label htmlFor="u-pw" className="label">
              {isEdit ? "ตั้งรหัสผ่านใหม่ (เว้นว่างถ้าไม่เปลี่ยน)" : "รหัสผ่าน (อย่างน้อย 6 ตัวอักษร)"}
              {!isEdit && <span className="text-rose-500"> *</span>}
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
              <input
                id="u-pw"
                type={showPw ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={isEdit ? "กรอกเฉพาะเมื่อต้องการเปลี่ยนรหัสผ่าน" : "อย่างน้อย 6 ตัวอักษร"}
                className="input px-10"
                required={!isEdit}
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

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="u-dept" className="label">
                กองที่สังกัด
              </label>
              <select
                id="u-dept"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="input cursor-pointer"
              >
                {departmentOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="u-role" className="label">
                ระดับสิทธิ์
              </label>
              <select
                id="u-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                disabled={isSelf}
                className="input cursor-pointer"
              >
                <option value="STAFF">เจ้าหน้าที่กอง (STAFF)</option>
                <option value="SUPER_ADMIN">ผู้ดูแลระบบ (SUPER_ADMIN)</option>
              </select>
            </div>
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
            {saving ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
            {saving ? "กำลังบันทึก…" : isEdit ? "บันทึกการแก้ไข" : "สร้างบัญชี"}
          </button>
        </div>
      </form>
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
