import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { archiveStream, entries, indexWorkbook, SourceUnavailable } from '../supabase/functions/audit-evidence-export/archive.ts';

const file=(over={})=>({
  controlId:1,code:'1-1-1',evidenceId:12,linkId:null,name:'تقرير.pdf',version:2,
  coverageStart:'2026-07-01',coverageEnd:'2026-09-30',reviewedAt:'2026-10-01T22:00:00Z',
  decision:'accepted',bytes:3,source:'1/qa',...over,
});
const scope=(items)=>({framework:'ECC-2-2024',from:'2026-07-01',to:'2026-09-30',mode:'audit',
  controls:[{id:1,code:'1-1-1',title:'نطاق اختبار'},{id:2,code:'1-1-2',title:'حالة نقص'}],
  missing:[{id:2,code:'1-1-2',title:'حالة نقص'}],
  excluded:[{code:'1-1-2',name:'secret-name.pdf',reason:'restricted'}],items});
const src=()=>new ReadableStream({start(out){out.enqueue(Uint8Array.from([4,5]));out.enqueue(Uint8Array.from([6]));out.close();}});

test('ZIP folders reuse shared bytes only for selected link and resolve duplicate names',async()=>{
  const s=scope([file(),file({evidenceId:13}),file({code:'1-1-2',controlId:2,linkId:707})]);
  const paths=entries(s).map(x=>x.path);
  assert.deepEqual(paths,['ECC-2-2024/1-1-1/تقرير.pdf','ECC-2-2024/1-1-1/تقرير-v2-13.pdf','ECC-2-2024/1-1-2/تقرير.pdf']);
  const zip=unzipSync(new Uint8Array(await new Response(archiveStream(s,async()=>src())).arrayBuffer()));
  for(const path of paths)assert.deepEqual([...zip[path]],[4,5,6]);
  const workbook=unzipSync(zip['فهرس وملخص التدقيق.xlsx']);
  assert.match(strFromU8(workbook['xl/worksheets/sheet1.xml']),/2026-10-02/);
  assert.ok(paths.every(path=>strFromU8(workbook['xl/worksheets/sheet1.xml']).includes(path)));
  const summary=strFromU8(workbook['xl/worksheets/sheet2.xml']);
  assert.ok(summary.includes('مقيّد للمشاركة'));
  assert.ok(!summary.includes('secret-name'));
});

test('Workbook holds arbitrary filename as literal text, with no archive traversal',()=>{
  const s=scope([file({name:'../=HYPERLINK(1).pdf'}),file({name:'CON.pdf'})]);
  const paths=entries(s);
  assert.ok(paths.every(x=>x.path.split('/').length===3&&!x.path.includes('../')));
  assert.equal(paths[1].path,'ECC-2-2024/1-1-1/_CON.pdf');
  const workbook=unzipSync(indexWorkbook(s,paths));
  const xml=strFromU8(workbook['xl/worksheets/sheet1.xml']);
  assert.match(xml,/t="inlineStr".*HYPERLINK/s);
  assert.doesNotMatch(xml,/<f[> ]/);
});

test('Missing, truncated and zero-byte sources fail the archive, never become ready',async()=>{
  for(const scenario of [
    async()=>{throw Error('missing');},
    async()=>new ReadableStream({start(out){out.enqueue(new Uint8Array([5]));out.close();}}),
    async()=>new ReadableStream({start(out){out.close();}}),
  ]){
    await assert.rejects(new Response(archiveStream(scope([file()]),scenario)).arrayBuffer(), {name:'Error',message:'SOURCE_UNAVAILABLE'});
  }
  await assert.rejects(new Response(archiveStream(scope([file()]),async()=>{throw Error('missing');})).arrayBuffer(),SourceUnavailable);
});

test('ZIP can contain the workbook only when all expected evidence is excluded',async()=>{
  const bytes=await new Response(archiveStream(scope([]),async()=>{throw Error('not called');})).arrayBuffer();
  assert.deepEqual(Object.keys(unzipSync(new Uint8Array(bytes))),['فهرس وملخص التدقيق.xlsx']);
});
