import { CheckCircle2, Clock3, ListChecks } from "lucide-react";
import type { ProgressStats } from "@/types/ita";

interface Props {
  stats: ProgressStats;
  yearLabel: string;
  compact?: boolean;
}

/** แถบสถิติความครบถ้วนของข้อมูลรายปี */
export default function ProgressHeader({ stats, yearLabel, compact = false }: Props) {
  const tone =
    stats.percent >= 100
      ? "from-emerald-400 to-emerald-600"
      : stats.percent >= 60
        ? "from-gov-400 to-gov-600"
        : "from-gold-400 to-gold-500";

  return (
    <section
      aria-label="ความครบถ้วนของข้อมูล"
      className={`card overflow-hidden ${compact ? "p-4" : "p-5 sm:p-6"}`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-gov-600">
            ความครบถ้วนของข้อมูล
          </p>
          <h2 className="font-display text-lg font-semibold text-slate-900 sm:text-xl">
            {yearLabel}
          </h2>
        </div>
        <div className="flex items-baseline gap-1">
          <span className="font-display text-4xl font-bold tabular-nums text-gov-700 sm:text-5xl">
            {stats.percent}
          </span>
          <span className="text-lg font-semibold text-gov-500">%</span>
        </div>
      </div>

      <div
        className="relative mt-4 h-3 w-full overflow-hidden rounded-full bg-slate-100"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={stats.percent}
      >
        <div
          className={`h-full rounded-full bg-linear-to-r ${tone} transition-[width] duration-1000 ease-out`}
          style={{ width: `${stats.percent}%` }}
        />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.45),transparent)] bg-size-[200%_100%] animate-shimmer" />
      </div>

      <dl className="mt-4 grid grid-cols-3 gap-2 text-center sm:gap-3">
        <div className="rounded-xl bg-slate-50 px-2 py-2.5">
          <dt className="flex items-center justify-center gap-1 text-xs text-slate-500">
            <ListChecks className="size-3.5" /> ทั้งหมด
          </dt>
          <dd className="font-display text-lg font-semibold tabular-nums text-slate-800">
            {stats.total}
          </dd>
        </div>
        <div className="rounded-xl bg-emerald-50 px-2 py-2.5">
          <dt className="flex items-center justify-center gap-1 text-xs text-emerald-700">
            <CheckCircle2 className="size-3.5" /> เผยแพร่แล้ว
          </dt>
          <dd className="font-display text-lg font-semibold tabular-nums text-emerald-700">
            {stats.published}
          </dd>
        </div>
        <div className="rounded-xl bg-amber-50 px-2 py-2.5">
          <dt className="flex items-center justify-center gap-1 text-xs text-amber-700">
            <Clock3 className="size-3.5" /> รอดำเนินการ
          </dt>
          <dd className="font-display text-lg font-semibold tabular-nums text-amber-700">
            {stats.pending}
          </dd>
        </div>
      </dl>
    </section>
  );
}
