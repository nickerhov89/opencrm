import {createHash} from 'node:crypto';
import {syncConfig} from './amocrm-sync.js';
const error=(message,status=400)=>{throw Object.assign(Error(message),{status})};
const config=kind=>kind==='contact'?{table:'contacts',column:'contact_id'}:kind==='company'?{table:'companies',column:'company_id'}:error('Выберите контакт или компанию');
export async function mergePreview(db,kind,sourceId,targetId){
 const {table,column}=config(kind);sourceId=Number(sourceId);targetId=Number(targetId);
 if(!Number.isSafeInteger(sourceId)||!Number.isSafeInteger(targetId)||sourceId<1||targetId<1||sourceId===targetId)error('Выберите две разные записи');
 const source=await db.prepare(`SELECT * FROM ${table} WHERE id=? AND deleted_at IS NULL`).get(sourceId),target=await db.prepare(`SELECT * FROM ${table} WHERE id=? AND deleted_at IS NULL`).get(targetId);if(!source||!target)error('Запись не найдена',404);
 const mapped=await db.prepare('SELECT amo_id FROM amocrm_sync_links WHERE entity_type IN (?,?) AND opencrm_id IN (?,?) LIMIT 1').get(kind,table,sourceId,targetId);
 const blocked=syncConfig().mode!=='off'||!!mapped;
 const links={deals:await db.prepare(`SELECT id FROM deals WHERE ${column}=? ORDER BY id`).all(sourceId),tasks:await db.prepare(`SELECT id FROM tasks WHERE ${column}=? ORDER BY id`).all(sourceId),notes:await db.prepare('SELECT id FROM entity_notes WHERE entity_type=? AND entity_id=? ORDER BY id').all(kind,sourceId),activity:await db.prepare('SELECT id FROM entity_activity WHERE entity_type=? AND entity_id=? ORDER BY id').all(kind,sourceId),files:await db.prepare('SELECT id FROM attachments WHERE entity_type=? AND entity_id=? ORDER BY id').all(kind,sourceId),custom_fields:await db.prepare('SELECT v.* FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id WHERE f.entity_type=? AND v.entity_id=? ORDER BY v.field_id').all(kind,sourceId)};
 if(kind==='contact')links.extra_contacts=await db.prepare('SELECT deal_id FROM deal_contacts WHERE contact_id=? ORDER BY deal_id').all(sourceId);
 else links.contacts=await db.prepare('SELECT id FROM contacts WHERE company_id=? ORDER BY id').all(sourceId);
 const conflicts=Object.keys(source).filter(key=>!['id','created_at','deleted_at','merged_into_id'].includes(key)&&source[key]&&target[key]&&String(source[key])!==String(target[key])).map(field=>({field,source:source[field],target:target[field]}));
 const snapshot={kind,source,target,links,conflicts,blocked};return {...snapshot,hash:createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')};
}
export async function mergeEntities(db,kind,sourceId,targetId,hash,userId){
 return db.transaction(async()=>{
  // Alias redirects also catch in-flight requests validated before this transaction.
  await db.prepare('LOCK TABLE contacts,companies,deals,deal_contacts,tasks,entity_notes,entity_activity,attachments,custom_field_values IN SHARE ROW EXCLUSIVE MODE').run();
  const preview=await mergePreview(db,kind,sourceId,targetId);
  if(preview.blocked)error('Слияние заблокировано: сначала согласуйте соответствия amoCRM и остановку моста',409);
  if(hash!==preview.hash)error('Данные изменились. Обновите предпросмотр.',409);
  const {table,column}=config(kind),source=preview.source,target=preview.target;
  const union=(left,right,separator=', ')=>[...new Set([left,right].flatMap(value=>String(value||'').split(/[,;\n]+/)).map(value=>value.trim()).filter(Boolean))].join(separator);
  await db.prepare(`UPDATE ${table} SET phone=?,email=?,tags=?,notes=? WHERE id=?`).run(union(target.phone,source.phone),union(target.email,source.email),union(target.tags,source.tags),[target.notes,source.notes].filter(Boolean).join('\n\n'),target.id);
  await db.prepare(`UPDATE deals SET ${column}=? WHERE ${column}=?`).run(target.id,source.id);await db.prepare(`UPDATE tasks SET ${column}=? WHERE ${column}=?`).run(target.id,source.id);
  if(kind==='contact'){await db.prepare('INSERT INTO deal_contacts(deal_id,contact_id) SELECT deal_id,? FROM deal_contacts WHERE contact_id=? ON CONFLICT DO NOTHING').run(target.id,source.id);await db.prepare('DELETE FROM deal_contacts WHERE contact_id=?').run(source.id)}
  else await db.prepare('UPDATE contacts SET company_id=? WHERE company_id=?').run(target.id,source.id);
  for(const child of ['entity_notes','entity_activity','attachments'])await db.prepare(`UPDATE ${child} SET entity_id=? WHERE entity_type=? AND entity_id=?`).run(target.id,kind,source.id);
  await db.prepare('INSERT INTO custom_field_values(field_id,entity_id,value) SELECT v.field_id,?,v.value FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id WHERE f.entity_type=? AND v.entity_id=? ON CONFLICT DO NOTHING').run(target.id,kind,source.id);
  await db.prepare('DELETE FROM custom_field_values WHERE entity_id=? AND field_id IN(SELECT id FROM custom_fields WHERE entity_type=?)').run(source.id,kind);
  await db.prepare(`UPDATE ${table} SET merged_into_id=? WHERE merged_into_id=?`).run(target.id,source.id);
  await db.prepare(`UPDATE ${table} SET merged_into_id=?,deleted_at=now_text() WHERE id=?`).run(target.id,source.id);
  await db.prepare('INSERT INTO entity_activity(entity_type,entity_id,user_id,event) VALUES (?,?,?,?)').run(kind,target.id,userId,'Объединена запись #'+source.id+' «'+source.name+'». Основные спорные поля оставлены у целевой записи; исходные значения сохранены в журнале слияния.');
  const journal=await db.prepare('INSERT INTO entity_merge_log(entity_type,source_id,target_id,before_json,user_id) VALUES (?,?,?,?,?) RETURNING id').get(kind,source.id,target.id,JSON.stringify(preview),userId);
  return {target_id:target.id,source_id:source.id,journal_id:journal.id};
 })();
}
export function registerMerge(app,db,{auth,admin,audit}){
 const route=fn=>async(req,res,next)=>{try{await fn(req,res)}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error)}};
 app.post('/api/data-quality/merge-preview',auth,admin,route(async(req,res)=>res.json(await mergePreview(db,req.body.kind,req.body.source_id,req.body.target_id))));
 app.post('/api/data-quality/merge',auth,admin,route(async(req,res)=>{if(req.body.confirmed!==true)error('Подтвердите результат предпросмотра');const result=await mergeEntities(db,req.body.kind,req.body.source_id,req.body.target_id,req.body.hash,req.user.id);await audit(req,'entity.merged',{target:req.body.kind+':'+result.target_id,details:'Источник #'+result.source_id+'; журнал #'+result.journal_id});res.json(result)}));
}
