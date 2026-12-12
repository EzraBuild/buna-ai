"use client";

import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export type Column = { label: string; sortable?: boolean; align?: "left" | "right"; className?: string };
export type DataRow = { key: string; cells: ReactNode[]; sort: (string | number | null)[]; text: string; tag?: string };

/**
 * A dense table with a search box, tag filters, sortable columns and pages of ten.
 * Cells are rendered on the server and passed in; sorting, filtering and paging happen here.
 */
export function DataTable({ columns, rows, tags, searchPlaceholder = "Search", caption, empty = "Nothing matches.", defaultSort, pageSize = 10 }: { columns: Column[]; rows: DataRow[]; tags?: string[]; searchPlaceholder?: string; caption: string; empty?: ReactNode; defaultSort?: { col: number; dir: "asc" | "desc" }; pageSize?: number }) {
  const [q, setQ] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const [sort, setSort] = useState<{ col: number; dir: "asc" | "desc" } | null>(defaultSort ?? null);
  const [page, setPage] = useState(0);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    let r = rows.filter((x) => (!t || x.text.toLowerCase().includes(t)) && (!tag || x.tag === tag));
    if (sort) {
      const { col, dir } = sort;
      r = [...r].sort((a, b) => {
        const av = a.sort[col];
        const bv = b.sort[col];
        if (av === bv) return 0;
        if (av === null || av === undefined) return 1;
        if (bv === null || bv === undefined) return -1;
        const c = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
        return dir === "asc" ? c : -c;
      });
    }
    return r;
  }, [rows, q, tag, sort]);
  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages - 1);
  const visible = shown.slice(current * pageSize, current * pageSize + pageSize);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) if (r.tag) m.set(r.tag, (m.get(r.tag) ?? 0) + 1);
    return m;
  }, [rows]);

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-2 border border-b-0 border-line bg-card px-3 py-2">
        <label className="flex h-8 min-w-48 flex-1 items-center gap-2 border border-line bg-background px-2.5 text-[13px] focus-within:border-crema sm:max-w-72">
          <Search className="size-3.5 text-dim" aria-hidden />
          <span className="sr-only">{searchPlaceholder}</span>
          <input value={q} onChange={(e) => {
              setQ(e.target.value);
              setPage(0);
            }} placeholder={searchPlaceholder} className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-dim" />
        </label>
        {tags && tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter">
            <button
              type="button"
              onClick={() => {
                setTag(null);
                setPage(0);
              }}
              aria-pressed={tag === null} className={cn("h-7 border px-2 font-mono text-[11px] uppercase tracking-wider transition-colors", tag === null ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground")}>
              All <span className="opacity-60">{rows.length}</span>
            </button>
            {tags.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setTag(tag === t ? null : t);
                  setPage(0);
                }}
                aria-pressed={tag === t} className={cn("h-7 border px-2 font-mono text-[11px] uppercase tracking-wider transition-colors", tag === t ? "border-foreground bg-foreground text-background" : "border-line text-muted-foreground hover:text-foreground")}>
                {t} <span className="opacity-60">{counts.get(t) ?? 0}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="overflow-x-auto border border-line">
        <table className="w-full min-w-[640px] text-left text-[13px]">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-raised/60">
            <tr className="border-b border-line">
              {columns.map((c, i) => {
                const active = sort?.col === i;
                return (
                  <th key={c.label + i} scope="col" aria-sort={active ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined} className={cn("h-9 px-3 font-mono text-[11px] font-medium uppercase tracking-wider whitespace-nowrap", active ? "text-foreground" : "text-dim", c.align === "right" && "text-right", c.className)}>
                    {c.sortable ? (
                      <button type="button" onClick={() => {
                          setSort(active && sort!.dir === "desc" ? { col: i, dir: "asc" } : { col: i, dir: "desc" });
                          setPage(0);
                        }} className="inline-flex items-center gap-1 uppercase hover:text-foreground">
                        {c.label}
                        {active ? sort!.dir === "asc" ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden /> : <ArrowUpDown className="size-3 opacity-50" aria-hidden />}
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-3 py-8 text-center text-[13px] text-muted-foreground">
                  {rows.length === 0 ? empty : "Nothing matches the filter."}
                </td>
              </tr>
            ) : (
              visible.map((r) => (
                <tr key={r.key} className="transition-colors hover:bg-faint">
                  {r.cells.map((c, i) => (
                    <td key={i} className={cn("h-10 px-3 py-2 align-middle", columns[i]?.align === "right" && "text-right", columns[i]?.className)}>
                      {c}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {shown.length > 0 && (
        <nav className="flex items-center justify-between gap-3 border border-t-0 border-line bg-card px-3 py-2 text-[12px] text-muted-foreground" aria-label={`${caption} pages`}>
          <span className="tabular-nums">
            {current * pageSize + 1}–{Math.min(shown.length, (current + 1) * pageSize)} of {shown.length}
            {shown.length !== rows.length ? ` (filtered from ${rows.length})` : ""}
          </span>
          {pages > 1 && (
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => setPage(current - 1)} disabled={current === 0} className="grid size-7 place-items-center border border-line transition-colors hover:border-foreground/40 hover:text-foreground disabled:opacity-35" aria-label="Previous page">
                <ChevronLeft className="size-3.5" aria-hidden />
              </button>
              <span className="min-w-14 text-center tabular-nums">
                {current + 1} / {pages}
              </span>
              <button type="button" onClick={() => setPage(current + 1)} disabled={current >= pages - 1} className="grid size-7 place-items-center border border-line transition-colors hover:border-foreground/40 hover:text-foreground disabled:opacity-35" aria-label="Next page">
                <ChevronRight className="size-3.5" aria-hidden />
              </button>
            </span>
          )}
        </nav>
      )}
    </div>
  );
}
