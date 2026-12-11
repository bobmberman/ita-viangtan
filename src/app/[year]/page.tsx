import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import PublicView from "@/components/PublicView";

export async function generateMetadata({ params }: PageProps<"/[year]">): Promise<Metadata> {
  const { year } = await params;
  return {
    title: `ข้อมูลเปิดเผยสาธารณะ ITA ปีงบประมาณ ${year}`,
    description: `หลักฐานการเปิดเผยข้อมูลสาธารณะ (OIT) ปีงบประมาณ พ.ศ. ${year} เทศบาลตำบลเวียงตาล อำเภอห้างฉัตร จังหวัดลำปาง`,
  };
}

/**
 * หน้าแสดงผลสาธารณะแยกตามปี เช่น /2569 (รองรับ Deep Link เช่น /2569#O1)
 * Cache Components: ต้อง await params ภายใน <Suspense>
 */
export default function YearPage({ params }: PageProps<"/[year]">) {
  return (
    <Suspense fallback={<PageFallback />}>
      <YearContent params={params} />
    </Suspense>
  );
}

async function YearContent({ params }: Pick<PageProps<"/[year]">, "params">) {
  const { year } = await params;
  if (!/^\d{4}$/.test(year)) notFound();
  return <PublicView year={year} />;
}

function PageFallback() {
  return (
    <div className="grid min-h-screen place-items-center">
      <div className="size-10 animate-spin rounded-full border-4 border-gov-100 border-t-gov-600" />
    </div>
  );
}
