/**
 * ระบบสแกนเอกสารคู่มือ ITA (OIT) เพื่อสกัดหมวดหมู่ตัวชี้วัดและหัวข้อ O-Item
 * - โหมดหลัก: Gemini Multimodal API (รองรับ PDF, PDF สแกน, รูปภาพ และข้อความ)
 * - โหมดสำรอง: ตัวแยกข้อความภาษาไทยแบบ Rule-based (ไม่ต้องใช้ API Key)
 */
import "server-only";
import {
  compareItemCode,
  DEPARTMENTS,
  type Department,
  type ScannedIndicator,
  type ScannedItem,
} from "@/types/ita";

export interface ScanResult {
  mode: "GEMINI" | "TEXT_PARSER";
  indicators: ScannedIndicator[];
  items: ScannedItem[];
  warnings: string[];
}

const VALID_DEPARTMENTS = new Set<string>(DEPARTMENTS);

/** เดาชื่อกองรับผิดชอบจากคำสำคัญในชื่อ/คำอธิบายหัวข้อ */
export function inferDepartment(text: string): Department {
  const t = text.toLowerCase();
  if (
    /งบประมาณ|จัดซื้อจัดจ้าง|จัดหาพัสดุ|พัสดุ|การเงิน|บัญชี|สขร|ภาษี|สินบน|ความเสี่ยงการทุจริต/.test(
      t
    )
  ) {
    return "กองคลัง";
  }
  if (/ก่อสร้าง|สาธารณูปโภค|อาคาร|ผังเมือง|โยธา|ประชาคม|ซ่อมแซม|ถนน/.test(t)) {
    return "กองช่าง";
  }
  if (/การศึกษา|โรงเรียน|ศูนย์พัฒนาเด็ก|วัฒนธรรมองค์กร|จริยธรรม|ศาสนา|กีฬา/.test(t)) {
    return "กองการศึกษา";
  }
  return "สำนักปลัด";
}

function normalizeDepartment(raw: unknown, fallbackText: string): Department {
  const value = String(raw || "").trim();
  if (VALID_DEPARTMENTS.has(value)) return value;
  return inferDepartment(`${value} ${fallbackText}`);
}

function normalizeItemCode(raw: string): string {
  const m = raw.trim().toUpperCase().match(/^O\s*0*(\d+[A-Z]?)$/);
  if (m) return `O${m[1]}`;
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

function normalizeScanOutput(
  rawIndicators: Array<Partial<ScannedIndicator>>,
  rawItems: Array<Partial<ScannedItem>>
): { indicators: ScannedIndicator[]; items: ScannedItem[]; warnings: string[] } {
  const warnings: string[] = [];

  // 1) Normalize indicators
  const indicatorMap = new Map<string, ScannedIndicator>();
  rawIndicators.forEach((ind, idx) => {
    const code = String(ind.code || "").trim();
    const title = String(ind.title || "").trim();
    if (!code && !title) return;
    const key = String(ind.key || `ind_${idx + 1}`).trim();
    if (!indicatorMap.has(key)) {
      indicatorMap.set(key, {
        key,
        code: code || `ตัวชี้วัดที่ ${idx + 1}`,
        title: title || code || "หมวดหมู่ตัวชี้วัด",
        sortOrder: Number.isFinite(ind.sortOrder) ? Number(ind.sortOrder) : idx + 1,
      });
    }
  });

  if (indicatorMap.size === 0) {
    indicatorMap.set("9", {
      key: "9",
      code: "ตัวชี้วัดที่ 9",
      title: "การเปิดเผยข้อมูล",
      sortOrder: 1,
    });
    warnings.push("ไม่พบหัวข้อหมวดหมู่ตัวชี้วัดในเอกสาร จึงกำหนดค่าเริ่มต้นเป็น ตัวชี้วัดที่ 9");
  }

  const indicators = [...indicatorMap.values()].sort((a, b) => a.sortOrder - b.sortOrder);
  const firstIndicatorKey = indicators[0].key;

  // 2) Normalize & deduplicate O-items
  const seenCodes = new Set<string>();
  const items: ScannedItem[] = [];
  rawItems.forEach((it, idx) => {
    const code = normalizeItemCode(String(it.itemCode || ""));
    const title = String(it.title || "").trim();
    if (!code || !title) return;
    if (seenCodes.has(code)) {
      warnings.push(`พบรหัสข้อ ${code} ซ้ำในเอกสาร ระบบเก็บเฉพาะรายการแรก`);
      return;
    }
    seenCodes.add(code);
    const description = String(it.description || "").trim();
    const indKey =
      it.indicatorKey && indicatorMap.has(String(it.indicatorKey))
        ? String(it.indicatorKey)
        : firstIndicatorKey;

    items.push({
      itemCode: code,
      indicatorKey: indKey,
      title,
      description,
      department: normalizeDepartment(it.department, `${title} ${description}`),
      sortOrder: Number.isFinite(it.sortOrder) ? Number(it.sortOrder) : idx + 1,
    });
  });

  items.sort((a, b) => compareItemCode(a.itemCode, b.itemCode));
  items.forEach((it, idx) => {
    it.sortOrder = idx + 1;
  });

  return { indicators, items, warnings };
}

/* ============================================================================
 * Mode 1: Gemini Multimodal API (PDF / Image / Text -> Structured JSON)
 * ========================================================================== */

const GEMINI_PROMPT = `คุณคือผู้เชี่ยวชาญด้านการประเมินคุณธรรมและความโปร่งใสของหน่วยงานภาครัฐ (ITA - แบบตรวจการเปิดเผยข้อมูลสาธารณะ OIT) ของสำนักงาน ป.ป.ช. สำหรับองค์กรปกครองส่วนท้องถิ่น (เทศบาล)

งานของคุณคืออ่านเอกสารที่แนบมา แล้วสกัดโครงสร้าง "หมวดหมู่ตัวชี้วัดหลัก" (indicators) และ "หัวข้อย่อย O-Item" (items เช่น O1, O2, ..., O43 หรือจำนวนข้อที่มีจริงในเอกสาร) ออกมาเป็น JSON ตามสคีมาที่กำหนด

กติกาสำคัญ:
1. ดึงทุกข้อที่ปรากฏในเอกสารให้ครบถ้วน ห้ามข้ามข้อ และห้ามแต่งข้อที่ไม่มีในเอกสาร
2. itemCode ให้ใช้รูปแบบตัวพิมพ์ใหญ่ติดกัน เช่น "O1", "O2", "O10" (ไม่ต้องเติมเลข 0 นำหน้า)
3. indicatorKey ของแต่ละ item ต้องตรงกับ key ของหมวดหมู่ใน indicators (เช่น "9", "10" หรือ "9.1", "9.2" ตามที่ปรากฏในเอกสาร)
4. title คือชื่อหัวข้อกระชับชัดเจน (ไม่ใส่รหัส O1 ซ้ำหน้าชื่อ)
5. description คือสรุปคำอธิบายหรือเกณฑ์หลักฐานที่ต้องเปิดเผยของข้อนั้น (กระชับ 1-2 ประโยคภาษาไทย)
6. department ให้เลือกกองที่เหมาะสมที่สุดจาก 4 ตัวเลือกนี้เท่านั้น: "สำนักปลัด", "กองคลัง", "กองช่าง", "กองการศึกษา"
   - งานงบประมาณ/จัดซื้อจัดจ้าง/พัสดุ/การเงิน/ความเสี่ยงสินบน -> "กองคลัง"
   - งานก่อสร้าง/สาธารณูปโภค/โยธา/ประชาคมโครงการ -> "กองช่าง"
   - งานการศึกษา/ศูนย์เด็กเล็ก/วัฒนธรรมจริยธรรม -> "กองการศึกษา"
   - งานโครงสร้าง/ผู้บริหาร/แผนพัฒนา/บุคคล/ร้องเรียน/ป้องกันการทุจริต/ทั่วไป -> "สำนักปลัด"`;

const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    indicators: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          key: { type: "STRING" },
          code: { type: "STRING" },
          title: { type: "STRING" },
          sortOrder: { type: "INTEGER" },
        },
        required: ["key", "code", "title", "sortOrder"],
      },
    },
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          itemCode: { type: "STRING" },
          indicatorKey: { type: "STRING" },
          title: { type: "STRING" },
          description: { type: "STRING" },
          department: {
            type: "STRING",
            enum: ["สำนักปลัด", "กองคลัง", "กองช่าง", "กองการศึกษา"],
          },
          sortOrder: { type: "INTEGER" },
        },
        required: ["itemCode", "indicatorKey", "title", "description", "department", "sortOrder"],
      },
    },
  },
  required: ["indicators", "items"],
};

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export async function scanWithGemini(params: {
  file?: { buffer: Buffer; mimeType: string };
  rawText?: string;
}): Promise<ScanResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในไฟล์ .env.local");
  }

  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const parts: Array<Record<string, unknown>> = [{ text: GEMINI_PROMPT }];

  if (params.file) {
    parts.push({
      inlineData: {
        mimeType: params.file.mimeType,
        data: params.file.buffer.toString("base64"),
      },
    });
  }
  if (params.rawText?.trim()) {
    parts.push({ text: `\n\n--- เนื้อหาเอกสาร ---\n${params.rawText.trim()}` });
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ role: "user", parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseSchema: GEMINI_SCHEMA,
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let detail = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(errText) as { error?: { message?: string } };
      if (parsed.error?.message) detail = parsed.error.message;
    } catch {
      /* ignore */
    }
    throw new Error(`เรียกใช้ Gemini API ไม่สำเร็จ: ${detail}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const jsonText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!jsonText) {
    throw new Error("Gemini ไม่สามารถสกัดข้อมูลจากเอกสารนี้ได้ กรุณาลองไฟล์ที่คมชัดขึ้น");
  }

  let parsed: { indicators?: Partial<ScannedIndicator>[]; items?: Partial<ScannedItem>[] };
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("ผลลัพธ์จาก AI ไม่ใช่รูปแบบ JSON ที่ถูกต้อง กรุณาลองสแกนใหม่อีกครั้ง");
  }

  const normalized = normalizeScanOutput(parsed.indicators ?? [], parsed.items ?? []);
  return { mode: "GEMINI", ...normalized };
}

/* ============================================================================
 * Mode 2: Offline Rule-Based Thai Text Parser (ไม่ต้องใช้ API Key)
 * ========================================================================== */

export function parseItaFromText(rawText: string): ScanResult {
  const lines = rawText
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const indicators: Partial<ScannedIndicator>[] = [];
  const items: Partial<ScannedItem>[] = [];

  let currentIndicatorKey = "";
  let currentItem: Partial<ScannedItem> | null = null;

  const indicatorRe = /^(ตัวชี้วัด(?:ย่อย)?ที่\s*\d+(?:\.\d+)?)\s*[:\-–—.]?\s*(.*)$/;
  const itemRe = /^(?:ข้อ\s*)?(O\s*0*\d+[A-Za-z]?)\s*[:\-–—.)\t]+\s*(.+)$/i;
  const itemSpaceRe = /^(?:ข้อ\s*)?(O\s*0*\d+[A-Za-z]?)\s+(.+)$/i;

  for (const line of lines) {
    // 1) ตรวจจับบรรทัดหัวข้อตัวชี้วัดหลัก
    const indMatch = line.match(indicatorRe);
    if (indMatch) {
      currentItem = null;
      const code = indMatch[1].replace(/\s+/g, " ").trim();
      const title = indMatch[2].trim() || code;
      const key = code.replace(/[^\d.]+/g, "") || `ind_${indicators.length + 1}`;
      if (!indicators.some((i) => i.key === key)) {
        indicators.push({ key, code, title, sortOrder: indicators.length + 1 });
      }
      currentIndicatorKey = key;
      continue;
    }

    // 2) ตรวจจับบรรทัดหัวข้อ O-Item เช่น "O1 โครงสร้าง" หรือ "O1: โครงสร้าง — คำอธิบาย"
    const itemMatch = line.match(itemRe) || line.match(itemSpaceRe);
    if (itemMatch) {
      const itemCode = normalizeItemCode(itemMatch[1]);
      const rest = itemMatch[2].trim();

      // แยกชื่อและคำอธิบายหากมีเครื่องหมาย — หรือ | หรือ tab คั่น
      let title = rest;
      let description = "";
      const splitMatch = rest.match(/^(.+?)\s*(?:\t|\||—|–|\s-\s)\s*(.+)$/);
      if (splitMatch) {
        title = splitMatch[1].trim();
        description = splitMatch[2].trim();
      }

      if (!currentIndicatorKey) {
        // กำหนดตัวชี้วัดอัตโนมัติถ้ายังไม่มีหัวข้อตัวชี้วัดนำหน้า
        const num = Number(itemCode.replace(/\D+/g, "")) || 1;
        const autoKey = num >= 26 ? "10" : "9";
        if (!indicators.some((i) => i.key === autoKey)) {
          indicators.push({
            key: autoKey,
            code: autoKey === "10" ? "ตัวชี้วัดที่ 10" : "ตัวชี้วัดที่ 9",
            title: autoKey === "10" ? "การป้องกันการทุจริต" : "การเปิดเผยข้อมูล",
            sortOrder: autoKey === "10" ? 2 : 1,
          });
        }
        currentIndicatorKey = autoKey;
      }

      currentItem = {
        itemCode,
        indicatorKey: currentIndicatorKey,
        title,
        description,
        department: inferDepartment(`${title} ${description}`),
        sortOrder: items.length + 1,
      };
      items.push(currentItem);
      continue;
    }

    // 3) บรรทัดต่อท้ายถือเป็นคำอธิบายเพิ่มเติมของข้อก่อนหน้า
    if (currentItem) {
      currentItem.description = currentItem.description
        ? `${currentItem.description} ${line}`
        : line;
      currentItem.department = inferDepartment(
        `${currentItem.title || ""} ${currentItem.description}`
      );
    }
  }

  const normalized = normalizeScanOutput(indicators, items);
  return { mode: "TEXT_PARSER", ...normalized };
}
