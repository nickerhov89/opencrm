import {stageHistoryRows} from '../server/stage-history.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cohortReport} from '../server/cohort.js';
import {prepareRichMail} from '../server/rich-mail.js';
import {accountDateTimeInput,fromAccountDateTime,setAccountTimeZone} from '../src/date-time.js';
test('account time: UTC, fractional offsets and rejected DST gaps/ambiguities',()=>{
 setAccountTimeZone('Europe/Moscow');assert.equal(fromAccountDateTime('2026-12-15T10:00').toISOString(),'2026-12-15T07:00:00.000Z');assert.equal(accountDateTimeInput('2026-12-15 07:00:00'),'2026-12-15T10:00');
 setAccountTimeZone('Asia/Kathmandu');assert.equal(fromAccountDateTime('2026-12-15T10:00').toISOString(),'2026-12-15T04:15:00.000Z');
 setAccountTimeZone('America/New_York');assert.throws(()=>fromAccountDateTime('2026-03-08T02:30'),/нет/);assert.throws(()=>fromAccountDateTime('2026-11-01T01:30'),/неоднозначно/);setAccountTimeZone('Europe/Moscow');
});
test('rich mail sanitizes markup, URLs and remote images; preserves tables and plain fallback',async()=>{
 const result=await prepareRichMail('<p onclick="alert(1)">Добрый <strong>день</strong><script>alert(1)</script></p><a href="javascript:alert(1)">x</a><img src="https://tracker.test/x"><table><tr><td>Цена</td><td>10</td></tr></table>');
 const sharp=(await import('sharp')).default,png=await sharp({create:{width:2,height:2,channels:3,background:'#abc'}}).png().toBuffer();
 const embedded=await prepareRichMail('<p>Фото</p><img src="data:image/png;base64,'+png.toString('base64')+'">');
 assert.equal(embedded.files.length,1);assert.match(embedded.html,/src="cid:/);assert.equal((await sharp(embedded.files[0].bytes).metadata()).format,'png');
 assert.ok(!(await prepareRichMail('<img src="cid:private@other">')).html.includes('<img'));
 await assert.rejects(()=>prepareRichMail('<img src="data:image/png;base64,YWJj">'),/изображение/);
 assert.ok(result.html.includes('<strong>день</strong>'));assert.ok(result.html.includes('<table>'));assert.ok(!/onclick|javascript:|<script|tracker/.test(result.html));assert.match(result.text,/Добрый день/);assert.match(result.text,/Цена/);
});
test('cohort: real visits, skipped stages, re-entry, cycle and incomplete seeds',()=>{
 const stages=[{id:1,name:'Новый',kind:'active',sort_order:0,pipeline_id:1},{id:2,name:'Работа',kind:'active',sort_order:1,pipeline_id:1},{id:3,name:'Успех',kind:'won',sort_order:2,pipeline_id:1},{id:4,name:'Отказ',kind:'lost',sort_order:3,pipeline_id:1}];
 const deals=[1,2,3].map(id=>({id,created_at:'2026-01-01 00:00:00'}));
 const entry=(id,deal,to,from,day,origin='native')=>({id,deal_id:deal,to_stage_id:to,from_stage_id:from,changed_at:`2026-01-0${day} 00:00:00`,origin});
 const changes=[entry(1,1,1,null,1),entry(2,1,2,1,2),entry(3,1,3,2,3),entry(4,2,1,null,1),entry(5,2,3,1,4),entry(6,3,2,null,1,'unknown')];
 const direct={stage:2,metric:'direct',items:[]},later={stage:2,metric:'converted',items:[]};
 const extra=[...changes,entry(7,2,2,3,5)];
 cohortReport(deals,extra,stages,'2026-02-01T00:00:00Z',direct);
 cohortReport(deals,extra,stages,'2026-02-01T00:00:00Z',later);
 assert.deepEqual(direct.items.map(r=>r.id),[1]);
 assert.deepEqual(later.items.map(r=>r.id),[1,2]);
 const report=cohortReport(deals,changes,stages,'2026-02-01T00:00:00Z');assert.equal(report.cohort_size,3);assert.equal(report.won,2);assert.equal(report.stages.find(s=>s.id===2).reached,1);assert.equal(report.stages.find(s=>s.id===2).conversion,.5);assert.equal(report.cycle.average_days,2.5);assert.equal(report.cycle.median_days,2.5);assert.equal(report.coverage.complete,2);
});

test('historical mapping: strings from pg, paired deal IDs and pipeline-local won stages',()=>{
 const rows=stageHistoryRows([{id:'external',entity_id:99,created_at:1700000000,value_before:[{lead_status:{id:10,pipeline_id:1}}],value_after:[{lead_status:{id:142,pipeline_id:1}}]}],{deals:[{id:100,stage_id:11,created_at:'2023-11-01 00:00:00'},{id:50000001,stage_id:10,created_at:'2023-11-01 00:00:00'}],stages:[{id:'10',pipeline_id:'1',kind:'active'},{id:'11',pipeline_id:'1',kind:'won'},{id:'12',pipeline_id:'2',kind:'won'}],links:[{entity_type:'deal',amo_id:'99',opencrm_id:'100'}]});
 assert.equal(rows.length,2);assert.equal(rows[0].external_event_id,'amo:creation:99');assert.equal(rows[1].deal_id,100);assert.equal(rows[1].to_stage_id,11);
});
