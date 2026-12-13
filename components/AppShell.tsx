"use client";

import Image from "next/image";
import Link from "next/link";
import { roleLabels } from "@/lib/role-labels";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { requireProfile, type UserRole } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { projectReturn } from "@/lib/strategy-navigation";
import { compactAssessmentForPath } from "@/lib/assessment-navigation";
import { protectionRegisterPath, protectionRegisterTitle } from "@/lib/protection-register";
import { canOpenPage, roleHomePath, workspaceHome } from "@/lib/workspaces";

const navigation = [
  { href: "/cybersecurity", label: "المتابعة اليومية", group: "" },
  { href: "/executive", label: "اللوحة التنفيذية", group: "", team: true },
  { href: "/reports", label: "التقارير", group: "", team: true },
  { href: "/governance/policies", label: "السياسات", group: "الحوكمة" },
  { href: "/governance/standards", label: "المعايير", group: "الحوكمة" },
  { href: "/governance/procedures", label: "الإجراءات", group: "الحوكمة" },
  { href: "/controls", label: "الضوابط", group: "الامتثال", auditor: true },
  { href: "/data-governance/nudee-dashboard", label: "الرئيسية", group: "", data: true },
  { href: "/data-governance/nudee-indicator", label: "مؤشر نُضيء", group: "", data: true },
  { href: "/data-governance/nudee", label: "مركز الأدلة", group: "", data: true },
  { href: "/data-governance/users", label: "إدارة المستخدمين", group: "", data: true, admin: true },
  { href: "/shared-controls", label: "الكتالوج الموحد", group: "الامتثال", team: true, data: true },
  { href: "/mappings", label: "مواءمة الضوابط", group: "الامتثال", team: true },
  { href: "/tasks", label: "المهام اليومية", group: "العمليات السيبرانية", subgroup: "المهام" },
  { href: "/roadmap", label: "المشاريع السيبرانية", group: "", team: true },
  { href: "/assets", label: "سجل الأصول", group: "العمليات السيبرانية", subgroup: "الأصول والثغرات", team: true },
  { href: "/cryptography", label: "إدارة التشفير", group: "العمليات السيبرانية", subgroup: "الأصول والثغرات", team: true },
  { href: "/business-continuity", label: "استمرارية العمليات السيبرانية", group: "العمليات السيبرانية" },
  { href: "/incident-response", label: "الاستجابة للحوادث", group: "العمليات السيبرانية" },
  { href: "/vulnerabilities", label: "سجل الثغرات", group: "العمليات السيبرانية", subgroup: "الأصول والثغرات" },
  { href: "/risks", label: "سجل المخاطر", group: "المخاطر" },
  { href: "/third-parties/assessments", label: "تقييم مخاطر الخدمات الخارجية", group: "المخاطر", team: true },
  { href: "/third-parties", label: "مخاطر الأطراف الخارجية", group: "المخاطر", team: true },
  { href: "/evidence", label: "سجل الأدلة", group: "الامتثال", auditor: true },
  { href: "/review", label: "مراجعة الأدلة", group: "الامتثال", team: true },
  { href: "/audit", label: "سجل التدقيق", group: "الامتثال", team: true },
  { href: "/audit-schedule", label: "جدول التدقيق الدوري", group: "الامتثال", auditor: true },
  { href: "/users", label: "إدارة المستخدمين", group: "الإدارة", admin: true },
];

type SearchResult = { id:number; control_code:string; title_ar:string };

function SearchIcon() {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>;
}

function NavIcon({ href }: { href: string }) {
  const paths: Record<string, string> = {
    "/": "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    "/governance/procedures": "M5 3h14v18H5z M8 8h8 M8 14l2 2 5-5",
    "/governance/standards": "M4 4h15v16H4z M8 8h7 M8 12h7 M8 16h4",
    "/governance/policies": "M5 3h10l4 4v14H5z M15 3v5h4 M8 12h8 M8 16h6",
    "/controls": "M5 3h14v18H5z M8 7h8 M8 12h8 M8 17h5",
    "/tasks": "M5 4h14v17H5z M9 3h6v3H9z M8 13l3 3 5-6",
    "/roadmap": "M4 18V6 M4 18h16 M8 15v-3 M12 15V8 M16 15v-5 M4 6h16 M17 3l3 3-3 3",
    "/roadmap/dashboard": "M4 18V6 M4 18h16 M8 15v-3 M12 15V8 M16 15v-5 M4 6h16 M17 3l3 3-3 3",
    "/roadmap/analysis": "M4 18V6 M4 18h16 M8 15v-3 M12 15V8 M16 15v-5 M4 6h16 M17 3l3 3-3 3",
    "/alerts": "M12 3l9 16H3L12 3z M12 9v4 M12 17h.01",
    "/evidence": "M3 6h7l2 3h9v11H3z M3 6V4h7l2 2h7v3",
    "/review": "M12 3l8 3v6c0 4-4 7-8 9-4-2-8-5-8-9V6z M8 12l3 3 5-6",
    "/audit": "M5 3h14v18H5z M8 7h8 M8 12h8 M8 17h5",
    "/audit-schedule": "M7 3v3 M17 3v3 M4 8h16v12H4z M4 11h16 M8 15h3",
    "/reports": "M4 3v18h17 M8 17v-5 M13 17V8 M18 17V5",
    "/executive": "M3 4h18v13H3z M8 21h8 M12 17v4 M7 13l4-4 3 2 3-4",
    "/third-parties": "M12 3l8 4v5c0 5-3.4 8-8 10-4.6-2-8-5-8-10V7z M9 12l2 2 4-4",
    "/vulnerabilities": "M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M18.4 5.6l-2.1 2.1 M7.7 16.3l-2.1 2.1 M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8",
    "/risks": "M12 3l9 16H3L12 3z M12 9v4 M12 17h.01",
    "/business-continuity": "M3 12h4l3-7 4 14 3-7h4",
    "/cryptography": "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
    "/assets": "M4 7h16v13H4z M7 7V4h10v3 M8 12h8 M8 16h5",
    "/assessments": "M4 19V5 M4 19h16 M8 16v-4 M12 16V8 M16 16v-7 M20 16V5",
    "/mappings": "M5 5h6v6H5z M13 13h6v6h-6z M11 8h2 M12 8v5 M12 13h1",
    "/users": "M8 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M2 21v-2a6 6 0 0 1 12 0v2 M16 4a4 4 0 0 1 0 8 M17 15a5 5 0 0 1 5 5v1",
    "/data-governance": "M4 5h16v14H4z M8 9h8 M8 13h5 M16 3v4 M8 3v4",
    "/data-governance/requests": "M5 4h14v17H5z M8 8h8 M8 12h8 M8 16h5",
    "/data-governance/assets": "M4 7h16v13H4z M7 7V4h10v3 M8 12h8 M8 16h5",
    "/data-governance/controls": "M5 3h14v18H5z M8 7h8 M8 12h8 M8 17h5",
    "/data-governance/nudee": "M5 3h14v18H5z M8 8h8 M8 13l2 2 5-5 M8 18h5",
    "/data-governance/nudee-dashboard": "M3 10.5 12 3l9 7.5 M5.5 9v11h5v-6h3v6h5V9",
    "/data-governance/nudee-indicator": "M4 19V5 M4 19h16 M8 16v-4 M12 16V8 M16 16v-7",
    "/shared-controls": "M5 5h6v6H5z M13 13h6v6h-6z M11 8h2 M12 8v5 M12 13h1",
    "/data-governance/quality": "M4 19V5 M4 19h16 M8 16v-4 M12 16V8 M16 16v-7",
    "/data-governance/privacy": "M12 3l8 4v5c0 5-3.4 8-8 10-4.6-2-8-5-8-10V7z M9 12l2 2 4-4",
    "/data-governance/sharing": "M4 5h16v14H4z M8 9h8 M8 13h5 M16 3v4 M8 3v4",
    "/data-governance/reports": "M4 19V5 M4 19h16 M8 16v-4 M12 16V8 M16 16v-7",
  };
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={paths[href]}/></svg>;
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  if (pathname.startsWith("/login/") || ["/", "/login", "/activate", "/workspace"].includes(pathname)) return children;
  const dataOffice = pathname.startsWith("/data-governance");
  return <>
    {!dataOffice && pathname !== "/shared-controls" && <link rel="icon" type="image/svg+xml" sizes="any" href="/madar-orbit.svg" />}
    <Workspace key={dataOffice ? "data" : "cyber"} pathname={pathname}>{children}</Workspace>
  </>;
}

function Workspace({ children, pathname }: { children: React.ReactNode; pathname: string }) {
  const router = useRouter();
  const area = pathname.startsWith("/data-governance") ? "data" : "cyber";
  const loginHref = "/login/" + area;
  const passwordHref = area === "data" ? "/data-governance/change-password" : "/change-password";
  const [account, setAccount] = useState<{ name: string; role: UserRole; managesUsers: boolean } | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [error, setError] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [controlResults, setControlResults] = useState<SearchResult[]>([]);
  const searchDialogRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchReturnFocusRef = useRef<HTMLElement | null>(null);
  const openSearch = useCallback(() => {
    if (searchDialogRef.current) { searchInputRef.current?.focus(); return; }
    searchReturnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSearchOpen(true);
  }, []);
  useEffect(() => {
    let active = true;
    requireProfile().then(async ({ user, profile }) => {
      const managesUsers = profile.role === "admin" && (await supabase.rpc("can_administer_workspace_users")).data === true;
      if (active) setAccount({ name: profile.display_name || user.email || "حسابي", role: profile.role, managesUsers });
    }).catch(() => { if (active) { setAccount(null); router.replace(loginHref); } });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session && active) { setAccount(null); router.replace(loginHref); }
    });
    return () => { active = false; data.subscription.unsubscribe(); };
  }, [pathname, loginHref, router]);

  const dataOfficeOnly = account?.role === "data_governance_team";
  const wrongArea = account && pathname !== "/shared-controls" && !workspaceHome(account.role, area);
  const forbidden = account && (!canOpenPage(account.role, pathname) || (pathname.endsWith("/users") && !account.managesUsers));
  const fallback = account ? roleHomePath(account.role) : loginHref;
  useEffect(() => {
    if (wrongArea) router.replace(loginHref);
    else if (forbidden) router.replace(fallback);
  }, [wrongArea, forbidden, fallback, loginHref, router]);
  const workspace = pathname === "/shared-controls" ? "shared" : pathname.startsWith("/data-governance") ? "data" : "cyber";
  const canManageOffice = account?.role === "admin" || account?.role === "data_director" || dataOfficeOnly;
  const officeHome = account ? workspaceHome(account.role, "data") ?? "/login/data" : "/login/data";
  const homeHref = workspace === "data" ? officeHome : account ? roleHomePath(account.role) : "/";
  const workspaceLabel = workspace === "data" ? "مكتب إدارة البيانات" : workspace === "shared" ? "مركز المواءمة" : "الأمن السيبراني";
  const permittedItems = account ? navigation.filter(item => canOpenPage(account.role, item.href) && (!item.href.endsWith("/users") || account.managesUsers)) : [];
  const items = permittedItems.filter(item => workspace === "shared" ? item.href === "/shared-controls" : workspace === "data" ? Boolean(item.data) && item.href !== "/shared-controls" : !item.data && item.href !== "/shared-controls");
  // Pick the most specific route, so a parent cannot hide the active child.
  const assessmentFramework = compactAssessmentForPath(pathname);
  const isProtectionRegister = pathname === protectionRegisterPath;
  const navigationPath = pathname === "/alerts" ? "/tasks" : isProtectionRegister ? "/controls" : pathname;
  const currentItem = navigation
    .filter(item => (assessmentFramework && item.href === "/controls") || navigationPath === item.href || (item.href !== "/" && navigationPath.startsWith(item.href + "/")))
    .sort((a, b) => b.href.length - a.href.length)[0];
  // The executive summary is not a navigation item; without this it inherits the
  // "/roadmap" prefix match and is mislabelled as the project register.
  function navigationLabel(item: typeof navigation[number]) {
    if (item.href === "/data-governance/nudee" && account && !canManageOffice) return "مهامي";
    if (item.href === "/tasks" && account?.role === "control_owner") return "مهامي";
    return item.label;
  }
  const current = assessmentFramework ? `تقييم ${assessmentFramework.title}`
    : isProtectionRegister ? protectionRegisterTitle
    : pathname === "/roadmap/executive" ? "ملخص محفظة المشاريع السيبرانية"
    : currentItem ? navigationLabel(currentItem) : pathname === passwordHref ? "تغيير كلمة المرور" : "لوحة المتابعة";
  const controlId = /^\/controls\/(\d+)/.exec(pathname)?.[1];
  const isProjectDetail = /^\/roadmap\/[^/]+$/.test(pathname) && !["/roadmap/analysis", "/roadmap/dashboard", "/roadmap/executive"].includes(pathname);
  const leaf = pathname === "/risks/new" ? "تسجيل خطر" : pathname.endsWith("/assign") ? "تكليف المالك" : pathname.endsWith("/evidence/new") ? "رفع دليل" : controlId ? "تفاصيل الضابط" : current;
  const projectDestination = (href:string) => href === "/roadmap" ? {href:"/roadmap/projects",target:"_blank",rel:"noopener noreferrer"} : {href};
  const linkFor = (item:typeof navigation[number]) => {
    const label = navigationLabel(item);
    return <Link key={item.href} {...projectDestination(item.href)} className="cgp-nav-link" aria-label={label} title={navCollapsed ? label : undefined} aria-current={currentItem?.href === item.href ? "page" : undefined}><NavIcon href={item.href}/><span>{label}</span></Link>;
  };
  const links = items.map(linkFor);
  const ungroupedItems = items.filter(item => !item.group);
  const groupOrder = workspace === "cyber" ? ["الحوكمة", "الامتثال", "المخاطر", "العمليات السيبرانية", "الإدارة"] : [...new Set(items.map(item=>item.group).filter(Boolean))];
  const groups = groupOrder.filter(group=>items.some(item=>item.group===group));
  const activeGroup = currentItem?.group ?? "";
  const normalized = searchQuery.trim().toLowerCase();
  const navigationResults = normalized ? items.filter(item => {
    const keywords = item.href === "/cryptography" ? "NCS PQC سجل التشفير الحوسبة الكمية" : item.href === "/tasks" ? (account?.role === "control_owner" ? "التكليفات" : "التكليفات التنبيهات") : item.href === "/roadmap" ? "سجل المشاريع خارطة الطريق تحليل المحفظة" : "";
    return `${navigationLabel(item)} ${keywords}`.toLowerCase().includes(normalized);
  }).slice(0, 5) : [];
  useEffect(() => {
    const query = searchQuery.trim();
    // Cybersecurity controls have their own catalog. Keep search results within the current workspace.
    if (workspace !== "cyber" || query.length < 2) {
      const reset = window.setTimeout(() => { setControlResults([]); setSearching(false); }, 0);
      return () => window.clearTimeout(reset);
    }
    const begin = window.setTimeout(() => setSearching(true), 0);
    const timer = window.setTimeout(async () => {
      // Strip PostgREST filter separators (`,()`) and ILIKE wildcard characters (`%_`)
      // so a raw search string can't widen the match beyond the typed text.
      const escaped = query.replace(/[,%()_]/g, " ");
      const { data } = await supabase.from("controls").select("id,control_code,title_ar,frameworks!inner(is_active)").eq("frameworks.is_active",true).or(`control_code.ilike.%${escaped}%,title_ar.ilike.%${escaped}%`).order("control_code").limit(8);
      setControlResults((data ?? []) as SearchResult[]);
      setSearching(false);
    }, 220);
    return () => { window.clearTimeout(begin); window.clearTimeout(timer); };
  }, [searchQuery, workspace]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (window.location.pathname === "/roadmap/projects") return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); openSearch(); }
      if (event.key === "Escape") setSearchOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [openSearch]);
  useEffect(() => {
    if (!searchOpen) return;
    const previousFocus = searchReturnFocusRef.current;
    const dialog = searchDialogRef.current;
    searchInputRef.current?.focus();
    const containFocus = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || !dialog) return;
      const controls = Array.from(dialog.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex="0"]',
      )).filter(element => element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!first || !last) { event.preventDefault(); dialog.focus(); return; }
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault(); last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", containFocus);
    return () => {
      document.removeEventListener("keydown", containFocus);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [searchOpen]);
  async function signOut() {
    setSigningOut(true); setError("");
    const { error } = await supabase.auth.signOut();
    if (error) { setError("تعذر تسجيل الخروج. حاول مرة أخرى."); setSigningOut(false); return; }
    router.replace("/");
  }
  if (!account || wrongArea || forbidden) {
    return <main dir="rtl" className="cgp-loading-screen" role="status">جاري التحقق من صلاحيات الحساب…</main>;
  }
  if (pathname === "/roadmap/projects") return <>{children}</>;
  return <div className={`cgp-workspace ${navCollapsed?"cgp-nav-collapsed":""}`} data-workspace={workspace} dir="rtl">
    <a href="#cgp-content" className="cgp-skip" inert={searchOpen}>انتقل إلى المحتوى</a>
    <header className="cgp-topbar" inert={searchOpen}>
      <Link href={homeHref} className="cgp-brand" aria-label="مدار — الصفحة الرئيسية">
        <Image src="/madar-orbit.svg" width={46} height={46} alt="" unoptimized />
        <span>
          <strong className="madar-wordmark">مدار</strong>
          <small>{workspace === "data" ? "مؤشر نُضيء" : "منصة الحوكمة السيبرانية"}</small>
        </span>
      </Link>
      <div className="cgp-topbar-tools">
        <button type="button" className="cgp-global-search" aria-label="بحث في مدار" onClick={openSearch} aria-haspopup="dialog" aria-expanded={searchOpen} aria-controls="cgp-search-dialog"><SearchIcon /><span>بحث في مدار</span><kbd dir="ltr" aria-hidden="true">⌘K</kbd></button>
        <details className="cgp-account-menu"><summary aria-label="فتح قائمة الحساب"><span className="cgp-account-avatar" aria-hidden="true">{account?.name?.trim().slice(0, 1) || "ح"}</span><span className="cgp-account"><b>{account?.name || "حسابي"}</b><small>{account ? roleLabels[account.role] : "جاري التحقق من الحساب"}</small></span></summary><div className="cgp-account-panel"><p>{account ? roleLabels[account.role] : "جاري التحقق من الحساب"}</p><button type="button" onClick={signOut} disabled={signingOut} className="cgp-signout">{signingOut ? "جاري الخروج…" : "تسجيل الخروج"}</button></div></details>
      </div>
    </header>
    {searchOpen && <div className="cgp-search-backdrop" role="presentation" onMouseDown={()=>setSearchOpen(false)}>
      <section ref={searchDialogRef} id="cgp-search-dialog" tabIndex={-1} className="cgp-search-dialog" role="dialog" aria-modal="true" aria-labelledby="global-search-title" onMouseDown={event=>event.stopPropagation()}>
        <div className="cgp-search-title"><h2 id="global-search-title">بحث سريع</h2><button type="button" onClick={()=>setSearchOpen(false)} aria-label="إغلاق البحث">×</button></div>
        <label className="cgp-search-input"><SearchIcon /><input ref={searchInputRef} aria-label={workspace === "cyber" ? "البحث عن صفحة أو ضابط" : "البحث عن صفحة في مساحة العمل"} value={searchQuery} onChange={event=>setSearchQuery(event.target.value)} placeholder={workspace === "cyber" ? "ابحث باسم الصفحة أو رقم الضابط أو اسمه" : "ابحث باسم صفحة في مساحة العمل"} /></label>
        {searching && <p className="cgp-search-hint" role="status">جاري البحث…</p>}
        {!searching && searchQuery.trim().length < 2 && <p className="cgp-search-hint">{workspace === "cyber" ? "اكتب حرفين على الأقل للبحث في الضوابط، أو اختر صفحة من القائمة." : "اكتب اسم الصفحة للوصول السريع داخل مساحة العمل الحالية."}</p>}
        {navigationResults.length > 0 && <div className="cgp-search-section"><h3>الصفحات</h3>{navigationResults.map(item=><Link key={item.href} {...projectDestination(item.href)} onClick={()=>setSearchOpen(false)}><span>{navigationLabel(item)}</span><small>{item.group}</small></Link>)}</div>}
        {controlResults.length > 0 && <div className="cgp-search-section"><h3>الضوابط</h3>{controlResults.map(item=><Link key={item.id} href={`/controls/${item.id}`} onClick={()=>setSearchOpen(false)}><b dir="ltr">{item.control_code}</b><span>{item.title_ar}</span></Link>)}</div>}
        {!searching && searchQuery.trim().length >= 2 && !navigationResults.length && !controlResults.length && <p className="cgp-search-hint">لا توجد نتائج مطابقة ضمن صلاحياتك.</p>}
      </section>
    </div>}
    <div className="cgp-workspace-grid" inert={searchOpen}>
      <aside className="cgp-navigation"><div className="cgp-nav-head"><strong className="cgp-nav-caption">{workspace === "data" ? "حوكمة البيانات" : workspaceLabel}</strong><button type="button" onClick={()=>setNavCollapsed(v=>!v)} aria-label={navCollapsed?"توسيع القائمة":"طي القائمة"} aria-expanded={!navCollapsed}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 18l6-6-6-6"/></svg></button></div><nav aria-label="التنقل الرئيسي">{ungroupedItems.map(linkFor)}{groups.map(group => {
        const groupItems = items.filter(item => item.group === group);
        const standalone = groupItems.filter(item => !item.subgroup);
        const subgroups = [...new Set(groupItems.map(item => item.subgroup).filter(Boolean))];
        return <details className="cgp-nav-group" key={`${group}-${navCollapsed ? "collapsed" : "expanded"}`} open={navCollapsed || group === activeGroup}>
          <summary><span>{group}</span><span className="cgp-nav-group-count">{groupItems.length}</span></summary>
          {standalone.map(linkFor)}
          {subgroups.map(subgroup => <div className="cgp-nav-subgroup" key={subgroup}>
            {!navCollapsed && <span>{subgroup}</span>}
            {groupItems.filter(item => item.subgroup === subgroup).map(linkFor)}
          </div>)}
        </details>;
      })}</nav><Link href={passwordHref} className="cgp-nav-link cgp-account-link" aria-label="إعدادات كلمة المرور" title={navCollapsed ? "إعدادات كلمة المرور" : undefined} aria-current={pathname === passwordHref ? "page" : undefined}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M12 15v2m-6 4h12a2 2 0 0 0 2-2v-8H4v8a2 2 0 0 0 2 2zm1-10V8a5 5 0 0 1 10 0v3"/></svg><span>إعدادات كلمة المرور</span></Link>{workspace !== "data" && <p className="cgp-scope">{workspace === "shared" ? "مواءمة معتمدة بين الأطر دون خلط مساحات العمل." : account?.role === "control_owner" ? "تعرض المنصة الضوابط المكلف بها فقط." : "متابعة الأمن السيبراني ضمن صلاحيات حسابك."}</p>}</aside>
      <div className="cgp-page-column">
        <details key={pathname} className="cgp-mobile-navigation" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary")?.focus(); } }}><summary>القائمة <span>{current}</span></summary><nav aria-label="التنقل على الجوال">{links}<Link className="cgp-nav-link" href={passwordHref}>إعدادات كلمة المرور</Link></nav></details>
        {workspace !== "data" && (isProjectDetail ? <Suspense fallback={<nav className="cgp-breadcrumb" aria-label="مسار الصفحة"><Link href={homeHref}>الرئيسية</Link><span aria-hidden="true">/</span><span aria-current="page">تفاصيل المشروع</span></nav>}><ProjectBreadcrumb /></Suspense> : <nav className="cgp-breadcrumb" aria-label="مسار الصفحة"><Link href={homeHref}>الرئيسية</Link>{pathname !== "/" && <><span aria-hidden="true">/</span>{pathname === "/risks/new" && <><Link href="/risks">سجل المخاطر</Link><span aria-hidden="true">/</span></>}{(controlId || isProtectionRegister) && <><Link href="/controls">الضوابط</Link><span aria-hidden="true">/</span></>}{controlId && leaf !== "تفاصيل الضابط" && <><Link href={`/controls/${controlId}`}>تفاصيل الضابط</Link><span aria-hidden="true">/</span></>}<span aria-current="page">{leaf}</span></>}</nav>)}
        {error && <p role="alert" className="cgp-shell-error">{error}</p>}
        <div id="cgp-content" tabIndex={-1} className="cgp-route" data-cgp-section={activeGroup === "العمليات السيبرانية" || activeGroup === "المخاطر" ? "operations" : undefined}>{children}</div>
      </div>
    </div>
  </div>;
}

// Project identity stays in the path; the bounded origin only shapes this breadcrumb.
function ProjectBreadcrumb() {
  const context = projectReturn(useSearchParams());
  return <nav className="cgp-breadcrumb" aria-label="مسار الصفحة"><Link href="/cybersecurity">الرئيسية</Link><span aria-hidden="true">/</span><Link href={context.href}>{context.label}</Link><span aria-hidden="true">/</span><span aria-current="page">تفاصيل المشروع</span></nav>;
}
