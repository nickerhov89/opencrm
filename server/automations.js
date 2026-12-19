import {createStageRules} from './stage-rules.js';
import {syncConfig} from './amocrm-sync.js';
const parse=(text,fallback=[])=>{try{return JSON.parse(text)}catch{return fallback}};
const emailFields=['email.from','email.subject','email.mailbox'];
const events=['deal.created_or_entered','deal.created','deal.stage_entered','email.incoming'];
const actions=['assign_weighted','move_stage','create_task','add_note','set_field','create_followup_deal'];
const fields=['name','amount','source','tags','owner_id'];
const fail=message=>{throw Object.assign(new Error(message),{status:400})};
export function automationEnabled(){const config=syncConfig();return process.env.OPENCRM_AUTOMATIONS_ENABLED!=='0'&&(config.mode==='off'||config.primary==='opencrm')}
export function validateRule(body){
 if(!body||typeof body.name!=='string'||!body.name.trim()||body.name.length>120||!events.includes(body.event)||!Array.isArray(body.actions)||!body.actions.length||body.actions.length>10)fail('Укажите название, событие и от 1 до 10 действий');
 if(body.stage_id!=null&&body.stage_id!==''&&(!Number.isSafeInteger(Number(body.stage_id))||Number(body.stage_id)<1))fail('Некорректный этап');
 const conditions=body.conditions||[];if(!Array.isArray(conditions)||conditions.length>10)fail('До 10 условий');
 for(const condition of conditions){if(!condition||!(fields.includes(condition.field)||body.event==='email.incoming'&&emailFields.includes(condition.field)&&['eq','contains'].includes(condition.op)&&String(condition.value).trim()||/^field:[1-9]\d*$/.test(condition.field))||!['eq','contains','gte','lte','one_of'].includes(condition.op)||!['string','number'].includes(typeof condition.value)||String(condition.value).length>1000||['gte','lte'].includes(condition.op)&&!Number.isFinite(Number(condition.value)))fail('Некорректное условие')}
 for(const action of body.actions){
  if(action?.type==='assign_weighted'){
   if(action.prefer_related!=null&&typeof action.prefer_related!=='boolean')fail('Проверьте приоритет контакта');
   if(!Array.isArray(action.members)||!action.members.length||action.members.length>100||
     action.members.some(m=>!Number.isSafeInteger(m?.id)||m.id<1||!Number.isInteger(m.weight)||m.weight<1||m.weight>100||!validSchedule(m.schedule))||
     new Set(action.members.map(m=>m.id)).size!==action.members.length||action.related!=null&&typeof action.related!=='boolean'||
     action.from_owner!=null&&(!Number.isSafeInteger(action.from_owner)||action.from_owner<1))fail('Выберите сотрудников с весами от 1 до 100');
  }
  if(action?.immediate!=null&&typeof action.immediate!=='boolean')fail('Проверьте срок задачи');
  if(!action||!actions.includes(action.type))fail('Неизвестное действие');
  if(['create_task','add_note','create_followup_deal'].includes(action.type)&&(typeof action.text!=='string'||!action.text.trim()||action.text.length>2000))fail('Заполните текст действия');
  if(action.type==='create_task'&&action.text.length>255||action.type==='create_followup_deal'&&action.text.length>255)fail('Название: до 255 символов');
  if(!Number.isInteger(Number(action.days??0))||Number(action.days??0)<0||Number(action.days??0)>365)fail('Срок: от 0 до 365 дней');
  if(action.owner_id!=null&&(!Number.isSafeInteger(Number(action.owner_id))||Number(action.owner_id)<1))fail('Некорректный ответственный');
  if(action.type==='create_task'&&action.task_type!=null&&(typeof action.task_type!=='string'||action.task_type.length>80))fail('Некорректный тип задачи');
  if(action.type==='set_field'&&(!['source','tags','amount'].includes(action.field)||!['string','number'].includes(typeof action.value)||String(action.value).length>1000||action.field==='amount'&&(!Number.isSafeInteger(Number(action.value))||Number(action.value)<0)))fail('Поле: источник, теги или неотрицательный бюджет');
  if(action.copy_fields!=null&&typeof action.copy_fields!=='boolean'||action.link_dialogs!=null&&typeof action.link_dialogs!=='boolean'||action.trigger_tasks!=null&&typeof action.trigger_tasks!=='boolean')fail('Проверьте параметры переноса');
  if(action.include_fields!=null&&(!Array.isArray(action.include_fields)||action.include_fields.length>200||action.include_fields.some(x=>typeof x!=='string'||!x.trim()||x.length>255)))fail('Проверьте список полей');
  if(action.exclude_fields!=null&&(!Array.isArray(action.exclude_fields)||action.exclude_fields.length>100||action.exclude_fields.some(x=>typeof x!=='string'||!x.trim()||x.length>255)))fail('Проверьте исключённые поля');
  if(['move_stage','create_followup_deal'].includes(action.type)&&(!Number.isSafeInteger(Number(action.stage_id))||Number(action.stage_id)<1))fail('Выберите этап повторной сделки');
 }
 const delay=Number(body.delay_minutes??0);
 if(!Number.isInteger(delay)||delay<0||delay>525600)fail('Задержка от 0 до 525600 минут');
 return {delay_minutes:delay,name:body.name.trim(),event:body.event,conditions,actions:body.actions,enabled:body.enabled!==false,stage_id:body.stage_id?Number(body.stage_id):null};
}
const mailFieldsSql=`SELECT e.from_address AS "email.from",e.subject AS "email.subject",m.email AS "email.mailbox"
 FROM emails e JOIN mailboxes m ON m.id=e.mailbox_id WHERE e.direction='incoming' AND e.deal_id=?`;
export async function matching(db,rule,deal,eventKey){
 const conditions=parse(rule.conditions_json);
 const mail=conditions.filter(c=>emailFields.includes(c.field));
 if(mail.length){
  if(rule.event!=='email.incoming'||eventKey!=null&&!eventKey.startsWith('email:'))return false;
  const rows=eventKey==null?await db.prepare(mailFieldsSql).all(deal.id):
    await db.prepare(mailFieldsSql+' AND e.message_id=?').all(deal.id,eventKey.slice(6));
  if(!rows.some(row=>mail.every(c=>{
    const actual=String(row[c.field]||'').trim().toLowerCase(),expected=String(c.value).trim().toLowerCase();
    return c.op==='eq'?actual===expected:actual.includes(expected);
  })))return false;
 }
 for(const item of conditions){
  if(emailFields.includes(item.field))continue;
  const value=item.field.startsWith('field:')?(await db.prepare("SELECT v.value FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id WHERE f.entity_type='deal' AND v.field_id=? AND v.entity_id=?").get(Number(item.field.slice(6)),deal.id))?.value:deal[item.field];
  if(item.op==='one_of'&&!String(item.value).split('|').map(s=>s.trim()).includes(String(value??'')))return false;
  if(item.op==='eq'&&String(value??'')!==String(item.value)||item.op==='contains'&&!String(value??'').toLocaleLowerCase('ru').includes(String(item.value).toLocaleLowerCase('ru'))||item.op==='gte'&&!(Number(value)>=Number(item.value))||item.op==='lte'&&!(Number(value)<=Number(item.value)))return false;
 }return true;
}
export async function enqueueAutomation(db,dealId,event,eventKey,tasksOnly=false){
 if(!automationEnabled())return 0;
 const deal=await db.prepare('SELECT d.*,s.pipeline_id FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.id=? AND d.deleted_at IS NULL').get(dealId);if(!deal)return 0;let count=0;
 const rules=await db.prepare('SELECT * FROM automation_rules WHERE enabled=1 AND pipeline_id=? AND event IN (?,?) AND (stage_id IS NULL OR stage_id=?)').all(deal.pipeline_id,event,['deal.created','deal.stage_entered'].includes(event)?'deal.created_or_entered':event,deal.stage_id);
 for(const rule of rules){
  if(tasksOnly&&!parse(rule.actions_json).every(item=>item.type==='create_task'))continue;
  if(!await matching(db,rule,deal,eventKey))continue;count+=(await db.prepare('INSERT INTO automation_runs(rule_id,rule_version,event_key,deal_id,actions_json,next_attempt_at) VALUES (?,?,?,?,?,?) ON CONFLICT(rule_id,rule_version,event_key) DO NOTHING').run(rule.id,rule.version,eventKey,deal.id,rule.actions_json,Date.now()+Math.max(2000,rule.delay_minutes*60000))).changes}return count;
}
export async function enqueueStageAutomation(db,dealId,tasksOnly=false){
 const change=await db.prepare('SELECT id,from_stage_id FROM deal_stage_changes WHERE deal_id=? ORDER BY id DESC LIMIT 1').get(dealId);
 if(change)await enqueueAutomation(db,dealId,change.from_stage_id==null?'deal.created':'deal.stage_entered','stage:'+change.id,tasksOnly);
}
const template=(text,deal)=>String(text).replace(/\{\{(name|id|amount)\}\}/g,(_,key)=>String(deal[key]??''));
async function requireStageValues(db,stageId,id){
 const missing=await db.prepare(`SELECT f.name FROM stage_required_fields r JOIN custom_fields f ON f.id=r.field_id
 LEFT JOIN custom_field_values v ON v.field_id=r.field_id AND v.entity_id=?
 WHERE r.stage_id=? AND trim(coalesce(v.value,''))='' LIMIT 1`).get(id,stageId);
 if(missing)throw Error('Не заполнено обязательное поле «'+missing.name+'»');
}
const clock=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function validSchedule(days){
 return days==null||Array.isArray(days)&&days.length===7&&days.some(Boolean)&&days.every(day=>
  day===null||Array.isArray(day)&&day.length===2&&day.every(v=>typeof v==='string'&&clock.test(v))&&day[0]<=day[1]);
}
export function inShift(days,weekday,time){
 if(!days)return true;
 const interval=days[weekday-1];
 return !!interval&&interval[0]<=time&&time<=interval[1];
}
async function assignWeighted(db,action,deal,ruleId,instant){
 // Сериализация по очереди нужна, чтобы два воркера не видели один и тот же счётчик.
 await db.prepare('SELECT id FROM automation_rules WHERE id=? FOR UPDATE').get(ruleId);
 if(await db.prepare('SELECT 1 FROM automation_assignments WHERE deal_id=? UNION ALL SELECT 1 FROM distribution_history WHERE deal_id=? LIMIT 1').get(deal.id,deal.id))return {skipped:'already_assigned'};
 if(action.from_owner&&deal.owner_id!==action.from_owner)return {skipped:'owner_changed'};
 const zone=(await db.prepare("SELECT value FROM app_settings WHERE key='time_zone'").get())?.value||'Europe/Moscow';
 const {day_key:day,weekday,local_time}=await db.prepare(`SELECT t::date::text day_key,
   extract(isodow from t)::int weekday,to_char(t,'HH24:MI') local_time
   FROM (SELECT ?::timestamptz AT TIME ZONE ? AS t) local_clock`).get(new Date(instant).toISOString(),zone);
 const stats=await db.prepare(`SELECT u.id,count(a.deal_id) n FROM users u LEFT JOIN automation_assignments a
  ON a.owner_id=u.id AND a.rule_id=? AND a.assigned_on=?::date AND a.reason='weight' WHERE u.disabled_at IS NULL AND u.id=ANY(?::bigint[]) GROUP BY u.id`).all(ruleId,day,action.members.map(m=>m.id));
 const counts=new Map(stats.map(s=>[Number(s.id),Number(s.n)]));
 const available=action.members.filter(m=>counts.has(m.id));
 if(!available.length)throw Error('Нет доступных сотрудников в очереди');
 const active=available.filter(m=>inShift(m.schedule,weekday,local_time));
 if(!active.length)return {wait:true};
 let preferred,reason='weight';
 if(action.prefer_related){
  for(const [table,id,kind] of [['contacts',deal.contact_id,'contact'],['companies',deal.company_id,'company']]){
   if(!id)continue;
   const row=await db.prepare('SELECT owner_id FROM '+table+' WHERE id=? AND deleted_at IS NULL').get(id);
   if(active.some(m=>m.id===row?.owner_id)){preferred=row.owner_id;reason=kind;break}
  }
 }
 const score=m=>counts.get(m.id)/m.weight;
 const owner=preferred??active.sort((a,b)=>score(a)-score(b))[0].id;
 await db.prepare('INSERT INTO automation_assignments(rule_id,deal_id,owner_id,assigned_on,assigned_at,reason) VALUES (?,?,?,?::date,?::timestamptz,?)').run(ruleId,deal.id,owner,day,new Date(instant).toISOString(),reason);
 await db.prepare('UPDATE deals SET owner_id=?,updated_at=now_text() WHERE id=?').run(owner,deal.id);
 await db.prepare('UPDATE tasks SET owner_id=? WHERE deal_id=? AND completed_at IS NULL AND deleted_at IS NULL').run(owner,deal.id);
 if(action.related){
  await db.prepare('UPDATE contacts SET owner_id=? WHERE deleted_at IS NULL AND (id=? OR id IN (SELECT contact_id FROM deal_contacts WHERE deal_id=?))').run(owner,deal.contact_id,deal.id);
  await db.prepare('UPDATE companies SET owner_id=? WHERE deleted_at IS NULL AND id=?').run(owner,deal.company_id);
  await db.prepare("UPDATE deals SET owner_id=?,updated_at=now_text() WHERE deleted_at IS NULL AND id<>? AND (company_id=? OR contact_id=?) AND stage_id IN (SELECT id FROM stages WHERE kind='active')").run(owner,deal.id,deal.company_id,deal.contact_id);
 }
 return {owner_id:owner,reason};
}
async function execute(db,action,deal,ruleId,instant){
 if(action.type==='assign_weighted')return assignWeighted(db,action,deal,ruleId,instant);
 if(action.type==='move_stage'){
  const target=Number(action.stage_id);
  if(deal.stage_id===target)return {stage_id:target,unchanged:true};
  const stage=await db.prepare("SELECT id FROM stages WHERE id=? AND kind='active'").get(target);
  if(!stage)throw Error('Целевой этап недоступен');
  const reason=await createStageRules(db).transitionError(deal.stage_id,target);
  if(reason)throw Error(reason);
  await requireStageValues(db,target,deal.id);
  await db.prepare("UPDATE deals SET stage_id=?,loss_reason='',updated_at=now_text() WHERE id=?").run(target,deal.id);
  if(action.trigger_tasks)await enqueueStageAutomation(db,deal.id,true);
  return {stage_id:target};
 }
 const owner=action.owner_id?Number(action.owner_id):deal.owner_id;
 if(owner&&!await db.prepare('SELECT id FROM users WHERE id=? AND disabled_at IS NULL').get(owner))throw Error('Ответственный недоступен');
 if(action.type==='create_task'){
  // Duration is an instant offset, independent of the machine timezone.
  const zone=(await db.prepare("SELECT value FROM app_settings WHERE key='time_zone'").get())?.value||'Europe/Moscow';
  const due=action.immediate?new Date().toISOString():(await db.prepare(`SELECT to_char(timezone('UTC',(((now() AT TIME ZONE ?)::date + ?::integer) + time '23:59') AT TIME ZONE ?),'YYYY-MM-DD"T"HH24:MI:SS"Z"') value`).get(zone,Number(action.days||0),zone)).value;
  return {task_id:(await db.prepare('INSERT INTO tasks(title,task_type,due_at,deal_id,owner_id) VALUES (?,?,?,?,?)').run(template(action.text,deal),action.task_type||'Связаться',due,deal.id,owner)).lastInsertRowid};
 }
 if(action.type==='add_note')return {note_id:(await db.prepare('INSERT INTO notes(deal_id,body) VALUES (?,?)').run(deal.id,template(action.text,deal))).lastInsertRowid};
 if(action.type==='set_field'){await db.prepare(`UPDATE deals SET ${action.field}=? WHERE id=?`).run(action.field==='amount'?Number(action.value):String(action.value),deal.id);return {field:action.field}}
 const stage=await db.prepare("SELECT id FROM stages WHERE id=? AND kind='active'").get(Number(action.stage_id));if(!stage)throw Error('Этап повторной сделки недоступен');
 const created=await db.prepare('INSERT INTO deals(name,stage_id,contact_id,company_id,owner_id,amount,source,tags,description) VALUES (?,?,?,?,?,?,?,?,?)').run(template(action.text,deal),stage.id,deal.contact_id,deal.company_id,owner,deal.amount,deal.source,deal.tags,'Повторная сделка #'+deal.id);
 await db.prepare('INSERT INTO deal_contacts(deal_id,contact_id) SELECT ?,contact_id FROM deal_contacts WHERE deal_id=? ON CONFLICT DO NOTHING').run(created.lastInsertRowid,deal.id);
 if(action.copy_fields)await db.prepare(`INSERT INTO custom_field_values(field_id,entity_id,value)
  SELECT v.field_id,?,v.value FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id
  WHERE f.entity_type='deal' AND v.entity_id=? AND (?::text[] IS NULL OR f.name=ANY(?::text[])) AND NOT (lower(trim(f.name))=ANY(?::text[]))
  ON CONFLICT(field_id,entity_id) DO UPDATE SET value=excluded.value`).run(created.lastInsertRowid,deal.id,action.include_fields??null,action.include_fields??null,(action.exclude_fields||[]).map(s=>s.trim().toLowerCase()));
 await requireStageValues(db,stage.id,created.lastInsertRowid);
 if(action.link_dialogs)await db.prepare('INSERT INTO renewal_links(deal_id,source_id) VALUES (?,?)').run(created.lastInsertRowid,deal.id);
 if(action.trigger_tasks)await enqueueStageAutomation(db,created.lastInsertRowid,true);
 return {deal_id:created.lastInsertRowid};
}
export async function processAutomations(db,{now=Date.now,limit=100}={}){
 if(!automationEnabled())return 0;let processed=0;
 for(let i=0;i<limit;i++){
  let claimed;
  try{
   const worked=await db.transaction(async()=>{
    const job=await db.prepare("SELECT j.*,r.enabled,r.delay_minutes,r.version live_version FROM automation_runs j JOIN automation_rules r ON r.id=j.rule_id WHERE j.status='pending' AND j.next_attempt_at<=? AND NOT EXISTS(SELECT 1 FROM deal_distribution_queue q WHERE q.deal_id=j.deal_id) ORDER BY j.id FOR UPDATE OF j SKIP LOCKED LIMIT 1").get(now());if(!job)return false;claimed={id:job.id,index:job.next_action};
    const deal=await db.prepare('SELECT * FROM deals WHERE id=? AND deleted_at IS NULL FOR UPDATE').get(job.deal_id);
    const stageEvent=job.event_key.startsWith('stage:')&&(job.delay_minutes||parse(job.actions_json).some(a=>['assign_weighted','move_stage','create_followup_deal'].includes(a.type)));
    const stale=stageEvent&&job.next_action===0&&String((await db.prepare('SELECT id FROM deal_stage_changes WHERE deal_id=? ORDER BY id DESC LIMIT 1').get(job.deal_id))?.id)!==job.event_key.slice(6);
    const delayedRule=(job.delay_minutes||stageEvent)&&job.next_action===0?await db.prepare('SELECT * FROM automation_rules WHERE id=?').get(job.rule_id):null;
    const stillMatches=!delayedRule||deal&&(!delayedRule.stage_id||delayedRule.stage_id===deal.stage_id)&&
      await db.prepare('SELECT id FROM stages WHERE id=? AND pipeline_id=?').get(deal.stage_id,delayedRule.pipeline_id)&&await matching(db,delayedRule,deal,job.event_key);
    if(stale||!job.enabled||!deal||!stillMatches||job.next_action===0&&job.live_version!==job.rule_version){await db.prepare("UPDATE automation_runs SET status='cancelled' WHERE id=?").run(job.id);return true}
    const plan=parse(job.actions_json),results=parse(job.result_json);
    // Action and checkpoint share a transaction: a crash cannot commit only one of them.
    const action=plan[job.next_action];
    if(action.type==='create_followup_deal'&&Number(action.days)>0){const when=Date.parse(job.created_at.replace(' ','T')+'Z')+Number(action.days)*864e5;if(now()<when){await db.prepare('UPDATE automation_runs SET next_attempt_at=? WHERE id=?').run(when,job.id);return true}}
    const result=await execute(db,action,deal,job.rule_id,now());
    if(result.wait){
     await db.prepare("UPDATE automation_runs SET next_attempt_at=?,error='Ожидает начала смены' WHERE id=?").run(now()+60000,job.id);
     return true;
    }
    results.push(result);
    const next=job.next_action+1;
    await db.prepare("UPDATE automation_runs SET next_action=?,status=?,result_json=?,attempts=0,error='' WHERE id=?").run(next,next>=plan.length?'done':'pending',JSON.stringify(results),job.id);
    const changed=action.type==='move_stage'&&!result.unchanged;
    const transition=changed?await db.prepare("SELECT id FROM deal_stage_changes WHERE deal_id=? AND origin='native' AND changed_at=now_text() ORDER BY id DESC LIMIT 1").get(deal.id):null;
    await db.prepare('INSERT INTO activity(deal_id,event,stage_change_id) VALUES (?,?,?)').run(deal.id,'Робот #'+job.rule_id+': '+action.type,transition?.id??null);
    return true;
   })();if(!worked)break;processed++;
  }catch(error){if(!claimed)throw error;await db.prepare("UPDATE automation_runs SET attempts=attempts+1,status=CASE WHEN attempts>=4 THEN 'error' ELSE 'pending' END,next_attempt_at=?,error=? WHERE id=? AND status='pending' AND next_action=?").run(now()+60000,String(error.message).slice(0,500),claimed.id,claimed.index)}
 }return processed;
}
export function registerAutomations(app,db,{auth,admin,audit}){
 const view=row=>({...row,enabled:!!row.enabled,conditions:parse(row.conditions_json),actions:parse(row.actions_json)});
 const route=fn=>async(req,res,next)=>{try{await fn(req,res)}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error)}};
 app.post('/api/automation-rules/migrate-legacy',auth,admin,route(async(req,res)=>{
  const migrated=await db.transaction(async()=>{
   const rows=await db.prepare('SELECT a.*,s.pipeline_id,s.name FROM stage_automations a JOIN stages s ON s.id=a.stage_id FOR UPDATE OF a').all();
   for(const row of rows){for(const event of ['deal.created','deal.stage_entered'])await db.prepare('INSERT INTO automation_rules(name,pipeline_id,stage_id,event,actions_json,created_by) VALUES (?,?,?,?,?,?)').run('Задача: '+row.name,row.pipeline_id,row.stage_id,event,JSON.stringify([{type:'create_task',text:row.task_title,days:row.due_days,task_type:'Связаться'}]),req.user.id);await db.prepare('DELETE FROM stage_automations WHERE stage_id=?').run(row.stage_id)}return rows.length;
  })();await audit(req,'automation.legacy_migrated',{details:'Правил: '+migrated});res.json({migrated});
 }));
 app.get('/api/automation-rules',auth,admin,route(async(req,res)=>res.json({enabled:automationEnabled(),rules:(await db.prepare('SELECT * FROM automation_rules ORDER BY id').all()).map(view)})));
 const checked=async body=>{
  const rule=validateRule(body),pid=Number(body.pipeline_id);if(!Number.isSafeInteger(pid)||pid<1||!await db.prepare('SELECT id FROM pipelines WHERE id=?').get(pid))fail('Воронка не найдена');
  if(rule.stage_id&&!await db.prepare('SELECT id FROM stages WHERE id=? AND pipeline_id=?').get(rule.stage_id,pid))fail('Этап не принадлежит воронке');
  for(const condition of rule.conditions)if(condition.field.startsWith('field:')&&!await db.prepare("SELECT id FROM custom_fields WHERE id=? AND entity_type='deal'").get(Number(condition.field.slice(6))))fail('Поле условия сделки не найдено');
  for(const action of rule.actions){
   if(action.type==='assign_weighted')for(const m of action.members){
    if(!await db.prepare('SELECT id FROM users WHERE id=? AND disabled_at IS NULL').get(m.id))fail('Сотрудник очереди недоступен');
   }
   if(action.owner_id&&!await db.prepare('SELECT id FROM users WHERE id=? AND disabled_at IS NULL').get(Number(action.owner_id)))fail('Ответственный недоступен');if(['move_stage','create_followup_deal'].includes(action.type)&&!await db.prepare("SELECT id FROM stages WHERE id=? AND kind='active'").get(Number(action.stage_id)))fail('Этап повторной сделки недоступен')}
  return {rule,pid};
 };
 const insert=async(rule,pid,uid)=>(await db.prepare('INSERT INTO automation_rules(name,pipeline_id,stage_id,event,conditions_json,actions_json,enabled,created_by,delay_minutes) VALUES (?,?,?,?,?,?,?,?,?)').run(rule.name,pid,rule.stage_id,rule.event,JSON.stringify(rule.conditions),JSON.stringify(rule.actions),rule.enabled?1:0,uid,rule.delay_minutes)).lastInsertRowid;
 app.post('/api/automation-rules/import',auth,admin,route(async(req,res)=>{
  const batch=req.body?.rules;
  if(!Array.isArray(batch)||!batch.length||batch.length>100)fail('Выберите от 1 до 100 правил');
  const names=await db.transaction(async()=>{
   const seen=new Set(),result=[];
   for(const item of batch){
    const {rule,pid}=await checked({...item,enabled:false});
    const key=pid+':'+rule.name.toLowerCase();
    if(seen.has(key)||await db.prepare('SELECT id FROM automation_rules WHERE pipeline_id=? AND lower(name)=lower(?)').get(pid,rule.name))fail('Повтор названия в воронке — '+rule.name);
    seen.add(key);
    if(req.body.apply===true)await insert(rule,pid,req.user.id);
    result.push(rule.name);
   }
   return result;
  })();
  if(req.body.apply===true)await audit(req,'automation.imported',{details:'Выключенных правил — '+names.length});
  res.json({names});
 }));
 const save=async(req,res)=>{
  const {rule,pid}=await checked(req.body);
  let id=Number(req.params.id);
  if(id){if(!await db.prepare('SELECT id FROM automation_rules WHERE id=?').get(id))return res.status(404).json({error:'Правило не найдено'});await db.prepare('UPDATE automation_rules SET name=?,pipeline_id=?,stage_id=?,event=?,conditions_json=?,actions_json=?,enabled=?,delay_minutes=?,version=version+1 WHERE id=?').run(rule.name,pid,rule.stage_id,rule.event,JSON.stringify(rule.conditions),JSON.stringify(rule.actions),rule.enabled?1:0,rule.delay_minutes,id)}
  else id=await insert(rule,pid,req.user.id);
  await audit(req,'automation.saved',{target:'automation:'+id});res.json(view(await db.prepare('SELECT * FROM automation_rules WHERE id=?').get(id)));
 };
 app.post('/api/automation-rules',auth,admin,route(save));app.put('/api/automation-rules/:id',auth,admin,route(save));
 app.post('/api/automation-rules/:id/preview',auth,admin,route(async(req,res)=>{const rule=await db.prepare('SELECT * FROM automation_rules WHERE id=?').get(Number(req.params.id));if(!rule)return res.status(404).json({error:'Правило не найдено'});const deals=await db.prepare('SELECT d.* FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND s.pipeline_id=? AND (?::bigint IS NULL OR d.stage_id=?) ORDER BY d.id LIMIT 100').all(rule.pipeline_id,rule.stage_id,rule.stage_id);const matched=[];for(const deal of deals)if(await matching(db,rule,deal))matched.push({id:deal.id,name:deal.name});res.json({deals:matched,limit:100})}));
 app.get('/api/automation-assignments',auth,admin,route(async(req,res)=>{
  const days=Number(req.query.days||7);
  if(![7,30,90].includes(days))fail('Проверьте период');
  const zone=(await db.prepare("SELECT value FROM app_settings WHERE key='time_zone'").get())?.value||'Europe/Moscow';
  const scope=req.access.sql('deal','read','d');
  const rows=await db.prepare(`WITH history AS (
    SELECT rule_id,deal_id,owner_id,reason,assigned_at,assigned_on,NULL::text rule_name FROM automation_assignments
    UNION ALL
    SELECT -rule_id,deal_id,owner_id,'rotation',assigned_at,(assigned_at AT TIME ZONE ?)::date,rule_name FROM distribution_history
   ) SELECT a.rule_id,a.rule_name,a.deal_id,a.owner_id,a.reason,
   coalesce(to_char(a.assigned_at AT TIME ZONE ?,'YYYY-MM-DD HH24:MI'),a.assigned_on::text) stamp
   FROM history a JOIN deals d ON d.id=a.deal_id
   WHERE d.deleted_at IS NULL AND a.assigned_on >= (now() AT TIME ZONE ?)::date - ?::integer AND (${scope.sql})
   ORDER BY a.assigned_on DESC,a.assigned_at DESC,a.deal_id DESC`).all(zone,zone,zone,days-1,...scope.params);
  res.json({rows,zone});
 }));
 app.get('/api/automation-runs',auth,admin,route(async(req,res)=>res.json(await db.prepare('SELECT j.*,r.name rule_name,d.name deal_name FROM automation_runs j JOIN automation_rules r ON r.id=j.rule_id JOIN deals d ON d.id=j.deal_id ORDER BY j.id DESC LIMIT 100').all())));
 app.post('/api/automation-runs/:id/retry',auth,admin,route(async(req,res)=>{await db.prepare("UPDATE automation_runs SET status='pending',attempts=0,next_attempt_at=0 WHERE id=? AND status='error'").run(Number(req.params.id));await audit(req,'automation.retry',{target:'run:'+req.params.id});res.json({ok:true})}));
 if(process.env.NODE_ENV!=='test'){let busy=false;const run=async()=>{if(busy)return;busy=true;try{await processAutomations(db)}catch(error){console.error('Роботы:',error.message)}finally{busy=false}};setInterval(run,2000).unref()}
}
