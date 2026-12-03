'use client';

import { formatRiyadhDateTime } from "@/lib/dates";
import GrcAuditTrail from '@/components/GrcAuditTrail';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { requireProfile } from '@/lib/auth';
import { positiveId } from '@/lib/audit-schedule';
import { WorkflowHeading } from '@/components/WorkflowUI';
import './audit.css';

type LegacyRiskEvent = { id: number; risk_id: number; event_type: string; previous_status: string | null; new_status: string | null; created_at: string };
const labels: Record<string, string> = { created: 'إنشاء خطر', updated: 'تحديث الخطر', status_changed: 'تغيير الحالة' };
const status: Record<string, string> = { open: 'مفتوح', treatment_in_progress: 'قيد المعالجة', accepted: 'مقبول', closed: 'مغلق' };

function AuditContent() {
  const controlId = positiveId(useSearchParams().get('control'));
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [riskOpen, setRiskOpen] = useState(false);
  const [items, setItems] = useState<LegacyRiskEvent[] | null>(null);
  const [riskError, setRiskError] = useState('');

  useEffect(() => {
    let current = true;
    void requireProfile(['admin', 'cybersecurity_team', "cyber_director"]).then(() => { if (current) setAuthorized(true); })
      .catch(() => { if (current) setError('سجل التدقيق متاح لمدير النظام وفريق الأمن السيبراني.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, []);
  useEffect(() => {
    if (!authorized || !riskOpen) return;
    let current = true;
    void supabase.from('cyber_risk_events').select('id,risk_id,event_type,previous_status,new_status,created_at')
      .order('created_at', { ascending: false }).limit(50).then(({ data, error }) => {
        if (!current) return;
        setRiskError(error ? 'تعذر تحميل أحداث المخاطر السابقة.' : '');
        if (!error) setItems(data ?? []);
      });
    return () => { current = false; };
  }, [authorized, riskOpen]);
  return <main className="workflow-page audit-trail-page" dir="rtl">
    <WorkflowHeading title="سجل التدقيق" description="راجع التغييرات المسجّلة في المنصة، ومن أجراها ومتى. افتح الحدث لمقارنة القيم قبل التغيير وبعده." />
    {loading && <p role="status">جارٍ تحميل سجل التدقيق…</p>}
    {error && <p className="cgp-shell-error" role="alert">{error}</p>}
    {authorized && <>
      <GrcAuditTrail full reliableRead key={controlId ?? 'all'} controlId={controlId ?? undefined} />
      {!controlId && <details className="audit-legacy" onToggle={e => setRiskOpen(e.currentTarget.open)}>
        <summary>أحداث المخاطر السابقة</summary>
        <p>أحداث من سجل المخاطر السابق. تُعرض هنا أحدث 50 نتيجة متاحة.</p>
        {riskError ? <p role="alert">{riskError}</p> : !items ? <p role="status">جارٍ تحميل أحداث المخاطر…</p>
          : !items.length ? <p>لا توجد أحداث مخاطر سابقة متاحة.</p>
          : <div className="audit-legacy-table"><table className="workflow-table"><thead><tr><th scope="col">الوقت</th><th scope="col">الخطر</th><th scope="col">الحدث</th><th scope="col">التغيير</th></tr></thead>
            <tbody>{items.map(row => <tr key={row.id}><td><time dateTime={row.created_at}>{formatRiyadhDateTime(row.created_at)}</time></td>
              <td dir="ltr">RISK-{row.risk_id}</td><td>{labels[row.event_type] ?? row.event_type}</td>
              <td>{row.previous_status ? `${status[row.previous_status] ?? row.previous_status} ← ` : ''}{status[row.new_status ?? ''] ?? row.new_status ?? '—'}</td></tr>)}</tbody>
          </table></div>}
      </details>}
    </>}
  </main>;
}
export default function AuditPage() {
  return <Suspense fallback={<main className="workflow-page" role="status">جارٍ تحميل سجل التدقيق…</main>}><AuditContent /></Suspense>;
}
