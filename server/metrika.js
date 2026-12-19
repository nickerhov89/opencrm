import {createSecretBox} from './mail.js';
import {randomUUID} from 'node:crypto';
const key='metrika_settings';
const empty={enabled:false,counter_id:'',target:'',client_field:null,fallback_field:null,yclid_field:null,stage_id:null,send_price:false,cursor:0};
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
export const metrikaHooks={fetch:(...args)=>fetch(...args)};
export async function metrikaSettings(db){const row=await db.prepare('SELECT value FROM app_settings WHERE key=?').get(key);return {...empty,...JSON.parse(row?.value||'{}')}}
export function conversionCsv(rows){return 'ClientId,Yclid,Target,DateTime,Price,Currency\n'+rows.map(r=>[r.client_id||'',r.yclid||'',r.target,r.at,r.price??'',r.price==null?'':'RUB'].join(',')).join('\n')+'\n'}
export async function collectConversions(db,settings,{fromId=settings.cursor,limit=500}={}){
 const events=await db.prepare(`SELECT c.id,c.deal_id,c.to_stage_id,c.changed_at,d.amount,d.deleted_at,s.kind,
 (SELECT value FROM custom_field_values WHERE field_id=? AND entity_id=d.id) client_id,
 (SELECT value FROM custom_field_values WHERE field_id=? AND entity_id=d.id) fallback_id,
 (SELECT value FROM custom_field_values WHERE field_id=? AND entity_id=d.id) yclid
 FROM deal_stage_changes c JOIN deals d ON d.id=c.deal_id JOIN stages s ON s.id=c.to_stage_id
 WHERE c.id>? ORDER BY c.id LIMIT ?`).all(settings.client_field,settings.fallback_field||null,settings.yclid_field,fromId,limit);
 const rows=[],skipped={no_id:0,wrong_stage:0,invalid_time:0,conflict:0};
 for(const e of events){if(e.deleted_at||(settings.stage_id?e.to_stage_id!==settings.stage_id:e.kind!=='won')){skipped.wrong_stage++;continue}
  if(/^\d{5,30}$/.test(e.client_id||'')&&/^\d{5,30}$/.test(e.fallback_id||'')&&e.client_id!==e.fallback_id){skipped.conflict++;continue}
  const client=/^\d{5,30}$/.test(e.client_id||'')?e.client_id:/^\d{5,30}$/.test(e.fallback_id||'')?e.fallback_id:'',yclid=/^\d{5,40}$/.test(e.yclid||'')?e.yclid:'';if(!client&&!yclid){skipped.no_id++;continue}
  const text=e.changed_at.replace(' ','T'),at=Math.floor(Date.parse(/Z$|[+-]\d\d:\d\d$/.test(text)?text:text+'Z')/1000);if(!Number.isFinite(at)||at>Date.now()/1000||at<(settings.activated_at||0)){skipped.invalid_time++;continue}
  rows.push({event_id:e.id,client_id:client,yclid,target:settings.target,at,price:settings.send_price?Number(e.amount):null});
 }return {rows,skipped,cursor:events.at(-1)?.id||fromId,scanned:events.length};
}
export async function prepareConversions(db){return db.transaction(async()=>{
 await db.prepare("SELECT value FROM app_settings WHERE key=? FOR UPDATE").get(key);const settings=await metrikaSettings(db);if(!settings.enabled)return {queued:0};
 const report=await collectConversions(db,settings),fresh=[];
 for(const row of report.rows){const inserted=await db.prepare('INSERT INTO metrika_events(counter_id,target,event_id) VALUES (?,?,?) ON CONFLICT DO NOTHING').run(settings.counter_id,settings.target,row.event_id);if(inserted.changes)fresh.push(row)}
 if(fresh.length)await db.prepare("INSERT INTO metrika_batches(id,counter_id,csv_body) VALUES (?,?,?)").run(randomUUID(),settings.counter_id,conversionCsv(fresh));
 await db.prepare('UPDATE app_settings SET value=? WHERE key=?').run(JSON.stringify({...settings,cursor:report.cursor}),key);return {queued:fresh.length,skipped:report.skipped};
})()}
export async function deliverConversions(db,box,{fetcher=metrikaHooks.fetch,now=Date.now}={}){
 await db.prepare("UPDATE metrika_batches SET status='unknown',error='Ответ не получен; проверьте загрузки в Метрике' WHERE status='sending' AND claimed_at<?").run(now()-60000);
 const settings=await metrikaSettings(db);if(!settings.enabled)return;
 const secret=(await db.prepare("SELECT value FROM app_settings WHERE key='metrika_secret'").get())?.value;if(!secret)return;
 const job=await db.transaction(async()=>{const row=await db.prepare("SELECT * FROM metrika_batches WHERE status='queued' AND counter_id=? AND next_attempt_at<=? ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1").get(settings.counter_id,now());if(!row)return null;await db.prepare("UPDATE metrika_batches SET status='sending',claimed_at=?,attempts=attempts+1 WHERE id=?").run(now(),row.id);return row})();if(!job)return;
 try{
  const form=new FormData();form.append('file',new Blob([job.csv_body],{type:'text/csv'}),'conversions.csv');
  const response=await fetcher('https://api-metrika.yandex.net/management/v1/counter/'+job.counter_id+'/offline_conversions/upload',{method:'POST',headers:{Authorization:'OAuth '+box.open(secret).token},body:form,redirect:'error',signal:AbortSignal.timeout(15000)});
  if(response.status===429){await db.prepare("UPDATE metrika_batches SET status=?,next_attempt_at=?,error='Лимит Метрики' WHERE id=?").run(job.attempts>=4?'error':'queued',now()+60000,job.id);return}
  if(!response.ok){await db.prepare('UPDATE metrika_batches SET status=?,error=? WHERE id=?').run(response.status>=500?'unknown':'error','Метрика HTTP '+response.status,job.id);return}
  const data=await response.json(),id=String(data.uploading?.id||'');if(!/^\d+$/.test(id))throw Error('Неизвестный ответ');
  await db.prepare("UPDATE metrika_batches SET status='accepted',upload_id=?,error='' WHERE id=?").run(id,job.id);
 }catch{await db.prepare("UPDATE metrika_batches SET status='unknown',error='Ответ не получен; проверьте загрузки в Метрике' WHERE id=?").run(job.id)}
}
export async function registerMetrika(app,db,{auth,admin,audit,secretFile}){
 await db.exec(`CREATE TABLE IF NOT EXISTS metrika_events(counter_id TEXT NOT NULL,target TEXT NOT NULL,event_id BIGINT NOT NULL,PRIMARY KEY(counter_id,target,event_id));CREATE TABLE IF NOT EXISTS metrika_batches(id TEXT PRIMARY KEY,counter_id TEXT NOT NULL,csv_body TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'queued',upload_id TEXT,attempts INTEGER NOT NULL DEFAULT 0,claimed_at BIGINT,next_attempt_at BIGINT NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL DEFAULT now_text())`);
 const box=createSecretBox(secretFile),route=fn=>async(req,res,next)=>{try{await fn(req,res)}catch(e){if(e.status)return res.status(e.status).json({error:e.message});next(e)}};
 const view=async()=>({...await metrikaSettings(db),token_set:!!(await db.prepare("SELECT value FROM app_settings WHERE key='metrika_secret'").get())?.value});
 const validateFields=async b=>{
  const fields=[b.client_field,b.fallback_field,b.yclid_field].filter(Boolean).map(Number);
  if(new Set(fields).size!==fields.length)fail('Для каждого идентификатора выберите отдельное поле');
  if(b.stage_id&&!Number.isSafeInteger(Number(b.stage_id)))fail('Проверьте этап');
  for(const id of [b.client_field,b.fallback_field,b.yclid_field].filter(Boolean))if(!Number.isSafeInteger(Number(id))||!await db.prepare("SELECT id FROM custom_fields WHERE id=? AND entity_type='deal' AND field_type='text'").get(Number(id)))fail('Выберите текстовое поле сделки');
  if(b.stage_id&&!await db.prepare('SELECT id FROM stages WHERE id=?').get(Number(b.stage_id)))fail('Этап не найден');
 };
 app.post('/api/integrations/metrika/check',auth,admin,route(async(req,res)=>{
  const b=req.body||{};
  await validateFields(b);
  const settings={...empty,client_field:Number(b.client_field)||null,fallback_field:Number(b.fallback_field)||null,yclid_field:Number(b.yclid_field)||null,stage_id:Number(b.stage_id)||null};
  const boundary=await db.prepare('SELECT id FROM deal_stage_changes ORDER BY id DESC OFFSET 500 LIMIT 1').get();
  const {rows,skipped,scanned}=await collectConversions(db,settings,{fromId:boundary?.id||0});
  res.json({scanned,skipped,eligible:rows.length,with_client:rows.filter(r=>r.client_id).length,with_yclid:rows.filter(r=>r.yclid).length});
 }));
 app.get('/api/integrations/metrika',auth,admin,route(async(_req,res)=>res.json(await view())));
 app.put('/api/integrations/metrika',auth,admin,route(async(req,res)=>{
  const b=req.body;if(typeof b.enabled!=='boolean'||typeof b.send_price!=='boolean'||b.enabled&&(!/^\d{1,12}$/.test(String(b.counter_id))||!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(b.target)||!b.client_field&&!b.fallback_field&&!b.yclid_field))fail('Укажите счётчик, цель и поле идентификатора');
  await validateFields(b);
  if(b.token&&(typeof b.token!=='string'||b.token.length>2000||/\s/.test(b.token)))fail('Некорректный OAuth-токен');
  const before=await metrikaSettings(db),oldSecret=(await db.prepare("SELECT value FROM app_settings WHERE key='metrika_secret'").get())?.value;if(b.enabled&&!b.token&&!oldSecret)fail('Укажите OAuth-токен');
  const cursor=!before.enabled&&b.enabled?Number((await db.prepare('SELECT COALESCE(MAX(id),0) n FROM deal_stage_changes').get()).n):before.cursor;
  const next={enabled:b.enabled,counter_id:String(b.counter_id||''),target:String(b.target||''),client_field:Number(b.client_field)||null,fallback_field:Number(b.fallback_field)||null,yclid_field:Number(b.yclid_field)||null,stage_id:Number(b.stage_id)||null,send_price:b.send_price,cursor,activated_at:!before.enabled&&b.enabled?Math.floor(Date.now()/1000):before.activated_at||0};
  await db.transaction(async()=>{await db.prepare('INSERT INTO app_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,JSON.stringify(next));if(b.token)await db.prepare("INSERT INTO app_settings(key,value) VALUES ('metrika_secret',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(box.seal({token:b.token}));if(before.counter_id!==next.counter_id||before.target!==next.target||!next.enabled)await db.prepare("UPDATE metrika_batches SET status='cancelled' WHERE status='queued'").run()})();await audit(req,'metrika.settings_updated');res.json(await view());
 }));
 app.post('/api/integrations/metrika/preview',auth,admin,route(async(req,res)=>{const settings=await metrikaSettings(db);res.json(await collectConversions(db,settings,{fromId:Math.max(0,Number(req.body.from_id)||0),limit:500}))}));
 app.get('/api/integrations/metrika/log',auth,admin,route(async(_req,res)=>res.json(await db.prepare('SELECT id,counter_id,status,upload_id,attempts,error,created_at FROM metrika_batches ORDER BY created_at DESC,id DESC LIMIT 100').all())));
 app.post('/api/integrations/metrika/:id/status',auth,admin,route(async(req,res)=>{const row=await db.prepare("SELECT * FROM metrika_batches WHERE id=? AND upload_id IS NOT NULL").get(req.params.id);if(!row)fail('Загрузка не найдена',404);const settings=await metrikaSettings(db);if(settings.counter_id!==row.counter_id)fail('Счётчик сменился',409);const secret=(await db.prepare("SELECT value FROM app_settings WHERE key='metrika_secret'").get())?.value;if(!secret)fail('Нет токена');const response=await metrikaHooks.fetch('https://api-metrika.yandex.net/management/v1/counter/'+row.counter_id+'/offline_conversions/uploading/'+row.upload_id,{headers:{Authorization:'OAuth '+box.open(secret).token},redirect:'error',signal:AbortSignal.timeout(15000)});if(!response.ok)fail('Метрика HTTP '+response.status,502);const data=await response.json();res.json({status:data.uploading?.status||'unknown'})}));
 if(process.env.NODE_ENV!=='test'){let running=false;const timer=setInterval(async()=>{if(running)return;running=true;try{await prepareConversions(db);await deliverConversions(db,box)}catch{console.error('Метрика: ошибка обработки очереди')}finally{running=false}},30000);timer.unref?.()}
}
