"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ExternalLink,
  FileText,
  Link2,
  Loader2,
  Plus,
  Save,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { useEscapeKey } from "@/components/ui";
import { deleteDriveFile, uploadEvidenceFile } from "@/lib/apiClient";
import { saveItem } from "@/lib/itaData";
import {
  DEPARTMENTS,
  isReusableItem,
  type AppUser,
  type Evidence,
  type Indicator,
  type ItaItem,
  type ItemStatus,
} from "@/types/ita";

const ACCEPT = "application/pdf,image/jpeg,image/png,image/webp,image/gif";

interface DraftEvidence extends Evidence {
  /** อัปโหลดในรอบการแก้ไขนี้ (ถ้ายกเลิกจะลบไฟล์ออกจาก Drive) */
  isNew?: boolean;
  uploading?: boolean;
  progress?: number;
  error?: string;
}

export interface ItemEditorModalProps {
  item: ItaItem | null;
  fiscalYear: string;
  indicators: Indicator[];
  profile: AppUser;
  defaultIndicatorId?: string;
  suggestedSortOrder?: number;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `ev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function stripExt(name: string) {
  return name.replace(/\.[^.]+$/, "");
}

function isValidUrl(value: string) {
  try {
    const u = new URL(value);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export default function ItemEditorModal({
  item,
  fiscalYear,
  indicators,
  profile,
  defaultIndicatorId,
  suggestedSortOrder = 0,
  onClose,
  onSaved,
}: ItemEditorModalProps) {
  const isSuper = profile.role === "SUPER_ADMIN";
  const isEdit = Boolean(item);

  const [itemCode, setItemCode] = useState(item?.itemCode ?? "");
  const [title, setTitle] = useState(item?.title ?? "");
  const [description, setDescription] = useState(item?.description ?? "");
  const [indicatorId, setIndicatorId] = useState(
    item?.indicatorId ?? defaultIndicatorId ?? indicators[0]?.id ?? ""
  );
  const [department, setDepartment] = useState(
    item?.department ?? (isSuper ? DEPARTMENTS[0] : profile.department)
  );
  const [status, setStatus] = useState<ItemStatus>(item?.status ?? "PENDING");
  const [sortOrder, setSortOrder] = useState<number>(item?.sortOrder ?? suggestedSortOrder);
  const [reusable, setReusable] = useState<boolean>(() =>
    item ? isReusableItem(item) : false
  );
  const [evidences, setEvidences] = useState<DraftEvidence[]>(
    () => item?.evidences.map((e) => ({ ...e })) ?? []
  );
  const [removedDriveIds, setRemovedDriveIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastUrlInputRef = useRef<HTMLInputElement>(null);
  const focusNewUrl = useRef(false);

  const departmentOptions = Array.from(
    new Set<string>([
      ...DEPARTMENTS,
      ...(item?.department ? [item.department] : []),
      ...(profile.department ? [profile.department] : []),
    ])
  );

  const uploadingCount = evidences.filter((e) => e.uploading).length;

  // ล็อกการเลื่อนหน้าหลักขณะเปิด Modal
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // โฟกัสช่อง URL ที่เพิ่งเพิ่ม
  useEffect(() => {
    if (focusNewUrl.current) {
      focusNewUrl.current = false;
      lastUrlInputRef.current?.focus();
    }
  }, [evidences.length]);

  const patchEvidence = (id: string, patch: Partial<DraftEvidence>) =>
    setEvidences((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  /* ---------------- เพิ่มลิงก์ URL ---------------- */
  const addUrl = () => {
    focusNewUrl.current = true;
    setEvidences((list) => [
      ...list,
      { id: newId(), label: "", type: "URL", url: "", createdAt: new Date().toISOString() },
    ]);
  };

  /* ---------------- อัปโหลดไฟล์ ---------------- */
  const startUploads = (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    if (!itemCode.trim()) {
      setFormError("กรุณากรอกรหัสข้อ (เช่น O1) ก่อนอัปโหลดไฟล์ เพื่อใช้ตั้งชื่อไฟล์");
      return;
    }
    setFormError(null);

    for (const file of arr) {
      const id = newId();
      setEvidences((list) => [
        ...list,
        {
          id,
          label: stripExt(file.name),
          type: "DRIVE_FILE",
          url: "",
          fileName: file.name,
          createdAt: new Date().toISOString(),
          isNew: true,
          uploading: true,
          progress: 0,
        },
      ]);

      uploadEvidenceFile(
        {
          file,
          fiscalYear,
          itemCode: itemCode.trim().toUpperCase(),
          department,
          itemId: item?.id,
        },
        (p) => patchEvidence(id, { progress: p })
      ).then((res) => {
        if (res.success && res.driveFileId && res.url) {
          patchEvidence(id, {
            uploading: false,
            progress: 100,
            url: res.url,
            driveFileId: res.driveFileId,
            fileName: res.fileName ?? file.name,
            error: undefined,
          });
        } else {
          patchEvidence(id, { uploading: false, error: res.error ?? "อัปโหลดไม่สำเร็จ" });
        }
      });
    }
  };

  /* ---------------- ลบ / เรียงลำดับ ---------------- */
  const removeEvidence = (ev: DraftEvidence) => {
    if (ev.uploading) return;
    if (ev.type === "DRIVE_FILE" && ev.driveFileId) {
      if (ev.isNew) {
        // ไฟล์ที่เพิ่งอัปโหลดในรอบนี้ ลบออกจาก Drive ทันที
        void deleteDriveFile({ driveFileId: ev.driveFileId, itemId: item?.id, department });
      } else {
        // ไฟล์เดิม ลบจริงเมื่อกดบันทึก
        setRemovedDriveIds((ids) => [...ids, ev.driveFileId as string]);
      }
    }
    setEvidences((list) => list.filter((e) => e.id !== ev.id));
  };

  const move = (index: number, dir: -1 | 1) =>
    setEvidences((list) => {
      const target = index + dir;
      if (target < 0 || target >= list.length) return list;
      const next = [...list];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  /* ---------------- ยกเลิก ---------------- */
  const handleCancel = useCallback(() => {
    if (saving) return;
    const orphans = evidences.filter((e) => e.isNew && e.driveFileId);
    if (uploadingCount > 0 && !window.confirm("กำลังอัปโหลดไฟล์อยู่ ต้องการปิดหน้าต่างหรือไม่?")) {
      return;
    }
    if (
      orphans.length > 0 &&
      !window.confirm(`ยกเลิกการแก้ไข? ไฟล์ที่อัปโหลดใหม่ ${orphans.length} ไฟล์จะถูกลบออก`)
    ) {
      return;
    }
    orphans.forEach((e) =>
      deleteDriveFile({ driveFileId: e.driveFileId as string, itemId: item?.id, department })
    );
    onClose();
  }, [saving, evidences, uploadingCount, item?.id, department, onClose]);

  useEscapeKey(true, handleCancel);

  /* ---------------- บันทึก ---------------- */
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!itemCode.trim() || !title.trim()) {
      setFormError("กรุณากรอกรหัสข้อและชื่อหัวข้อให้ครบถ้วน");
      return;
    }
    if (!isSuper && department !== profile.department) {
      setFormError("คุณสามารถบันทึกได้เฉพาะหัวข้อของกองตนเอง");
      return;
    }
    if (uploadingCount > 0) {
      setFormError("กรุณารอให้อัปโหลดไฟล์เสร็จสิ้นก่อนบันทึก");
      return;
    }
    const failed = evidences.filter((ev) => ev.error);
    if (failed.length) {
      setFormError("มีไฟล์ที่อัปโหลดไม่สำเร็จ กรุณาลบรายการนั้นออกก่อนบันทึก");
      return;
    }
    const badUrl = evidences.find((ev) => ev.type === "URL" && !isValidUrl(ev.url.trim()));
    if (badUrl) {
      setFormError("มีลิงก์ URL ที่ไม่ถูกต้อง (ต้องขึ้นต้นด้วย http:// หรือ https://)");
      return;
    }

    const cleanEvidences: Evidence[] = evidences.map((ev) => ({
      id: ev.id,
      label: ev.label.trim() || ev.fileName || ev.url.trim(),
      type: ev.type,
      url: ev.url.trim(),
      driveFileId: ev.driveFileId,
      fileName: ev.fileName,
      createdAt: ev.createdAt,
    }));

    setSaving(true);
    try {
      await saveItem(
        {
          fiscalYear,
          indicatorId,
          itemCode: itemCode.trim().toUpperCase(),
          title,
          description,
          department,
          status,
          sortOrder: Number.isFinite(sortOrder) ? sortOrder : 0,
          reusable,
          updatedBy: profile.displayName || profile.email,
          evidences: cleanEvidences,
        },
        item?.id
      );
      // ลบไฟล์เดิมที่ถูกนำออก (best-effort)
      await Promise.allSettled(
        removedDriveIds.map((driveFileId) =>
          deleteDriveFile({ driveFileId, itemId: item?.id, department })
        )
      );
      onSaved(isEdit ? `บันทึก ${itemCode.toUpperCase()} เรียบร้อยแล้ว` : `เพิ่ม ${itemCode.toUpperCase()} เรียบร้อยแล้ว`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ");
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="item-editor-title"
    >
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[95vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-pop sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <span className="grid size-10 place-items-center rounded-xl bg-gov-50 text-gov-600">
            {isEdit ? <Save className="size-5" /> : <Plus className="size-5" />}
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="item-editor-title" className="font-display text-lg font-semibold text-slate-900">
              {isEdit ? `แก้ไขหัวข้อ ${item?.itemCode}` : "เพิ่มหัวข้อใหม่"}
            </h2>
            <p className="text-xs text-slate-500">ปีงบประมาณ {fiscalYear}</p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            className="btn-ghost p-2"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          {/* ข้อมูลหัวข้อ */}
          <fieldset className="grid gap-4 sm:grid-cols-6">
            <legend className="sr-only">ข้อมูลหัวข้อ</legend>
            <div className="sm:col-span-2">
              <label htmlFor="ed-code" className="label">
                รหัสข้อ <span className="text-rose-500">*</span>
              </label>
              <input
                id="ed-code"
                value={itemCode}
                onChange={(e) => setItemCode(e.target.value)}
                placeholder="เช่น O1"
                className="input font-semibold uppercase"
                required
              />
            </div>
            <div className="sm:col-span-4">
              <label htmlFor="ed-indicator" className="label">
                ตัวชี้วัด / หมวดหมู่
              </label>
              <select
                id="ed-indicator"
                value={indicatorId}
                onChange={(e) => setIndicatorId(e.target.value)}
                className="input cursor-pointer"
              >
                <option value="">— ไม่ระบุหมวดหมู่ —</option>
                {indicators.map((ind) => (
                  <option key={ind.id} value={ind.id}>
                    {ind.code} {ind.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-6">
              <label htmlFor="ed-title" className="label">
                ชื่อหัวข้อ <span className="text-rose-500">*</span>
              </label>
              <input
                id="ed-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="เช่น โครงสร้างหน่วยงาน"
                className="input"
                required
              />
            </div>
            <div className="sm:col-span-6">
              <label htmlFor="ed-desc" className="label">
                คำอธิบาย / รายละเอียด
              </label>
              <textarea
                id="ed-desc"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="รายละเอียดเพิ่มเติมของข้อนี้ (ถ้ามี)"
                className="input resize-y"
              />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ed-dept" className="label">
                กองที่รับผิดชอบ
              </label>
              <select
                id="ed-dept"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                disabled={!isSuper}
                className="input cursor-pointer"
              >
                {departmentOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <span className="label">สถานะ</span>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
                {(["PENDING", "PUBLISHED"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    id={`ed-status-${s.toLowerCase()}`}
                    onClick={() => setStatus(s)}
                    className={`rounded-lg px-2 py-1.5 text-xs font-medium transition ${
                      status === s
                        ? s === "PUBLISHED"
                          ? "bg-white text-emerald-700 shadow-soft"
                          : "bg-white text-amber-700 shadow-soft"
                        : "text-slate-500 hover:text-slate-700"
                    }`}
                  >
                    {s === "PUBLISHED" ? "เผยแพร่" : "รอดำเนินการ"}
                  </button>
                ))}
              </div>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="ed-sort" className="label">
                ลำดับการแสดงผล
              </label>
              <input
                id="ed-sort"
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(Number(e.target.value))}
                className="input"
              />
            </div>
            <div className="sm:col-span-6">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-sm transition hover:border-gov-300">
                <input
                  id="ed-reusable"
                  type="checkbox"
                  checked={reusable}
                  onChange={(e) => setReusable(e.target.checked)}
                  className="mt-0.5 size-4 accent-gov-600"
                />
                <span>
                  <span className="block font-medium text-slate-800">
                    ข้อมูลพื้นฐาน / ข้อมูลถาวร (ดึงหลักฐานไปใช้ต่อในปีงบประมาณถัดไปอัตโนมัติ)
                  </span>
                  <span className="block text-xs text-slate-500">
                    เหมาะสำหรับข้อมูลที่ไม่เปลี่ยนทุกปี เช่น โครงสร้าง ข้อมูลติดต่อ กฎหมาย คู่มือ ช่องทางร้องเรียน
                  </span>
                </span>
              </label>
            </div>
          </fieldset>

          {/* หลักฐาน */}
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display font-semibold text-slate-900">
                หลักฐานแนบ{" "}
                <span className="text-sm font-normal text-slate-500">({evidences.length} รายการ)</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                <button id="add-url-button" type="button" onClick={addUrl} className="btn-secondary py-2">
                  <Link2 className="size-4" /> + เพิ่มลิงก์ URL
                </button>
                <button
                  id="add-file-button"
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-primary py-2"
                >
                  <UploadCloud className="size-4" /> + อัปโหลดไฟล์ PDF/รูปภาพ
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={ACCEPT}
                  multiple
                  hidden
                  onChange={(e) => {
                    if (e.target.files) startUploads(e.target.files);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>

            {evidences.length === 0 ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  startUploads(e.dataTransfer.files);
                }}
                className={`flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed px-4 py-10 text-center transition ${
                  dragOver ? "border-gov-400 bg-gov-50" : "border-slate-200 bg-slate-50/60"
                }`}
              >
                <UploadCloud className="size-9 text-gov-400" />
                <p className="text-sm font-medium text-slate-600">
                  ลากไฟล์มาวางที่นี่ หรือกดปุ่มด้านบนเพื่อเพิ่มหลักฐาน
                </p>
                <p className="text-xs text-slate-400">
                  รองรับ PDF, JPG, PNG, WEBP — เพิ่มได้ไม่จำกัดจำนวน
                </p>
              </div>
            ) : (
              <ul
                className="space-y-2.5"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  startUploads(e.dataTransfer.files);
                }}
              >
                {evidences.map((ev, idx) => {
                  const isFile = ev.type === "DRIVE_FILE";
                  const isLastUrl =
                    !isFile && idx === evidences.length - 1;
                  return (
                    <li
                      key={ev.id}
                      className={`rounded-2xl border p-3 transition animate-fade-up ${
                        ev.error
                          ? "border-rose-200 bg-rose-50/60"
                          : "border-slate-200 bg-white hover:border-gov-200"
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <span
                          className={`mt-1 grid size-9 shrink-0 place-items-center rounded-lg ${
                            isFile ? "bg-rose-50 text-rose-600" : "bg-gov-50 text-gov-600"
                          }`}
                        >
                          {isFile ? <FileText className="size-4.5" /> : <Link2 className="size-4.5" />}
                        </span>
                        <div className="min-w-0 flex-1 space-y-2">
                          <input
                            value={ev.label}
                            onChange={(e) => patchEvidence(ev.id, { label: e.target.value })}
                            placeholder="ชื่อคำอธิบายหลักฐาน เช่น แผนผังโครงสร้างหน่วยงาน"
                            className="input py-2"
                            aria-label={`ชื่อคำอธิบายหลักฐานที่ ${idx + 1}`}
                          />
                          {isFile ? (
                            <div className="text-xs">
                              {ev.uploading ? (
                                <div>
                                  <div className="flex items-center justify-between text-slate-500">
                                    <span className="flex items-center gap-1.5 truncate">
                                      <Loader2 className="size-3.5 animate-spin" /> กำลังอัปโหลด{" "}
                                      {ev.fileName}
                                    </span>
                                    <span className="tabular-nums">{ev.progress ?? 0}%</span>
                                  </div>
                                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                                    <div
                                      className="h-full rounded-full bg-gov-500 transition-[width]"
                                      style={{ width: `${ev.progress ?? 0}%` }}
                                    />
                                  </div>
                                </div>
                              ) : ev.error ? (
                                <p className="flex items-center gap-1.5 text-rose-600">
                                  <AlertCircle className="size-3.5" /> {ev.error}
                                </p>
                              ) : (
                                <a
                                  href={ev.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex max-w-full items-center gap-1.5 text-slate-500 hover:text-gov-600"
                                >
                                  <CheckCircle2 className="size-3.5 shrink-0 text-emerald-500" />
                                  <span className="truncate">{ev.fileName}</span>
                                  <ExternalLink className="size-3 shrink-0" />
                                </a>
                              )}
                            </div>
                          ) : (
                            <input
                              ref={isLastUrl ? lastUrlInputRef : undefined}
                              type="url"
                              value={ev.url}
                              onChange={(e) => patchEvidence(ev.id, { url: e.target.value })}
                              placeholder="https://"
                              className={`input py-2 font-mono text-xs ${
                                ev.url && !isValidUrl(ev.url.trim()) ? "border-rose-300" : ""
                              }`}
                              aria-label={`ลิงก์ URL หลักฐานที่ ${idx + 1}`}
                            />
                          )}
                        </div>
                        <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                          <button
                            type="button"
                            onClick={() => move(idx, -1)}
                            disabled={idx === 0}
                            className="btn-ghost p-1.5"
                            aria-label="เลื่อนขึ้น"
                          >
                            <ArrowUp className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => move(idx, 1)}
                            disabled={idx === evidences.length - 1}
                            className="btn-ghost p-1.5"
                            aria-label="เลื่อนลง"
                          >
                            <ArrowDown className="size-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeEvidence(ev)}
                            disabled={ev.uploading}
                            className="btn-ghost p-1.5 text-rose-500 hover:bg-rose-50 hover:text-rose-600"
                            aria-label="ลบหลักฐาน"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-4 sm:px-6">
          {formError && (
            <p className="mb-3 flex items-start gap-2 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">
              <AlertCircle className="mt-0.5 size-4 shrink-0" /> {formError}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
            {uploadingCount > 0 && (
              <span className="mr-auto flex items-center gap-1.5 text-xs text-slate-500">
                <Loader2 className="size-3.5 animate-spin" /> กำลังอัปโหลด {uploadingCount} ไฟล์…
              </span>
            )}
            <button type="button" onClick={handleCancel} className="btn-secondary" disabled={saving}>
              ยกเลิก
            </button>
            <button
              id="save-item-button"
              type="submit"
              className="btn-primary"
              disabled={saving || uploadingCount > 0}
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {saving ? "กำลังบันทึก…" : "บันทึกข้อมูล"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
