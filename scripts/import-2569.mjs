#!/usr/bin/env node
/**
 * นำเข้าข้อมูลจริง ITA ประจำปีงบประมาณ 2569 เทศบาลตำบลเวียงตาล ลง Cloud Firestore
 * (แทนที่ข้อมูลตัวอย่างเดิมของปี 2569 ด้วยตัวชี้วัด 8.1–9.2 และหัวข้อ O1–O26 พร้อมลิงก์หลักฐานทั้งหมด)
 */

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIdx = line.indexOf("=");
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvFile(path.resolve(process.cwd(), ".env.local"));

const FISCAL_YEAR = "2569";
const FISCAL_TITLE = "ปีงบประมาณ พ.ศ. 2569";

const ANNUAL_RE =
  /ประจำปี|รอบ\s*6\s*เดือน|รายเดือน|สขร|สถิติ|งบประมาณ|จัดซื้อจัดจ้าง|จัดหาพัสดุ|รายงานผล|ความก้าวหน้า|ปีที่ผ่านมา|ประเมินความเสี่ยง|ความพึงพอใจ|2568|2569/;
const REUSABLE_RE =
  /โครงสร้าง|ข้อมูลผู้บริหาร|อำนาจหน้าที่|ข้อมูลการติดต่อ|กฎหมายที่เกี่ยวข้อง|q&a|ถาม-ตอบ|คู่มือ|e-service|บริการออนไลน์|แนวปฏิบัติ|ช่องทาง|หลักเกณฑ์|ประมวลจริยธรรม|ข่าวประชาสัมพันธ์|แผนยุทธศาสตร์/;

function inferReusable(title) {
  const t = title.toLowerCase();
  if (ANNUAL_RE.test(t)) return false;
  return REUSABLE_RE.test(t);
}

function inferDept(code, title) {
  if (["O11", "O12", "O21", "O22"].includes(code)) return "กองคลัง";
  if (/งบประมาณ|จัดซื้อจัดจ้าง|สขร|ความเสี่ยง/.test(title)) return "กองคลัง";
  return "สำนักปลัด";
}

const RAW_SECTIONS = [
  {
    code: "ตัวชี้วัดที่ 8.1",
    title: "ข้อมูลพื้นฐาน",
    items: [
      {
        id: "O1",
        label: "โครงสร้าง หน้าที่และอำนาจ",
        links: [
          { name: "อำนาจหน้าที่", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2020-11-03-03-44-44/authority" },
          { name: "โครงสร้างองค์กร", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/organizational-structure" },
          { name: "โครงสร้างการแบ่งส่วนราชการ", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/2022-06-07-05-23-57" },
          { name: "คณะผู้บริหาร", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/executive-team" },
          { name: "สมาชิกสภาเทศบาล", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/council-member" },
          { name: "หัวหน้าส่วนราชการ", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/head-of-government" },
          { name: "บุคลากรส่วนราชการ (1)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/competent/2021-05-06-04-08-25" },
          { name: "บุคลากรส่วนราชการ (2)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/competent/2021-05-06-04-09-17" },
          { name: "บุคลากรส่วนราชการ (3)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/competent/2021-05-06-04-09-53" },
          { name: "บุคลากรส่วนราชการ (4)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/competent/2021-05-06-04-10-26" },
        ],
      },
      {
        id: "O2",
        label: "ข้อมูลผู้บริหาร",
        links: [
          { name: "คณะผู้บริหาร", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/executive-team" },
          { name: "สมาชิกสภาเทศบาล", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/personnel/council-member" },
        ],
      },
      {
        id: "O3",
        label: "ข้อมูลการติดต่อและช่องทางการสอบถาม",
        links: [
          { name: "หน้าหลักเว็บไซต์เทศบาล", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php" },
          { name: "ข้อมูลการติดต่อ (1)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/contact-us/2021-05-08-04-55-08" },
          { name: "ข้อมูลการติดต่อ (2)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/contact-us/lwoyd-ko" },
          { name: "แผนที่และการติดต่อ", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/contact-us/2020-11-05-01-58-11" },
          { name: "กระดานถาม-ตอบ (Q&A / Forum)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/forum/main-forum" },
          { name: "ช่องทางสอบถาม Facebook Messenger", url: "https://www.messenger.com/login.php?next=https%3A%2F%2Fwww.messenger.com%2Ft%2F342530222511651%2F%3Fmessaging_source%3Dsource%253Apages%253Amessage_shortlink%26source_id%3D1441792%26recurring_notification%3D0" },
        ],
      },
      {
        id: "O4",
        label: "ข่าวประชาสัมพันธ์",
        links: [
          { name: "ข่าวประชาสัมพันธ์หน้าเว็บไซต์หลัก", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php" },
        ],
      },
    ],
  },
  {
    code: "ตัวชี้วัดที่ 8.2",
    title: "การบริหารงาน",
    items: [
      {
        id: "O5",
        label: "แผนยุทธศาสตร์หรือแผนพัฒนาหน่วยงาน",
        links: [
          { name: "หน้าเว็บไซต์หลัก", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php" },
          { name: "แผนพัฒนาหน่วยงาน (1)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2020-11-10-07-35-39/2021-05-09-08-50-06/2021-05-09-09-01-15" },
          { name: "แผนพัฒนาหน่วยงาน (2)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2020-11-10-07-35-39/2021-05-09-08-50-06/2021-05-09-09-00-11" },
          { name: "แผนพัฒนาท้องถิ่น", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2020-11-10-07-35-39/2021-05-09-08-50-06/2021-05-09-09-00-11/735-270266" },
        ],
      },
      {
        id: "O6",
        label: "แผนและความก้าวหน้าในการดำเนินงานและการใช้งบประมาณประจำปีงบประมาณ พ.ศ. 2569",
        links: [
          { name: "แผนและความก้าวหน้าการดำเนินงานและงบประมาณ 2569", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2021-05-08-11-03-49/1926-operating_result_firstHalp_2569" },
        ],
      },
      {
        id: "O7",
        label: "รายงานผลการดำเนินงานประจำปี 2568",
        links: [
          { name: "รายงานผลการดำเนินงานประจำปี 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2021-05-08-11-03-49/1925-operating_result_2568" },
        ],
      },
      {
        id: "O8",
        label: "คู่มือหรือแนวทางการปฏิบัติงานของเจ้าหน้าที่",
        links: [
          { name: "คู่มือการปฏิบัติงาน (1)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/news-event/2021-05-09-11-13-58" },
          { name: "คู่มือการปฏิบัติงาน (2)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/news-event/2021-05-09-11-13-58/1210-2024-04-24-07-45-36" },
          { name: "คู่มือการปฏิบัติงาน (3)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/news-event/2021-05-09-11-13-58/1208-010-2" },
        ],
      },
      {
        id: "O9",
        label: "คู่มือหรือแนวทางการขอรับบริการ",
        links: [
          { name: "คู่มือการขอรับบริการ (1)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2021-05-06-12-58-02/2020-11-12-01-11-03/2024-10-07-06-50-02" },
          { name: "คู่มือ/ระเบียบการให้บริการ", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2021-05-06-12-58-02/2020-11-12-01-11-03/2024-10-07-06-50-02/1360-rule_market" },
          { name: "หน้าบริการ E-Service", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/e-service" },
          { name: "คู่มือการขอรับบริการ (เพิ่มเติม)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2021-05-06-12-58-02/2020-11-12-01-11-03/2024-10-07-06-50-02/1088-O11-8" },
        ],
      },
      {
        id: "O10",
        label: "ระบบการให้บริการออนไลน์ (E-Service)",
        links: [
          { name: "ระบบบริการออนไลน์ (E-Service)", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2021-05-06-12-58-02/e-service" },
          { name: "ระบบยื่นคำขอออนไลน์ (Google Apps Script)", url: "https://script.google.com/macros/s/AKfycbxgt6i8N2jIV5_JV347dyt0Mzk1fUDmU4DuDyxXrMqY8vZmTbV1rs7OBlGAG6JJ6NrODA/exec" },
          { name: "ช่องทางบริการออนไลน์เพิ่มเติม", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2024-02-16-03-01-50" },
        ],
      },
    ],
  },
  {
    code: "ตัวชี้วัดที่ 8.3",
    title: "การจัดซื้อจัดจ้าง",
    items: [
      {
        id: "O11",
        label: "สรุปผลการจัดซื้อจัดจ้างรายเดือน (สขร.1)",
        links: [
          { name: "ประจำเดือน มีนาคม 2569", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/auction/0369.pdf" },
          { name: "ประจำเดือน กุมภาพันธ์ 2569", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/auction/0269.pdf" },
          { name: "ประจำเดือน มกราคม 2569", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/auction/0169.pdf" },
          { name: "ประจำเดือน ธันวาคม 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/auction/1268.pdf" },
          { name: "ประจำเดือน พฤศจิกายน 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/auction/1168.pdf" },
          { name: "ประจำเดือน ตุลาคม 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/auction/1068.pdf" },
          { name: "สรุปผลการจัดซื้อจัดจ้างประจำปี 2569 (Excel)", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/auction/result2569.xlsx" },
        ],
      },
      {
        id: "O12",
        label: "รายงานสรุปผลการจัดซื้อจัดจ้างประจำปี 2568",
        links: [
          { name: "ประจำเดือน กันยายน 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/0968.pdf" },
          { name: "ประจำเดือน สิงหาคม 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/0868.pdf" },
          { name: "ประจำเดือน กรกฎาคม 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/0768.pdf" },
          { name: "ประจำเดือน มิถุนายน 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/0668.pdf" },
          { name: "ประจำเดือน พฤษภาคม 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/0568.pdf" },
          { name: "ประจำเดือน เมษายน 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/0468.pdf" },
          { name: "ประจำเดือน มีนาคม 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/0368.pdf" },
          { name: "ประจำเดือน กุมภาพันธ์ 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/0268.pdf" },
          { name: "ประจำเดือน มกราคม 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/0168.pdf" },
          { name: "ประจำเดือน ธันวาคม 2567", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/1267.pdf" },
          { name: "ประจำเดือน พฤศจิกายน 2567", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/1167.pdf" },
          { name: "ประจำเดือน ตุลาคม 2567", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/auction/1067.pdf" },
          { name: "สรุปผลการจัดซื้อจัดจ้างประจำปี 2568 (Excel)", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/auction/result2568.xlsx" },
        ],
      },
    ],
  },
  {
    code: "ตัวชี้วัดที่ 8.4",
    title: "การบริหารและพัฒนาทรัพยากรบุคคล",
    items: [
      {
        id: "O13",
        label: "หลักเกณฑ์และแผนการบริหารทรัพยากรบุคคล",
        subGroups: [
          {
            title: "การสรรหาและคัดเลือกบุคลากร",
            links: [
              { name: "ประกาศคณะกรรมการมาตรฐานการบริหารงานบุคคลส่วนท้องถิ่น เรื่อง กำหนดมาตรฐานกลางการบริหารงานบุคคลส่วนท้องถิ่น", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/1996-copy-2567-2569-5" },
              { name: "ประกาศ ก.จ. ก.ท. และ ก.อบต. เรื่อง มาตรฐานทั่วไปเกี่ยวกับหลักเกณฑ์และเงื่อนไขการคัดเลือก การบรรจุและแต่งตั้ง การย้าย การโอน การรับโอน การเลื่อนระดับ และการเลื่อนขั้นเงินเดือน พ.ศ.2562", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/1994-copy-2567-2569-3" },
            ],
          },
          {
            title: "การบรรจุและแต่งตั้งบุคลากร",
            links: [
              { name: "ประกาศ ก.จ. ก.ท. และ ก.อบต. เรื่อง มาตรฐานทั่วไปเกี่ยวกับหลักเกณฑ์และเงื่อนไขการคัดเลือก การบรรจุและแต่งตั้งฯ พ.ศ.2562", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/1994-copy-2567-2569-3" },
              { name: "ประกาศ ก.จ. ก.ท. และ ก.อบต. เรื่อง มาตรฐานทั่วไปเกี่ยวกับหลักเกณฑ์และเงื่อนไขการสอบแข่งขัน พ.ศ. 2560", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2010-copy-2567-2569-2-2" },
              { name: "ประกาศ ก.จ. ก.ท. และ ก.อบต. เรื่อง มาตรฐานทั่วไปเกี่ยวกับการสอบคัดเลือกและการคัดเลือกข้าราชการและพนักงานส่วนท้องถิ่นให้ดำรงตำแหน่งสายงานผู้บริหาร พ.ศ.2560", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2012-copy-2567-2569-4-2" },
              { name: "ประกาศ ก.จ. ก.ท. และ ก.อบต. เรื่อง หลักเกณฑ์การรายงานเกี่ยวกับการคัดเลือก การบรรจุ การแต่งตั้ง การเลื่อนระดับฯ สำหรับพนักงานเทศบาล", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2011-copy-2567-2569-3-2" },
              { name: "ประกาศ ก.จ. ก.ท. และ ก.อบต. เรื่อง มาตรฐานทั่วไปเกี่ยวกับหลักเกณฑ์และวิธีการประเมินผลการปฏิบัติงานของพนักงานส่วนท้องถิ่น (ฉบับที่ 2) พ.ศ.2563", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2001-copy-25" },
            ],
          },
          {
            title: "การย้าย การโอนหรือการเลื่อน",
            links: [
              { name: "ประกาศมาตรฐานทั่วไปเกี่ยวกับการสอบคัดเลือกและการคัดเลือกฯ สายงานผู้บริหาร พ.ศ.2560", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2012-copy-2567-2569-4-2" },
              { name: "ประกาศหลักเกณฑ์การรายงานเกี่ยวกับการคัดเลือก การบรรจุ การแต่งตั้ง การเลื่อนระดับฯ พนักงานเทศบาล", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2011-copy-2567-2569-3-2" },
              { name: "ประกาศมาตรฐานทั่วไปเกี่ยวกับหลักเกณฑ์และเงื่อนไขการสอบแข่งขัน พ.ศ.2560", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2010-copy-2567-2569-2-2" },
            ],
          },
          {
            title: "การประเมินผลการปฏิบัติราชการ",
            links: [
              { name: "หลักเกณฑ์การประเมินผลการปฏิบัติงานบุคลากร / พนักงานเทศบาล พ.ศ.2558", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2003-copy-27" },
              { name: "ประกาศ ก.จ. ก.ท. และ ก.อบต. เรื่อง หลักเกณฑ์และวิธีการประเมินผลการปฏิบัติงาน (ฉบับที่ 2) พ.ศ.2563", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2001-copy-25" },
            ],
          },
          {
            title: "แผนการบริหารทรัพยากรบุคคล",
            links: [
              { name: "ประกาศแผนการบริหารและพัฒนาทรัพยากรบุคคล ประจำปี พ.ศ.2569", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2004-copy-2558" },
              { name: "แผนการบริหารและพัฒนาทรัพยากรบุคคล ประจำปี พ.ศ.2569", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2005-copy-2558-2" },
              { name: "แผนอัตรากำลัง", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2020-11-10-07-40-46" },
            ],
          },
          {
            title: "แผนการพัฒนาทรัพยากรบุคคล",
            links: [
              { name: "แผนพัฒนาบุคลากร", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2020-11-10-07-43-02" },
            ],
          },
        ],
      },
      {
        id: "O14",
        label: "รายงานผลการบริหารและพัฒนาทรัพยากรบุคคล",
        links: [
          { name: "รายงานผลการบริหารและพัฒนาทรัพยากรบุคคล ปี 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/2020-11-10-07-43-02/1990-personnel_developer_result2568" },
        ],
      },
      {
        id: "O15",
        label: "ประมวลจริยธรรมการขับเคลื่อนจริยธรรม",
        links: [
          { name: "นโยบายแนวทางปฏิบัติข้อควรทำและไม่ควรทำ (Do's & Don'ts)", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/ita/O15/08.pdf" },
          { name: "ประมวลจริยธรรมข้าราชการพลเรือน", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/1103-Ethics" },
          { name: "ประมวลจริยธรรมผู้บริหารท้องถิ่น", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/1070-O20-2" },
          { name: "ประมวลจริยธรรมสมาชิกสภาท้องถิ่น", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/1323-15022567" },
          { name: "ประมวลจริยธรรมของข้าราชการ เทศบาลตำบลเวียงตาล", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/1068-O20-4" },
          { name: "ประมวลจริยธรรมข้าราชการส่วนท้องถิ่น", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/1067-O20-5" },
          { name: "โครงการ/กิจกรรม/การฝึกอบรมที่มีการเสริมสร้าง/ส่งเสริมคุณธรรม จริยธรรมของหน่วยงาน ประจำปีงบประมาณ พ.ศ.2569", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/ita/O15/07.pdf" },
          { name: "ประกาศเทศบาลตำบลเวียงตาล เรื่อง แต่งตั้งคณะกรรมการเพื่อให้คำปรึกษา/ตอบคำถามทางจริยธรรม", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/ita/O15/06.pdf" },
        ],
      },
    ],
  },
  {
    code: "ตัวชี้วัดที่ 8.5",
    title: "การส่งเสริมความโปร่งใส",
    items: [
      {
        id: "O16",
        label: "แนวปฏิบัติการจัดการเรื่องร้องเรียนการทุจริต",
        links: [
          { name: "แนวปฏิบัติการจัดการเรื่องร้องเรียนการทุจริต", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/news-event/2021-05-09-11-13-58/146-2021-05-12-09-23-50" },
        ],
      },
      {
        id: "O17",
        label: "ช่องทางแจ้งเรื่องร้องเรียนการทุจริต",
        links: [
          { name: "หน้าเว็บไซต์เทศบาลตำบลเวียงตาล", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php" },
          { name: "ระบบแจ้งเรื่องร้องเรียน สำนักงาน ป.ป.ช.", url: "https://www.nacc.go.th/allcomplaint" },
          { name: "ระบบแจ้งเบาะแสการทุจริต ป.ป.ท. (Anonymous)", url: "https://anonymous.pacc.go.th/" },
        ],
      },
      {
        id: "O18",
        label: "สถิติเรื่องร้องเรียนการทุจริต 2568",
        links: [
          { name: "หน้าเว็บสถิติเรื่องร้องเรียนการทุจริต 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2021-05-09-11-24-15/2033-copy-2568-2" },
          { name: "ข้อมูลสถิติเรื่องร้องเรียนการทุจริตและประพฤติมิชอบ ประจำปีงบประมาณ พ.ศ.2568 (Excel)", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2569/ita/O18.xlsx" },
        ],
      },
      {
        id: "O19",
        label: "ผลการเปิดโอกาสให้มีส่วนร่วมในการดำเนินงาน",
        links: [
          { name: "ผลการเปิดโอกาสให้มีส่วนร่วมในการดำเนินงาน 2569", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2021-05-08-11-03-49/1482-ita69-19" },
        ],
      },
    ],
  },
  {
    code: "ตัวชี้วัดที่ 9.1",
    title: "การบริหารจัดการความเสี่ยงการทุจริต",
    items: [
      {
        id: "O20",
        label: "การขับเคลื่อนนโยบาย No Gift Policy",
        subGroups: [
          {
            title: "ประกาศเจตนารมณ์ เรื่อง สุจริต โปร่งใส เทศบาลตำบลเวียงตาล ประจำปี 2569",
            links: [{ name: "ลิงก์เอกสาร", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/announce/251268/251268.pdf" }],
          },
          {
            title: "ประกาศเจตนารมณ์ เรื่อง สุจริต โปร่งใส เทศบาลตำบลเวียงตาล ประจำปี 2569 (ภาษาอังกฤษ)",
            links: [{ name: "ลิงก์เอกสาร", url: "https://www.viangtan-sao.go.th/viangtan_new/images/2568/announce/251268/251268_eng.pdf" }],
          },
          {
            title: "รายงานผลการดำเนินงานตามนโยบาย No Gift Policy จากการปฏิบัติหน้าที่",
            links: [{ name: "ลิงก์หน้าเว็บ", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2020-11-12-01-09-40/2039-copy-2568-2" }],
          },
          {
            title: "แสดงผลการดำเนินการของหน่วยงานในการมอบนโยบายแก่ผู้บริหารและเจ้าหน้าที่ในการประชุม",
            links: [{ name: "ลิงก์หน้าเว็บ", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2020-11-12-01-09-40/2038-copy-2568" }],
          },
        ],
      },
      {
        id: "O21",
        label: "การประเมินความเสี่ยงการทุจริตประจำปี 2569",
        links: [
          { name: "รายงานการประเมินความเสี่ยงการทุจริตประจำปี 2569", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2024-03-11-08-48-53/2031-report_2569_risk" },
        ],
      },
      {
        id: "O22",
        label: "รายงานผลการจัดการความเสี่ยงการทุจริต 2568",
        links: [
          { name: "รายงานผลการจัดการความเสี่ยงการทุจริต 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2024-03-11-08-48-53/2028-report_2568_risk" },
        ],
      },
    ],
  },
  {
    code: "ตัวชี้วัดที่ 9.2",
    title: "มาตรการส่งเสริมคุณธรรมและความโปร่งใส",
    items: [
      {
        id: "O23",
        label: "แผนปฏิบัติการป้องกันการทุจริต 2569",
        links: [
          { name: "แผนปฏิบัติการป้องกันการทุจริต 2569", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2021-05-12-07-24-33" },
        ],
      },
      {
        id: "O24",
        label: "รายงานผลการป้องกันการทุจริต 2568",
        subGroups: [
          {
            title: "รายงานผลการดำเนินการตามแผน ป.ป.ช. ปี 2569 - รอบ 6 เดือน",
            links: [{ name: "ลิงก์หน้าเว็บ", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2024-03-11-09-14-15/2029-report_2569_6month" }],
          },
          {
            title: "รายงานผลการดำเนินการตามแผน ป.ป.ช. ปี 2568",
            links: [{ name: "ลิงก์หน้าเว็บ", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2024-03-11-09-14-15/2030-report_2568" }],
          },
        ],
      },
      {
        id: "O25",
        label: "การนำผลการประเมิน ITA ไปสู่การพัฒนาองค์กร",
        links: [
          { name: "รายงานการนำผลการประเมิน ITA ไปสู่การพัฒนาองค์กร 2568", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/municipality-detail/2021-05-09-10-20-17/1991-report_moral2568" },
        ],
      },
      {
        id: "O26",
        label: "รายงานผลการส่งเสริมคุณธรรมภายในหน่วยงาน",
        links: [
          { name: "รายงานผลการดำเนินการ เพื่อส่งเสริมคุณธรรมและความโปร่งใสภายในหน่วยงาน ปีงบประมาณ พ.ศ.2568", url: "https://www.viangtan-sao.go.th/viangtan_new/index.php/2020-11-12-01-02-05/2020-11-12-01-10-27/2024-03-11-09-14-15/2014-copy-2567-2" },
        ],
      },
    ],
  },
];

function buildEvidences(item) {
  const now = new Date().toISOString();
  const list = [];

  if (item.subGroups) {
    let idx = 0;
    for (const grp of item.subGroups) {
      for (const lnk of grp.links) {
        idx++;
        const isGeneric = /^(ลิงก์|ลิ้งค์|หน้าเว็บ)/.test(lnk.name.trim());
        const label = isGeneric ? grp.title : `[${grp.title}] ${lnk.name.trim()}`;
        list.push({
          id: `ev_${FISCAL_YEAR}_${item.id}_${idx}`,
          label,
          type: "URL",
          url: lnk.url.trim(),
          createdAt: now,
        });
      }
    }
  } else if (item.links) {
    item.links.forEach((lnk, i) => {
      list.push({
        id: `ev_${FISCAL_YEAR}_${item.id}_${i + 1}`,
        label: lnk.name.trim(),
        type: "URL",
        url: lnk.url.trim(),
        createdAt: now,
      });
    });
  }
  return list;
}

async function main() {
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/^["']|["']$/g, "").replace(/\\n/g, "\n");

  if (!projectId || !clientEmail || !privateKey) {
    console.error("❌ ไม่พบค่า Firebase Admin ใน .env.local");
    process.exit(1);
  }

  const app = getApps().length
    ? getApps()[0]
    : initializeApp({ credential: cert({ projectId, clientEmail, privateKey }) });
  const db = getFirestore(app);

  // 1) ลบ indicators และ ita_items เดิมของปี 2569 ออกก่อนเพื่อไม่ให้ซ้ำซ้อน
  const [oldInds, oldItems] = await Promise.all([
    db.collection("indicators").where("fiscalYear", "==", FISCAL_YEAR).get(),
    db.collection("ita_items").where("fiscalYear", "==", FISCAL_YEAR).get(),
  ]);

  const ops = [];
  oldItems.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
  oldInds.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));

  // 2) บันทึกปีงบประมาณ 2569 (Active)
  ops.push((b) =>
    b.set(
      db.collection("fiscal_years").doc(FISCAL_YEAR),
      {
        year: FISCAL_YEAR,
        title: FISCAL_TITLE,
        isActive: true,
        createdAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    )
  );

  // 3) บันทึกตัวชี้วัด 8.1 – 9.2 และหัวข้อ O1 – O26 พร้อมหลักฐานจริง
  let itemOrder = 0;
  let totalEvidences = 0;
  let reusableCount = 0;

  RAW_SECTIONS.forEach((sec, sIdx) => {
    const indKey = sec.code.replace(/[^\d.]+/g, "").replace(/\./g, "_");
    const indId = `ind_${FISCAL_YEAR}_${indKey}`;
    ops.push((b) =>
      b.set(db.collection("indicators").doc(indId), {
        fiscalYear: FISCAL_YEAR,
        code: sec.code,
        title: sec.title,
        sortOrder: sIdx + 1,
      })
    );

    for (const item of sec.items) {
      itemOrder++;
      const evidences = buildEvidences(item);
      totalEvidences += evidences.length;
      const reusable = inferReusable(item.label);
      if (reusable) reusableCount++;

      const itemRef = db.collection("ita_items").doc(`item_${FISCAL_YEAR}_${item.id}`);
      ops.push((b) =>
        b.set(itemRef, {
          fiscalYear: FISCAL_YEAR,
          indicatorId: indId,
          itemCode: item.id,
          title: item.label,
          description: `${sec.code} ${sec.title}`,
          department: inferDept(item.id, item.label),
          status: evidences.length > 0 ? "PUBLISHED" : "PENDING",
          sortOrder: itemOrder,
          reusable,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: "นำเข้าข้อมูลจริง ITA 2569",
          evidences,
        })
      );
    }
  });

  for (let i = 0; i < ops.length; i += 450) {
    const batch = db.batch();
    ops.slice(i, i + 450).forEach((op) => op(batch));
    await batch.commit();
  }

  console.log(`\n🎉 นำเข้าข้อมูลจริง ITA ${FISCAL_YEAR} สำเร็จเรียบร้อย!`);
  console.log(`   - ลบข้อมูลตัวอย่างเดิม : ${oldInds.size} ตัวชี้วัด, ${oldItems.size} หัวข้อ`);
  console.log(`   - ตัวชี้วัดใหม่        : ${RAW_SECTIONS.length} หมวด (8.1 – 9.2)`);
  console.log(`   - หัวข้อ O-Item       : ${itemOrder} ข้อ (O1 – O26) — สถานะ PUBLISHED 100%`);
  console.log(`   - ลิงก์หลักฐานทั้งหมด : ${totalEvidences} ลิงก์`);
  console.log(`   - ข้อมูลพื้นฐาน (ใช้ต่อปีหน้าอัตโนมัติ) : ${reusableCount} ข้อ\n`);
}

main().catch((err) => {
  console.error("❌ เกิดข้อผิดพลาด:", err);
  process.exit(1);
});
