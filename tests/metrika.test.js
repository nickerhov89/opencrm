import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareConversions,deliverConversions,metrikaHooks} from '../server/metrika.js';
import {createSecretBox,secretFilePath} from '../server/mail.js';
test('Metrika: explicit activation, private-field exclusion, durable queue, no duplicate or ambiguous retry',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'crm-metrika-'));process.env.PGLITE_DIR=join(dir,'pg');process.env.UPLOAD_DIR=join(dir,'uploads');process.env.NODE_ENV='test';
 const {app,db}=await import('../server/index.js'),server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port+'/api';let cookie='';
 const call=async(path,method='GET',body,status=200)=>{const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json',Cookie:cookie},body:body===undefined?undefined:JSON.stringify(body)});const data=await r.json();assert.equal(r.status,status,JSON.stringify(data));if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return data};
 try{
  await call('/setup','POST',{name:'Админ',email:'admin@example.test',password:'test-password-123'});
  const field=await db.prepare("INSERT INTO custom_fields(entity_type,name,field_type) VALUES ('deal','ClientID','text') RETURNING id").get();
  const stages=await db.prepare('SELECT * FROM stages ORDER BY id').all(),active=stages.find(s=>s.kind==='active'),won=stages.find(s=>s.kind==='won'&&s.pipeline_id===active.pipeline_id);
  const deal=await call('/deals','POST',{name:'PRIVATE customer name',amount:12345,stage_id:active.id},201);
  await db.prepare('INSERT INTO custom_field_values(field_id,entity_id,value) VALUES (?,?,?)').run(field.id,deal.id,'123456789012345');
  const config={enabled:true,counter_id:'123456',target:'deal_won',client_field:field.id,yclid_field:null,stage_id:null,send_price:false,token:'fictional-oauth-token'};
  const saved=await call('/integrations/metrika','PUT',config);assert.equal(saved.token_set,true);assert.ok(!JSON.stringify(saved).includes(config.token));assert.equal((await prepareConversions(db)).queued,0);
  await call('/deals/'+deal.id,'PATCH',{stage_id:won.id});const prepared=await prepareConversions(db);assert.equal(prepared.queued,1);assert.equal((await prepareConversions(db)).queued,0);
  const batch=await db.prepare('SELECT * FROM metrika_batches').get();assert.ok(batch.csv_body.includes('123456789012345'));assert.ok(!batch.csv_body.includes('PRIVATE'));assert.ok(!batch.csv_body.includes('12345,RUB'));
  let sends=0;const box=createSecretBox(secretFilePath(process.env.UPLOAD_DIR));
  await deliverConversions(db,box,{fetcher:async(url,opts)=>{sends++;assert.equal(url,'https://api-metrika.yandex.net/management/v1/counter/123456/offline_conversions/upload');assert.equal(opts.headers.Authorization,'OAuth '+config.token);assert.equal(await opts.body.get('file').text(),batch.csv_body);return new Response(JSON.stringify({uploading:{id:123}}),{status:200})}});
  assert.equal((await db.prepare('SELECT status FROM metrika_batches WHERE id=?').get(batch.id)).status,'accepted');await deliverConversions(db,box,{fetcher:()=>{throw Error('must not send twice')}});assert.equal(sends,1);
  metrikaHooks.fetch=async()=>new Response(JSON.stringify({uploading:{status:'PROCESSED'}}));assert.equal((await call('/integrations/metrika/'+batch.id+'/status','POST')).status,'PROCESSED');
  await db.prepare("INSERT INTO metrika_batches(id,counter_id,csv_body) VALUES ('ambiguous','123456',?)").run(batch.csv_body);
  await deliverConversions(db,box,{fetcher:async()=>{throw Error('timeout')}});assert.equal((await db.prepare("SELECT status FROM metrika_batches WHERE id='ambiguous'").get()).status,'unknown');
  await deliverConversions(db,box,{fetcher:()=>{throw Error('must not retry unknown')}});
  await call('/users','POST',{name:'Сотрудник',email:'member@example.test',password:'test-password-123',role:'member'},201);await call('/login','POST',{email:'member@example.test',password:'test-password-123'});await call('/integrations/metrika','GET',undefined,403);
 }finally{await new Promise(r=>server.close(r));await db.close();rmSync(dir,{recursive:true,force:true})}
});
