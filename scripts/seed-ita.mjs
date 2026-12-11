#!/usr/bin/env node
/**
 * สคริปต์ Seed ข้อมูลเริ่มต้นระบบ ITA เทศบาลตำบลเวียงตาล (ปีงบประมาณ + ตัวชี้วัดหลัก + หัวข้อ O1–O43)
 *
 * วิธีใช้งาน:
 *   npm run seed
 *   npm run seed -- --year=2569
 *   npm run seed -- --year=2569 --force
 *   npm run seed -- --dry-run
 *   npm run seed -- --admin-uid=<FIREBASE_UID> --admin-email=admin@viangtan.go.th --admin-name="ผู้ดูแลระบบ"
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

/* ============================================================================
 * 1. โหลดตัวแปรสภาพแวดล้อมจาก .env.local (โดยไม่พึ่งแพ็กเกจเสริม)
 * ========================================================================== */
function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.resolve(process.cwd(), ".env.local"));
loadEnvFile(path.resolve(process.cwd(), ".env"));

/* ============================================================================
 * 2. อ่านค่า CLI Arguments
 * ========================================================================== */
function parseArgs(argv) {
  const opts = {
    year: "2569",
    title: "",
    active: true,
    force: false,
    dryRun: false,
    help: false,
    adminUid: "",
    adminEmail: "",
    adminName: "ผู้ดูแลระบบ ITA",
    adminDept: "สำนักปลัด",
  };

  for (const arg of argv) {
    if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--force") opts.force = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--active") opts.active = true;
    else if (arg === "--no-active") opts.active = false;
    else if (arg.startsWith("--year=")) opts.year = arg.slice(7).trim();
    else if (arg.startsWith("--title=")) opts.title = arg.slice(8).trim();
    else if (arg.startsWith("--admin-uid=")) opts.adminUid = arg.slice(12).trim();
    else if (arg.startsWith("--admin-email=")) opts.adminEmail = arg.slice(14).trim();
    else if (arg.startsWith("--admin-name=")) opts.adminName = arg.slice(13).trim();
    else if (arg.startsWith("--admin-dept=")) opts.adminDept = arg.slice(13).trim();
  }

  if (!opts.title) opts.title = `ปีงบประมาณ พ.ศ. ${opts.year}`;
  return opts;
}

function printHelp() {
  console.log(`
สคริปต์ Seed ข้อมูลเริ่มต้น ITA (ตัวชี้วัดที่ 9–10 และหัวข้อ O1–O43)

การใช้งาน:
  npm run seed -- [options]

ตัวเลือก:
  --year=2569           ระบุปีงบประมาณ พ.ศ. 4 หลัก (ค่าเริ่มต้น: 2569)
  --title="..."         ชื่อแสดงผลปีงบประมาณ
  --active / --no-active ตั้งเป็นปีหลักที่เปิดใช้งาน (ค่าเริ่มต้น: --active)
  --force               เขียนทับรายการที่มีอยู่แล้ว (ค่าเริ่มต้นจะข้ามเพื่อรักษาข้อมูลเดิม)
  --dry-run             แสดงรายการที่จะสร้างโดยไม่เขียนลง Firestore
  --admin-uid=<UID>     สร้าง/อัปเดตเอกสาร users/{uid} เป็น SUPER_ADMIN
  --admin-email=<EMAIL> อีเมลของ SUPER_ADMIN (ใช้คู่กับ --admin-uid)
  --admin-name="..."    ชื่อแสดงผลของ SUPER_ADMIN
  --admin-dept="..."    กองสังกัดของ SUPER_ADMIN (ค่าเริ่มต้น: สำนักปลัด)
  --help                แสดงวิธีใช้งาน
`);
}

/* ============================================================================
 * 3. ชุดข้อมูลมาตรฐาน ITA OIT (ตัวชี้วัดที่ 9–10, ข้อ O1–O43)
 *    หมายเหตุ: กองรับผิดชอบเป็นค่าเริ่มต้น สามารถปรับแก้ภายหลังได้ในหน้า /admin
 * ========================================================================== */
const INDICATORS_TEMPLATE = [
  {
    key: "9",
    code: "ตัวชี้วัดที่ 9",
    title: "การเปิดเผยข้อมูล",
    sortOrder: 1,
  },
  {
    key: "10",
    code: "ตัวชี้วัดที่ 10",
    title: "การป้องกันการทุจริต",
    sortOrder: 2,
  },
];

/** @type {Array<{ code: string; indicatorKey: "9" | "10"; title: string; description: string; department: string }>} */
const ITEMS_TEMPLATE = [
  // ================= ตัวชี้วัดที่ 9: การเปิดเผยข้อมูล (O1 – O25) =================
  // ข้อมูลพื้นฐาน
  {
    code: "O1",
    indicatorKey: "9",
    title: "โครงสร้าง",
    description: "หมวดข้อมูลพื้นฐาน — แสดงแผนผังโครงสร้างการแบ่งส่วนราชการของเทศบาลตำบลเวียงตาล",
    department: "สำนักปลัด",
  },
  {
    code: "O2",
    indicatorKey: "9",
    title: "ข้อมูลผู้บริหาร",
    description: "หมวดข้อมูลพื้นฐาน — แสดงรายชื่อ ตำแหน่ง รูปถ่าย และช่องทางการติดต่อของผู้บริหารท้องถิ่น",
    department: "สำนักปลัด",
  },
  {
    code: "O3",
    indicatorKey: "9",
    title: "อำนาจหน้าที่",
    description: "หมวดข้อมูลพื้นฐาน — แสดงอำนาจหน้าที่ตามกฎหมายของเทศบาลและแต่ละส่วนราชการ",
    department: "สำนักปลัด",
  },
  {
    code: "O4",
    indicatorKey: "9",
    title: "แผนยุทธศาสตร์หรือแผนพัฒนาหน่วยงาน",
    description: "หมวดข้อมูลพื้นฐาน — แสดงแผนพัฒนาท้องถิ่นที่มีระยะเวลาครอบคลุมปีงบประมาณปัจจุบัน",
    department: "สำนักปลัด",
  },
  {
    code: "O5",
    indicatorKey: "9",
    title: "ข้อมูลการติดต่อ",
    description: "หมวดข้อมูลพื้นฐาน — แสดงที่อยู่ เบอร์โทรศัพท์ อีเมล แผนที่ตั้ง และช่องทางการติดต่อหน่วยงาน",
    department: "สำนักปลัด",
  },
  {
    code: "O6",
    indicatorKey: "9",
    title: "กฎหมายที่เกี่ยวข้อง",
    description: "หมวดข้อมูลพื้นฐาน — แสดงกฎหมาย พระราชบัญญัติ ระเบียบ หรือเทศบัญญัติที่เกี่ยวข้องกับการดำเนินงาน",
    department: "สำนักปลัด",
  },
  {
    code: "O7",
    indicatorKey: "9",
    title: "ข่าวประชาสัมพันธ์",
    description: "หมวดข้อมูลพื้นฐาน — แสดงข้อมูลข่าวสาร กิจกรรม และประชาสัมพันธ์ภารกิจของหน่วยงานที่เป็นปัจจุบัน",
    department: "สำนักปลัด",
  },
  {
    code: "O8",
    indicatorKey: "9",
    title: "Q&A (ช่องทางถาม-ตอบ)",
    description: "หมวดข้อมูลพื้นฐาน — แสดงช่องทางที่ประชาชนสามารถสอบถามและได้รับการตอบกลับแบบสื่อสารสองทาง",
    department: "สำนักปลัด",
  },
  {
    code: "O9",
    indicatorKey: "9",
    title: "Social Network",
    description: "หมวดข้อมูลพื้นฐาน — แสดงการเชื่อมโยงไปยังเครือข่ายสังคมออนไลน์ทางการของหน่วยงาน (เช่น Facebook, Line OA)",
    department: "สำนักปลัด",
  },
  // การบริหารงานและงบประมาณ
  {
    code: "O10",
    indicatorKey: "9",
    title: "แผนดำเนินงานประจำปี",
    description: "หมวดการบริหารงาน — แสดงแผนการดำเนินงานประจำปีงบประมาณปัจจุบัน ระบุโครงการ กิจกรรม และระยะเวลา",
    department: "สำนักปลัด",
  },
  {
    code: "O11",
    indicatorKey: "9",
    title: "รายงานการกำกับติดตามการดำเนินงานประจำปี รอบ 6 เดือน",
    description: "หมวดการบริหารงาน — แสดงความก้าวหน้าการดำเนินงานตามแผนดำเนินงานประจำปี รอบ 6 เดือน",
    department: "สำนักปลัด",
  },
  {
    code: "O12",
    indicatorKey: "9",
    title: "รายงานผลการดำเนินงานประจำปี",
    description: "หมวดการบริหารงาน — แสดงสรุปผลการดำเนินงานตามแผนดำเนินงานประจำปีงบประมาณที่ผ่านมา",
    department: "สำนักปลัด",
  },
  {
    code: "O13",
    indicatorKey: "9",
    title: "คู่มือหรือมาตรฐานการปฏิบัติงาน",
    description: "หมวดการปฏิบัติงาน — แสดงคู่มือหรือแนวทางการปฏิบัติงานที่ชัดเจนสำหรับเจ้าหน้าที่ของแต่ละกอง",
    department: "สำนักปลัด",
  },
  {
    code: "O14",
    indicatorKey: "9",
    title: "คู่มือหรือมาตรฐานการให้บริการ",
    description: "หมวดการให้บริการ — แสดงคู่มือสำหรับประชาชน ขั้นตอน ระยะเวลา เอกสาร และค่าธรรมเนียมในการรับบริการ",
    department: "สำนักปลัด",
  },
  {
    code: "O15",
    indicatorKey: "9",
    title: "ข้อมูลเชิงสถิติการให้บริการ",
    description: "หมวดการให้บริการ — แสดงสถิติจำนวนผู้รับบริการจำแนกตามภารกิจและประเภทการให้บริการ",
    department: "สำนักปลัด",
  },
  {
    code: "O16",
    indicatorKey: "9",
    title: "รายงานผลการสำรวจความพึงพอใจการให้บริการ",
    description: "หมวดการให้บริการ — แสดงผลสำรวจความพึงพอใจของผู้รับบริการประจำปีที่ผ่านมา",
    department: "สำนักปลัด",
  },
  {
    code: "O17",
    indicatorKey: "9",
    title: "E-Service (ระบบการให้บริการออนไลน์)",
    description: "หมวดการให้บริการ — แสดงช่องทางบริการออนไลน์ที่ประชาชนสามารถยื่นคำขอหรือใช้บริการผ่านอินเทอร์เน็ตได้",
    department: "สำนักปลัด",
  },
  {
    code: "O18",
    indicatorKey: "9",
    title: "แผนการใช้จ่ายงบประมาณประจำปี",
    description: "หมวดการบริหารเงินงบประมาณ — แสดงเทศบัญญัติงบประมาณรายจ่ายประจำปีงบประมาณปัจจุบัน",
    department: "กองคลัง",
  },
  {
    code: "O19",
    indicatorKey: "9",
    title: "รายงานการกำกับติดตามการใช้จ่ายงบประมาณประจำปี รอบ 6 เดือน",
    description: "หมวดการบริหารเงินงบประมาณ — แสดงผลการใช้จ่ายงบประมาณเปรียบเทียบกับแผนในรอบ 6 เดือน",
    department: "กองคลัง",
  },
  {
    code: "O20",
    indicatorKey: "9",
    title: "รายงานผลการใช้จ่ายงบประมาณประจำปี",
    description: "หมวดการบริหารเงินงบประมาณ — แสดงสรุปผลการใช้จ่ายงบประมาณประจำปีที่ผ่านมาและงบการเงิน",
    department: "กองคลัง",
  },
  // การจัดซื้อจัดจ้างและการบริหารทรัพยากรบุคคล
  {
    code: "O21",
    indicatorKey: "9",
    title: "แผนการจัดซื้อจัดจ้างหรือแผนการจัดหาพัสดุ",
    description: "หมวดการจัดซื้อจัดจ้าง — แสดงแผนการจัดซื้อจัดจ้างหรือการจัดหาพัสดุประจำปีงบประมาณปัจจุบัน",
    department: "กองคลัง",
  },
  {
    code: "O22",
    indicatorKey: "9",
    title: "ประกาศต่าง ๆ เกี่ยวกับการจัดซื้อจัดจ้างหรือการจัดหาพัสดุ",
    description: "หมวดการจัดซื้อจัดจ้าง — แสดงประกาศเชิญชวน ประกาศราคากลาง และประกาศผู้ชนะการเสนอราคา",
    department: "กองคลัง",
  },
  {
    code: "O23",
    indicatorKey: "9",
    title: "สรุปผลการจัดซื้อจัดจ้างหรือการจัดหาพัสดุรายเดือน (แบบ สขร.1)",
    description: "หมวดการจัดซื้อจัดจ้าง — แสดงแบบสรุปผลการจัดซื้อจัดจ้างรายเดือนที่เป็นปัจจุบันครบถ้วน",
    department: "กองคลัง",
  },
  {
    code: "O24",
    indicatorKey: "9",
    title: "รายงานผลการจัดซื้อจัดจ้างหรือการจัดหาพัสดุประจำปี",
    description: "หมวดการจัดซื้อจัดจ้าง — แสดงรายงานสรุปผลการจัดซื้อจัดจ้างประจำปีที่ผ่านมา ปัญหาอุปสรรค และข้อเสนอแนะ",
    department: "กองคลัง",
  },
  {
    code: "O25",
    indicatorKey: "9",
    title: "นโยบายการบริหารทรัพยากรบุคคล",
    description: "หมวดการบริหารและพัฒนาทรัพยากรบุคคล — แสดงนโยบายหรือแผนอัตรากำลังและการบริหารงานบุคคลของผู้บริหาร",
    department: "สำนักปลัด",
  },

  // ================= ตัวชี้วัดที่ 10: การป้องกันการทุจริต (O26 – O43) =================
  {
    code: "O26",
    indicatorKey: "10",
    title: "การดำเนินการตามนโยบายการบริหารทรัพยากรบุคคล",
    description: "หมวดการบริหารทรัพยากรบุคคล — แสดงกิจกรรม/โครงการพัฒนาบุคลากรและการบริหารงานบุคคลในปีปัจจุบัน",
    department: "สำนักปลัด",
  },
  {
    code: "O27",
    indicatorKey: "10",
    title: "หลักเกณฑ์การบริหารและพัฒนาทรัพยากรบุคคล",
    description: "หมวดการบริหารทรัพยากรบุคคล — แสดงหลักเกณฑ์การสรรหา คัดเลือก บรรจุแต่งตั้ง ประเมินผล และเลื่อนขั้นเงินเดือน",
    department: "สำนักปลัด",
  },
  {
    code: "O28",
    indicatorKey: "10",
    title: "รายงานผลการบริหารและพัฒนาทรัพยากรบุคคลประจำปี",
    description: "หมวดการบริหารทรัพยากรบุคคล — แสดงสรุปผลการดำเนินการพัฒนาบุคลากรและบริหารงานบุคคลประจำปีที่ผ่านมา",
    department: "สำนักปลัด",
  },
  {
    code: "O29",
    indicatorKey: "10",
    title: "แนวปฏิบัติการจัดการเรื่องร้องเรียนการทุจริตและประพฤติมิชอบ",
    description: "หมวดการจัดการเรื่องร้องเรียน — แสดงคู่มือ ขั้นตอน ระยะเวลา และแนวทางคุ้มครองผู้ร้องเรียนการทุจริต",
    department: "สำนักปลัด",
  },
  {
    code: "O30",
    indicatorKey: "10",
    title: "ช่องทางแจ้งเรื่องร้องเรียนการทุจริตและประพฤติมิชอบ",
    description: "หมวดการจัดการเรื่องร้องเรียน — แสดงช่องทางออนไลน์หรือระบบรับแจ้งเบาะแสการทุจริตที่เข้าถึงได้ชัดเจน",
    department: "สำนักปลัด",
  },
  {
    code: "O31",
    indicatorKey: "10",
    title: "ข้อมูลเชิงสถิติเรื่องร้องเรียนการทุจริตและประพฤติมิชอบประจำปี",
    description: "หมวดการจัดการเรื่องร้องเรียน — แสดงสถิติเรื่องร้องเรียนการทุจริตและความคืบหน้าการดำเนินการ (หรือแจ้งว่าไม่มีเรื่องร้องเรียน)",
    department: "สำนักปลัด",
  },
  {
    code: "O32",
    indicatorKey: "10",
    title: "ช่องทางการรับฟังความคิดเห็น",
    description: "หมวดการเปิดโอกาสให้เกิดการมีส่วนร่วม — แสดงช่องทางให้ประชาชนแสดงความคิดเห็นหรือข้อเสนอแนะต่อการดำเนินงาน",
    department: "สำนักปลัด",
  },
  {
    code: "O33",
    indicatorKey: "10",
    title: "การเปิดโอกาสให้เกิดการมีส่วนร่วม",
    description: "หมวดการเปิดโอกาสให้เกิดการมีส่วนร่วม — แสดงหลักฐานการจัดประชาคม การรับฟังความคิดเห็น หรือการมีส่วนร่วมของประชาชน",
    department: "กองช่าง",
  },
  {
    code: "O34",
    indicatorKey: "10",
    title: "เจตจำนงสุจริตของผู้บริหาร",
    description: "หมวดเจตจำนงสุจริต — แสดงประกาศเจตจำนงสุจริตในการบริหารงานและนโยบายไม่รับของขวัญ (No Gift Policy)",
    department: "สำนักปลัด",
  },
  {
    code: "O35",
    indicatorKey: "10",
    title: "การมีส่วนร่วมของผู้บริหาร",
    description: "หมวดเจตจำนงสุจริต — แสดงภาพกิจกรรมหรือหลักฐานที่ผู้บริหารเข้าร่วมส่งเสริมคุณธรรมและความโปร่งใสในหน่วยงาน",
    department: "สำนักปลัด",
  },
  {
    code: "O36",
    indicatorKey: "10",
    title: "การประเมินความเสี่ยงการทุจริตประจำปี",
    description: "หมวดการประเมินความเสี่ยง — แสดงรายงานการประเมินความเสี่ยงการทุจริตและประเด็นที่เกี่ยวข้องกับสินบนประจำปี",
    department: "กองคลัง",
  },
  {
    code: "O37",
    indicatorKey: "10",
    title: "การดำเนินการเพื่อจัดการความเสี่ยงการทุจริต",
    description: "หมวดการประเมินความเสี่ยง — แสดงผลการดำเนินงานตามมาตรการบริหารจัดการความเสี่ยงการทุจริต",
    department: "กองคลัง",
  },
  {
    code: "O38",
    indicatorKey: "10",
    title: "การเสริมสร้างวัฒนธรรมองค์กร",
    description: "หมวดวัฒนธรรมองค์กรและจริยธรรม — แสดงกิจกรรม/โครงการเสริมสร้างวัฒนธรรมสุจริตและประมวลจริยธรรม (ฝ่ายบริหาร สภา และพนักงาน)",
    department: "กองการศึกษา",
  },
  {
    code: "O39",
    indicatorKey: "10",
    title: "แผนปฏิบัติการป้องกันการทุจริต",
    description: "หมวดแผนป้องกันการทุจริต — แสดงแผนปฏิบัติการป้องกันการทุจริตของเทศบาลตำบลเวียงตาลที่ครอบคลุมปีปัจจุบัน",
    department: "สำนักปลัด",
  },
  {
    code: "O40",
    indicatorKey: "10",
    title: "รายงานการกำกับติดตามการดำเนินการป้องกันการทุจริตประจำปี รอบ 6 เดือน",
    description: "หมวดแผนป้องกันการทุจริต — แสดงรายงานความก้าวหน้าการดำเนินงานตามแผนป้องกันการทุจริต รอบ 6 เดือน",
    department: "สำนักปลัด",
  },
  {
    code: "O41",
    indicatorKey: "10",
    title: "รายงานผลการดำเนินการป้องกันการทุจริตประจำปี",
    description: "หมวดแผนป้องกันการทุจริต — แสดงรายงานสรุปผลการดำเนินการตามแผนป้องกันการทุจริตประจำปีที่ผ่านมา",
    department: "สำนักปลัด",
  },
  {
    code: "O42",
    indicatorKey: "10",
    title: "มาตรการส่งเสริมคุณธรรมและความโปร่งใสภายในหน่วยงาน",
    description: "หมวดมาตรการภายใน — แสดงการวิเคราะห์ผลการประเมิน ITA ปีที่ผ่านมาและกำหนดมาตรการปรับปรุงจุดบกพร่อง",
    department: "สำนักปลัด",
  },
  {
    code: "O43",
    indicatorKey: "10",
    title: "การดำเนินการตามมาตรการส่งเสริมคุณธรรมและความโปร่งใสภายในหน่วยงาน",
    description: "หมวดมาตรการภายใน — แสดงรายงานความก้าวหน้าและผลการนำมาตรการจากข้อ O42 ไปปฏิบัติจริงในรอบปี",
    department: "สำนักปลัด",
  },
];

/* ============================================================================
 * 4. ดำเนินการ Seed ลง Cloud Firestore
 * ========================================================================== */
function normalizePrivateKey(key) {
  if (!key) return undefined;
  return key.replace(/^["']|["']$/g, "").replace(/\\n/g, "\n");
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }

  if (!/^\d{4}$/.test(opts.year)) {
    console.error(`❌ ปีงบประมาณไม่ถูกต้อง: "${opts.year}" (ต้องเป็นตัวเลข พ.ศ. 4 หลัก เช่น 2569)`);
    process.exit(1);
  }

  console.log(`\n🏛️  ITA Seed Script — เทศบาลตำบลเวียงตาล`);
  console.log(`   ปีงบประมาณ : ${opts.year} (${opts.title})`);
  console.log(`   ตัวชี้วัด   : ${INDICATORS_TEMPLATE.length} หมวด`);
  console.log(`   หัวข้อ OIT : ${ITEMS_TEMPLATE.length} ข้อ (O1–O43)`);
  console.log(`   โหมด       : ${opts.dryRun ? "DRY-RUN (ไม่เขียนลงฐานข้อมูล)" : opts.force ? "FORCE (เขียนทับของเดิม)" : "SAFE (ข้ามรายการที่มีอยู่แล้ว)"}`);
  if (opts.adminUid) {
    console.log(`   Super Admin: ${opts.adminUid} (${opts.adminEmail || "ไม่ระบุอีเมล"})`);
  }
  console.log("");

  if (opts.dryRun) {
    for (const ind of INDICATORS_TEMPLATE) {
      const count = ITEMS_TEMPLATE.filter((i) => i.indicatorKey === ind.key).length;
      console.log(`  [Indicator] ind_${opts.year}_${ind.key} => ${ind.code}: ${ind.title} (${count} ข้อ)`);
    }
    console.log(
      `  [Items]     item_${opts.year}_O1 .. item_${opts.year}_O${ITEMS_TEMPLATE.length} (${ITEMS_TEMPLATE.length} รายการ)`
    );
    console.log("\n✅ Dry-run เสร็จสมบูรณ์ (ยังไม่มีการเปลี่ยนแปลงใน Firestore)");
    return;
  }

  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = normalizePrivateKey(process.env.FIREBASE_PRIVATE_KEY);

  if (!projectId || !clientEmail || !privateKey) {
    console.error(
      "❌ ไม่พบค่าการเชื่อมต่อ Firebase Admin ใน .env.local\n" +
        "   กรุณาคัดลอก .env.local.example เป็น .env.local และกรอกค่า:\n" +
        "   - NEXT_PUBLIC_FIREBASE_PROJECT_ID\n" +
        "   - FIREBASE_CLIENT_EMAIL\n" +
        "   - FIREBASE_PRIVATE_KEY"
    );
    process.exit(1);
  }

  const app = getApps().length
    ? getApps()[0]
    : initializeApp({
        credential: cert({ projectId, clientEmail, privateKey }),
      });

  const db = getFirestore(app);
  const batch = db.batch();
  let createdCount = 0;
  let skippedCount = 0;

  // 1) Seed SUPER_ADMIN user (ถ้าระบุ --admin-uid)
  if (opts.adminUid) {
    const userRef = db.collection("users").doc(opts.adminUid);
    batch.set(
      userRef,
      {
        email: opts.adminEmail,
        displayName: opts.adminName,
        role: "SUPER_ADMIN",
        department: opts.adminDept,
      },
      { merge: true }
    );
    console.log(`  ✓ เตรียมบันทึกสิทธิ์ SUPER_ADMIN สำหรับ users/${opts.adminUid}`);
  }

  // 2) Seed fiscal_years/{year}
  const fyRef = db.collection("fiscal_years").doc(opts.year);
  const fySnap = await fyRef.get();
  if (!fySnap.exists || opts.force) {
    batch.set(
      fyRef,
      {
        year: opts.year,
        title: opts.title,
        isActive: opts.active,
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
    createdCount++;
    console.log(`  ✓ เตรียมสร้าง fiscal_years/${opts.year}`);
  } else {
    skippedCount++;
    console.log(`  • ข้าม fiscal_years/${opts.year} (มีอยู่แล้ว)`);
  }

  // 3) Seed indicators
  const indicatorIdByKey = new Map();
  for (const ind of INDICATORS_TEMPLATE) {
    const docId = `ind_${opts.year}_${ind.key}`;
    indicatorIdByKey.set(ind.key, docId);
    const ref = db.collection("indicators").doc(docId);
    const snap = await ref.get();
    if (!snap.exists || opts.force) {
      batch.set(ref, {
        fiscalYear: opts.year,
        code: ind.code,
        title: ind.title,
        sortOrder: ind.sortOrder,
      });
      createdCount++;
      console.log(`  ✓ เตรียมสร้าง indicators/${docId} (${ind.code}: ${ind.title})`);
    } else {
      skippedCount++;
      console.log(`  • ข้าม indicators/${docId} (มีอยู่แล้ว)`);
    }
  }

  // 4) Seed ita_items (O1–O43)
  let itemsCreated = 0;
  let itemsSkipped = 0;
  for (let i = 0; i < ITEMS_TEMPLATE.length; i++) {
    const tpl = ITEMS_TEMPLATE[i];
    const docId = `item_${opts.year}_${tpl.code}`;
    const ref = db.collection("ita_items").doc(docId);
    const snap = await ref.get();
    if (!snap.exists || opts.force) {
      batch.set(ref, {
        fiscalYear: opts.year,
        indicatorId: indicatorIdByKey.get(tpl.indicatorKey),
        itemCode: tpl.code,
        title: tpl.title,
        description: tpl.description,
        department: tpl.department,
        status: "PENDING",
        sortOrder: i + 1,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: "ระบบ (Seed)",
        evidences: [],
      });
      itemsCreated++;
      createdCount++;
    } else {
      itemsSkipped++;
      skippedCount++;
    }
  }

  console.log(`  ✓ หัวข้อ O-Item: เตรียมสร้าง ${itemsCreated} ข้อ, ข้าม ${itemsSkipped} ข้อ`);

  if (createdCount === 0 && !opts.adminUid) {
    console.log("\nℹ️  ไม่มีรายการใหม่ที่ต้องบันทึก (ใช้ --force หากต้องการเขียนทับ)");
    return;
  }

  await batch.commit();
  console.log(
    `\n🎉 Seed ข้อมูลสำเร็จ! (บันทึก ${createdCount} เอกสาร, ข้าม ${skippedCount} เอกสาร)\n` +
      `   เปิดดูได้ที่ /${opts.year} หรือจัดการต่อที่ /admin\n`
  );
}

main().catch((err) => {
  console.error("❌ เกิดข้อผิดพลาดระหว่าง Seed:", err);
  process.exit(1);
});
