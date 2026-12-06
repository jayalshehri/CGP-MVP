'use client';

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { officialDocuments, verdictLabel, type Recommendation, type ReviewPair } from './dcc-review';

type Pair = ReviewPair & {source_id:number; target_id:number};
type ControlText = {id:number; official_text_ar:string|null};
export function ControlComparison({row, recommendation:r}:{row:Pair; recommendation:Recommendation}) {
  const [texts,setTexts]=useState<ControlText[]|null>(null);
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    supabase.from('controls').select('id,official_text_ar').in('id',[row.source_id,row.target_id]).then(({data,error})=>{
      if(active){setTexts(data??[]);setError(Boolean(error));}
    });
    return ()=>{active=false;};
  },[row.source_id,row.target_id]);
  const documents=[
    {framework:'DCC',edition:'1:2022',code:row.source_code,id:row.source_id,page:r.dccPage},
    {framework:'ECC',edition:'2:2024',code:row.target_code,id:row.target_id,page:r.eccPage},
  ] as const;
  return <section className="cw-comparison" aria-label="مقارنة الضابطين">
    <div className="cw-pair">{documents.map(d=><div key={d.framework} className="cw-control-text">
      <h3><bdi dir="ltr">{d.framework} {d.code}</bdi></h3>
      <p>{texts?.find(t=>t.id===d.id)?.official_text_ar || (error?'تعذّر تحميل النص. افتح صفحة الهيئة أدناه.':texts?'النص متاح في وثيقة الهيئة.':'جارٍ تحميل نص الضابط…')}</p>
      <a href={officialDocuments[d.framework]+'#page='+d.page} target="_blank" rel="noreferrer">وثيقة الهيئة · <bdi dir="ltr">{d.framework}-{d.edition}</bdi> · صفحة PDF {d.page}</a>
    </div>)}</div>
    <div className="cw-analysis" data-verdict={r.verdict}><h3>التوصية المقترحة · {verdictLabel(r)}</h3>
      <p>{r.common}</p><dl><dt>حدود التغطية</dt><dd>{r.limit}</dd><dt>الدليل المقترح للمراجعة</dt><dd>{r.evidence}</dd></dl>
    </div>
  </section>;
}
