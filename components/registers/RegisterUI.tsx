"use client";

import { Fragment, useId, useEffect, useState, type FormEvent, type ReactNode } from "react";
import AccessibleDialog from "@/components/AccessibleDialog";
import { requireProfile } from "@/lib/auth";
import { formatRiyadhDate } from "@/lib/dates";
import { readStrategyRows } from "@/lib/strategy-read";
import { supabase } from "@/lib/supabase";
import s from "./register.module.css";

export type RecordTable = "assets" | "cyber_risks" | "vulnerabilities";
export type RecordRow = { id: number; updated_at: string };
export type AssetChoice = { id: number; name_ar: string; asset_code: string };
export const isManager = (role: string) => role === "admin" || role === "cybersecurity_team";
const cap = 30;

async function loadRows<T extends { id: number }>(table: string, columns: string) {
  const read = await readStrategyRows((a,b) => supabase.from(table).select(columns, { count: "exact" }).order("id").range(a,b), row => Number((row as unknown as {id: number}).id));
  if (read.status !== "COMPLETE") throw new Error("read_incomplete");
  return read.data as unknown as T[];
}

export function useRegister<T extends RecordRow>(table: RecordTable, loadRecords = true) {
  const [rows, setRows] = useState<T[]>([]);
  const [assets, setAssets] = useState<AssetChoice[]>([]);
  const [assetError, setAssetError] = useState(false);
  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const { profile } = await requireProfile(table === "assets" ? ["admin", "cybersecurity_team", "cyber_director"] : undefined);
        const [snapshot, options] = await Promise.all([
          loadRecords ? loadRows<T>(table, "*") : Promise.resolve([]),
          table !== "assets" && isManager(profile.role)
            ? loadRows<AssetChoice>("assets", "id,name_ar,asset_code").catch(() => null)
            : Promise.resolve([]),
        ]);
        if (live) { setRole(profile.role); setRows(snapshot); setAssets(options ?? []); setAssetError(options === null); setError(false); }
      } catch { if (live) { setError(true); setRows([]); } }
      finally { if (live) setLoading(false); }
    }
    void load();
    return () => { live = false; };
  }, [table, retry, loadRecords]);
  async function save(values: Record<string, unknown>, previous?: T) {
    await requireProfile(["admin", "cybersecurity_team"]);
    const write = previous
      ? supabase.from(table).update(values).eq("id", previous.id).eq("updated_at", previous.updated_at)
      : supabase.from(table).insert(values);
    const { data, error } = await write.select("*").maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("register_conflict");
    const item = data as T;
    setRows(old => previous ? old.map(r => r.id === item.id ? item : r) : [...old, item]);
    return item;
  }
  const reload = () => { setLoading(true); setError(false); setRetry(v => v+1); };
  return { rows, assets, assetError, role, loading, error, reload, save, manage: isManager(role) };
}

export function errorMessage(e: unknown) {
  const code = e && typeof e === "object" && "code" in e ? String(e.code) : "";
  const message = e instanceof Error ? e.message : e && typeof e === "object" && "message" in e ? String(e.message) : "";
  if (message === "register_conflict") return "عُدّل السجل في جلسة أخرى. حدّث الصفحة وافتحه مرة أخرى.";
  if (code === "23505") return "رمز السجل مستخدم. حدّث الصفحة وحاول مرة أخرى.";
  if (message.includes("tprm_test_link")) return "يجب أن يكون نوع سجل الخطر والخدمة المرتبطة متطابقين (فعلي أو اختباري).";
  if (message.includes("risk_approval")) return "يتطلب تسجيل قرار القبول صلاحية مدير النظام ومرجع الاعتماد وتاريخ المراجعة.";
  if (message.includes("risk_closure")) return "أكمل خطة المعالجة والتقييم المتبقي ووثّق سبب القرار قبل الإغلاق.";
  if (message.includes("vuln_verification")) return "انقل الثغرة إلى «بانتظار التحقق»، ثم وثّق نتيجة التحقق قبل الإغلاق.";
  if (message.includes("vuln_exception")) return "أكمل مرجع اعتماد الاستثناء ومبرره وتاريخ انتهائه.";
  if (message.includes("vuln_scope")) return "اختر الأصل المتأثر أو اكتب نطاق التأثر.";
  if (message.includes("vuln_assessment")) return "راجع تاريخ الاكتشاف، وسجّل الاحتمالية والأثر معًا إن كان التقييم متاحًا.";
  if (message.includes("vuln_priority")) return "وثّق أساس تحديد أولوية المعالجة.";
  if (message.includes("vuln_hold")) return "أضف سبب التعليق وتاريخ انتهائه.";
  if (message.includes("vuln_assignment")) return "حدّد مسؤول المعالجة وموعدها قبل بدء العمل.";
  if (message.includes("risk_dates")) return "تاريخ التحديد لا يكون في المستقبل أو بعد تاريخ التقييم.";
  if (message.includes("risk_override_reason")) return "أدخل مبرر تعديل التصنيف قبل الحفظ.";
  if (message.includes("risk_assessment")) return "أكمل متطلبات التقييم والسبب والأثر قبل حفظ الدرجة.";
  if (message.includes("status_transition")) return "الانتقال غير متاح من الحالة الحالية. حدّث السجل وحاول مرة أخرى.";
  return "تعذر حفظ السجل. راجع المدخلات وحاول مرة أخرى.";
}

export const ui = s;
export type QuickFilter<T> = { key: string; label: string; match: (row: T) => boolean };
export type RegisterFilter<T> = { label: string; options: [string, string][]; value: (row: T) => string };
export type RegisterColumn<T> = { label: string; view: (row: T) => ReactNode; mobile?: boolean };
type Props<T> = {
  title: string; rows: T[]; loading: boolean; error: boolean; reload: () => void;
  add?: { label: string; run: () => void }; secondary?: ReactNode; tools?: ReactNode | ((filtered: T[]) => ReactNode); context?: ReactNode;
  section?: string; contentOnly?:boolean; registryTitle?:string; emptyActual?:string; followUp?: QuickFilter<T>[];
  chart?: { match:(row:T,bucket:string)=>boolean; render:(rows:T[],bucket:string,select:(value:string)=>void)=>ReactNode };
  dashboard?: {
    render:(rows:T[],key:string,select:(value:string)=>void)=>ReactNode;
    match:(row:T,key:string)=>boolean;
    label:(key:string)=>string;
  };
  expandedRow?: {id:number; content:ReactNode};
  quick: QuickFilter<T>[]; filters: RegisterFilter<T>[]; columns: RegisterColumn<T>[]; searchText: (row: T) => string;
  searchHint: string; initialQuick?: string; notice?: string; children?: ReactNode; defaultScope?: (row:T)=>boolean; defaultScopeLabel?:string; alternateScopeLabel?:string; initialAlternateScope?:boolean;
};

export function RegisterScreen<T extends RecordRow>(p: Props<T>) {
  const [dashboardKey,setDashboardKey]=useState("");
  const [alternate,setAlternate]=useState(!!p.initialAlternateScope);
  const headingId=useId();
  const [quick, setQuick] = useState(p.initialQuick ?? "all");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<Record<number, string>>({});
  const [page, setPage] = useState(0);
  const [bucket,setBucket] = useState("");
  const selected = p.followUp?.find(q => q.key === quick) ?? p.quick.find(q => q.key === quick);
  const query = search.trim().toLocaleLowerCase();
  const scopeRows = p.defaultScope ? p.rows.filter(r=>alternate?!p.defaultScope!(r):p.defaultScope!(r)) : p.rows;
  const scoped = p.dashboard && dashboardKey ? p.rows.filter(r=>p.dashboard!.match(r,dashboardKey)) : scopeRows;
  const matching = scoped.filter(r => (!query || p.searchText(r).toLocaleLowerCase().includes(query)) &&
    p.filters.every((f, i) => !filters[i] || f.value(r) === filters[i]));
  const candidates = selected ? matching.filter(selected.match) : matching;
  const filtered = p.chart && bucket ? candidates.filter(row => p.chart!.match(row,bucket)) : candidates;
  const hasFilters = !!dashboardKey || !!bucket || quick !== "all" || !!query || Object.values(filters).some(Boolean);
  const last = Math.max(0, Math.ceil(filtered.length / cap) - 1);
  const at = Math.min(page, last);
  const visible = filtered.slice(at * cap, at * cap + cap);
  const reset = () => { setDashboardKey(""); setQuick("all");setBucket(""); setFilters({}); setSearch(""); setPage(0); };
  return <main dir="rtl" className={s.page}>
    <header className={s.header}><div><span className={s.eyebrow}>{p.section ?? "العمليات"}</span><h1>{p.title}</h1></div>
      <div className={s.actions}>{p.secondary}{p.add && !p.loading && !p.error && <button className={s.primary} onClick={p.add.run} type="button">+ {p.add.label}</button>}</div>
    </header>
    {p.notice && <p role="status" className={s.success}>{p.notice}</p>}
    {p.context}
    {p.contentOnly ? null : p.loading ? <p className={s.blank} role="status">جارٍ تحميل السجل…</p> : p.error
      ? <div className={s.blank} role="alert">تعذر تحميل السجل. <button className={s.secondary} onClick={p.reload}>إعادة المحاولة</button></div>
      : <>
        {p.dashboard?.render(p.rows,dashboardKey,key=>{
          reset();setAlternate(key==="tests");setDashboardKey(key);
          if(key){const heading=document.getElementById(headingId);heading?.focus({preventScroll:true});heading?.scrollIntoView({block:"start"});}
        })}
        {p.dashboard && <h2 tabIndex={-1} id={headingId}>{p.registryTitle??"سجل المخاطر"}</h2>}
        {p.defaultScope&&<div className={s.quick} role="group" aria-label="نوع السجلات"><button className={s.chip} type="button" aria-pressed={!alternate} onClick={()=>{reset();setAlternate(false)}}>{p.defaultScopeLabel??"السجل الفعلي"} <b>{p.rows.filter(p.defaultScope).length}</b></button><button className={s.chip} type="button" aria-pressed={alternate} onClick={()=>{reset();setAlternate(true)}}>{p.alternateScopeLabel??"السجلات الاختبارية"} <b>{p.rows.filter(r=>!p.defaultScope!(r)).length}</b></button></div>}
        {p.dashboard && dashboardKey && <p className={s.context}>{p.dashboard.label(dashboardKey)} · <button type="button" className={s.textButton} onClick={reset}>عرض السجل الكامل</button></p>}
        {p.followUp && !p.dashboard && <section className={s.followUp} aria-label="متابعة المخاطر">
          <h2>متابعة المخاطر</h2>
          <div>{p.followUp.map(q=><button key={q.key} type="button" aria-pressed={quick===q.key}
            onClick={()=>{setQuick(quick===q.key?"all":q.key);setBucket("");setPage(0);}}>
            <b>{matching.filter(q.match).length}</b><span>{q.label}</span>
          </button>)}</div>
        </section>}
        {p.chart?.render(candidates,bucket,value=>{setBucket(value===bucket?"":value);setPage(0);})}
        <div className={s.quick} role="group" aria-label="عروض السجل">
          <button className={s.chip} type="button" aria-pressed={quick === "all" && !bucket && !dashboardKey} onClick={() => {setDashboardKey("");setQuick("all");setBucket("");setPage(0);}}>الكل <b>{p.followUp ? matching.length : scopeRows.length}</b></button>
          {(p.dashboard ? [...(p.followUp ?? []),...p.quick] : p.quick).map(q => <button className={s.chip} key={q.key} type="button" aria-pressed={quick === q.key} onClick={() => {setQuick(q.key);setBucket("");setPage(0);}}>{q.label} <b>{(p.followUp ? matching : scopeRows).filter(q.match).length}</b></button>)}
        </div>
        <section className={s.panel} aria-label={p.title}>
          <div data-filter-row="" className={s.toolbar}><input type="search" aria-label="البحث في السجل" placeholder={p.searchHint} value={search} onChange={e => {setSearch(e.target.value);setPage(0);}} />{typeof p.tools==="function"?p.tools(filtered):p.tools}</div>
          <details className={s.filters}><summary>الفلاتر{Object.values(filters).some(Boolean) ? ` · ${Object.values(filters).filter(Boolean).length}` : ""}</summary>
            <div data-filter-row="" className={s.fields}>{p.filters.map((f,i) => <label key={f.label}>{f.label}<select value={filters[i] ?? ""} onChange={e => {setFilters(old => ({...old,[i]:e.target.value}));setPage(0);}}><option value="">الكل</option>{f.options.map(([k,l]) => <option key={k} value={k}>{l}</option>)}</select></label>)}</div>
          </details>
          <div className={s.results}><span role="status">{filtered.length} من {scopeRows.length} سجلات</span>{hasFilters && <button className={s.textButton} onClick={reset}>مسح التصفية</button>}</div>
          {visible.length === 0 ? <div className={s.blank}>{hasFilters ? "لا توجد سجلات تطابق خيارات البحث." : p.defaultScope&&!alternate ? (p.emptyActual??"لا توجد مخاطر فعلية بعد. استخدم تسجيل خطر لبدء السجل الفعلي.") : "لا توجد سجلات بعد."}</div>
            : <table className={s.table} role="table"><thead><tr>{p.columns.map(c => <th scope="col" key={c.label}>{c.label}</th>)}</tr></thead>
              <tbody>{visible.map(r => <Fragment key={r.id}><tr role="row">{p.columns.map((c,i) => <td role={i===0?"rowheader":"cell"} className={c.mobile === false ? s.desktop : undefined} key={c.label} data-label={c.label}>{c.view(r)}</td>)}</tr>{p.expandedRow?.id===r.id&&<tr><td colSpan={p.columns.length}>{p.expandedRow.content}</td></tr>}</Fragment>)}</tbody>
            </table>}
          {last > 0 && <nav className={s.pagination} aria-label="صفحات السجل"><button className={s.secondary} disabled={at===0} onClick={() => setPage(at-1)}>السابق</button><span>{at+1} من {last+1}</span><button className={s.secondary} disabled={at===last} onClick={() => setPage(at+1)}>التالي</button></nav>}
        </section>
      </>}
    {p.children}
  </main>;
}

export function Drawer({ title, subtitle, busy, close, children }: { title: string; subtitle?: string; busy?: boolean; close: () => void; children: ReactNode }) {
  return <AccessibleDialog labelledBy="register-drawer-title" backdropClassName={s.backdrop} className={s.drawer} busy={busy} onClose={close}>
    <header className={s.drawerHead}><div><h2 id="register-drawer-title">{title}</h2>{subtitle && <bdi>{subtitle}</bdi>}</div><button type="button" className={s.secondary} aria-label="إغلاق" disabled={busy} onClick={close}>×</button></header>
    <div className={s.drawerBody}>{children}</div>
  </AccessibleDialog>;
}
export function Editor({ submit, busy, close, children, error, label = "حفظ" }: { submit: (data: FormData) => void; busy: boolean; close: () => void; children: ReactNode; error: string; label?: string }) {
  function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!busy) submit(new FormData(e.currentTarget));
  }
  return <form onSubmit={handle}>
    <fieldset className={s.editor} disabled={busy}>{children}</fieldset>
    {error && <p className={s.danger} role="alert">{error}</p>}
    <footer className={s.formActions}><button className={s.primary} disabled={busy}>{busy ? "جارٍ الحفظ…" : label}</button><button className={s.secondary} type="button" disabled={busy} onClick={close}>إلغاء</button></footer>
  </form>;
}

export function Input({ label, name, value, type = "text", required, maxLength = 300, min, max }: { label: string; name: string; value?: string | null; type?: "text" | "date" | "url"; required?: boolean; maxLength?: number; min?: string; max?: string }) {
  return <label>{label}<input name={name} type={type} defaultValue={value ?? ""} required={required} maxLength={maxLength} min={min} max={max} dir={type === "date" || type === "url" ? "ltr" : "auto"} /></label>;
}
export function Area({ label, name, value, required }: { label: string; name: string; value?: string | null; required?: boolean }) {
  return <label className={s.wide}>{label}<textarea name={name} rows={3} maxLength={4000} defaultValue={value ?? ""} required={required} /></label>;
}
export function Select({ label, name, value, options, empty, required }: { label: string; name: string; value?: string | number | null; options: [string, string][]; empty?: string; required?: boolean }) {
  return <label>{label}<select name={name} defaultValue={String(value ?? "")} required={required}>
    {empty !== undefined && <option value="">{empty}</option>}{options.map(([k,v]) => <option key={k} value={k}>{v}</option>)}
  </select></label>;
}
export function Group({ label, children, open }: { label: string; children: ReactNode; open?: boolean }) {
  return <details className={s.group} open={open}><summary>{label}</summary><div className={s.fields}>{children}</div></details>;
}
export function Facts({ entries }: { entries: [string, ReactNode][] }) {
  return <dl className={s.facts}>{entries.map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v === null || v === "" || v === undefined ? "—" : v}</dd></div>)}</dl>;
}
export function Entry({ title, code, open }: { title: string; code: string; open: () => void }) {
  return <><button type="button" className={s.record} onClick={open}>{title}</button><bdi className={s.small}>{code}</bdi></>;
}
export function Badge({ value, tone = "neutral" }: { value: string; tone?: "neutral" | "good" | "warn" | "danger" | "info" }) {
  return <span className={`${s.badge} ${s[tone]}`}>{value}</span>;
}
export function DateCell({ value, late, label }: { value: string | null; late?: boolean; label?: string }) {
  return <span className={late ? s.late : undefined}>{value ? <time dateTime={value}>{formatRiyadhDate(value)}</time> : "غير محدد"}{(late || label) && <small className={s.small}>{late ? "متأخر" : label}</small>}</span>;
}
export const str = (data: FormData, field: string) => String(data.get(field) ?? "").trim();
export const nullable = (data: FormData, field: string) => str(data,field) || null;
export const number = (data: FormData, field: string) => str(data,field) ? Number(str(data,field)) : null;
export const opts = (labels: Record<string,string>): [string,string][] => Object.entries(labels);
export const optionsFrom = <T,>(rows: T[], field: (row: T) => string | null): [string,string][] =>
  [...new Set(rows.map(field).filter((name): name is string => !!name))].sort((a,b) => a.localeCompare(b, "ar")).map(v => [v,v]);
export const assetOptions = (rows: AssetChoice[]): [string,string][] =>
  [...rows].sort((a,b) => a.name_ar.localeCompare(b.name_ar, "ar")).map(a => [String(a.id), `${a.name_ar} · ${a.asset_code}`]);


