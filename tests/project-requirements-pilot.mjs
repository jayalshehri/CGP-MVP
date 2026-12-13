import assert from 'node:assert/strict';
import {examples,emptyScope,suggest,makeRow,missing,copyRow,reconcile,visibleQuestions,guessScope,packs} from '../app/roadmap/_pilot/rules.ts';
for (let {scope,id} of examples){
 const rs=suggest(scope);
 console.log(id,rs.length);
 assert.equal(missing(scope).length,0);
 assert.ok(rs.length>=5);
 assert.ok(rs.every(r=>r.proof && r.why && r.accept && r.ref && r.title));
 assert.equal(new Set(rs.map(r=>r.title)).size,rs.length);
 const from={...makeRow(rs[0]),evidence:'demo',note:'a',due:'2027-10-10',state:'متحقق',reason:'n/a'};
 const c=copyRow(from);
 assert(!c.owner&&!c.due&&!c.evidence&&!c.note&&!c.reason&&c.state==='جديد');
 const d=reconcile(scope,[{...c,id:"M-copied"}]);
 assert.equal(d.length,rs.length);
 assert(guessScope(id.toUpperCase()).packs.includes(id));
}
for (let key of Object.keys(packs)){assert(suggest({...emptyScope(),packs:[key]}).length>=2)}
const e=examples[0].scope;
const t={...e,external:"لا"};
assert(!visibleQuestions(t).includes('remote'));
assert(suggest(t).length<suggest(e).length);
assert(!suggest(t).some(x=>x.why.includes("وصول خارجي")));
assert(missing(emptyScope()).length>0);
assert.equal(suggest({...e,packs:[...e.packs,"cloud","integration"]}).length,suggest(e).length);
console.log('passed');
