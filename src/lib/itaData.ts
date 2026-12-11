/**
 * ฟังก์ชันอ่าน/เขียนข้อมูล Firestore ฝั่ง Client
 * (เรียงลำดับฝั่ง Client เพื่อไม่ต้องสร้าง Composite Index)
 */
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { COLLECTIONS, getDb } from "@/lib/firebase";
import {
  compareItemCode,
  isReusableItem,
  type AppUser,
  type Evidence,
  type FiscalYear,
  type Indicator,
  type ItaItem,
  type ItaItemInput,
  type ScannedIndicator,
  type ScannedItem,
} from "@/types/ita";

function toMillis(value: unknown): number | null {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === "number") return value;
  return null;
}

function mapEvidence(raw: DocumentData): Evidence {
  return {
    id: String(raw.id ?? ""),
    label: String(raw.label ?? ""),
    type: raw.type === "DRIVE_FILE" ? "DRIVE_FILE" : "URL",
    url: String(raw.url ?? ""),
    driveFileId: raw.driveFileId ? String(raw.driveFileId) : undefined,
    fileName: raw.fileName ? String(raw.fileName) : undefined,
    createdAt: String(raw.createdAt ?? ""),
  };
}

function mapItem(id: string, d: DocumentData): ItaItem {
  return {
    id,
    fiscalYear: String(d.fiscalYear ?? ""),
    indicatorId: String(d.indicatorId ?? ""),
    itemCode: String(d.itemCode ?? ""),
    title: String(d.title ?? ""),
    description: String(d.description ?? ""),
    department: String(d.department ?? ""),
    status: d.status === "PUBLISHED" ? "PUBLISHED" : "PENDING",
    sortOrder: Number(d.sortOrder ?? 0),
    reusable: typeof d.reusable === "boolean" ? d.reusable : undefined,
    updatedAt: toMillis(d.updatedAt),
    updatedBy: String(d.updatedBy ?? ""),
    evidences: Array.isArray(d.evidences) ? d.evidences.map(mapEvidence) : [],
  };
}

export function sortItems(items: ItaItem[]): ItaItem[] {
  return [...items].sort(
    (a, b) => a.sortOrder - b.sortOrder || compareItemCode(a.itemCode, b.itemCode)
  );
}

/** ลบ field ที่เป็น undefined ออก (Firestore ไม่รองรับ undefined) */
function cleanEvidence(e: Evidence): Record<string, string> {
  const out: Record<string, string> = {
    id: e.id,
    label: e.label,
    type: e.type,
    url: e.url,
    createdAt: e.createdAt,
  };
  if (e.driveFileId) out.driveFileId = e.driveFileId;
  if (e.fileName) out.fileName = e.fileName;
  return out;
}

/* ---------------- Fiscal Years ---------------- */

export async function fetchFiscalYears(): Promise<FiscalYear[]> {
  const snap = await getDocs(collection(getDb(), COLLECTIONS.fiscalYears));
  return snap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        year: String(data.year ?? d.id),
        title: String(data.title ?? ""),
        isActive: Boolean(data.isActive),
        createdAt: toMillis(data.createdAt),
      };
    })
    .sort((a, b) => b.year.localeCompare(a.year, undefined, { numeric: true }));
}

export async function createFiscalYear(year: string, title: string, isActive: boolean) {
  const ref = doc(getDb(), COLLECTIONS.fiscalYears, year);
  const existing = await getDoc(ref);
  if (existing.exists()) throw new Error(`มีปีงบประมาณ ${year} อยู่แล้ว`);
  await setDoc(ref, { year, title, isActive, createdAt: serverTimestamp() });
}

export async function setFiscalYearActive(year: string, isActive: boolean) {
  await updateDoc(doc(getDb(), COLLECTIONS.fiscalYears, year), { isActive });
}

export interface DeleteFiscalYearResult {
  deletedIndicators: number;
  deletedItems: number;
}

/**
 * ลบปีงบประมาณ พร้อมหมวดหมู่ตัวชี้วัดและหัวข้อ O-Item ทั้งหมดของปีนั้นออกจาก Firestore
 * (ไม่ลบไฟล์บน Google Drive อัตโนมัติ เพื่อป้องกันกระทบหลักฐานที่ใช้ร่วมกับปีอื่น)
 */
export async function deleteFiscalYear(year: string): Promise<DeleteFiscalYearResult> {
  const db = getDb();
  const [indicators, items] = await Promise.all([fetchIndicators(year), fetchItems(year)]);

  type Op = (b: ReturnType<typeof writeBatch>) => void;
  const ops: Op[] = [];

  for (const it of items) {
    ops.push((b) => b.delete(doc(db, COLLECTIONS.itaItems, it.id)));
  }
  for (const ind of indicators) {
    ops.push((b) => b.delete(doc(db, COLLECTIONS.indicators, ind.id)));
  }
  ops.push((b) => b.delete(doc(db, COLLECTIONS.fiscalYears, year)));

  for (let i = 0; i < ops.length; i += 450) {
    const batch = writeBatch(db);
    ops.slice(i, i + 450).forEach((op) => op(batch));
    await batch.commit();
  }

  return { deletedIndicators: indicators.length, deletedItems: items.length };
}

/* ---------------- Indicators ---------------- */

export async function fetchIndicators(fiscalYear: string): Promise<Indicator[]> {
  const q = query(
    collection(getDb(), COLLECTIONS.indicators),
    where("fiscalYear", "==", fiscalYear)
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        fiscalYear: String(data.fiscalYear ?? ""),
        code: String(data.code ?? ""),
        title: String(data.title ?? ""),
        sortOrder: Number(data.sortOrder ?? 0),
      };
    })
    .sort((a, b) => a.sortOrder - b.sortOrder || compareItemCode(a.code, b.code));
}

export async function saveIndicator(input: Omit<Indicator, "id">, id?: string): Promise<string> {
  const data = {
    fiscalYear: input.fiscalYear,
    code: input.code,
    title: input.title,
    sortOrder: input.sortOrder,
  };
  if (id) {
    await setDoc(doc(getDb(), COLLECTIONS.indicators, id), data, { merge: true });
    return id;
  }
  const ref = await addDoc(collection(getDb(), COLLECTIONS.indicators), data);
  return ref.id;
}

export async function deleteIndicator(id: string) {
  await deleteDoc(doc(getDb(), COLLECTIONS.indicators, id));
}

/* ---------------- ITA Items ---------------- */

export async function fetchItems(fiscalYear: string): Promise<ItaItem[]> {
  const q = query(
    collection(getDb(), COLLECTIONS.itaItems),
    where("fiscalYear", "==", fiscalYear)
  );
  const snap = await getDocs(q);
  return sortItems(snap.docs.map((d) => mapItem(d.id, d.data())));
}

export async function saveItem(input: ItaItemInput, id?: string): Promise<string> {
  const data = {
    fiscalYear: input.fiscalYear,
    indicatorId: input.indicatorId,
    itemCode: input.itemCode.trim(),
    title: input.title.trim(),
    description: input.description.trim(),
    department: input.department,
    status: input.status,
    sortOrder: input.sortOrder,
    ...(typeof input.reusable === "boolean" ? { reusable: input.reusable } : {}),
    updatedBy: input.updatedBy,
    evidences: input.evidences.map(cleanEvidence),
    updatedAt: serverTimestamp(),
  };
  if (id) {
    await setDoc(doc(getDb(), COLLECTIONS.itaItems, id), data);
    return id;
  }
  const ref = await addDoc(collection(getDb(), COLLECTIONS.itaItems), data);
  return ref.id;
}

export async function updateItemStatus(id: string, status: ItaItem["status"], updatedBy: string) {
  await updateDoc(doc(getDb(), COLLECTIONS.itaItems, id), {
    status,
    updatedBy,
    updatedAt: serverTimestamp(),
  });
}

export async function deleteItem(id: string) {
  await deleteDoc(doc(getDb(), COLLECTIONS.itaItems, id));
}

/* ---------------- Users ---------------- */

export async function fetchUserProfile(uid: string): Promise<AppUser | null> {
  const snap = await getDoc(doc(getDb(), COLLECTIONS.users, uid));
  if (!snap.exists()) return null;
  const d = snap.data();
  return {
    uid,
    email: String(d.email ?? ""),
    displayName: String(d.displayName ?? ""),
    role: d.role === "SUPER_ADMIN" ? "SUPER_ADMIN" : "STAFF",
    department: String(d.department ?? ""),
  };
}

/* ---------------- Clone across fiscal years ---------------- */

export type CarryOverMode = "REUSABLE_ONLY" | "ALL" | "NONE";

export interface CloneOptions {
  sourceYear: string;
  targetYear: string;
  targetTitle: string;
  carryOverMode?: CarryOverMode;
  /** หาก true จะตั้งสถานะข้อที่ดึงหลักฐานมาจากปีเดิมเป็น PUBLISHED ทันที */
  autoPublishCarried?: boolean;
  /** @deprecated ใช้ carryOverMode แทน */
  copyEvidences?: boolean;
  updatedBy: string;
}

export interface CloneResult {
  indicators: number;
  items: number;
  carriedOverItems: number;
}

/**
 * คัดลอกตัวชี้วัดและหัวข้อ O-Item จากปีต้นทางไปยังปีปลายทาง
 * - หากยังไม่มีปีปลายทางจะสร้างให้อัตโนมัติ (isActive = false)
 * - รองรับการดึงหลักฐานอัตโนมัติเฉพาะข้อมูลถาวร/ข้อมูลพื้นฐาน (REUSABLE_ONLY) เพื่อลดภาระเจ้าหน้าที่
 */
export async function cloneFiscalYear(opts: CloneOptions): Promise<CloneResult> {
  const db = getDb();
  const [indicators, items] = await Promise.all([
    fetchIndicators(opts.sourceYear),
    fetchItems(opts.sourceYear),
  ]);

  const mode: CarryOverMode =
    opts.carryOverMode ?? (opts.copyEvidences ? "ALL" : "REUSABLE_ONLY");

  const yearRef = doc(db, COLLECTIONS.fiscalYears, opts.targetYear);
  const yearSnap = await getDoc(yearRef);

  type Op = (b: ReturnType<typeof writeBatch>) => void;
  const ops: Op[] = [];

  if (!yearSnap.exists()) {
    ops.push((b) =>
      b.set(yearRef, {
        year: opts.targetYear,
        title: opts.targetTitle || `ปีงบประมาณ พ.ศ. ${opts.targetYear}`,
        isActive: false,
        createdAt: serverTimestamp(),
      })
    );
  }

  const idMap = new Map<string, string>();
  for (const ind of indicators) {
    const newRef = doc(collection(db, COLLECTIONS.indicators));
    idMap.set(ind.id, newRef.id);
    ops.push((b) =>
      b.set(newRef, {
        fiscalYear: opts.targetYear,
        code: ind.code,
        title: ind.title,
        sortOrder: ind.sortOrder,
      })
    );
  }

  let carriedOverItems = 0;

  for (const it of items) {
    const newRef = doc(collection(db, COLLECTIONS.itaItems));
    const reusable = isReusableItem(it);
    const shouldCarry =
      it.evidences.length > 0 &&
      (mode === "ALL" || (mode === "REUSABLE_ONLY" && reusable));

    if (shouldCarry) carriedOverItems++;

    const evidences = shouldCarry
      ? it.evidences.map((e, idx) =>
          cleanEvidence({ ...e, id: `co_${opts.targetYear}_${idx}_${e.id || Date.now()}` })
        )
      : [];

    const nextStatus = shouldCarry
      ? opts.autoPublishCarried
        ? "PUBLISHED"
        : mode === "ALL"
          ? it.status
          : "PENDING"
      : "PENDING";

    ops.push((b) =>
      b.set(newRef, {
        fiscalYear: opts.targetYear,
        indicatorId: idMap.get(it.indicatorId) ?? "",
        itemCode: it.itemCode,
        title: it.title,
        description: it.description,
        department: it.department,
        status: nextStatus,
        sortOrder: it.sortOrder,
        reusable,
        updatedBy: opts.updatedBy,
        evidences,
        updatedAt: serverTimestamp(),
      })
    );
  }

  // Firestore จำกัด 500 operations ต่อ batch
  for (let i = 0; i < ops.length; i += 450) {
    const batch = writeBatch(db);
    ops.slice(i, i + 450).forEach((op) => op(batch));
    await batch.commit();
  }

  return { indicators: indicators.length, items: items.length, carriedOverItems };
}

/* ---------------- Apply Scanned Document Plan ---------------- */

export interface ScannedItemApplyInput extends ScannedItem {
  reusable?: boolean;
  carryOverEvidences?: Evidence[];
  autoPublish?: boolean;
}

export interface ApplyScanPlanOptions {
  fiscalYear: string;
  fiscalYearTitle: string;
  indicators: ScannedIndicator[];
  items: ScannedItemApplyInput[];
  removeItemIds?: string[];
  updatedBy: string;
}

export interface ApplyScanPlanResult {
  createdIndicators: number;
  updatedIndicators: number;
  createdItems: number;
  updatedItems: number;
  removedItems: number;
  carriedOverItems: number;
}

/**
 * นำเข้า/อัปเดตหัวข้อที่ได้จากการสแกนเอกสารลง Firestore
 * - หากข้อใดมีรหัส itemCode เดิมอยู่แล้วในปีย่อยนั้น จะอัปเดตเฉพาะข้อมูลหัวข้อและคง evidences + status เดิมไว้ทั้งหมด
 */
export async function applyScannedItaPlan(
  opts: ApplyScanPlanOptions
): Promise<ApplyScanPlanResult> {
  const db = getDb();
  const [yearSnap, existingIndicators, existingItems] = await Promise.all([
    getDoc(doc(db, COLLECTIONS.fiscalYears, opts.fiscalYear)),
    fetchIndicators(opts.fiscalYear),
    fetchItems(opts.fiscalYear),
  ]);

  type Op = (b: ReturnType<typeof writeBatch>) => void;
  const ops: Op[] = [];

  if (!yearSnap.exists()) {
    const yearRef = doc(db, COLLECTIONS.fiscalYears, opts.fiscalYear);
    ops.push((b) =>
      b.set(yearRef, {
        year: opts.fiscalYear,
        title: opts.fiscalYearTitle || `ปีงบประมาณ พ.ศ. ${opts.fiscalYear}`,
        isActive: false,
        createdAt: serverTimestamp(),
      })
    );
  }

  // จับคู่ตัวชี้วัดเดิมด้วยรหัส (ตัดช่องว่าง)
  const normCode = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  const existingIndByCode = new Map(existingIndicators.map((ind) => [normCode(ind.code), ind]));
  const keyToFirestoreIndId = new Map<string, string>();

  let createdIndicators = 0;
  let updatedIndicators = 0;

  for (const ind of opts.indicators) {
    const matched = existingIndByCode.get(normCode(ind.code));
    if (matched) {
      keyToFirestoreIndId.set(ind.key, matched.id);
      if (matched.title !== ind.title || matched.sortOrder !== ind.sortOrder) {
        const ref = doc(db, COLLECTIONS.indicators, matched.id);
        ops.push((b) =>
          b.set(
            ref,
            {
              fiscalYear: opts.fiscalYear,
              code: ind.code.trim(),
              title: ind.title.trim(),
              sortOrder: ind.sortOrder,
            },
            { merge: true }
          )
        );
        updatedIndicators++;
      }
    } else {
      const ref = doc(collection(db, COLLECTIONS.indicators));
      keyToFirestoreIndId.set(ind.key, ref.id);
      ops.push((b) =>
        b.set(ref, {
          fiscalYear: opts.fiscalYear,
          code: ind.code.trim(),
          title: ind.title.trim(),
          sortOrder: ind.sortOrder,
        })
      );
      createdIndicators++;
    }
  }

  // จับคู่หัวข้อ O-Item เดิมด้วย itemCode (case-insensitive)
  const existingItemByCode = new Map(
    existingItems.map((it) => [it.itemCode.trim().toUpperCase(), it])
  );

  let createdItems = 0;
  let updatedItems = 0;
  let carriedOverItems = 0;

  for (const it of opts.items) {
    const code = it.itemCode.trim().toUpperCase();
    const indicatorId = keyToFirestoreIndId.get(it.indicatorKey) ?? existingIndicators[0]?.id ?? "";
    const matched = existingItemByCode.get(code);
    const reusable =
      typeof it.reusable === "boolean"
        ? it.reusable
        : isReusableItem({ title: it.title, description: it.description });

    if (matched) {
      const ref = doc(db, COLLECTIONS.itaItems, matched.id);
      const shouldFillEmpty =
        matched.evidences.length === 0 && (it.carryOverEvidences?.length ?? 0) > 0;
      if (shouldFillEmpty) carriedOverItems++;

      ops.push((b) =>
        b.update(ref, {
          indicatorId,
          title: it.title.trim(),
          description: it.description.trim(),
          department: it.department,
          sortOrder: it.sortOrder,
          reusable,
          ...(shouldFillEmpty
            ? {
                evidences: (it.carryOverEvidences ?? []).map((e, idx) =>
                  cleanEvidence({ ...e, id: `co_${opts.fiscalYear}_${idx}_${e.id || Date.now()}` })
                ),
                ...(it.autoPublish ? { status: "PUBLISHED" } : {}),
              }
            : {}),
          updatedBy: opts.updatedBy,
          updatedAt: serverTimestamp(),
        })
      );
      updatedItems++;
    } else {
      const ref = doc(collection(db, COLLECTIONS.itaItems));
      const hasCarry = (it.carryOverEvidences?.length ?? 0) > 0;
      if (hasCarry) carriedOverItems++;

      ops.push((b) =>
        b.set(ref, {
          fiscalYear: opts.fiscalYear,
          indicatorId,
          itemCode: code,
          title: it.title.trim(),
          description: it.description.trim(),
          department: it.department,
          status: hasCarry && it.autoPublish ? "PUBLISHED" : "PENDING",
          sortOrder: it.sortOrder,
          reusable,
          updatedBy: opts.updatedBy,
          evidences: hasCarry
            ? (it.carryOverEvidences ?? []).map((e, idx) =>
                cleanEvidence({ ...e, id: `co_${opts.fiscalYear}_${idx}_${e.id || Date.now()}` })
              )
            : [],
          updatedAt: serverTimestamp(),
        })
      );
      createdItems++;
    }
  }

  // ลบหัวข้อเดิมที่ผู้ดูแลติ๊กเลือกให้ลบออก (ถ้ามี)
  const removeIds = opts.removeItemIds ?? [];
  for (const id of removeIds) {
    const ref = doc(db, COLLECTIONS.itaItems, id);
    ops.push((b) => b.delete(ref));
  }

  for (let i = 0; i < ops.length; i += 450) {
    const batch = writeBatch(db);
    ops.slice(i, i + 450).forEach((op) => op(batch));
    await batch.commit();
  }

  return {
    createdIndicators,
    updatedIndicators,
    createdItems,
    updatedItems,
    removedItems: removeIds.length,
    carriedOverItems,
  };
}
