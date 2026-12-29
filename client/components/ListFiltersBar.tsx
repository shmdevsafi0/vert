import { EMPTY_LIST_FILTERS, hasActiveFilters, type ListFilters } from "@/lib/listFilters";

const inputClass = "w-full rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 font-medium outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/30 focus:bg-white";

export default function ListFiltersBar({ value, onChange }: { value: ListFilters; onChange: (next: ListFilters) => void }) {
  const update = (patch: Partial<ListFilters>) => onChange({ ...value, ...patch });

  return (
    <section className="shm-card space-y-4">
      <input
        type="search"
        value={value.query}
        onChange={(event) => update({ query: event.target.value })}
        placeholder="بحث بالاسم أو التاريخ (مثال: 2026-11)"
        className={inputClass}
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-xs font-bold text-brand-800/70">من تاريخ</span>
          <input type="date" value={value.from} onChange={(event) => update({ from: event.target.value })} className={inputClass} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs font-bold text-brand-800/70">إلى تاريخ</span>
          <input type="date" value={value.to} onChange={(event) => update({ to: event.target.value })} className={inputClass} />
        </label>
      </div>

      {hasActiveFilters(value) && (
        <button type="button" onClick={() => onChange(EMPTY_LIST_FILTERS)} className="btn btn-ghost text-xs">
          إعادة ضبط الفلاتر
        </button>
      )}
    </section>
  );
}
