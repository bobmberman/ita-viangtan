# BLUEPRINT: ระบบเปิดเผยข้อมูลสาธารณะและจัดการข้อมูล ITA เทศบาลตำบลเวียงตาล

## 1. ภาพรวมโปรเจกต์ (Project Overview)
เว็บแอปพลิเคชันสำหรับแสดงผลการประเมินคุณธรรมและความโปร่งใสในการดำเนินงานของหน่วยงานภาครัฐ (ITA) ของเทศบาลตำบลเวียงตาล อำเภอห้างฉัตร จังหวัดลำปาง รองรับทั้งหน้าแสดงผลสาธารณะสำหรับประชาชน/ป.ป.ช. และระบบหลังบ้านให้เจ้าหน้าที่แต่ละกองเพิ่มหัวข้อ แก้ไข และแนบไฟล์/ลิงก์หลักฐานได้ด้วยตนเอง

## 2. เทคโนโลยีที่ใช้ (Tech Stack)
- **Framework:** Next.js (App Router) + TypeScript
- **Styling & UI:** Tailwind CSS + Lucide React Icons (เน้นดีไซน์สะอาด ทันสมัย โทนสีน้ำเงิน-ขาวภาครัฐ และ Mobile-First Responsive)
- **Authentication & Database:** Firebase Authentication & Cloud Firestore
- **File Storage:** Google Drive API (`googleapis` ผ่าน Service Account) สำหรับอัปโหลดไฟล์ PDF/รูปภาพ และเปิดสิทธิ์อ่านสาธารณะอัตโนมัติ
- **Deployment:** Vercel

## 3. โครงสร้างโฟลเดอร์ (Folder Structure)
```text
ita-viangtan/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── upload/route.ts         # API รับไฟล์ PDF/รูปภาพ อัปโหลดขึ้น Google Drive Folder ของ ITA
│   │   │   └── delete-file/route.ts    # API ลบไฟล์ออกจาก Google Drive เมื่อกดลบหลักฐาน
│   │   ├── [year]/page.tsx             # หน้าแสดงผลสาธารณะแยกตามปี (เช่น /2569) รองรับ Deep Link #O1
│   │   ├── page.tsx                    # Redirect ไปยังปีงบประมาณล่าสุดที่ Active
│   │   ├── login/page.tsx              # หน้าเข้าสู่ระบบเจ้าหน้าที่ (Firebase Auth)
│   │   └── admin/
│   │       ├── page.tsx                # Dashboard จัดการตัวชี้วัด เพิ่ม/แก้ไข O-Item และแนบหลักฐาน
│   │       └── clone/page.tsx          # เครื่องมือคัดลอกหัวข้อข้ามปีงบประมาณ (เช่น 2569 -> 2570)
│   ├── components/
│   │   ├── PublicView.tsx              # หน้าเปิดเผยข้อมูล ITA แบบ Accordion + Search + Copy Link
│   │   ├── ItemEditorModal.tsx         # หน้าต่างเพิ่ม/แก้ไขหัวข้อ และเพิ่มหลายไฟล์/หลายลิงก์
│   │   └── ProgressHeader.tsx          # แถบสถิติความครบถ้วนของข้อมูลรายปี
│   ├── lib/
│   │   ├── firebase.ts                 # Client SDK (Auth, Firestore)
│   │   ├── firebaseAdmin.ts            # Admin SDK (ตรวจสอบ Token ฝั่ง API Route)
│   │   └── googleDrive.ts              # Service Account เชื่อมต่อ Google Drive API
│   └── types/
│       └── ita.ts                      # TypeScript Interfaces ทั้งหมด
├── .env.local
└── BLUEPRINT.md

4. โครงสร้างฐานข้อมูล (Firestore Schema)
users/{uid}

email (string), displayName (string), role ("SUPER_ADMIN" | "STAFF"), department (string เช่น "สำนักปลัด", "กองคลัง", "กองช่าง", "กองการศึกษา")

fiscal_years/{yearId} (เช่น ID: "2569")

year (string), title (string), isActive (boolean), createdAt (timestamp)

indicators/{indicatorId} (หมวดหมู่ตัวชี้วัดหลัก)

fiscalYear (string), code (string เช่น "ตัวชี้วัดที่ 9"), title (string เช่น "การเปิดเผยข้อมูล"), sortOrder (number)

ita_items/{itemId} (หัวข้อย่อย O1 - O43)

fiscalYear (string)

indicatorId (string)

itemCode (string เช่น "O1")

title (string)

description (string)

department (string)

status ("PUBLISHED" | "PENDING")

sortOrder (number)

updatedAt (timestamp), updatedBy (string)

evidences (Array of Objects - แนบได้ไม่จำกัดจำนวน):

id (string)

label (string - ชื่อคำอธิบายหลักฐาน)

type ("DRIVE_FILE" | "URL")

url (string - ลิงก์เปิดดูไฟล์ Google Drive หรือ URL ภายนอก)

driveFileId (string - สำหรับลบไฟล์ใน Drive)

fileName (string)

createdAt (string)

5. สเปกการทำงานหลัก (Functional Specifications)
หน้าแสดงผลสาธารณะ (PublicView.tsx & /[year]):

เลือกสลับดูปีงบประมาณได้

แสดง Progress Bar คำนวณเปอร์เซ็นต์ความครบถ้วนของข้อที่ PUBLISHED อัตโนมัติ

ช่องค้นหาด่วน (ค้นหาจากรหัสข้อ เช่น O1 หรือชื่อหัวข้อ) และตัวกรองตามกองรับผิดชอบ/สถานะ

แสดงรายการแบบ Accordion (พับ/กางหมวดหมู่ได้) แต่ละข้อแสดงปุ่มเปิดดูหลักฐานย่อยทั้งหมด (รองรับทั้งไฟล์ PDF และลิงก์ URL)

มีปุ่ม "คัดลอกลิงก์" (Deep Link) เช่น https://.../2569#O1 เมื่อเปิดลิงก์นี้หน้าเว็บต้องเลื่อนไปยังข้อนั้นและกางรายการออกอัตโนมัติ

ระบบจัดการข้อมูลหลังบ้าน (/admin & ItemEditorModal.tsx):

SUPER_ADMIN สร้างปีงบประมาณใหม่ คัดลอกหัวข้อข้ามปี เพิ่ม/แก้ไข/ลบ ตัวชี้วัดหลัก และจัดการหัวข้อ O-Item ได้ทั้งหมด

STAFF สามารถเพิ่ม/แก้ไขข้อมูลและแนบหลักฐานได้เฉพาะข้อที่ตรงกับ department ของตนเอง

หน้าต่างแก้ไขหัวข้อ (ItemEditorModal.tsx) ต้องสามารถกดปุ่ม "+ เพิ่มลิงก์ URL" และ "+ อัปโหลดไฟล์ PDF/รูปภาพ" ได้หลายรายการต่อเนื่องกันไม่จำกัดจำนวน พร้อมช่องกรอกชื่อคำอธิบายแยกแต่ละรายการ

API อัปโหลดไฟล์ (/api/upload):

รับไฟล์จากฟอร์ม ตั้งชื่อไฟล์รูปแบบ [ปีงบประมาณ-รหัสข้อ]_ชื่อไฟล์เดิม

อัปโหลดไปยัง Google Drive Folder (process.env.GOOGLE_DRIVE_ITA_FOLDER_ID) และตั้งค่า Permission เป็น anyone (reader) ทันทีเพื่อให้กรรมการ ป.ป.ช. เปิดดูได้โดยไม่ติดสิทธิ์

6. ตัวแปรสภาพแวดล้อม (Environment Variables - .env.local)
NEXT_PUBLIC_FIREBASE_API_KEY

NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN

NEXT_PUBLIC_FIREBASE_PROJECT_ID

NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET

NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID

NEXT_PUBLIC_FIREBASE_APP_ID

FIREBASE_CLIENT_EMAIL

FIREBASE_PRIVATE_KEY

GOOGLE_CLIENT_EMAIL

GOOGLE_PRIVATE_KEY

GOOGLE_DRIVE_ITA_FOLDER_ID