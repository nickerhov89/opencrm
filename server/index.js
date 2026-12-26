import {contactDetails,contactView,storedContactMethods} from './contact-details.js';
import {dealPage} from './deal-pages.js';
import {eventReport} from './event-report.js';
import {taskReport} from './task-report.js';
import {registerMetrika} from './metrika.js';
import {forecast,staff,breakdown} from './sales-insights.js';
import {accountRange} from './time-range.js';
import {registerMerge} from './entity-merge.js';
import {registerDataQuality} from './data-quality.js';
import sharp from 'sharp';
import {registerCohort} from './cohort.js';
import {enqueueStageAutomation,registerAutomations} from './automations.js';
import express from 'express';
import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './db.js';
import { parseCsv, quoteCsvCell } from './csv.js';
import { registerIntegrations } from './integrations.js';
import { registerMail, dealEmails, secretFilePath, emailSelect, emailView, hydrateEmails } from './mail.js';
import { initTelegram, registerTelegram, sharedTelegram } from './telegram.js';
import { registerNotifications } from './notifications.js';
import { registerReports } from './reports.js';
import { registerTeamChat, dealChat } from './team-chat.js';
import { registerDistribution, queueDistribution } from './distribution.js';
import { setting as amoSetting, syncConfig, syncLog, syncStatus, startAmoSync } from './amocrm-sync.js';
import { registerPlugins } from './plugins.js';
import { createStageRules, RuleError } from './stage-rules.js';
import {relatedTimeline} from './entity-timeline.js';
import { permissionEntities, permissionActions, normalizePermissions, noPermissions, defaultMemberPermissions, securityHeaders, createLoginLimiter, createRateLimiter, ipBucket, hashPassword, verifyPassword, newTotpSecret, verifyTotp, otpauthUrl } from './security.js';
import { accessResources, accessActions, accessScopes, normalizePolicy, validatePolicy, policyForUser, createAccess, fullPolicy } from './access-policy.js';
import {defaultDealCardFields,validDealCardFields} from '../src/deal-card-layout.js';

const app = express();
// One query may run at most DATABASE_STATEMENT_TIMEOUT_MS (default 30 s, 0 = no limit).
const statementTimeout=Number(process.env.DATABASE_STATEMENT_TIMEOUT_MS??30000);
const db = await createDb({statementTimeoutMs:Number.isFinite(statementTimeout)&&statementTimeout>=0?statementTimeout:30000});
const stageRules = createStageRules(db);
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const uploadDir = resolve(process.env.UPLOAD_DIR || resolve(root,'data/uploads'));
mkdirSync(uploadDir,{recursive:true});
app.disable('x-powered-by');
// X-Forwarded-For is honoured only when the request comes from a local or private-network address
// (nginx on the same host, Docker bridge, LAN proxy). Clients connecting directly from the internet
// cannot spoof their IP, and no configuration is needed behind a typical reverse proxy.
app.set('trust proxy',['loopback','linklocal','uniquelocal']);
// Routes must match exactly: with case-insensitive routing '/API/...' reached the handlers
// while the cross-site check below (which looked for '/api/') let it through.
app.set('case sensitive routing',true);
const isApiPath=path=>path.toLowerCase().startsWith('/api/');
const httpsOnly=process.env.NODE_ENV==='production'&&process.env.COOKIE_SECURE==='1';
app.use((req,res,next)=>{
  securityHeaders(res,{https:httpsOnly});
  if(isApiPath(req.path))res.set('Cache-Control','no-store');
  // Every state-changing request is checked, whatever its path.
  if(['GET','HEAD','OPTIONS'].includes(req.method))return next();
  const origin=req.get('origin'),referer=req.get('referer');
  const source=origin||referer;
  if(source){
    try{if(new URL(source).host!==req.get('host'))return res.status(403).json({error:'Запрос с другого сайта отклонён'})}
    catch{return res.status(403).json({error:'Неверный Origin'})}
  }
  if(['cross-site','same-site'].includes(req.get('sec-fetch-site')))return res.status(403).json({error:'Запрос с другого сайта отклонён'});
  next();
});
const standardJson=express.json({limit:'1mb'}),mailJson=express.json({limit:'22mb'}),messengerJson=express.json({limit:'14mb'});
app.use((req,res,next)=>(/^\/api\/(?:mail\/(?:send|emails\/\d+\/reply)|deals\/\d+\/emails\/\d+\/reply)\/?$/.test(req.path)?mailJson:/^\/api\/plugins\/wazzup\/messages\/\d+\/reply\/?$/.test(req.path)?messengerJson:standardJson)(req,res,next));
// Express 5 leaves req.body undefined for a request without a JSON body; handlers read fields from it,
// so an empty POST answered 500 (and wrote a stack trace to the log) instead of a validation error.
app.use((req,_res,next)=>{if(req.body===undefined)req.body={};next()});

const fail = (res, code, message) => res.status(code).json({ error: message });
const tokenHash = token => createHash('sha256').update(token).digest('hex');
const loginLimiter=createLoginLimiter();
const dummyPasswordHash=await hashPassword(randomBytes(16).toString('hex'));
const clientIp=req=>String(req.ip||req.socket?.remoteAddress||'').slice(0,64);
const audit=async (req,action,{target='',details='',userId,actor}={})=>{try{await db.prepare('INSERT INTO audit_log (user_id,actor,action,target,details,ip) VALUES (?,?,?,?,?,?)').run(userId===undefined?req?.user?.id??null:userId,String(actor??req?.user?.email??'').slice(0,254),action,String(target).slice(0,255),String(details).slice(0,2000),req?clientIp(req):'')}catch(error){console.error('Audit log:',error)}};
const purgeSecurityData=async ()=>{await db.prepare('DELETE FROM sessions WHERE expires_at<=?').run(Date.now());await db.prepare('DELETE FROM trusted_devices WHERE expires_at<=?').run(Date.now());await db.prepare("DELETE FROM audit_log WHERE created_at<datetime('now',?)").run(`-${Math.max(30,Number(process.env.AUDIT_LOG_RETENTION_DAYS)||365)} days`)};
if(process.env.NODE_ENV!=='test'){const purgeLater=()=>purgeSecurityData().catch(error=>console.error('Purge:',error.message));await purgeLater();setInterval(purgeLater,60*60*1000).unref()}
const someAsync=async(list,test)=>{for(const item of list)if(await test(item))return true;return false};
const filterAsync=async(list,test)=>{const kept=[];for(const item of list)if(await test(item))kept.push(item);return kept};
const safeDecode=value=>{try{return decodeURIComponent(value)}catch{return ''}};
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(part => {const index=part.indexOf('=');return index<0?['','']:[part.slice(0,index).trim(),safeDecode(part.slice(index+1).trim())]}).filter(([k,v]) => k && v));
const setSession = async (res, userId, req) => { const token = randomBytes(32).toString('hex'); await db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,created_at,ip,user_agent) VALUES (?,?,?,?,?,?)').run(tokenHash(token),userId,Date.now()+30*864e5,Date.now(),req?clientIp(req):'',String(req?.get('user-agent')||'').slice(0,500)); res.setHeader('Set-Cookie',`opencrm_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${httpsOnly ? '; Secure' : ''}`); return token; };
const clearSessionCookie=res=>res.setHeader('Set-Cookie',`opencrm_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${httpsOnly?'; Secure':''}`);
const revokeSessions=async (userId,exceptToken)=>(await db.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').run(userId,exceptToken?tokenHash(exceptToken):'')).changes;
const deviceTrusted=async (req,userId)=>{const token=cookies(req).opencrm_device;return !!(token&&userId&&await db.prepare('SELECT 1 FROM trusted_devices WHERE token_hash=? AND user_id=? AND expires_at>?').get(tokenHash(token),userId,Date.now()))};
const rememberDevice=async (req,res,userId)=>{
  if(await deviceTrusted(req,userId))return;
  const token=randomBytes(32).toString('hex'),ttl=180*864e5;
  await db.prepare('INSERT INTO trusted_devices (token_hash,user_id,expires_at) VALUES (?,?,?)').run(tokenHash(token),userId,Date.now()+ttl);
  await db.prepare('DELETE FROM trusted_devices WHERE user_id=? AND token_hash NOT IN (SELECT token_hash FROM trusted_devices WHERE user_id=? ORDER BY expires_at DESC LIMIT 20)').run(userId,userId);
  res.append('Set-Cookie',`opencrm_device=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${ttl/1000}${httpsOnly?'; Secure':''}`);
};
const forgetDevices=async userId=>await db.prepare('DELETE FROM trusted_devices WHERE user_id=?').run(userId);
const validNewPassword=password=>typeof password==='string'&&password.length>=10&&password.length<=1024;
const parsePermissions=raw=>{try{return JSON.parse(raw||'{}')}catch{return {}}};
const validPermissions=permissions=>permissions&&typeof permissions==='object'&&!Array.isArray(permissions)&&Object.keys(permissions).every(entity=>permissionEntities.includes(entity)&&permissions[entity]&&typeof permissions[entity]==='object'&&!Array.isArray(permissions[entity])&&Object.entries(permissions[entity]).every(([action,allowed])=>permissionActions.includes(action)&&typeof allowed==='boolean'));
// allowed() answers "may this employee do the action at all"; the record scope is enforced by the
// SQL conditions and by dealAllowed()/entityAllowed()/taskAllowed() below.
const allowed=(req,entity,action)=>req.access.policy?.[entity]?.actions?.[action]===true;
const requirePermission=(entity,action)=>(req,res,next)=>allowed(req,entity,action)?next():fail(res,403,'Нет прав на это действие');
const auth = async (req,res,next) => {
  const token = cookies(req).opencrm_session;
  const row = token && await db.prepare(`SELECT u.id,u.name,u.email,u.role,u.deal_access,u.task_access,u.contact_access,u.company_access,u.group_id,u.permissions_json,u.totp_secret,u.theme,u.phone,u.profile_note,u.email_signature,u.avatar_key,u.notification_preferences,u.access_role_id,r.name access_role_name,r.policy_json access_role_policy,r.version access_role_version FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN access_roles r ON r.id=u.access_role_id WHERE s.token_hash=? AND s.expires_at>? AND u.disabled_at IS NULL`).get(tokenHash(token),Date.now());
  if (!row) return fail(res,401,'Нужен вход в систему');
  const {permissions_json,totp_secret,access_role_policy,...user}=row;
  const policy=policyForUser({...user,permissions_json,access_role_policy});
  req.user={...user,totp_enabled:!!totp_secret,permissions:normalizePermissions(parsePermissions(permissions_json))};
  req.accessPolicy=policy;
  req.access=createAccess(req.user,policy);
  req.sessionToken=token;
  db.runAs(`user:${user.id}`,next);
};
const admin = (req,res,next) => req.user.role === 'admin' ? next() : fail(res,403,'Нужны права администратора');
const required = (v,max=255) => typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max;
const value = (v,max=1000) => typeof v === 'string' ? v.trim().slice(0,max) : '';
const int = v => Number.isSafeInteger(Number(v)) && Number(v) > 0 ? Number(v) : null;
const amount = v => Number.isSafeInteger(Number(v)) && Number(v) >= 0 ? Number(v) : null;
const lossReason = v => typeof v === 'string' && v.trim().length <= 120 ? v.trim() : null;
const stageKind = async id => (await db.prepare('SELECT kind FROM stages WHERE id=?').get(id))?.kind;
const idExists = async (table,id) => id && await db.prepare(`SELECT id FROM ${table} WHERE id=?${['contacts','companies'].includes(table)?' AND deleted_at IS NULL':''}`).get(id);
// Kept for older call sites; new SQL uses req.access.sql() so group/none/stage restrictions work too.
const ownDeals=req=>req.access.scope('deal','read')==='own';
const ownTasks=req=>req.access.scope('task','read')==='own';
const ownContacts=req=>req.access.scope('contact','read')==='own';
const ownCompanies=req=>req.access.scope('company','read')==='own';
const entityAllowed=async (req,type,id,action='read')=>{
  if(!id)return false;
  const table=type==='contact'?'contacts':'companies';
  const condition=req.access.sql(type,action,'e');
  return !!await db.prepare(`SELECT 1 FROM ${table} e WHERE e.id=? AND e.deleted_at IS NULL AND (${condition.sql})`).get(id,...condition.params);
};
const linkedEntityAllowed=async (req,contactId,companyId)=>(!contactId||await entityAllowed(req,'contact',contactId))&&(!companyId||await entityAllowed(req,'company',companyId));
const liveDeal=async id=>await db.prepare('SELECT id,owner_id FROM deals WHERE id=? AND deleted_at IS NULL').get(id);
const dealAllowed=async (req,id,action='read')=>{
  if(!id)return false;
  const condition=req.access.sql('deal',action,'d');
  return !!await db.prepare(`SELECT 1 FROM deals d WHERE d.id=? AND d.deleted_at IS NULL AND (${condition.sql})`).get(id,...condition.params);
};
const taskAllowed=async (req,task,action='read')=>{
  if(!task)return false;
  let ownerGroupId=null;
  if(req.access.scope('task',action)==='group'&&task.owner_id!=null)ownerGroupId=(await db.prepare('SELECT group_id FROM users WHERE id=?').get(task.owner_id))?.group_id??null;
  return req.access.can(action,'task',{ownerId:task.owner_id,ownerGroupId});
};
// An employee may assign a record only to an owner inside the policy's scope (own = self, group = own group).
const canAssignOwner=async (req,resource,ownerId,action='edit')=>{
  const scope=req.access.scope(resource,action);
  if(scope==='all')return true;
  if(scope==='none')return false;
  if(ownerId==null)return false;
  if(scope==='own')return Number(ownerId)===Number(req.user.id);
  if(scope==='group'){
    if(req.user.group_id==null)return false;
    const row=await db.prepare('SELECT group_id FROM users WHERE id=?').get(ownerId);
    return !!row&&Number(row.group_id)===Number(req.user.group_id);
  }
  return false;
};
// A file inherits the visibility scope of its parent entity; the file action is checked separately
// (legacy employees keep the old mapping: download = export, upload = edit, delete = delete).
// SQL condition for tasks visible to the caller. A task's own scope is checked first, then every
// linked entity (deal, contact, company) must also be readable. Callers join aliases d/c/co.
const taskReadCondition=(req,{task='t',deal='d',contact='c',company='co'}={})=>{
  const t=req.access.sql('task','read',task),d=req.access.sql('deal','read',deal),c=req.access.sql('contact','read',contact),co=req.access.sql('company','read',company);
  return {sql:`(${t.sql}) AND (${task}.deal_id IS NULL OR (${deal}.id IS NOT NULL AND (${d.sql}))) AND (${task}.contact_id IS NULL OR (${contact}.id IS NOT NULL AND (${c.sql}))) AND (${task}.company_id IS NULL OR (${company}.id IS NOT NULL AND (${co.sql})))`,params:[...t.params,...d.params,...c.params,...co.params]};
};
// Inbox leads have no owner. Employees restricted to own/group deals see only leads they raised or
// handled (group: a colleague from the same group raised or handled it).
const leadScopeSql=(req,alias='l')=>{
  const scope=req.access.scope('deal','read');
  if(scope==='all')return 'TRUE';
  if(scope==='none')return 'FALSE';
  if(scope==='own')return `(${alias}.created_by=${Number(req.user.id)} OR ${alias}.resolved_by=${Number(req.user.id)})`;
  if(scope==='group'&&req.user.group_id!=null)return `(${alias}.created_by IN (SELECT id FROM users WHERE group_id=${Number(req.user.group_id)}) OR ${alias}.resolved_by IN (SELECT id FROM users WHERE group_id=${Number(req.user.group_id)}))`;
  return 'FALSE';
};
const fileParentAllowed=async (req,action,type,id)=>{
  if(!customTables?.[type]||!id)return false;
  const row=type==='deal'
    ?await db.prepare('SELECT d.id,d.owner_id,d.stage_id,u.group_id owner_group_id FROM deals d LEFT JOIN users u ON u.id=d.owner_id WHERE d.id=? AND d.deleted_at IS NULL').get(id)
    :await db.prepare(`SELECT e.id,e.owner_id,NULL stage_id,u.group_id owner_group_id FROM ${type==='contact'?'contacts':'companies'} e LEFT JOIN users u ON u.id=e.owner_id WHERE e.id=? AND e.deleted_at IS NULL`).get(id);
  return !!row&&req.access.canFile(action,type,{ownerId:row.owner_id,ownerGroupId:row.owner_group_id,stageId:row.stage_id});
};
const taskSchedule=(input)=>{const raw=input.due_at,duration=Number(input.duration_minutes??0),allDay=input.all_day===true||input.all_day===1?1:input.all_day===false||input.all_day===0||input.all_day==null?0:null;if(allDay===null||!Number.isInteger(duration)||duration<0||duration>1440||raw!=null&&raw!==''&&(typeof raw!=='string'||raw.length>40||!Number.isFinite(Date.parse(raw)))||allDay&&(!raw||raw==='')||duration>0&&(!raw||raw===''))return null;return {due_at:raw&&raw!==''?new Date(raw).toISOString():null,duration_minutes:allDay?0:duration,all_day:allDay}};
const event = async (dealId,userId,text) => {
  // Переход и запись ленты создаются под блокировкой сделки в одной транзакции.
  if(/^Этап изменён(?: через API)?:/.test(text)){
    return db.prepare(`INSERT INTO activity(deal_id,user_id,event,stage_change_id)
      VALUES (?,?,?,(SELECT id FROM deal_stage_changes WHERE deal_id=? AND origin='native'
        AND from_stage_id IS NOT NULL AND changed_at=now_text() ORDER BY id DESC LIMIT 1))`).run(dealId,userId,text,dealId);
  }
  return db.prepare('INSERT INTO activity (deal_id,user_id,event) VALUES (?,?,?)').run(dealId,userId,text);
};
const entityEvent=async (type,id,userId,text)=>await db.prepare('INSERT INTO entity_activity (entity_type,entity_id,user_id,event) VALUES (?,?,?,?)').run(type,id,userId,text);
const entityFieldLabels={name:'Название',owner_id:'Ответственный',company_id:'Компания',position:'Должность',telegram:'Telegram',contact_methods:'Дополнительные контакты',time_zone:'Часовой пояс',website:'Сайт',address:'Адрес',phone:'Телефон',email:'Email',tags:'Теги',notes:'Примечание'};
const entityFieldValue=async (field,raw)=>{
  if(raw==null||raw==='')return '—';
  if(field==='owner_id')return (await db.prepare('SELECT name FROM users WHERE id=?').get(raw))?.name||'—';
  if(field==='company_id')return (await db.prepare('SELECT name FROM companies WHERE id=?').get(raw))?.name||'—';
  if(field==='contact_id')return (await db.prepare('SELECT name FROM contacts WHERE id=?').get(raw))?.name||'—';
  if(field==='contact_methods')return storedContactMethods(raw).map(item=>item.value).join(', ').slice(0,160)||'—';
  return String(raw).replace(/[\r\n\t]+/g,' ').slice(0,160);
};
const logEntityChanges=async (type,id,userId,old,saved)=>{
  for(const [field,label] of Object.entries(entityFieldLabels)){
    if(!(field in saved)||(field==='contact_methods'?JSON.stringify(storedContactMethods(old[field])):String(old[field]??''))===(field==='contact_methods'?JSON.stringify(saved[field]??[]):String(saved[field]??'')))continue;
    await entityEvent(type,id,userId,`Поле «${label}»: ${await entityFieldValue(field,old[field])} → ${await entityFieldValue(field,saved[field])}`);
  }
};
const dealFieldLabels={name:'Название',owner_id:'Ответственный',amount:'Бюджет',contact_id:'Контакт',company_id:'Компания',source:'Источник',tags:'Теги',description:'Описание'};
const dealFieldValue=async (field,raw)=>field==='amount'?`${new Intl.NumberFormat('ru-RU').format(Number(raw)||0)} ₽`:await entityFieldValue(field,raw);
const logDealChanges=async (id,userId,old,saved)=>{
  for(const [field,label] of Object.entries(dealFieldLabels)){
    const before=['owner_id','contact_id','company_id'].includes(field)?Number(old[field])||0:String(old[field]??'');
    const after=['owner_id','contact_id','company_id'].includes(field)?Number(saved[field])||0:String(saved[field]??'');
    if(before===after)continue;
    await event(id,userId,`Поле «${label}»: ${await dealFieldValue(field,old[field])} → ${await dealFieldValue(field,saved[field])}`);
  }
};
const parseTags=input=>{const unique=new Map();for(const raw of input.split(',')){const tag=raw.trim(),key=tag.toLocaleLowerCase('ru');if(tag&&!unique.has(key))unique.set(key,tag)}return [...unique.values()]};
const runStageAutomation=async (dealId,stageId,ownerId,userId)=>{await enqueueStageAutomation(db,dealId);const rule=await db.prepare('SELECT task_title,due_days FROM stage_automations WHERE stage_id=?').get(stageId);if(!rule)return;const dueDate=new Date();dueDate.setDate(dueDate.getDate()+rule.due_days);dueDate.setHours(23,59,0,0);await db.prepare('INSERT INTO tasks (title,task_type,due_at,deal_id,owner_id) VALUES (?,\'Связаться\',?,?,?)').run(rule.task_title,dueDate.toISOString(),dealId,ownerId||userId);await event(dealId,userId,`Автоматически создана задача «${rule.task_title}»`)};
const customTables={deal:'deals',contact:'contacts',company:'companies'};
const fieldOptions=input=>{if(!Array.isArray(input)||input.length<1||input.length>50)return null;const options=input.map(item=>typeof item==='string'?item.trim():'');if(options.some(item=>!item||item.length>120)||new Set(options.map(item=>item.toLocaleLowerCase('ru-RU'))).size!==options.length)return null;return options};
const storedOptions=field=>{try{return JSON.parse(field.options_json||'[]')}catch{return []}};
const customValueError=(field,fieldValue)=>{
  if(field.field_type==='number'&&fieldValue!==''&&!Number.isFinite(Number(fieldValue)))return 'Введите число';
  if(field.field_type==='date'&&fieldValue!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(fieldValue))return 'Введите дату';
  if(field.field_type==='url'&&fieldValue!==''&&!/^https?:\/\//i.test(fieldValue))return 'Нужен адрес с http:// или https://';
  if(field.field_type==='select'&&fieldValue!==''&&!storedOptions(field).includes(fieldValue))return 'Выберите вариант из списка';
  return null;
};
const customFieldsFor=async (type,id)=>await db.prepare('SELECT f.*,COALESCE(v.value,\'\') value FROM custom_fields f LEFT JOIN custom_field_values v ON v.field_id=f.id AND v.entity_id=? WHERE f.entity_type=? ORDER BY f.sort_order,f.id').all(id,type);
const attachmentsFor=async (type,id)=>await db.prepare('SELECT a.id,a.filename,a.mime_type,a.byte_size,a.created_at,u.name author FROM attachments a LEFT JOIN users u ON u.id=a.user_id WHERE a.entity_type=? AND a.entity_id=? ORDER BY a.id DESC').all(type,id);
const dealContactsFor=async (req,id)=>{
  const contact=req.access.sql('contact','read','c'),company=req.access.sql('company','read','co');
  const rows=await db.prepare(`SELECT c.id,c.name,c.position,c.phone,c.email,c.telegram,c.contact_methods,c.time_zone,c.company_id,co.name company_name FROM deal_contacts dc JOIN contacts c ON c.id=dc.contact_id AND c.deleted_at IS NULL AND (${contact.sql}) LEFT JOIN companies co ON co.id=c.company_id AND co.deleted_at IS NULL AND (${company.sql}) WHERE dc.deal_id=? ORDER BY (c.id=(SELECT contact_id FROM deals WHERE id=?)) DESC,dc.created_at,c.id`).all(...contact.params,...company.params,id,id);
  return Promise.all(rows.map(async row=>({...contactView(row),custom_fields:await customFieldsFor('contact',row.id)})));
};

app.get('/api/status', async (_req,res) => res.json({ setup: (await db.prepare('SELECT COUNT(*) n FROM users').get()).n === 0 }));
const publicUser=u=>({id:u.id,name:u.name,email:u.email,role:u.role,theme:u.theme||'auto',avatar_key:u.avatar_key||'',notification_preferences:u.notification_preferences||'{}',phone:u.phone||'',profile_note:u.profile_note||'',email_signature:u.email_signature||'',deal_access:u.deal_access,task_access:u.task_access,contact_access:u.contact_access,company_access:u.company_access,group_id:u.group_id,access_role_id:u.access_role_id??null,access_role_name:u.access_role_name||'',access_role_version:u.access_role_version??null,totp_enabled:!!u.totp_secret,permissions:normalizePermissions(parsePermissions(u.permissions_json)),access:policyForUser(u)});
const activeAdminCount=async ()=>(await db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin' AND disabled_at IS NULL").get()).n;
app.post('/api/setup',async (req,res) => { if ((await db.prepare('SELECT COUNT(*) n FROM users').get()).n) return fail(res,409,'Аккаунт уже создан'); const {name,email,password}=req.body; if (!required(name,120)||!required(email,254)||!email.includes('@')||!validNewPassword(password)) return fail(res,400,'Укажите имя, email и пароль от 10 символов'); const result=await db.prepare('INSERT INTO users (name,email,password_hash,role,password_changed_at) VALUES (?,?,?,?,CURRENT_TIMESTAMP)').run(name.trim(),email.trim().toLowerCase(),await hashPassword(password),'admin'); await setSession(res,result.lastInsertRowid,req); await audit(req,'auth.setup',{userId:result.lastInsertRowid,actor:email.trim().toLowerCase(),target:`user:${result.lastInsertRowid}`}); res.json(publicUser(await db.prepare('SELECT * FROM users WHERE id=?').get(result.lastInsertRowid))); });
app.post('/api/login',async (req,res) => {
  const email=value(req.body?.email,254).toLowerCase(),ip=clientIp(req),password=req.body?.password,code=typeof req.body?.code==='string'?req.body.code.replace(/\s+/g,''):'';
  const u=email?await db.prepare('SELECT u.*,r.name access_role_name,r.policy_json access_role_policy,r.version access_role_version FROM users u LEFT JOIN access_roles r ON r.id=u.access_role_id WHERE u.email=?').get(email):null;
  const retry=loginLimiter.blocked(ip,email,{trusted:await deviceTrusted(req,u?.id)});
  if(retry){res.set('Retry-After',String(retry));await audit(req,'auth.login_blocked',{userId:null,actor:email});return fail(res,429,'Слишком много попыток входа. Повторите позже')}
  // A dummy hash keeps the response time the same whether or not the email exists.
  const passwordOk=typeof password==='string'&&password.length<=1024&&await verifyPassword(password,u?.password_hash||dummyPasswordHash)&&!!u;
  if(!passwordOk||u.disabled_at){loginLimiter.fail(ip,email);await audit(req,'auth.login_failed',{userId:u?.id??null,actor:email,details:u?.disabled_at&&passwordOk?'Учётная запись отключена':'Неверный пароль'});return fail(res,401,'Неверный email или пароль')}
  if(u.totp_secret){
    if(!code)return res.status(401).json({error:'Введите код из приложения-аутентификатора',totp_required:true});
    const step=verifyTotp(u.totp_secret,code,{lastCounter:u.totp_last_counter});
    if(step===null){loginLimiter.fail(ip,email);await audit(req,'auth.login_failed',{userId:u.id,actor:email,details:'Неверный код 2FA'});return res.status(401).json({error:'Неверный код подтверждения',totp_required:true})}
    await db.prepare('UPDATE users SET totp_last_counter=? WHERE id=?').run(step,u.id);
  }
  loginLimiter.success(ip,email);await setSession(res,u.id,req);await rememberDevice(req,res,u.id);await audit(req,'auth.login',{userId:u.id,actor:u.email});res.json(publicUser(u));
});
app.post('/api/logout',auth,async (req,res) => { await db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(req.sessionToken)); await audit(req,'auth.logout'); clearSessionCookie(res); res.json({ok:true}); });
app.get('/api/me',auth,(req,res) => res.json({...req.user,access:req.accessPolicy}));
app.put('/api/me/avatar',auth,async(req,res)=>{
  const content=req.body.content;if(typeof content!=='string'||content.length>750000||!/^[A-Za-z0-9+/]+={0,2}$/.test(content))return fail(res,400,'Изображение до 512 КБ');
  let bytes;try{const input=Buffer.from(content,'base64');if(input.length>512*1024||input.toString('base64')!==content)return fail(res,400,'Фото до 512 КБ');const image=sharp(input,{limitInputPixels:10000000});const metadata=await image.metadata();if(!['png','jpeg','webp'].includes(metadata.format))return fail(res,400,'Фото: PNG, JPEG или WebP');bytes=await image.rotate().resize(128,128,{fit:'cover'}).webp().toBuffer()}catch{return fail(res,400,'Не удалось прочитать изображение')}
  const key='avatar-'+randomBytes(24).toString('hex');writeFileSync(resolve(uploadDir,key),bytes,{flag:'wx',mode:0o600});
  try{await db.prepare('UPDATE users SET avatar_key=? WHERE id=?').run(key,req.user.id)}catch(error){unlinkSync(resolve(uploadDir,key));throw error}
  if(/^avatar-[a-f0-9]{48}$/.test(req.user.avatar_key)){try{unlinkSync(resolve(uploadDir,req.user.avatar_key))}catch{}}
  await audit(req,'profile.avatar_updated');res.json({avatar_key:key});
});
app.get('/api/me/avatar',auth,async(req,res)=>{if(!/^avatar-[a-f0-9]{48}$/.test(req.user.avatar_key))return fail(res,404,'Фото не установлено');res.type('image/webp').sendFile(resolve(uploadDir,req.user.avatar_key))});
app.put('/api/me/notification-preferences',auth,async(req,res)=>{
  const body=req.body,types=['task_due','task_overdue','email','chat','lead'];
  if(!body||types.some(key=>typeof body[key]!=='boolean')||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.quiet_from)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(body.quiet_to))return fail(res,400,'Проверьте типы уведомлений и время');
  const reminder=body.reminder_minutes===undefined?60:body.reminder_minutes;
  if(![5,10,15,30,60,120,1440].includes(reminder))return fail(res,400,'Проверьте интервал напоминания');
  const saved=Object.fromEntries([['reminder_minutes',reminder],...types.map(key=>[key,body[key]]),['quiet_from',body.quiet_from],['quiet_to',body.quiet_to]]);
  await db.prepare('UPDATE users SET notification_preferences=? WHERE id=?').run(JSON.stringify(saved),req.user.id);res.json({notification_preferences:JSON.stringify(saved)});
});
app.get('/api/pipelines/:id/view-preferences',auth,async(req,res)=>res.json(await db.prepare('SELECT sort_key,direction,density,task_visibility FROM deal_view_preferences WHERE user_id=? AND pipeline_id=?').get(req.user.id,int(req.params.id))||{sort_key:'updated',direction:'desc',density:'comfortable',task_visibility:'all'}));
app.put('/api/pipelines/:id/view-preferences',auth,async(req,res)=>{
  const pid=int(req.params.id),{sort_key,direction,density,task_visibility}=req.body;
  if(!['updated','created','amount','name'].includes(sort_key)||!['asc','desc'].includes(direction)||!['compact','comfortable'].includes(density)||!['all','urgent','none'].includes(task_visibility)||!await idExists('pipelines',pid))return fail(res,400,'Проверьте параметры вида');
  await db.prepare('INSERT INTO deal_view_preferences(user_id,pipeline_id,sort_key,direction,density,task_visibility) VALUES (?,?,?,?,?,?) ON CONFLICT(user_id,pipeline_id) DO UPDATE SET sort_key=excluded.sort_key,direction=excluded.direction,density=excluded.density,task_visibility=excluded.task_visibility').run(req.user.id,pid,sort_key,direction,density,task_visibility);res.json({sort_key,direction,density,task_visibility});
});
app.patch('/api/me/profile',auth,async(req,res)=>{
  const {name,phone='',profile_note='',email_signature=''}=req.body;
  if(!required(name,120)||typeof phone!=='string'||phone.length>80||typeof profile_note!=='string'||profile_note.length>2000||typeof email_signature!=='string'||email_signature.length>5000)return fail(res,400,'Проверьте имя, телефон, примечание и подпись');
  const profile={name:name.trim(),phone:phone.trim(),profile_note:profile_note.trim(),email_signature:email_signature.trim()};
  await db.prepare('UPDATE users SET name=?,phone=?,profile_note=?,email_signature=? WHERE id=?').run(profile.name,profile.phone,profile.profile_note,profile.email_signature,req.user.id);
  await audit(req,'profile.updated',{target:`user:${req.user.id}`});res.json(profile);
});
app.put('/api/me/theme',auth,async (req,res)=>{const theme=req.body?.theme;if(!['auto','light','dark'].includes(theme))return fail(res,400,'Тема: auto, light или dark');await db.prepare('UPDATE users SET theme=? WHERE id=?').run(theme,req.user.id);res.json({theme})});
const currentUserRow=async req=>await db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
const confirmIdentity=async (req,row,{requireCode=true,password=req.body?.current_password,code=req.body?.code}={})=>{
  if(typeof password!=='string'||password.length>1024||!await verifyPassword(password,row.password_hash))return 'Неверный текущий пароль';
  if(requireCode&&row.totp_secret){const step=verifyTotp(row.totp_secret,String(code||'').replace(/\s+/g,''),{lastCounter:row.totp_last_counter});if(step===null)return 'Неверный код подтверждения';await db.prepare('UPDATE users SET totp_last_counter=? WHERE id=?').run(step,row.id)}
  return null;
};
const identityLimited=(req,res)=>{const retry=loginLimiter.blocked(clientIp(req),req.user.email,{trusted:true});if(retry){res.set('Retry-After',String(retry));fail(res,429,'Слишком много попыток. Повторите позже');return true}return false};
// Installing plugin code gives it the whole server, so a stolen session alone is not enough: the request
// carries the current password (X-Confirm-Password, URI-encoded) and, with 2FA on, a code (X-Confirm-Code).
// Returns null, or {status,error}. Failures count towards the sign-in limits.
const confirmDangerousAction=async req=>{
  const retry=loginLimiter.blocked(clientIp(req),req.user.email,{trusted:true});
  if(retry)return {status:429,error:'Слишком много попыток. Повторите позже'};
  let password;try{password=decodeURIComponent(String(req.get('x-confirm-password')||''))}catch{password=''}
  const problem=await confirmIdentity(req,await currentUserRow(req),{password,code:req.get('x-confirm-code')||''});
  if(!problem)return null;
  loginLimiter.fail(clientIp(req),req.user.email);
  await audit(req,'auth.confirm_failed',{details:problem});
  return {status:403,error:`${problem}. Подтвердите действие паролем${req.user.totp_enabled?' и кодом 2FA':''}`};
};
app.post('/api/me/password',auth,async (req,res)=>{
  if(identityLimited(req,res))return;
  const row=await currentUserRow(req),problem=await confirmIdentity(req,row);
  if(problem){loginLimiter.fail(clientIp(req),req.user.email);await audit(req,'auth.password_change_failed',{details:problem});return fail(res,403,problem)}
  if(!validNewPassword(req.body.new_password))return fail(res,400,'Новый пароль должен быть от 10 до 1024 символов');
  if(await verifyPassword(req.body.new_password,row.password_hash))return fail(res,400,'Новый пароль совпадает с текущим');
  await db.prepare('UPDATE users SET password_hash=?,password_changed_at=CURRENT_TIMESTAMP WHERE id=?').run(await hashPassword(req.body.new_password),row.id);
  const revoked=await revokeSessions(row.id,req.sessionToken);
  await audit(req,'auth.password_changed',{target:`user:${row.id}`,details:`Завершено других сеансов: ${revoked}`});
  res.json({ok:true,revoked_sessions:revoked});
});
app.post('/api/me/sessions/revoke-others',auth,async (req,res)=>{const revoked=await revokeSessions(req.user.id,req.sessionToken);await audit(req,'auth.sessions_revoked',{target:`user:${req.user.id}`,details:`Завершено сеансов: ${revoked}`});res.json({ok:true,revoked_sessions:revoked})});
app.get('/api/me/sessions',auth,async(req,res)=>{
  const rows=await db.prepare('SELECT id,ip,user_agent,created_at,expires_at,token_hash FROM sessions WHERE user_id=? AND expires_at>? ORDER BY created_at DESC').all(req.user.id,Date.now());
  res.json({active:rows.length,items:rows.map(({token_hash,...row})=>({...row,current:token_hash===tokenHash(req.sessionToken)}))});
});
app.delete('/api/me/sessions/:sessionId',auth,async(req,res)=>{
  const row=await db.prepare('SELECT id,token_hash FROM sessions WHERE id=? AND user_id=?').get(req.params.sessionId,req.user.id);
  if(!row)return fail(res,404,'Сеанс не найден');if(row.token_hash===tokenHash(req.sessionToken))return fail(res,400,'Для текущего сеанса используйте выход из аккаунта');
  await db.prepare('DELETE FROM sessions WHERE id=? AND user_id=?').run(row.id,req.user.id);await audit(req,'auth.session_revoked',{target:`session:${row.id}`});res.json({ok:true});
});
app.post('/api/me/2fa/setup',auth,async (req,res)=>{
  if(identityLimited(req,res))return;
  const row=await currentUserRow(req);
  if(row.totp_secret)return fail(res,409,'Двухфакторная защита уже включена');
  const problem=await confirmIdentity(req,row,{requireCode:false});
  if(problem){loginLimiter.fail(clientIp(req),req.user.email);return fail(res,403,problem)}
  const secret=newTotpSecret();
  await db.prepare('UPDATE users SET totp_pending_secret=? WHERE id=?').run(secret,row.id);
  res.json({secret,otpauth_url:otpauthUrl(secret,row.email,(await db.prepare("SELECT value FROM app_settings WHERE key='name'").get())?.value||'OpenCRM')});
});
app.post('/api/me/2fa/enable',auth,async (req,res)=>{
  if(identityLimited(req,res))return;
  const row=await currentUserRow(req);
  if(row.totp_secret)return fail(res,409,'Двухфакторная защита уже включена');
  if(!row.totp_pending_secret)return fail(res,400,'Сначала получите секрет для приложения');
  const step=verifyTotp(row.totp_pending_secret,String(req.body?.code||'').replace(/\s+/g,''));
  if(step===null){loginLimiter.fail(clientIp(req),req.user.email);return fail(res,400,'Код не подошёл. Проверьте время на телефоне и попробуйте ещё раз')}
  await db.prepare('UPDATE users SET totp_secret=totp_pending_secret,totp_pending_secret=NULL,totp_last_counter=? WHERE id=?').run(step,row.id);
  const revoked=await revokeSessions(row.id,req.sessionToken);
  await audit(req,'auth.2fa_enabled',{target:`user:${row.id}`});
  res.json({ok:true,totp_enabled:true,revoked_sessions:revoked});
});
app.post('/api/me/2fa/disable',auth,async (req,res)=>{
  if(identityLimited(req,res))return;
  const row=await currentUserRow(req);
  if(!row.totp_secret)return fail(res,409,'Двухфакторная защита не включена');
  const problem=await confirmIdentity(req,row);
  if(problem){loginLimiter.fail(clientIp(req),req.user.email);return fail(res,403,problem)}
  await db.prepare('UPDATE users SET totp_secret=NULL,totp_pending_secret=NULL,totp_last_counter=-1 WHERE id=?').run(row.id);
  await audit(req,'auth.2fa_disabled',{target:`user:${row.id}`});
  res.json({ok:true,totp_enabled:false});
});
app.get('/api/search',auth,async (req,res)=>{
  const page=Math.max(0,Math.min(100000,parseInt(req.query.page,10)||0));
  const q=value(req.query.q,120);
  if(q.length<2)return res.json({deals:[],contacts:[],companies:[]});
  const exactId=/^#?\d+$/.test(q)?q.replace(/^#/,''):'';
  const dealRead=req.access.sql('deal','read','d'),contactRead=req.access.sql('contact','read','c'),companyRead=req.access.sql('company','read','co'),linkedRead=req.access.sql('contact','read','linked'),contactCompanyRead=req.access.sql('company','read','co');
  const deals=await db.prepare(`SELECT d.id,d.name,d.amount,p.name pipeline_name,s.name stage_name,c.name contact_name,co.name company_name
    FROM deals d JOIN stages s ON s.id=d.stage_id JOIN pipelines p ON p.id=s.pipeline_id
    LEFT JOIN contacts c ON c.id=d.contact_id AND c.deleted_at IS NULL AND (${contactRead.sql})
    LEFT JOIN companies co ON co.id=d.company_id AND co.deleted_at IS NULL AND (${companyRead.sql})
    WHERE d.deleted_at IS NULL AND (${dealRead.sql})
      AND (d.id::text=? OR contains_search(d.name,?) OR contains_search(d.source,?) OR contains_search(d.tags,?) OR contains_search(c.name,?) OR contains_search(c.phone,?) OR contains_search(c.email,?)
        OR contains_search(co.name,?) OR contains_search(co.phone,?) OR contains_search(co.email,?)
        OR EXISTS(SELECT 1 FROM deal_contacts dc JOIN contacts linked ON linked.id=dc.contact_id AND linked.deleted_at IS NULL AND (${linkedRead.sql})
          WHERE dc.deal_id=d.id AND (contains_search(linked.name,?) OR contains_search(linked.phone,?) OR contains_search(linked.email,?)))
        OR EXISTS(SELECT 1 FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id AND f.entity_type='deal'
          WHERE v.entity_id=d.id AND contains_search(v.value,?)))
    ORDER BY (d.id::text=?) DESC,d.updated_at DESC,d.id DESC LIMIT 8 OFFSET ${page*8}`).all(...contactRead.params,...companyRead.params,...dealRead.params,exactId,...Array(9).fill(q),...linkedRead.params,...Array(4).fill(q),exactId);
  const contacts=await db.prepare(`SELECT c.id,c.name,c.position,c.phone,c.email,co.name company_name FROM contacts c
    LEFT JOIN companies co ON co.id=c.company_id AND co.deleted_at IS NULL AND (${contactCompanyRead.sql})
    WHERE c.deleted_at IS NULL AND (${contactRead.sql}) AND (c.id::text=? OR contains_search(c.name,?) OR contains_search(c.phone,?) OR contains_search(c.email,?) OR contains_search(c.tags,?) OR contains_search(co.name,?)
      OR EXISTS(SELECT 1 FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id AND f.entity_type='contact'
        WHERE v.entity_id=c.id AND contains_search(v.value,?)))
    ORDER BY (c.id::text=?) DESC,c.name COLLATE NOCASE,c.id LIMIT 8 OFFSET ${page*8}`).all(...contactCompanyRead.params,...contactRead.params,exactId,...Array(6).fill(q),exactId);
  const companies=await db.prepare(`SELECT co.id,co.name,co.phone,co.email,co.website FROM companies co
    WHERE co.deleted_at IS NULL AND (${companyRead.sql}) AND (co.id::text=? OR contains_search(co.name,?) OR contains_search(co.phone,?) OR contains_search(co.email,?) OR contains_search(co.tags,?)
      OR EXISTS(SELECT 1 FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id AND f.entity_type='company'
        WHERE v.entity_id=co.id AND contains_search(v.value,?)))
    ORDER BY (co.id::text=?) DESC,co.name COLLATE NOCASE,co.id LIMIT 8 OFFSET ${page*8}`).all(...companyRead.params,exactId,...Array(5).fill(q),exactId);

  if(req.query.include_tasks!=='1')return res.json({deals,contacts,companies});
  const scope=taskReadCondition(req);
  const tasks=await db.prepare(`SELECT t.id,t.title AS name,t.completed_at,t.task_type,d.name deal_name
    FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id AND d.deleted_at IS NULL
    LEFT JOIN contacts c ON c.id=t.contact_id AND c.deleted_at IS NULL
    LEFT JOIN companies co ON co.id=t.company_id AND co.deleted_at IS NULL
    WHERE t.deleted_at IS NULL AND (${scope.sql}) AND (t.id::text=? OR contains_search(t.title,?)
      OR contains_search(t.description,?) OR contains_search(t.completion_result,?) OR contains_search(d.name,?))
    ORDER BY (t.id::text=?) DESC,(t.completed_at IS NULL) DESC,t.id DESC LIMIT 8 OFFSET ${page*8}`)
    .all(...scope.params,exactId,q,q,q,q,exactId);
  res.json({deals,contacts,companies,tasks});
});
const dealCardCustomIds=async ()=>(await db.prepare("SELECT id FROM custom_fields WHERE entity_type='deal'").all()).map(row=>row.id);
app.get('/api/pipelines/:id/card-layout',auth,async (req,res)=>{
  const id=int(req.params.id);
  if(!await idExists('pipelines',id))return fail(res,404,'Воронка не найдена');
  const saved=await db.prepare('SELECT fields_json,show_avatar FROM deal_card_layouts WHERE pipeline_id=?').get(id);
  let fields=defaultDealCardFields;
  if(saved){try{const parsed=JSON.parse(saved.fields_json);if(validDealCardFields(parsed,await dealCardCustomIds()))fields=parsed}catch{}}
  res.json({pipeline_id:id,fields,show_avatar:saved?!!saved.show_avatar:true});
});
app.put('/api/pipelines/:id/card-layout',auth,admin,async (req,res)=>{
  const id=int(req.params.id),fields=req.body?.fields,showAvatar=req.body?.show_avatar??true;
  if(!await idExists('pipelines',id))return fail(res,404,'Воронка не найдена');
  if(!validDealCardFields(fields,await dealCardCustomIds()))return fail(res,400,'Выберите от одного до семи полей сделки');
  if(typeof showAvatar!=='boolean')return fail(res,400,'Проверьте отображение аватара');
  await db.prepare('INSERT INTO deal_card_layouts (pipeline_id,fields_json,show_avatar) VALUES (?,?,?) ON CONFLICT(pipeline_id) DO UPDATE SET fields_json=excluded.fields_json,show_avatar=excluded.show_avatar').run(id,JSON.stringify(fields),showAvatar?1:0);
  res.json({pipeline_id:id,fields,show_avatar:showAvatar});
});
const additionalFilterKeys=['fieldMode','tagMode','excludeTags','field','fieldValue','closedFrom','closedTo'];
const dealFilterKeys=['preset','name','owner','source','tag','stageIds','amountFrom','amountTo','createdFrom','createdTo'];
const validDealFilter=input=>{
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>key!=='fieldRules'&&!dealFilterKeys.includes(key)&&!additionalFilterKeys.includes(key)))return false;
  const scalar=key=>typeof input[key]==='string'&&input[key].length<=255;
  if(dealFilterKeys.filter(key=>key!=='stageIds').some(key=>!scalar(key)))return false;
  if(!['','open','mine','won','lost','noTasks','overdue'].includes(input.preset))return false;
  if(!Array.isArray(input.stageIds)||input.stageIds.length>100||input.stageIds.some(id=>!int(id)))return false;
  if(input.owner&&input.owner.split(',').some(id=>id!=='none'&&!int(id)))return false;
  if(additionalFilterKeys.some(key=>input[key]!=null&&!scalar(key)))return false;
  if(input.field&&!int(input.field))return false;
  if(input.fieldMode&&!['empty','filled','contains','equals'].includes(input.fieldMode))return false;
  if(input.fieldRules!==undefined&&(!Array.isArray(input.fieldRules)||input.fieldRules.length>9||input.fieldRules.some(r=>
    !r||typeof r.field!=='string'||(r.field&&!int(r.field))||!['contains','equals','empty','filled'].includes(r.mode)||
    typeof r.value!=='string'||r.value.length>255||Object.keys(r).some(k=>!['field','mode','value'].includes(k)))))return false;
  if(['closedFrom','closedTo'].some(k=>input[k]&&!/^\d{4}-\d{2}-\d{2}$/.test(input[k])))return false;
  if(['amountFrom','amountTo'].some(key=>input[key]!==''&&(amount(input[key])===null||Number(input[key])>1e12)))return false;
  return ['createdFrom','createdTo'].every(key=>input[key]===''||/^\d{4}-\d{2}-\d{2}$/.test(input[key]));
};
app.get('/api/me/lists',auth,async(req,res)=>{
  res.json(await db.prepare('SELECT id,name,revision FROM personal_lists WHERE user_id=? ORDER BY lower(name)').all(req.user.id));
});
app.get('/api/me/lists/:id',auth,async(req,res)=>{
  const row=await db.prepare('SELECT id,name,revision,data_json FROM personal_lists WHERE user_id=? AND id=?').get(req.user.id,int(req.params.id));
  if(!row)return fail(res,404,'Список не найден');
  const {data_json,...info}=row;
  res.json({...info,...JSON.parse(data_json)});
});
app.post('/api/me/lists',auth,async(req,res)=>{
  const {id,revision,name,columns,rows}=req.body||{};
  const title=v=>typeof v==='string'&&v.trim()&&v.length<=80;
  if(!title(name)||!Array.isArray(columns)||!columns.length||columns.length>20||!columns.every(title)||
    new Set(columns.map(c=>c.trim().toLowerCase())).size!==columns.length||
    !Array.isArray(rows)||rows.length>1000||rows.some(r=>!Array.isArray(r)||r.length!==columns.length||
      r.some(v=>typeof v!=='string'||v.length>2000)||!r[0].trim()))return fail(res,400,'Проверьте название, уникальность столбцов и первую ячейку каждой строки');
  const json=JSON.stringify({columns:columns.map(c=>c.trim()),rows});
  try{
    const row=id==null
      ?await db.prepare('INSERT INTO personal_lists(user_id,name,data_json) VALUES (?,?,?) RETURNING id,revision').get(req.user.id,name.trim(),json)
      :await db.prepare('UPDATE personal_lists SET name=?,data_json=?,revision=revision+1 WHERE user_id=? AND id=? AND revision=? RETURNING id,revision').get(name.trim(),json,req.user.id,int(id),int(revision));
    if(!row)return fail(res,409,'Список изменился. Обновите страницу перед сохранением');
    res.json(row);
  }catch(e){if(e.code==='23505')return fail(res,409,'Список с таким названием уже существует');throw e}
});
app.delete('/api/me/lists/:id',auth,async(req,res)=>{
  const result=await db.prepare('DELETE FROM personal_lists WHERE user_id=? AND id=? AND revision=?').run(req.user.id,int(req.params.id),int(req.query.revision));
  if(!result.changes)return fail(res,409,'Обновите список перед удалением');
  res.json({ok:true});
});
app.get('/api/me/deal-filters',auth,async (req,res)=>res.json((await db.prepare('SELECT id,name,filter_json,created_at FROM deal_saved_filters WHERE user_id=? ORDER BY name COLLATE NOCASE,id').all(req.user.id)).map(({filter_json,...row})=>({...row,filter:JSON.parse(filter_json)}))));
app.post('/api/me/deal-filters',auth,async (req,res)=>{
  const name=value(req.body.name,80),filter=req.body.filter;
  if(!required(req.body.name,80)||!validDealFilter(filter))return fail(res,400,'Проверьте название и условия фильтра');
  const existing=(await db.prepare('SELECT id,name FROM deal_saved_filters WHERE user_id=?').all(req.user.id)).find(row=>row.name.toLocaleLowerCase('ru-RU')===name.toLocaleLowerCase('ru-RU'));
  if(!existing&&(await db.prepare('SELECT COUNT(*) total FROM deal_saved_filters WHERE user_id=?').get(req.user.id)).total>=30)return fail(res,400,'Можно сохранить не больше 30 фильтров');
  if(existing)await db.prepare('UPDATE deal_saved_filters SET name=?,filter_json=? WHERE id=?').run(name,JSON.stringify(filter),existing.id);
  const inserted=existing?null:await db.prepare('INSERT INTO deal_saved_filters (user_id,name,filter_json) VALUES (?,?,?)').run(req.user.id,name,JSON.stringify(filter));
  const row=await db.prepare('SELECT id,name,filter_json,created_at FROM deal_saved_filters WHERE id=?').get(existing?.id||inserted.lastInsertRowid);
  res.json({id:row.id,name:row.name,filter:JSON.parse(row.filter_json),created_at:row.created_at});
});
app.delete('/api/me/deal-filters/:id',auth,async (req,res)=>{const result=await db.prepare('DELETE FROM deal_saved_filters WHERE id=? AND user_id=?').run(int(req.params.id),req.user.id);if(!result.changes)return fail(res,404,'Фильтр не найден');res.json({ok:true})});
const defaultDealColumns=['name','contact','company','stage','amount'];
const validDealColumn=async key=>['name','contact','company','stage','loss_reason','amount','owner','source','tags','created','updated','pipeline','next_task_at','closed_at'].includes(key)||/^field:[1-9]\d*$/.test(key)&&!!int(key.slice(6))&&!!await db.prepare("SELECT id FROM custom_fields WHERE id=? AND entity_type='deal'").get(Number(key.slice(6)));
app.get('/api/me/deal-columns',auth,async (req,res)=>{
  const saved=await db.prepare('SELECT columns_json FROM deal_list_columns WHERE user_id=?').get(req.user.id);
  let columns=defaultDealColumns;
  if(saved){try{const parsed=JSON.parse(saved.columns_json);if(Array.isArray(parsed))columns=await filterAsync(parsed,validDealColumn)}catch{}}
  res.json({columns:columns.includes('name')?columns:defaultDealColumns});
});
app.put('/api/me/deal-columns',auth,async (req,res)=>{
  const columns=req.body.columns;
  if(!Array.isArray(columns)||columns.length<1||columns.length>100||!columns.includes('name')||new Set(columns).size!==columns.length||await someAsync(columns,async key=>typeof key!=='string'||!await validDealColumn(key)))return fail(res,400,'Проверьте колонки списка');
  await db.prepare('INSERT INTO deal_list_columns (user_id,columns_json) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET columns_json=excluded.columns_json').run(req.user.id,JSON.stringify(columns));
  res.json({columns});
});
const entityColumnDefaults={contact:['name','company','owner','phone','email'],company:['name','owner','phone','email'],all:['name','company','owner','phone','email']};
const validEntityColumn=async (kind,key)=>['name','company','position','owner','phone','email','website','tags','created'].includes(key)||/^field:[1-9]\d*$/.test(key)&&!!await db.prepare("SELECT id FROM custom_fields WHERE id=? AND entity_type IN ('contact','company') AND (?='all' OR entity_type=?)").get(Number(key.slice(6)),kind,kind);
app.get('/api/me/entity-columns',auth,async (req,res)=>{
  const kind=value(req.query.kind,20);
  if(!entityColumnDefaults[kind])return fail(res,400,'Проверьте тип списка');
  const saved=await db.prepare('SELECT columns_json FROM entity_list_columns WHERE user_id=? AND kind=?').get(req.user.id,kind);
  let columns=entityColumnDefaults[kind];
  if(saved){try{const parsed=JSON.parse(saved.columns_json);if(Array.isArray(parsed))columns=await filterAsync(parsed,async key=>typeof key==='string'&&await validEntityColumn(kind,key))}catch{}}
  res.json({columns:columns.includes('name')?columns:entityColumnDefaults[kind]});
});
app.put('/api/me/entity-columns',auth,async (req,res)=>{
  const kind=value(req.body.kind,20),columns=req.body.columns;
  if(!entityColumnDefaults[kind]||!Array.isArray(columns)||columns.length<1||columns.length>100||!columns.includes('name')||new Set(columns).size!==columns.length||await someAsync(columns,async key=>typeof key!=='string'||!await validEntityColumn(kind,key)))return fail(res,400,'Проверьте колонки списка');
  await db.prepare('INSERT INTO entity_list_columns (user_id,kind,columns_json) VALUES (?,?,?) ON CONFLICT(user_id,kind) DO UPDATE SET columns_json=excluded.columns_json').run(req.user.id,kind,JSON.stringify(columns));
  res.json({columns});
});
const accountSettings=async()=>({name:(await db.prepare("SELECT value FROM app_settings WHERE key='name'").get())?.value||'OpenCRM',time_zone:(await db.prepare("SELECT value FROM app_settings WHERE key='time_zone'").get())?.value||'Europe/Moscow'});
app.get('/api/settings',auth,async(_req,res)=>res.json(await accountSettings()));
app.patch('/api/settings',auth,admin,async(req,res)=>{
  if(!required(req.body.name,120))return fail(res,400,'Укажите название аккаунта');
  const zone=req.body.time_zone??(await accountSettings()).time_zone;
  try{if(typeof zone!=='string'||zone.length>80)throw Error();new Intl.DateTimeFormat('ru-RU',{timeZone:zone}).format()}catch{return fail(res,400,'Укажите часовой пояс IANA, например Europe/Moscow')}
  await db.transaction(async()=>{for(const [key,val] of [['name',req.body.name.trim()],['time_zone',zone]])await db.prepare('INSERT INTO app_settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key,val)})();
  await audit(req,'account.updated',{details:`Часовой пояс: ${zone}`});res.json(await accountSettings());
});
app.get('/api/user-groups',auth,async (_req,res)=>res.json(await db.prepare('SELECT g.id,g.name,COUNT(u.id) members FROM user_groups g LEFT JOIN users u ON u.group_id=g.id GROUP BY g.id ORDER BY g.name COLLATE NOCASE,g.id').all()));
app.post('/api/user-groups',auth,admin,async (req,res)=>{const name=value(req.body.name,120);if(!required(req.body.name,120))return fail(res,400,'Укажите название группы');if(await db.prepare('SELECT id FROM user_groups WHERE lower(name)=lower(?)').get(name))return fail(res,409,'Такая группа уже есть');const r=await db.prepare('INSERT INTO user_groups (name) VALUES (?)').run(name);res.status(201).json({id:r.lastInsertRowid,name,members:0})});
app.patch('/api/user-groups/:id',auth,admin,async (req,res)=>{const id=int(req.params.id),name=value(req.body.name,120);if(!await idExists('user_groups',id))return fail(res,404,'Группа не найдена');if(!required(req.body.name,120))return fail(res,400,'Укажите название группы');if(await db.prepare('SELECT id FROM user_groups WHERE lower(name)=lower(?) AND id<>?').get(name,id))return fail(res,409,'Такая группа уже есть');await db.prepare('UPDATE user_groups SET name=? WHERE id=?').run(name,id);res.json({id,name})});
// Saved access roles (server/access-policy.js). Only administrators manage them; assigning a role to
// an employee goes through the existing PATCH /api/users/:id.
const parseStoredPolicy=raw=>{try{return normalizePolicy(JSON.parse(raw||'{}'))}catch{return null}};
const accessRoleRows=async()=>await db.prepare('SELECT r.id,r.name,r.policy_json,r.version,r.created_at,r.updated_at,(SELECT COUNT(*) FROM users u WHERE u.access_role_id=r.id) assigned FROM access_roles r ORDER BY lower(r.name),r.id').all();
const accessRoleView=row=>({id:Number(row.id),name:row.name,policy:parseStoredPolicy(row.policy_json),version:Number(row.version),created_at:row.created_at,updated_at:row.updated_at,assigned_users:Number(row.assigned||0)});
app.get('/api/access-roles',auth,admin,async(_req,res)=>res.json((await accessRoleRows()).map(accessRoleView)));
app.post('/api/access-roles',auth,admin,async (req,res)=>{
  const name=value(req.body?.name,120),policy=validatePolicy(req.body?.policy);
  if(!required(req.body?.name,120)||!policy)return fail(res,400,'Проверьте название и права роли');
  if(await db.prepare('SELECT id FROM access_roles WHERE lower(name)=lower(?)').get(name))return fail(res,409,'Роль с таким названием уже есть');
  if(policy.deal.stage_ids.length){
    const existing=(await db.prepare(`SELECT id FROM stages WHERE id IN (${policy.deal.stage_ids.map(()=>'?').join(',')})`).all(...policy.deal.stage_ids)).map(row=>Number(row.id));
    if(existing.length!==policy.deal.stage_ids.length)return fail(res,400,'Один из выбранных этапов не существует');
  }
  try{
    const result=await db.prepare('INSERT INTO access_roles (name,policy_json,version) VALUES (?,?,1)').run(name,JSON.stringify(policy));
    await audit(req,'access_role.created',{target:`access_role:${result.lastInsertRowid} ${name}`,details:`Версия: 1`});
    const row=await db.prepare('SELECT r.id,r.name,r.policy_json,r.version,r.created_at,r.updated_at,(SELECT COUNT(*) FROM users u WHERE u.access_role_id=r.id) assigned FROM access_roles r WHERE r.id=?').get(result.lastInsertRowid);
    res.status(201).json(accessRoleView(row));
  }catch(error){if(error.code==='23505')return fail(res,409,'Роль с таким названием уже есть');throw error}
});
app.patch('/api/access-roles/:id',auth,admin,async (req,res)=>{
  const id=int(req.params.id),old=await db.prepare('SELECT * FROM access_roles WHERE id=?').get(id);
  if(!old)return fail(res,404,'Роль не найдена');
  const name=req.body?.name===undefined?old.name:value(req.body.name,120);
  if(!required(name,120))return fail(res,400,'Укажите название роли');
  if(await db.prepare('SELECT id FROM access_roles WHERE lower(name)=lower(?) AND id<>?').get(name,id))return fail(res,409,'Роль с таким названием уже есть');
  const policy=req.body?.policy===undefined?parseStoredPolicy(old.policy_json):validatePolicy(req.body.policy);
  if(!policy)return fail(res,400,'Проверьте права роли');
  if(policy.deal.stage_ids.length){
    const existing=(await db.prepare(`SELECT id FROM stages WHERE id IN (${policy.deal.stage_ids.map(()=>'?').join(',')})`).all(...policy.deal.stage_ids)).map(row=>Number(row.id));
    if(existing.length!==policy.deal.stage_ids.length)return fail(res,400,'Один из выбранных этапов не существует');
  }
  try{
    await db.prepare('UPDATE access_roles SET name=?,policy_json=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(name,JSON.stringify(policy),id);
    const row=await db.prepare('SELECT r.id,r.name,r.policy_json,r.version,r.created_at,r.updated_at,(SELECT COUNT(*) FROM users u WHERE u.access_role_id=r.id) assigned FROM access_roles r WHERE r.id=?').get(id);
    await audit(req,'access_role.updated',{target:`access_role:${id} ${name}`,details:`Версия: ${row.version}; изменено: ${old.name!==name?'название; ':''}${JSON.stringify(parseStoredPolicy(old.policy_json))!==JSON.stringify(policy)?'права':''}`.slice(0,2000)});
    res.json(accessRoleView(row));
  }catch(error){if(error.code==='23505')return fail(res,409,'Роль с таким названием уже есть');throw error}
});
app.delete('/api/access-roles/:id',auth,admin,async (req,res)=>{
  const id=int(req.params.id),role=await db.prepare('SELECT id,name FROM access_roles WHERE id=?').get(id);
  if(!role)return fail(res,404,'Роль не найдена');
  const assigned=(await db.prepare('SELECT COUNT(*) n FROM users WHERE access_role_id=?').get(id)).n;
  if(assigned)return fail(res,409,'Сначала назначьте сотрудникам другую роль');
  await db.prepare('DELETE FROM access_roles WHERE id=?').run(id);
  await audit(req,'access_role.deleted',{target:`access_role:${id} ${role.name}`});
  res.json({ok:true});
});
app.get('/api/users',auth,async (req,res) => {
  const rows=await db.prepare('SELECT u.id,u.name,u.email,u.role,u.deal_access,u.task_access,u.contact_access,u.company_access,u.group_id,u.permissions_json,u.disabled_at,u.totp_secret,u.access_role_id,g.name group_name,r.name access_role_name,r.policy_json access_role_policy,r.version access_role_version FROM users u LEFT JOIN user_groups g ON g.id=u.group_id LEFT JOIN access_roles r ON r.id=u.access_role_id ORDER BY u.name COLLATE NOCASE').all();
  const isAdmin=req.user.role==='admin';
  res.json(rows.map(({permissions_json,totp_secret,disabled_at,access_role_policy,...user})=>({...user,disabled:!!disabled_at,...(isAdmin?{disabled_at,totp_enabled:!!totp_secret,access:policyForUser({...user,permissions_json,access_role_policy})}:{}),permissions:normalizePermissions(parsePermissions(permissions_json))})));
});
const permissionSummary=permissions=>permissionEntities.map(entity=>`${entity}:${permissionActions.filter(action=>permissions[entity]?.[action]).join('/')||'—'}`).join('; ');
app.post('/api/users',auth,admin,async (req,res) => {
  const {name,email,password,role='member',deal_access='all',task_access='all',contact_access='all',company_access='all'}=req.body,group=int(req.body.group_id),rawPermissions=req.body.permissions??{},accessRole=int(req.body.access_role_id);
  if(!required(name,120)||!required(email,254)||!email.includes('@')||!validNewPassword(password)||!['admin','member'].includes(role)||!['all','own'].includes(deal_access)||!['all','own'].includes(task_access)||!['all','own'].includes(contact_access)||!['all','own'].includes(company_access)||group&&!await idExists('user_groups',group)||accessRole&&!await idExists('access_roles',accessRole)||!validPermissions(rawPermissions))return fail(res,400,'Проверьте данные сотрудника');
  const permissions=normalizePermissions(rawPermissions,defaultMemberPermissions());
  try{const result=await db.prepare('INSERT INTO users (name,email,password_hash,role,deal_access,task_access,contact_access,company_access,group_id,permissions_json,password_changed_at,access_role_id) VALUES (?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP,?)').run(name.trim(),email.trim().toLowerCase(),await hashPassword(password),role,deal_access,task_access,contact_access,company_access,group,JSON.stringify(permissions),accessRole);await audit(req,'user.created',{target:`user:${result.lastInsertRowid} ${email.trim().toLowerCase()}`,details:`Роль: ${role}; права: ${permissionSummary(permissions)}${accessRole?`; роль доступа: ${accessRole}`:''}`});res.status(201).json({id:result.lastInsertRowid,name:name.trim(),email:email.trim().toLowerCase(),role,deal_access,task_access,contact_access,company_access,group_id:group,access_role_id:accessRole,permissions,disabled:false,totp_enabled:false})}
  catch(error){if(error.code==='23505')return fail(res,409,'Email уже используется');throw error}
});
app.patch('/api/users/:id',auth,admin,async (req,res)=>{
  const id=int(req.params.id),old=await db.prepare('SELECT id,name,email,role,deal_access,task_access,contact_access,company_access,group_id,permissions_json,disabled_at,access_role_id FROM users WHERE id=?').get(id);
  if(!old)return fail(res,404,'Сотрудник не найден');
  const oldPermissions=normalizePermissions(parsePermissions(old.permissions_json));
  const {name,email,role}=req.body,dealAccess=req.body.deal_access??old.deal_access,taskAccess=req.body.task_access??old.task_access,contactAccess=req.body.contact_access??old.contact_access,companyAccess=req.body.company_access??old.company_access,group=int(Object.hasOwn(req.body,'group_id')?req.body.group_id:old.group_id),rawPermissions=req.body.permissions??oldPermissions,accessRole=Object.hasOwn(req.body,'access_role_id')?int(req.body.access_role_id):old.access_role_id;
  if(!required(name,120)||!required(email,254)||!email.includes('@')||!['admin','member'].includes(role)||!['all','own'].includes(dealAccess)||!['all','own'].includes(taskAccess)||!['all','own'].includes(contactAccess)||!['all','own'].includes(companyAccess)||group&&!await idExists('user_groups',group)||accessRole&&!await idExists('access_roles',accessRole)||!validPermissions(rawPermissions))return fail(res,400,'Проверьте данные сотрудника');
  if(old.role==='admin'&&role!=='admin'&&!old.disabled_at&&await activeAdminCount()<=1)return fail(res,409,'Нельзя убрать последнего администратора');
  const permissions=normalizePermissions(rawPermissions,oldPermissions);
  try{await db.prepare('UPDATE users SET name=?,email=?,role=?,deal_access=?,task_access=?,contact_access=?,company_access=?,group_id=?,permissions_json=?,access_role_id=? WHERE id=?').run(name.trim(),email.trim().toLowerCase(),role,dealAccess,taskAccess,contactAccess,companyAccess,group,JSON.stringify(permissions),accessRole||null,id);
    const changes=[old.email!==email.trim().toLowerCase()&&`email: ${old.email} → ${email.trim().toLowerCase()}`,old.role!==role&&`роль: ${old.role} → ${role}`,Number(old.access_role_id)!==Number(accessRole||0)&&`роль доступа: ${old.access_role_id||'нет'} → ${accessRole||'нет'}`,[['сделки',old.deal_access,dealAccess],['задачи',old.task_access,taskAccess],['контакты',old.contact_access,contactAccess],['компании',old.company_access,companyAccess]].filter(([,a,b])=>a!==b).map(([label,a,b])=>`видимость ${label}: ${a} → ${b}`).join('; '),JSON.stringify(oldPermissions)!==JSON.stringify(permissions)&&`права: ${permissionSummary(permissions)}`].filter(Boolean);
    if(changes.length)await audit(req,'user.updated',{target:`user:${id} ${email.trim().toLowerCase()}`,details:changes.join('; ')});
    const saved=await db.prepare('SELECT u.id,u.name,u.email,u.role,u.deal_access,u.task_access,u.contact_access,u.company_access,u.group_id,u.permissions_json,u.access_role_id,r.policy_json access_role_policy,r.name access_role_name,r.version access_role_version FROM users u LEFT JOIN access_roles r ON r.id=u.access_role_id WHERE u.id=?').get(id);
    res.json({id:saved.id,name:saved.name,email:saved.email,role:saved.role,deal_access:saved.deal_access,task_access:saved.task_access,contact_access:saved.contact_access,company_access:saved.company_access,group_id:saved.group_id,access_role_id:saved.access_role_id,access_role_name:saved.access_role_name||'',access_role_version:saved.access_role_version??null,permissions,access:policyForUser(saved)})}
  catch(error){if(error.code==='23505')return fail(res,409,'Email уже используется');throw error}
});
const managedUser=async (req,res)=>{const user=await db.prepare('SELECT * FROM users WHERE id=?').get(int(req.params.id));if(!user){fail(res,404,'Сотрудник не найден');return null}return user};
app.post('/api/users/:id/disable',auth,admin,async (req,res)=>{
  const user=await managedUser(req,res);if(!user)return;
  if(user.id===req.user.id)return fail(res,409,'Нельзя отключить собственную учётную запись');
  if(user.disabled_at)return fail(res,409,'Сотрудник уже отключён');
  if(user.role==='admin'&&await activeAdminCount()<=1)return fail(res,409,'Нельзя отключить последнего администратора');
  const revoked=await db.transaction(async ()=>{await db.prepare('UPDATE users SET disabled_at=CURRENT_TIMESTAMP WHERE id=?').run(user.id);await forgetDevices(user.id);return await revokeSessions(user.id)})();
  await audit(req,'user.disabled',{target:`user:${user.id} ${user.email}`,details:`Завершено сеансов: ${revoked}`});
  res.json({ok:true,disabled:true,revoked_sessions:revoked});
});
app.post('/api/users/:id/enable',auth,admin,async (req,res)=>{
  const user=await managedUser(req,res);if(!user)return;
  if(!user.disabled_at)return fail(res,409,'Сотрудник уже активен');
  await db.prepare('UPDATE users SET disabled_at=NULL WHERE id=?').run(user.id);
  await audit(req,'user.enabled',{target:`user:${user.id} ${user.email}`});
  res.json({ok:true,disabled:false});
});
app.post('/api/users/:id/password',auth,admin,async (req,res)=>{
  const user=await managedUser(req,res);if(!user)return;
  if(user.id===req.user.id)return fail(res,409,'Свой пароль меняйте в разделе «Безопасность»');
  if(!validNewPassword(req.body?.password))return fail(res,400,'Пароль должен быть от 10 до 1024 символов');
  const revoked=await db.transaction(async ()=>{await db.prepare('UPDATE users SET password_hash=?,password_changed_at=CURRENT_TIMESTAMP WHERE id=?').run(await hashPassword(req.body.password),user.id);await forgetDevices(user.id);return await revokeSessions(user.id)})();
  await audit(req,'user.password_reset',{target:`user:${user.id} ${user.email}`,details:`Завершено сеансов: ${revoked}`});
  res.json({ok:true,revoked_sessions:revoked});
});
app.post('/api/users/:id/revoke-sessions',auth,admin,async (req,res)=>{
  const user=await managedUser(req,res);if(!user)return;
  const revoked=await revokeSessions(user.id,user.id===req.user.id?req.sessionToken:undefined);
  await audit(req,'user.sessions_revoked',{target:`user:${user.id} ${user.email}`,details:`Завершено сеансов: ${revoked}`});
  res.json({ok:true,revoked_sessions:revoked});
});
app.post('/api/users/:id/reset-2fa',auth,admin,async (req,res)=>{
  const user=await managedUser(req,res);if(!user)return;
  if(user.id===req.user.id)return fail(res,409,'Свою двухфакторную защиту отключайте в разделе «Безопасность»');
  if(!user.totp_secret)return fail(res,409,'У сотрудника не включена двухфакторная защита');
  const revoked=await db.transaction(async ()=>{await db.prepare('UPDATE users SET totp_secret=NULL,totp_pending_secret=NULL,totp_last_counter=-1 WHERE id=?').run(user.id);return await revokeSessions(user.id)})();
  await audit(req,'user.2fa_reset',{target:`user:${user.id} ${user.email}`,details:`Завершено сеансов: ${revoked}`});
  res.json({ok:true,revoked_sessions:revoked});
});
app.get('/api/audit-log',auth,admin,async (req,res)=>{
  const page=Math.min(Math.max(1,int(req.query.page)||1),10000),size=[25,50,100].includes(Number(req.query.page_size))?Number(req.query.page_size):50,prefix=value(req.query.action,40),q=value(req.query.q,120);
  if(prefix&&!/^[a-z_.0-9]+$/.test(prefix))return fail(res,400,'Неверный фильтр');
  const where="WHERE (?='' OR a.action=? OR a.action LIKE ? ESCAPE '\\') AND (?='' OR a.actor LIKE ? OR a.target LIKE ? OR a.details LIKE ? OR a.ip LIKE ?)";
  const like=`%${q.replace(/[\\%_]/g,match=>'\\'+match)}%`;
  const params=[prefix,prefix,`${prefix.replace(/_/g,'\\_')}.%`,q,like,like,like,like];
  const total=(await db.prepare(`SELECT COUNT(*) n FROM audit_log a ${where}`).get(...params)).n;
  const items=await db.prepare(`SELECT a.id,a.action,a.actor,a.target,a.details,a.ip,a.created_at,u.name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`).all(...params,size,(page-1)*size);
  res.json({items,total,page,page_size:size,pages:Math.max(1,Math.ceil(total/size))});
});
app.get('/api/custom-fields',auth,async (req,res)=>{const type=value(req.query.entity_type,20);if(type&&!customTables[type])return fail(res,400,'Неизвестный тип записи');res.json(type?await db.prepare('SELECT * FROM custom_fields WHERE entity_type=? ORDER BY sort_order,id').all(type):await db.prepare('SELECT * FROM custom_fields ORDER BY entity_type,sort_order,id').all());});
app.post('/api/custom-fields',auth,admin,async (req,res)=>{const {entity_type,field_type}=req.body;const name=value(req.body.name,120),options=field_type==='select'?fieldOptions(req.body.options):[];if(!customTables[entity_type]||!['text','number','date','url','select'].includes(field_type)||!name||options===null)return fail(res,400,'Проверьте поле и варианты');if(await db.prepare('SELECT id FROM custom_fields WHERE entity_type=? AND lower(name)=lower(?)').get(entity_type,name))return fail(res,409,'Поле с таким названием уже есть');const order=(await db.prepare('SELECT COUNT(*) n FROM custom_fields WHERE entity_type=?').get(entity_type)).n;const optionsJson=JSON.stringify(options);const result=await db.prepare('INSERT INTO custom_fields (entity_type,name,field_type,options_json,sort_order) VALUES (?,?,?,?,?)').run(entity_type,name,field_type,optionsJson,order);res.status(201).json({id:result.lastInsertRowid,entity_type,name,field_type,options_json:optionsJson,sort_order:order});});
app.patch('/api/custom-fields/:id',auth,admin,async (req,res)=>{const id=int(req.params.id),old=await db.prepare('SELECT * FROM custom_fields WHERE id=?').get(id);if(!old)return fail(res,404,'Поле не найдено');const name=value(req.body.name,120);if(!name)return fail(res,400,'Укажите название поля');if(await db.prepare('SELECT id FROM custom_fields WHERE entity_type=? AND lower(name)=lower(?) AND id<>?').get(old.entity_type,name,id))return fail(res,409,'Поле с таким названием уже есть');const options=old.field_type==='select'&&req.body.options!==undefined?fieldOptions(req.body.options):storedOptions(old);if(options===null)return fail(res,400,'Проверьте варианты');if(old.field_type==='select'&&(await db.prepare('SELECT DISTINCT value FROM custom_field_values WHERE field_id=? AND value<>\'\'').all(id)).some(row=>!options.includes(row.value)))return fail(res,400,'Нельзя удалить вариант, который уже используется');const optionsJson=JSON.stringify(options);await db.prepare('UPDATE custom_fields SET name=?,options_json=? WHERE id=?').run(name,optionsJson,id);res.json({...old,name,options_json:optionsJson})});
app.put('/api/custom-fields/:id/values/:entity_id',auth,async (req,res)=>{const field=await db.prepare('SELECT * FROM custom_fields WHERE id=?').get(int(req.params.id)),entityId=int(req.params.entity_id);if(!field||!await idExists(customTables[field.entity_type],entityId))return fail(res,404,'Запись или поле не найдены');if(!allowed(req,field.entity_type,'edit'))return fail(res,403,'Нет прав на это действие');if(field.entity_type==='deal'&&!await dealAllowed(req,entityId))return fail(res,403,'Нет доступа к сделке');if(field.entity_type!=='deal'&&!await entityAllowed(req,field.entity_type,entityId))return fail(res,403,'Нет доступа к записи');if(typeof req.body.value!=='string'||req.body.value.length>5000)return fail(res,400,'Значение слишком длинное');const fieldValue=req.body.value.trim();const valueError=customValueError(field,fieldValue);if(valueError)return fail(res,400,valueError);const previous=(await db.prepare('SELECT value FROM custom_field_values WHERE field_id=? AND entity_id=?').get(field.id,entityId))?.value||'';await db.transaction(async ()=>{await db.prepare('INSERT INTO custom_field_values (field_id,entity_id,value) VALUES (?,?,?) ON CONFLICT(field_id,entity_id) DO UPDATE SET value=excluded.value').run(field.id,entityId,fieldValue);if(previous!==fieldValue){if(field.entity_type==='deal')await event(entityId,req.user.id,`Поле «${field.name}» изменено`);else await entityEvent(field.entity_type,entityId,req.user.id,`Поле «${field.name}»: ${await entityFieldValue('custom',previous)} → ${await entityFieldValue('custom',fieldValue)}`)}})();res.json({ok:true,value:fieldValue});});
app.post('/api/entities/bulk',auth,async (req,res)=>{
  const {kind,ids,action}=req.body;
  if(!['contact','company'].includes(kind)||!['owner','tags'].includes(action)||!Array.isArray(ids)||ids.length<1||ids.length>500||ids.some(id=>!int(id))||new Set(ids.map(Number)).size!==ids.length)return fail(res,400,'Проверьте записи и действие');
  if(!allowed(req,kind,'edit'))return fail(res,403,'Нет прав на это действие');
  const table=customTables[kind],rows=await db.prepare(`SELECT e.id,e.owner_id,e.tags,u.group_id owner_group_id FROM ${table} e LEFT JOIN users u ON u.id=e.owner_id WHERE e.deleted_at IS NULL AND e.id IN (${ids.map(()=>'?').join(',')})`).all(...ids);
  if(rows.length!==ids.length)return fail(res,404,'Одна из записей не найдена');
  if(rows.some(row=>!req.access.canRow('edit',kind,row)))return fail(res,403,'Нет доступа к одной из записей');
  if(action==='owner'){
    const owner=int(req.body.owner_id);
    if(!await idExists('users',owner)||!await canAssignOwner(req,kind,owner,'edit'))return fail(res,400,'Ответственный не найден');
    await db.transaction(async ()=>{const update=db.prepare(`UPDATE ${table} SET owner_id=? WHERE id=?`);for(const row of rows){if(row.owner_id===owner)continue;await update.run(owner,row.id);await logEntityChanges(kind,row.id,req.user.id,row,{owner_id:owner})}})();
  }else{
    const mode=req.body.mode,input=req.body.tags;
    if(!['add','remove','replace'].includes(mode)||typeof input!=='string'||input.length>1000)return fail(res,400,'Проверьте теги');
    const requested=parseTags(input);
    if(mode!=='replace'&&!requested.length)return fail(res,400,'Укажите теги');
    const requestedKeys=new Set(requested.map(tag=>tag.toLocaleLowerCase('ru')));
    const changes=rows.map(row=>{
      const existing=parseTags(row.tags||'');
      const tags=mode==='replace'?requested:mode==='add'?[...existing,...requested.filter(tag=>!existing.some(old=>old.toLocaleLowerCase('ru')===tag.toLocaleLowerCase('ru')))]:existing.filter(tag=>!requestedKeys.has(tag.toLocaleLowerCase('ru')));
      return {...row,next:tags.join(', ')};
    });
    if(changes.some(row=>row.next.length>1000))return fail(res,400,'Слишком много тегов');
    await db.transaction(async ()=>{const update=db.prepare(`UPDATE ${table} SET tags=? WHERE id=?`);for(const row of changes){if(row.tags===row.next)continue;await update.run(row.next,row.id);await logEntityChanges(kind,row.id,req.user.id,row,{tags:row.next})}})();
  }
  res.json({ok:true,updated:rows.length});
});
app.post('/api/entities/bulk-field',auth,async (req,res)=>{
  const kind=req.body.kind,ids=req.body.ids,field=await db.prepare('SELECT * FROM custom_fields WHERE id=?').get(int(req.body.field_id));
  if(!['contact','company'].includes(kind)||!field||field.entity_type!==kind||!Array.isArray(ids)||ids.length<1||ids.length>500||ids.some(id=>!int(id))||new Set(ids.map(Number)).size!==ids.length)return fail(res,400,'Проверьте записи и поле');
  if(!allowed(req,kind,'edit'))return fail(res,403,'Нет прав на это действие');
  if(typeof req.body.value!=='string'||req.body.value.length>5000)return fail(res,400,'Значение слишком длинное');
  const fieldValue=req.body.value.trim();
  const valueError=customValueError(field,fieldValue);if(valueError)return fail(res,400,valueError);
  const rows=await db.prepare(`SELECT e.id,e.owner_id,u.group_id owner_group_id FROM ${customTables[kind]} e LEFT JOIN users u ON u.id=e.owner_id WHERE e.deleted_at IS NULL AND e.id IN (${ids.map(()=>'?').join(',')})`).all(...ids);
  if(rows.length!==ids.length)return fail(res,404,'Одна из записей не найдена');
  if(rows.some(row=>!req.access.canRow('edit',kind,row)))return fail(res,403,'Нет доступа к одной из записей');
  await db.transaction(async ()=>{const update=db.prepare('INSERT INTO custom_field_values (field_id,entity_id,value) VALUES (?,?,?) ON CONFLICT(field_id,entity_id) DO UPDATE SET value=excluded.value');const previous=db.prepare('SELECT value FROM custom_field_values WHERE field_id=? AND entity_id=?');for(const row of rows){const before=(await previous.get(field.id,row.id))?.value||'';await update.run(field.id,row.id,fieldValue);if(before!==fieldValue)await entityEvent(kind,row.id,req.user.id,`Поле «${field.name}»: ${await entityFieldValue('custom',before)} → ${await entityFieldValue('custom',fieldValue)}`)}})();
  res.json({ok:true,updated:rows.length});
});
app.post('/api/entities/bulk-task',auth,async (req,res)=>{
  const {kind,ids}=req.body,owner=int(req.body.owner_id)||req.user.id;
  if(!['contact','company'].includes(kind)||!Array.isArray(ids)||ids.length<1||ids.length>500||ids.some(id=>!int(id))||new Set(ids.map(Number)).size!==ids.length||!required(req.body.title,500)||!await idExists('users',owner))return fail(res,400,'Проверьте задачи и выбранные записи');
  if(!allowed(req,'task','create'))return fail(res,403,'Нет прав на это действие');
  if(!await canAssignOwner(req,'task',owner,'create'))return fail(res,403,'Можно назначать только себе');
  const rows=await db.prepare(`SELECT e.id,e.owner_id,u.group_id owner_group_id FROM ${customTables[kind]} e LEFT JOIN users u ON u.id=e.owner_id WHERE e.deleted_at IS NULL AND e.id IN (${ids.map(()=>'?').join(',')})`).all(...ids);
  if(rows.length!==ids.length)return fail(res,404,'Одна из записей не найдена');
  if(rows.some(row=>!req.access.canRow('read',kind,row)))return fail(res,403,'Нет доступа к одной из записей');
  await db.transaction(async ()=>{const insert=db.prepare('INSERT INTO tasks (title,task_type,due_at,contact_id,company_id,owner_id) VALUES (?,?,?,?,?,?)');for(const row of rows)await insert.run(req.body.title.trim(),value(req.body.task_type,50)||'Связаться',value(req.body.due_at,40)||null,kind==='contact'?row.id:null,kind==='company'?row.id:null,owner)})();
  res.status(201).json({ok:true,created:rows.length});
});
app.post('/api/entities/bulk-delete',auth,async (req,res)=>{
  const {kind,ids}=req.body;
  if(!['contact','company'].includes(kind)||!Array.isArray(ids)||ids.length<1||ids.length>500||ids.some(id=>!int(id))||new Set(ids.map(Number)).size!==ids.length)return fail(res,400,'Выберите от 1 до 500 записей без повторов');
  if(!allowed(req,kind,'delete'))return fail(res,403,'Нет прав на это действие');
  const table=customTables[kind],rows=await db.prepare(`SELECT e.id,e.owner_id,u.group_id owner_group_id FROM ${table} e LEFT JOIN users u ON u.id=e.owner_id WHERE e.deleted_at IS NULL AND e.id IN (${ids.map(()=>'?').join(',')})`).all(...ids);
  if(rows.length!==ids.length)return fail(res,404,'Одна из записей не найдена');
  if(rows.some(row=>!req.access.canRow('delete',kind,row)))return fail(res,403,'Нет доступа к одной из записей');
  await db.transaction(async ()=>{const update=db.prepare(`UPDATE ${table} SET deleted_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL`);for(const row of rows){await update.run(row.id);await entityEvent(kind,row.id,req.user.id,'Запись перемещена в корзину')}})();
  res.json({ok:true,deleted:rows.length});
});
const mb=(name,fallback)=>{const raw=Number(process.env[name]);return (Number.isFinite(raw)&&raw>0?raw:fallback)*1024*1024};
const attachmentQuota=async (userId,size)=>{
  const total=(await db.prepare('SELECT COALESCE(SUM(byte_size),0) n FROM attachments').get()).n,own=(await db.prepare('SELECT COALESCE(SUM(byte_size),0) n FROM attachments WHERE user_id=?').get(userId)).n;
  if(total+size>mb('ATTACHMENT_QUOTA_MB',10240))return 'Хранилище файлов заполнено. Обратитесь к администратору';
  if(own+size>mb('ATTACHMENT_USER_QUOTA_MB',2048))return 'Превышена ваша квота на файлы. Удалите ненужные записи или обратитесь к администратору';
  return null;
};
// Статус отражает последнее сообщение в канале, без отметки прочтения или отправки.
app.get('/api/dialogs',auth,async(req,res)=>{
  const access=req.access.sql('deal','read','d');
  const thread=req.query.deal_id!==undefined;
  const dealId=int(req.query.deal_id);
  if(thread&&(!dealId||!['amo','local'].includes(req.query.source)||!value(req.query.channel,255)))return fail(res,400,'Проверьте сделку и канал');
  const args=[...access.params],conditions=[];
  if(thread){conditions.push('deal_id=? AND channel=?');args.push(dealId,value(req.query.channel,255))}
  if(['amo','local'].includes(req.query.source)){conditions.push('source=?');args.push(req.query.source)}
  if(req.query.mine==='1'){conditions.push('owner_id=?');args.push(req.user.id)}
  if(req.query.waiting==='1')conditions.push("direction='incoming'");
  const search=value(req.query.q,120);
  if(search){conditions.push(thread?"position(lower(?) in lower(concat_ws(' ',name,channel,body)))>0":"matched");if(thread)args.push(search);else args.unshift(search)}
  const page=Math.max(0,Math.min(int(req.query.page)||0,100000));
  const rows=await db.prepare(`WITH messages AS (
    SELECT id,deal_id,direction,created_at,subject,body,'local' AS source
    FROM deal_communications WHERE kind='message'
    UNION ALL
    SELECT id,deal_id,CASE WHEN event='Входящее сообщение в чате' THEN 'incoming' ELSE 'outgoing' END,
      created_at,'amoCRM · чат',NULL,'amo'
    FROM activity WHERE amo_event_id IS NOT NULL AND event IN ('Входящее сообщение в чате','Исходящее сообщение в чате')
  ), ranked AS (
    SELECT m.id,m.source,m.deal_id,d.name,d.owner_id,u.name owner,m.direction,m.created_at,
      coalesce(nullif(trim(m.subject),''),'Сообщение') channel,m.body,
      ${search&&!thread?"bool_or(position(lower(?) in lower(concat_ws(' ',d.name,m.subject,m.body)))>0) OVER (PARTITION BY m.deal_id,m.source,coalesce(nullif(trim(m.subject),''),'Сообщение')) matched,":''}
      row_number() OVER(PARTITION BY m.deal_id,m.source,coalesce(nullif(trim(m.subject),''),'Сообщение') ORDER BY sqlite_ts(m.created_at) DESC,m.id DESC) position_no
    FROM messages m JOIN deals d ON d.id=m.deal_id LEFT JOIN users u ON u.id=d.owner_id
    WHERE d.deleted_at IS NULL AND (${access.sql})
  ) SELECT id,source,deal_id,name,owner,channel,direction,created_at,${thread?'body':'left(body,350)'} preview
    FROM ranked WHERE ${thread?'TRUE':'position_no=1'} ${conditions.map(c=>' AND '+c).join('')}
    ORDER BY sqlite_ts(created_at) DESC,id DESC,source LIMIT 51 OFFSET ?`).all(...args,page*50);
  res.json({items:rows.slice(0,50),more:rows.length>50});
});
app.patch('/api/attachments/:id/name',auth,async(req,res)=>{
  const row=await db.prepare('SELECT * FROM attachments WHERE id=?').get(int(req.params.id));
  if(!row||!await fileParentAllowed(req,'upload',row.entity_type,row.entity_id)||!(req.user.role==='admin'||row.user_id===req.user.id))return fail(res,404,'Файл недоступен');
  const name=String(req.body.filename||'').trim();
  const extension=n=>n.includes('.')?n.slice(n.lastIndexOf('.')).toLowerCase():'';
  if(!name||name.length>255||/[\\/\x00-\x1f\x7f]/.test(name)||/^\.+$/.test(name)||extension(row.filename)!==extension(name))return fail(res,400,'Проверьте имя и сохраните расширение файла');
  const changed=await db.prepare('UPDATE attachments SET filename=? WHERE id=? AND filename=? AND entity_id=? AND entity_type=?').run(name,row.id,row.filename,row.entity_id,row.entity_type);
  if(!changed.changes)return fail(res,409,'Файл изменился, обновите список');
  res.json({ok:true});
});
app.get('/api/files',auth,async (req,res)=>{
  const page=Math.max(1,int(req.query.page)||1),size=[25,50,100].includes(Number(req.query.page_size))?Number(req.query.page_size):50,q=value(req.query.q,100).toLowerCase();
  const kind=value(req.query.kind,20)||'all';if(!['all','deal','contact','company'].includes(kind))return fail(res,400,'Неизвестный тип файла');
  if(req.access.policy?.files?.read!==true)return fail(res,403,'Нет доступа к файлам');
  const fileDeal=req.access.sql('deal','read','d'),fileContact=req.access.sql('contact','read','c'),fileCompany=req.access.sql('company','read','co');
  const from=`FROM attachments a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN deals d ON a.entity_type='deal' AND d.id=a.entity_id LEFT JOIN contacts c ON a.entity_type='contact' AND c.id=a.entity_id LEFT JOIN companies co ON a.entity_type='company' AND co.id=a.entity_id LEFT JOIN users o ON o.id=COALESCE(d.owner_id,c.owner_id,co.owner_id) WHERE ((a.entity_type='deal' AND d.deleted_at IS NULL AND d.id IS NOT NULL AND (${fileDeal.sql})) OR (a.entity_type='contact' AND c.deleted_at IS NULL AND c.id IS NOT NULL AND (${fileContact.sql})) OR (a.entity_type='company' AND co.deleted_at IS NULL AND co.id IS NOT NULL AND (${fileCompany.sql}))) AND (?='all' OR a.entity_type=?) AND (lower(a.filename) LIKE ? OR lower(COALESCE(d.name,c.name,co.name,'')) LIKE ?)`;
  const params=[...fileDeal.params,...fileContact.params,...fileCompany.params,kind,kind,`%${q}%`,`%${q}%`];
  const {n:total,bytes}=await db.prepare(`SELECT COUNT(*) n,COALESCE(SUM(a.byte_size),0) bytes ${from}`).get(...params);
  const order=new Map([['name','lower(a.filename)'],['size','a.byte_size'],['owner','lower(u.name)'],['record','lower(COALESCE(d.name,c.name,co.name))'],['date','sqlite_ts(a.created_at)']]).get(req.query.sort)||'a.id';
  const dir=req.query.dir==='asc'?'ASC':'DESC';
  const items=await db.prepare(`SELECT a.id,a.filename,a.mime_type,a.byte_size,a.created_at,a.entity_type,a.entity_id,a.user_id,d.stage_id,COALESCE(d.owner_id,c.owner_id,co.owner_id) owner_id,o.group_id,u.name author,COALESCE(d.name,c.name,co.name) entity_name ${from} ORDER BY ${order} ${dir} NULLS LAST,a.id DESC LIMIT ? OFFSET ?`).all(...params,size,(page-1)*size);
  for(const item of items){
    item.canRename=(req.user.role==='admin'||item.user_id===req.user.id)&&req.access.canFile('upload',item.entity_type,{ownerId:item.owner_id,ownerGroupId:item.group_id,stageId:item.stage_id});
    delete item.user_id;delete item.owner_id;delete item.stage_id;delete item.group_id;
  }
  res.json({items,total,bytes,page,page_size:size,pages:Math.max(1,Math.ceil(total/size))});
});
app.get('/api/file-targets',auth,async (req,res)=>{
  const kind=value(req.query.kind,20),q=value(req.query.q,100).toLowerCase();if(!['deal','contact','company'].includes(kind))return fail(res,400,'Неизвестный тип записи');
  const table={deal:'deals',contact:'contacts',company:'companies'}[kind],alias={deal:'d',contact:'c',company:'co'}[kind];
  const condition=req.access.sql(kind,'read',alias);
  const rows=await db.prepare(`SELECT ${alias}.id,${alias}.name FROM ${table} ${alias} WHERE ${alias}.deleted_at IS NULL AND (${condition.sql}) AND lower(${alias}.name) LIKE ? ORDER BY ${alias}.id DESC LIMIT 30`).all(...condition.params,`%${q}%`);
  res.json(rows);
});
app.post('/api/attachments/:entity_type/:entity_id',auth,express.raw({type:'application/octet-stream',limit:'15mb'}),async (req,res)=>{const type=req.params.entity_type,id=int(req.params.entity_id);if(!customTables[type]||!await idExists(customTables[type],id))return fail(res,404,'Запись не найдена');if(!await fileParentAllowed(req,'upload',type,id))return fail(res,403,'Нет прав на загрузку файла');if(!Buffer.isBuffer(req.body)||!req.body.length)return fail(res,400,'Выберите непустой файл');const quota=await attachmentQuota(req.user.id,req.body.length);if(quota)return fail(res,413,quota);let filename;try{filename=decodeURIComponent(String(req.get('x-file-name')||''))}catch{return fail(res,400,'Неверное имя файла')}filename=filename.split(/[\\/]/).pop().replace(/[\x00-\x1f\x7f]/g,'').trim();if(!filename||filename.length>255)return fail(res,400,'Неверное имя файла');const mime=value(req.get('x-file-type'),120)||'application/octet-stream';const stored=randomBytes(24).toString('hex');writeFileSync(resolve(uploadDir,stored),req.body,{flag:'wx',mode:0o600});try{const row=await db.prepare('INSERT INTO attachments (entity_type,entity_id,user_id,filename,mime_type,byte_size,stored_name) VALUES (?,?,?,?,?,?,?)').run(type,id,req.user.id,filename,mime,req.body.length,stored);if(type==='deal')await event(id,req.user.id,`Прикреплён файл «${filename}»`);else await entityEvent(type,id,req.user.id,`Прикреплён файл «${filename}»`);res.status(201).json({id:row.lastInsertRowid,filename,byte_size:req.body.length})}catch(e){unlinkSync(resolve(uploadDir,stored));throw e}});
app.get('/api/attachments/:id/download',auth,async (req,res)=>{const file=await db.prepare('SELECT * FROM attachments WHERE id=?').get(int(req.params.id));if(!file)return fail(res,404,'Файл не найден');if(!await fileParentAllowed(req,'download',file.entity_type,file.entity_id))return fail(res,file.entity_type==='deal'?403:404,file.entity_type==='deal'?'Нет доступа к сделке':'Файл не найден');await audit(req,'attachment.downloaded',{target:`${file.entity_type}:${file.entity_id}`,details:file.filename});res.download(resolve(uploadDir,file.stored_name),file.filename)});
app.get('/api/pipelines',auth,async (_req,res) => res.json(await db.prepare('SELECT * FROM pipelines ORDER BY sort_order,id').all()));
app.post('/api/pipelines',auth,admin,async (req,res) => { if (!required(req.body.name,120)) return fail(res,400,'Укажите название'); const r=await db.prepare('INSERT INTO pipelines (name,sort_order) VALUES (?,?)').run(req.body.name.trim(),(await db.prepare('SELECT COUNT(*) n FROM pipelines').get()).n); const stage=db.prepare('INSERT INTO stages (pipeline_id,name,color,sort_order,kind) VALUES (?,?,?,?,?)'); for(const [i,[name,color,kind]] of [['Новый лид','#f5e768','active'],['В работе','#bcd3f6','active'],['Успешно реализовано','#a9ddb1','won'],['Закрыто и не реализовано','#e8b7b7','lost']].entries())await stage.run(r.lastInsertRowid,name,color,i,kind); res.status(201).json({id:r.lastInsertRowid,name:req.body.name.trim()}); });
app.patch('/api/pipelines/:id',auth,admin,async (req,res)=>{const id=int(req.params.id);if(!await idExists('pipelines',id))return fail(res,404,'Воронка не найдена');if(!required(req.body.name,120))return fail(res,400,'Укажите название');const name=req.body.name.trim();await db.prepare('UPDATE pipelines SET name=? WHERE id=?').run(name,id);res.json({id,name})});
async function missingFields(stage,id=null,values={}){
  const rows=await db.prepare(`SELECT f.id,f.name FROM stage_required_fields r JOIN custom_fields f ON f.id=r.field_id
    LEFT JOIN custom_field_values v ON v.entity_id=? AND v.field_id=r.field_id
    WHERE r.stage_id=? AND trim(coalesce(v.value,''))='' ORDER BY f.sort_order,f.id`).all(id,stage);
  const names=rows.filter(r=>!values[r.id]?.trim()).map(r=>r.name);
  return names.length?'Заполните обязательные поля для этапа — '+names.join(', '):'';
}
app.get('/api/pipelines/:id/required-preview',auth,admin,async(req,res)=>{
  const pid=int(req.params.id),cfg=syncConfig();
  const snapshot=cfg.primary==='amo'&&cfg.mode!=='off'?await amoSetting(db,'amocrm_required_snapshot'):null;
  if(!snapshot)return res.json({rules:[],time:null});
  const stages=await db.prepare('SELECT id,kind FROM stages WHERE pipeline_id=?').all(pid);
  const ids=new Set((await db.prepare("SELECT id FROM custom_fields WHERE entity_type='deal'").all()).map(f=>f.id));
  const rules=snapshot.rules.filter(r=>r.pipeline===pid).map(r=>{
    const stage=stages.find(s=>r.status===142?s.kind==='won':r.status===143?s.kind==='lost':s.id===r.status);
    return {stage:stage?.id||null,field:ids.has(r.field)?r.field:null};
  });
  res.json({rules,time:snapshot.time});
});
app.put('/api/stages/:id/required-fields',auth,admin,async(req,res)=>{
  const id=int(req.params.id),fields=req.body.fields;
  if(!Array.isArray(fields)||!await idExists('stages',id))return fail(res,400,'Проверьте этап и поля');
  const allowed=new Set((await db.prepare("SELECT id FROM custom_fields WHERE entity_type='deal'").all()).map(r=>r.id));
  if(fields.some(k=>!allowed.has(k)))return fail(res,400,'Выберите поля сделки');
  await db.transaction(async()=>{
    await db.prepare('SELECT id FROM stages WHERE id=? FOR UPDATE').get(id);
    await db.prepare('DELETE FROM stage_required_fields WHERE stage_id=?').run(id);
    for(const field of new Set(fields))await db.prepare('INSERT INTO stage_required_fields(stage_id,field_id) VALUES (?,?)').run(id,field);
  })();
  res.json({ok:true});
});
app.get('/api/stages',auth,async (req,res) => { const pid=int(req.query.pipeline_id); res.json(await db.prepare('SELECT s.*,ARRAY(SELECT field_id FROM stage_required_fields WHERE stage_id=s.id ORDER BY field_id) required_fields FROM stages s WHERE pipeline_id=? ORDER BY sort_order,id').all(pid)); });
app.post('/api/stages',auth,admin,async (req,res) => { const pid=int(req.body.pipeline_id); if (!await idExists('pipelines',pid)||!required(req.body.name,120)) return fail(res,400,'Проверьте этап'); const order=(await db.prepare("SELECT COUNT(*) n FROM stages WHERE pipeline_id=? AND kind='active'").get(pid)).n;const r=await db.transaction(async ()=>{await db.prepare('UPDATE stages SET sort_order=sort_order+1 WHERE pipeline_id=? AND sort_order>=?').run(pid,order);return await db.prepare('INSERT INTO stages (pipeline_id,name,color,sort_order) VALUES (?,?,?,?)').run(pid,req.body.name.trim(),value(req.body.color,20)||'#cbd9ee',order)})(); res.status(201).json({id:r.lastInsertRowid}); });
app.patch('/api/stages/:id',auth,admin,async (req,res) => { const id=int(req.params.id); if (!await idExists('stages',id)||!required(req.body.name,120)) return fail(res,400,'Проверьте этап'); await db.prepare('UPDATE stages SET name=?,color=? WHERE id=?').run(req.body.name.trim(),value(req.body.color,20)||'#cbd9ee',id); res.json({ok:true}); });
app.put('/api/pipelines/:id/stage-order',auth,admin,async (req,res)=>{const pid=int(req.params.id);if(!await idExists('pipelines',pid))return fail(res,404,'Воронка не найдена');const actual=(await db.prepare("SELECT id FROM stages WHERE pipeline_id=? AND kind='active' ORDER BY sort_order,id").all(pid)).map(x=>x.id),ids=req.body.ids;if(!Array.isArray(ids)||ids.length!==actual.length||new Set(ids).size!==actual.length||ids.some(id=>!actual.includes(id)))return fail(res,400,'Укажите все рабочие этапы без повторов');await db.transaction(async()=>{const stmt=db.prepare('UPDATE stages SET sort_order=? WHERE id=?');for(const [index,id] of ids.entries())await stmt.run(index,id)})();res.json({ok:true,ids})});
app.get('/api/pipelines/:id/transitions',auth,async (req,res)=>{const rules=await stageRules.rulesFor(int(req.params.id));if(!rules)return fail(res,404,'Воронка не найдена');res.json(rules)});
app.put('/api/pipelines/:id/transitions',auth,admin,async (req,res)=>{try{const rules=await stageRules.saveRules(int(req.params.id),req.body);await audit(req,'pipeline.transitions_updated',{target:`pipeline:${rules.pipeline_id}`,details:`${rules.mode}; переходов: ${rules.transitions.length}${rules.lock_deals?'; без переноса в другие воронки':''}${rules.rules_for_admins?'; и для администраторов':''}`});res.json(rules)}catch(error){if(error instanceof RuleError)return fail(res,error.status,error.message);throw error}});
app.get('/api/deals/:id/allowed-stages',auth,async (req,res)=>{const id=int(req.params.id);if(!await dealAllowed(req,id))return fail(res,404,'Сделка не найдена');const deal=await db.prepare('SELECT stage_id FROM deals WHERE id=?').get(id);const targets=await stageRules.allowedTargets(deal.stage_id,{admin:req.user.role==='admin'});res.json({stage_id:deal.stage_id,stage_ids:targets.filter(stageId=>req.access.stageAllowed(stageId))})});
app.get('/api/pipelines/:id/automations',auth,async (req,res)=>{const pid=int(req.params.id);if(!await idExists('pipelines',pid))return fail(res,404,'Воронка не найдена');res.json(await db.prepare('SELECT a.stage_id,a.task_title,a.due_days FROM stage_automations a JOIN stages s ON s.id=a.stage_id WHERE s.pipeline_id=?').all(pid))});
app.put('/api/stages/:id/automation',auth,admin,async (req,res)=>{const id=int(req.params.id);if(!await idExists('stages',id))return fail(res,404,'Этап не найден');const title=value(req.body.task_title,255),days=Number(req.body.due_days);if(!title||!Number.isSafeInteger(days)||days<0||days>365)return fail(res,400,'Проверьте правило задачи');await db.prepare('INSERT INTO stage_automations (stage_id,task_title,due_days) VALUES (?,?,?) ON CONFLICT(stage_id) DO UPDATE SET task_title=excluded.task_title,due_days=excluded.due_days').run(id,title,days);res.json({stage_id:id,task_title:title,due_days:days})});
app.delete('/api/stages/:id/automation',auth,admin,async (req,res)=>{const id=int(req.params.id);if(!await idExists('stages',id))return fail(res,404,'Этап не найден');await db.prepare('DELETE FROM stage_automations WHERE stage_id=?').run(id);res.json({ok:true})});
app.get('/api/inbox',auth,async (req,res)=>{const pid=int(req.query.pipeline_id),state=value(req.query.state,20)||'pending';if(!await idExists('pipelines',pid))return fail(res,400,'Укажите воронку');if(!['pending','accepted','rejected','all'].includes(state))return fail(res,400,'Неверный статус');const local=await db.prepare(`SELECT l.*,u.name resolved_by_name FROM inbox_leads l LEFT JOIN users u ON u.id=l.resolved_by WHERE l.pipeline_id=? ${state==='all'?'':'AND l.status=?'} AND ${leadScopeSql(req,'l')} ORDER BY l.id DESC LIMIT 500`).all(...(state==='all'?[pid]:[pid,state]));
  const cfg=syncConfig();
  if(['pending','all'].includes(state)&&!['off','dry_run'].includes(cfg.mode)&&cfg.primary==='amo'&&cfg.mirrorInbox&&req.access.scope('deal','read')==='all'&&!req.access.stages().length){
    const snapshot=await amoSetting(db,'amocrm_pending_snapshot');
    const stale=!snapshot||Date.now()-snapshot.time*1000>Math.max(300000,cfg.intervalMs*3);
    let sourceUrl=null;
    try{
      const base=new URL(process.env.AMO_BASE_URL);
      if(base.protocol==='https:'&&/\.amocrm\.(ru|com)$/.test(base.hostname))sourceUrl=base.origin+'/leads/pipeline/'+pid+'/';
    }catch{}
    const external=(snapshot?.items||[]).filter(x=>x.pipeline_id===pid).map(x=>({...x,stale,sourceUrl,updated:snapshot.time*1000}));
    return res.json([...external,...local].sort((a,b)=>String(b.created_at).localeCompare(String(a.created_at))));
  }
  res.json(local)});
app.post('/api/inbox',auth,requirePermission('deal','create'),async (req,res)=>{const pid=int(req.body.pipeline_id),title=value(req.body.title,255),contactName=value(req.body.contact_name,255),companyName=value(req.body.company_name,255),email=value(req.body.email,254),phone=value(req.body.phone,80);if(!await idExists('pipelines',pid)||!title||(!contactName&&!companyName&&!email&&!phone)||email&&!email.includes('@'))return fail(res,400,'Проверьте данные заявки');const result=await db.prepare('INSERT INTO inbox_leads (pipeline_id,title,contact_name,company_name,phone,email,website,source,message,created_by) VALUES (?,?,?,?,?,?,?,?,?,?)').run(pid,title,contactName,companyName,phone,email.toLowerCase(),value(req.body.website,255),value(req.body.source,255)||'Вручную',value(req.body.message,10000),req.user.id);res.status(201).json({id:result.lastInsertRowid})});
// Matching an incoming lead to existing records respects the employee's visibility, otherwise an
// "own records" user could attach (and learn the names of) colleagues' contacts by email or phone.
// An employee who sees only their own deals sees only the requests they added or handled themselves:
// requests from forms, the API and plugins hold client contacts and go to employees with full access.
const leadVisible=async (req,lead)=>{
  const scope=req.access.scope('deal','read');
  if(scope==='all')return true;
  if(scope==='none'||!lead)return false;
  if(lead.created_by===req.user.id||lead.resolved_by===req.user.id)return true;
  if(scope==='group'&&req.user.group_id!=null)return !!await db.prepare('SELECT 1 FROM users WHERE id IN (?,?) AND group_id=?').get(lead.created_by,lead.resolved_by,req.user.group_id);
  return false;
};
const findLeadCompany=async (req,name)=>await db.prepare(`SELECT e.id FROM companies e WHERE e.deleted_at IS NULL AND lower(e.name)=lower(?) AND (${req.access.sqlText('company','read','e')}) ORDER BY e.id LIMIT 1`).get(name);
const findLeadContact=async (req,lead)=>{if(lead.email)return await db.prepare(`SELECT e.id FROM contacts e WHERE e.deleted_at IS NULL AND lower(e.email)=lower(?) AND e.email<>'' AND (${req.access.sqlText('contact','read','e')}) ORDER BY e.id LIMIT 1`).get(lead.email);if(lead.phone)return await db.prepare(`SELECT e.id FROM contacts e WHERE e.deleted_at IS NULL AND e.phone=? AND e.phone<>'' AND (${req.access.sqlText('contact','read','e')}) ORDER BY e.id LIMIT 1`).get(lead.phone);return null};
app.post('/api/inbox/:id/accept',auth,requirePermission('deal','create'),async (req,res)=>{const id=int(req.params.id),lead=await db.prepare('SELECT * FROM inbox_leads WHERE id=?').get(id);if(!lead||!await leadVisible(req,lead))return fail(res,404,'Заявка не найдена');if(lead.status!=='pending')return fail(res,409,'Заявка уже обработана');const stage=int(req.body.stage_id),stageRow=await db.prepare('SELECT pipeline_id,kind FROM stages WHERE id=?').get(stage),owner=int(req.body.owner_id)||req.user.id;if(!stageRow||stageRow.pipeline_id!==lead.pipeline_id||stageRow.kind!=='active'||!await idExists('users',owner))return fail(res,400,'Выберите рабочий этап этой воронки');if(!req.access.stageAllowed(stage))return fail(res,403,'Этап недоступен для этой роли');if(!await canAssignOwner(req,'deal',owner,'create'))return fail(res,403,'Можно назначать только себе');if(lead.company_name&&!allowed(req,'company','create')&&!await findLeadCompany(req,lead.company_name))return fail(res,403,'Нет прав на создание компании');if((lead.contact_name||lead.email||lead.phone)&&!allowed(req,'contact','create')){const existing=await findLeadContact(req,lead);if(!existing)return fail(res,403,'Нет прав на создание контакта')}if((lead.contact_name||lead.email||lead.phone)&&!await findLeadContact(req,lead)&&!await canAssignOwner(req,'contact',owner,'create'))return fail(res,403,'Можно назначать только себе');if(lead.company_name&&!await findLeadCompany(req,lead.company_name)&&!await canAssignOwner(req,'company',owner,'create'))return fail(res,403,'Можно назначать только себе');const dealId=await db.transaction(async ()=>{let companyId=null,contactId=null;if(lead.company_name){const existing=await findLeadCompany(req,lead.company_name);companyId=existing?.id||await (async ()=>{const created=(await db.prepare('INSERT INTO companies (name,owner_id,website) VALUES (?,?,?)').run(lead.company_name,owner,lead.website)).lastInsertRowid;await entityEvent('company',created,req.user.id,'Компания создана из входящей заявки');return created})()}if(lead.contact_name||lead.email||lead.phone){const existing=await findLeadContact(req,lead);contactId=existing?.id||await (async ()=>{const created=(await db.prepare('INSERT INTO contacts (name,company_id,owner_id,phone,email) VALUES (?,?,?,?,?)').run(lead.contact_name||lead.email||lead.phone,companyId,owner,lead.phone,lead.email)).lastInsertRowid;await entityEvent('contact',created,req.user.id,'Контакт создан из входящей заявки');return created})()}const deal=await db.prepare('INSERT INTO deals (name,stage_id,company_id,contact_id,owner_id,source,description) VALUES (?,?,?,?,?,?,?)').run(lead.title,stage,companyId,contactId,owner,lead.source,lead.message);await db.prepare("UPDATE inbox_leads SET status='accepted',deal_id=?,resolved_by=?,resolved_at=CURRENT_TIMESTAMP WHERE id=?").run(deal.lastInsertRowid,req.user.id,id);if(contactId)await db.prepare('INSERT OR IGNORE INTO deal_contacts (deal_id,contact_id) VALUES (?,?)').run(deal.lastInsertRowid,contactId);await event(deal.lastInsertRowid,req.user.id,`Заявка #${id} принята`);await runStageAutomation(deal.lastInsertRowid,stage,owner,req.user.id);await queueDistribution(db,deal.lastInsertRowid,'inbox');return deal.lastInsertRowid})();res.json({ok:true,deal_id:dealId})});
app.post('/api/inbox/:id/reject',auth,requirePermission('deal','create'),async (req,res)=>{const id=int(req.params.id),lead=await db.prepare('SELECT status,title,created_by,resolved_by FROM inbox_leads WHERE id=?').get(id);if(!lead||!await leadVisible(req,lead))return fail(res,404,'Заявка не найдена');if(lead.status!=='pending')return fail(res,409,'Заявка уже обработана');await db.prepare("UPDATE inbox_leads SET status='rejected',resolved_by=?,resolved_at=CURRENT_TIMESTAMP WHERE id=?").run(req.user.id,id);await audit(req,'inbox.rejected',{target:`lead:${id}`,details:lead.title});res.json({ok:true})});
app.delete('/api/inbox/:id',auth,admin,async (req,res)=>{const id=int(req.params.id),lead=await db.prepare('SELECT id,title FROM inbox_leads WHERE id=?').get(id);if(!lead)return fail(res,404,'Заявка не найдена');await db.prepare('DELETE FROM inbox_leads WHERE id=?').run(id);await audit(req,'inbox.purged',{target:`lead:${id}`,details:lead.title});res.json({ok:true})});
app.post('/api/inbox/:id/restore',auth,requirePermission('deal','create'),async (req,res)=>{const id=int(req.params.id),lead=await db.prepare('SELECT status,resolved_by FROM inbox_leads WHERE id=?').get(id);if(!lead)return fail(res,404,'Заявка не найдена');if(req.access.scope('deal','read')!=='all'&&lead.resolved_by!==req.user.id)return fail(res,403,'Нет доступа к заявке');if(lead.status!=='rejected')return fail(res,409,'Можно восстановить только отклонённую заявку');await db.prepare("UPDATE inbox_leads SET status='pending',resolved_by=NULL,resolved_at=NULL WHERE id=?").run(id);res.json({ok:true})});
app.get('/api/pipelines/:id/forms',auth,async (req,res)=>{const pid=int(req.params.id);if(!await idExists('pipelines',pid))return fail(res,404,'Воронка не найдена');res.json(await db.prepare('SELECT id,pipeline_id,title,token,active,created_at FROM lead_forms WHERE pipeline_id=? ORDER BY id DESC').all(pid))});
app.post('/api/pipelines/:id/forms',auth,admin,async (req,res)=>{const pid=int(req.params.id),title=value(req.body.title,120);if(!await idExists('pipelines',pid))return fail(res,404,'Воронка не найдена');if(!title)return fail(res,400,'Укажите название формы');const token=randomBytes(24).toString('hex');const row=await db.prepare('INSERT INTO lead_forms (pipeline_id,title,token) VALUES (?,?,?)').run(pid,title,token);res.status(201).json({id:row.lastInsertRowid,pipeline_id:pid,title,token,active:1})});
app.patch('/api/forms/:id',auth,admin,async (req,res)=>{const id=int(req.params.id),form=await db.prepare('SELECT * FROM lead_forms WHERE id=?').get(id);if(!form)return fail(res,404,'Форма не найдена');const title=value(req.body.title,120),active=req.body.active;if(!title||typeof active!=='boolean')return fail(res,400,'Проверьте настройки формы');await db.prepare('UPDATE lead_forms SET title=?,active=? WHERE id=?').run(title,active?1:0,id);res.json({id,title,active:active?1:0})});
// Public lead forms: at most PUBLIC_FORM_LIMIT accepted submissions (default 5) from one address — an
// IPv4 address or an IPv6 /64 — per PUBLIC_FORM_WINDOW_MINUTES (default 10), across all forms.
// Submissions refused for missing contact data are not counted, so a visitor can fix a typo.
const envCount=(name,fallback,max)=>{const raw=Number(process.env[name]);return Number.isSafeInteger(raw)&&raw>0&&raw<=max?raw:fallback};
const publicFormLimiter=createRateLimiter({limit:envCount('PUBLIC_FORM_LIMIT',5,1000),windowMs:envCount('PUBLIC_FORM_WINDOW_MINUTES',10,1440)*60000});
const publicFormLimited=(req,res)=>{const retry=publicFormLimiter.hit(ipBucket(clientIp(req)));if(!retry)return false;res.set('Retry-After',String(retry));fail(res,429,'Слишком много заявок с вашего адреса. Повторите через несколько минут');return true};
app.get('/api/public/forms/:token',async (req,res)=>{const form=await db.prepare('SELECT title FROM lead_forms WHERE token=? AND active=1').get(req.params.token);if(!form)return fail(res,404,'Форма не найдена');res.json(form)});
app.post('/api/public/forms/:token',async (req,res)=>{const form=await db.prepare('SELECT * FROM lead_forms WHERE token=? AND active=1').get(req.params.token);if(!form)return fail(res,404,'Форма не найдена');if(req.body.website_hidden){if(publicFormLimited(req,res))return;return res.status(201).json({ok:true})}const contactName=value(req.body.contact_name,255),companyName=value(req.body.company_name,255),phone=value(req.body.phone,80),email=value(req.body.email,254),title=value(req.body.title,255)||`Заявка: ${form.title}`;if((!contactName&&!companyName&&!phone&&!email)||(email&&!email.includes('@'))||!title)return fail(res,400,'Укажите контактные данные');if(publicFormLimited(req,res))return;const result=await db.prepare('INSERT INTO inbox_leads (pipeline_id,title,contact_name,company_name,phone,email,website,source,message) VALUES (?,?,?,?,?,?,?,?,?)').run(form.pipeline_id,title,contactName,companyName,phone,email.toLowerCase(),value(req.body.website,255),`Форма: ${form.title}`.slice(0,255),value(req.body.message,10000));res.status(201).json({ok:true,id:result.lastInsertRowid})});

app.get('/api/entity-list',auth,async (req,res)=>{
  const kind=value(req.query.kind,20),page=Number(req.query.page||1),size=Number(req.query.page_size||50),q=value(req.query.q,120),owner=value(req.query.owner_id,30),tag=value(req.query.tag,120),preset=value(req.query.preset,20),createdFrom=value(req.query.created_from,10),createdTo=value(req.query.created_to,10);
  if(!['contact','company','all'].includes(kind)||!Number.isSafeInteger(page)||page<1||page>100000||![25,50,100].includes(size)||owner&&owner!=='unassigned'&&!int(owner)||!['','no_tasks','overdue','no_deals'].includes(preset)||createdFrom&&!/^\d{4}-\d{2}-\d{2}$/.test(createdFrom)||createdTo&&!/^\d{4}-\d{2}-\d{2}$/.test(createdTo)||createdFrom&&createdTo&&createdFrom>createdTo)return fail(res,400,'Проверьте параметры списка');
  const changedFrom=value(req.query.changed_from,10),changedTo=value(req.query.changed_to,10);
  if([changedFrom,changedTo].some(d=>d&&!/^\d{4}-\d{2}-\d{2}$/.test(d))||changedFrom&&changedTo&&changedFrom>changedTo)return fail(res,400,'Проверьте даты изменения');
  const zone=(await accountSettings()).time_zone;
  const dates=[['created_at','>=',createdFrom],['created_at','<=',createdTo],['updated_at','>=',changedFrom],['updated_at','<=',changedTo]].filter(row=>row[2]);
  const pattern=`%${q}%`;
  const ownerSql=alias=>owner==='unassigned'?` AND ${alias}.owner_id IS NULL`:owner?` AND ${alias}.owner_id=?`:'';
  const tagSql=alias=>tag?` AND has_entity_tag(${alias}.tags,?)`:'';
  const dateSql=alias=>dates.map(([column,op])=>` AND (sqlite_ts(${alias}.${column}) AT TIME ZONE 'UTC' AT TIME ZONE ?)::date ${op} ?::date`).join('');
  const dealRead=req.access.sqlText('deal','read','d'),contactRead=req.access.sqlText('contact','read','c'),companyRead=req.access.sqlText('company','read','co'),taskRead=req.access.sqlText('task','read','t');
  // Each EXISTS starts from an indexed column (deals.contact_id, deal_contacts.contact_id, tasks.deal_id...).
  // An OR inside one EXISTS made SQLite scan every deal for every contact (quadratic, blocked the server).
  const visibleTask=`(${taskRead}) AND (t.deal_id IS NULL OR EXISTS(SELECT 1 FROM deals d WHERE d.id=t.deal_id AND d.deleted_at IS NULL AND (${dealRead})))`;
  const contactDeal=`(EXISTS(SELECT 1 FROM deals d WHERE d.contact_id=c.id AND d.deleted_at IS NULL AND (${dealRead})) OR EXISTS(SELECT 1 FROM deal_contacts dc JOIN deals d ON d.id=dc.deal_id WHERE dc.contact_id=c.id AND d.deleted_at IS NULL AND (${dealRead})))`;
  const companyDeal=`EXISTS(SELECT 1 FROM deals d WHERE d.deleted_at IS NULL AND (${dealRead}) AND d.company_id=co.id)`;
  const dueTask=preset==='overdue'?" AND t.due_at IS NOT NULL AND julianday(t.due_at)<julianday('now')":'';
  const openTask=`t.deleted_at IS NULL AND t.completed_at IS NULL AND ${visibleTask}${dueTask}`;
  const contactTask=`(EXISTS(SELECT 1 FROM tasks t WHERE t.contact_id=c.id AND ${openTask}) OR EXISTS(SELECT 1 FROM deals d JOIN tasks t ON t.deal_id=d.id WHERE d.contact_id=c.id AND d.deleted_at IS NULL AND ${openTask}) OR EXISTS(SELECT 1 FROM deal_contacts dc JOIN deals d ON d.id=dc.deal_id JOIN tasks t ON t.deal_id=d.id WHERE dc.contact_id=c.id AND d.deleted_at IS NULL AND ${openTask}))`;
  const companyTask=`(EXISTS(SELECT 1 FROM tasks t WHERE t.company_id=co.id AND ${openTask}) OR EXISTS(SELECT 1 FROM deals d JOIN tasks t ON t.deal_id=d.id WHERE d.company_id=co.id AND d.deleted_at IS NULL AND ${openTask}))`;
  const presetSql=(deal,task)=>preset==='no_deals'?` AND NOT ${deal}`:preset==='no_tasks'?` AND NOT ${task}`:preset==='overdue'?` AND ${task}`:'';
  const contacts=`SELECT c.id,c.name,c.company_id,COALESCE(co.name,'') company_name,c.owner_id,COALESCE(u.name,'') owner_name,c.phone,c.email,'' website,c.position,c.tags,c.created_at,(SELECT json_group_object(v.field_id,v.value) FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id AND f.entity_type='contact' WHERE v.entity_id=c.id) custom_values,'contact' _kind FROM contacts c LEFT JOIN companies co ON co.id=c.company_id AND co.deleted_at IS NULL AND (${companyRead}) LEFT JOIN users u ON u.id=c.owner_id WHERE c.deleted_at IS NULL AND (${contactRead}) AND (c.name LIKE ? OR c.email LIKE ? OR c.phone LIKE ? OR co.name LIKE ? OR c.tags LIKE ?)${ownerSql('c')}${tagSql('c')}${dateSql('c')}${presetSql(contactDeal,contactTask)}`;
  const companies=`SELECT co.id,co.name,NULL company_id,'' company_name,co.owner_id,COALESCE(u.name,'') owner_name,co.phone,co.email,co.website,'' position,co.tags,co.created_at,(SELECT json_group_object(v.field_id,v.value) FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id AND f.entity_type='company' WHERE v.entity_id=co.id) custom_values,'company' _kind FROM companies co LEFT JOIN users u ON u.id=co.owner_id WHERE co.deleted_at IS NULL AND (${companyRead}) AND (co.name LIKE ? OR co.email LIKE ? OR co.phone LIKE ? OR co.website LIKE ? OR co.tags LIKE ?)${ownerSql('co')}${tagSql('co')}${dateSql('co')}${presetSql(companyDeal,companyTask)}`;
  const sql=kind==='contact'?contacts:kind==='company'?companies:`${contacts} UNION ALL ${companies}`;
  const branchParams=()=>[...Array(5).fill(pattern),...(owner&&owner!=='unassigned'?[Number(owner)]:[]),...(tag?[tag]:[]),...dates.flatMap(row=>[zone,row[2]])];
  const params=kind==='all'?[...branchParams(),...branchParams()]:branchParams();
  const total=(await db.prepare(`SELECT COUNT(*) n FROM (${sql})`).get(...params)).n;
  const items=await db.prepare(`SELECT * FROM (${sql}) ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`).all(...params,size,(page-1)*size);
  res.json({items,total,page,page_size:size,pages:Math.max(1,Math.ceil(total/size))});
});
app.get('/api/entity-tags',auth,async (req,res)=>{
  const kind=value(req.query.kind,20);
  if(!['contact','company','all'].includes(kind))return fail(res,400,'Проверьте тип списка');
  const tables=kind==='all'?['contacts','companies']:[kind==='contact'?'contacts':'companies'];
  const counts=new Map();
  for(const table of tables){const kindName=table==='contacts'?'contact':'company',scope=req.access.sqlText(kindName,'read','e');for(const row of await db.prepare(`SELECT e.tags FROM ${table} e WHERE e.deleted_at IS NULL AND e.tags<>'' AND (${scope})`).all())for(const tag of String(row.tags).split(',').map(item=>item.trim()).filter(Boolean)){const key=tag.toLocaleLowerCase('ru-RU');const previous=counts.get(key);counts.set(key,{tag:previous?.tag||tag,count:(previous?.count||0)+1})}}
  res.json([...counts.values()].sort((a,b)=>b.count-a.count||a.tag.localeCompare(b.tag,'ru')).slice(0,100));
});
app.get('/api/companies',auth,async (req,res) => { const q=value(req.query.q,120),scope=req.access.sql('company','read','co'); res.json(await db.prepare(`SELECT co.*,u.name owner_name FROM companies co LEFT JOIN users u ON u.id=co.owner_id WHERE co.deleted_at IS NULL AND (${scope.sql}) AND (co.name LIKE ? OR co.tags LIKE ?) ORDER BY co.id DESC LIMIT 500`).all(...scope.params,`%${q}%`,`%${q}%`)); });
app.get('/api/companies/:id',auth,async (req,res) => {
  const id=int(req.params.id);
  if(!await entityAllowed(req,'company',id))return fail(res,404,'Компания не найдена');
  const company=await db.prepare('SELECT co.*,u.name owner_name FROM companies co LEFT JOIN users u ON u.id=co.owner_id WHERE co.id=? AND co.deleted_at IS NULL').get(id);
  if(!company)return fail(res,404,'Компания не найдена');
  const contactRead=req.access.sql('contact','read','c'),dealRead=req.access.sql('deal','read','d');
  const contactList=await db.prepare(`SELECT * FROM contacts c WHERE c.company_id=? AND c.deleted_at IS NULL AND (${contactRead.sql}) ORDER BY c.id DESC`).all(id,...contactRead.params);
  const dealView=dealSelect(req);
  const dealList=await db.prepare(`${dealView.sql} WHERE d.company_id=? AND d.deleted_at IS NULL AND (${dealRead.sql}) ORDER BY d.id DESC`).all(...dealView.params,id,...dealRead.params);
  const tasks=taskReadCondition(req,{task:'t',deal:'d',contact:'c',company:'co'});
  const taskRows=await db.prepare(`SELECT t.*,d.name deal_name,u.name owner_name FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN companies co ON co.id=t.company_id LEFT JOIN users u ON u.id=t.owner_id WHERE t.deleted_at IS NULL AND (t.company_id=? OR d.company_id=?) AND (t.deal_id IS NULL OR d.deleted_at IS NULL) AND ${tasks.sql} ORDER BY t.completed_at IS NOT NULL,t.due_at,t.id DESC`).all(id,id,...tasks.params);
  res.json({...company,...await relatedTimeline(db,req,'company',id),contacts:contactList.map(contactView),deals:dealList,tasks:taskRows,activity:await db.prepare("SELECT a.*,u.name author FROM entity_activity a LEFT JOIN users u ON u.id=a.user_id WHERE a.entity_type='company' AND a.entity_id=? ORDER BY a.created_at DESC,a.id DESC LIMIT 500").all(id),timeline_notes:await db.prepare("SELECT n.*,u.name author FROM entity_notes n LEFT JOIN users u ON u.id=n.user_id WHERE n.entity_type='company' AND n.entity_id=? ORDER BY n.id DESC").all(id),custom_fields:await customFieldsFor('company',id),attachments:req.access.policy?.files?.read===true?await attachmentsFor('company',id):[]});
});
app.post('/api/companies',auth,requirePermission('company','create'),async (req,res)=>{
  if(!required(req.body.name,255))return fail(res,400,'Укажите компанию');
  const owner=int(req.body.owner_id??req.user.id);
  if(!await idExists('users',owner))return fail(res,400,'Ответственный не найден');
  if(!await canAssignOwner(req,'company',owner,'create'))return fail(res,403,'Можно назначать только себе');
  const saved={name:req.body.name.trim(),owner_id:owner,website:value(req.body.website,255),address:value(req.body.address,500),phone:value(req.body.phone,80),email:value(req.body.email,254),notes:value(req.body.notes,5000),tags:value(req.body.tags,1000)};
  const id=await db.transaction(async ()=>{const row=await db.prepare('INSERT INTO companies (name,owner_id,website,address,phone,email,notes,tags) VALUES (?,?,?,?,?,?,?,?)').run(saved.name,saved.owner_id,saved.website,saved.address,saved.phone,saved.email,saved.notes,saved.tags);await entityEvent('company',row.lastInsertRowid,req.user.id,'Компания создана');return row.lastInsertRowid})();
  res.status(201).json({id});
});
app.patch('/api/companies/:id',auth,requirePermission('company','edit'),async (req,res)=>{
  const id=int(req.params.id),old=await entityAllowed(req,'company',id)?await db.prepare('SELECT * FROM companies WHERE id=? AND deleted_at IS NULL').get(id):null;
  if(!old)return fail(res,404,'Компания не найдена');
  const x={...old,...req.body},owner=x.owner_id===null?null:int(x.owner_id);
  if(!required(x.name,255)||x.owner_id!==null&&!await idExists('users',owner))return fail(res,400,'Проверьте компанию');
  if(!await canAssignOwner(req,'company',owner,'edit'))return fail(res,403,'Можно назначать только себе');
  const saved={name:x.name.trim(),owner_id:owner,website:value(x.website,255),address:value(x.address,500),phone:value(x.phone,80),email:value(x.email,254),notes:value(x.notes,5000),tags:value(x.tags,1000)};
  await db.transaction(async ()=>{await db.prepare('UPDATE companies SET name=?,owner_id=?,website=?,address=?,phone=?,email=?,notes=?,tags=? WHERE id=?').run(saved.name,saved.owner_id,saved.website,saved.address,saved.phone,saved.email,saved.notes,saved.tags,id);await logEntityChanges('company',id,req.user.id,old,saved)})();
  res.json({ok:true});
});
app.get('/api/contacts',auth,async (req,res) => { const q=value(req.query.q,120),contact=req.access.sql('contact','read','c'),company=req.access.sql('company','read','co'); res.json(await db.prepare(`SELECT c.*,co.name company_name,u.name owner_name FROM contacts c LEFT JOIN companies co ON co.id=c.company_id AND co.deleted_at IS NULL AND (${company.sql}) LEFT JOIN users u ON u.id=c.owner_id WHERE c.deleted_at IS NULL AND (${contact.sql}) AND (c.name LIKE ? OR c.email LIKE ? OR c.tags LIKE ?) ORDER BY c.id DESC LIMIT 500`).all(...company.params,...contact.params,`%${q}%`,`%${q}%`,`%${q}%`).then(rows=>rows.map(contactView))); });
app.get('/api/contacts/:id',auth,async (req,res) => {
  const id=int(req.params.id);
  if(!await entityAllowed(req,'contact',id))return fail(res,404,'Контакт не найден');
  const companyRead=req.access.sql('company','read','co'),dealRead=req.access.sql('deal','read','d');
  const contact=await db.prepare(`SELECT c.*,co.name company_name,u.name owner_name FROM contacts c LEFT JOIN companies co ON co.id=c.company_id AND co.deleted_at IS NULL AND (${companyRead.sql}) LEFT JOIN users u ON u.id=c.owner_id WHERE c.id=? AND c.deleted_at IS NULL`).get(...companyRead.params,id);
  if(!contact)return fail(res,404,'Контакт не найден');
  const dealView=dealSelect(req);
  const dealList=await db.prepare(`${dealView.sql} WHERE (d.contact_id=? OR EXISTS(SELECT 1 FROM deal_contacts dc WHERE dc.deal_id=d.id AND dc.contact_id=?)) AND d.deleted_at IS NULL AND (${dealRead.sql}) ORDER BY d.id DESC`).all(...dealView.params,id,id,...dealRead.params);
  const tasks=taskReadCondition(req,{task:'t',deal:'d',contact:'c',company:'co'});
  const taskRows=await db.prepare(`SELECT t.*,d.name deal_name,u.name owner_name FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN companies co ON co.id=t.company_id LEFT JOIN users u ON u.id=t.owner_id WHERE t.deleted_at IS NULL AND (t.contact_id=? OR d.contact_id=? OR EXISTS(SELECT 1 FROM deal_contacts dc WHERE dc.deal_id=d.id AND dc.contact_id=?)) AND (t.deal_id IS NULL OR d.deleted_at IS NULL) AND ${tasks.sql} ORDER BY t.id DESC`).all(id,id,id,...tasks.params);
  res.json({...contactView(contact),...await relatedTimeline(db,req,'contact',id),deals:dealList,tasks:taskRows,activity:await db.prepare("SELECT a.*,u.name author FROM entity_activity a LEFT JOIN users u ON u.id=a.user_id WHERE a.entity_type='contact' AND a.entity_id=? ORDER BY a.created_at DESC,a.id DESC LIMIT 500").all(id),timeline_notes:await db.prepare("SELECT n.*,u.name author FROM entity_notes n LEFT JOIN users u ON u.id=n.user_id WHERE n.entity_type='contact' AND n.entity_id=? ORDER BY n.id DESC").all(id),custom_fields:await customFieldsFor('contact',id),attachments:req.access.policy?.files?.read===true?await attachmentsFor('contact',id):[]});
});
app.post('/api/contacts',auth,requirePermission('contact','create'),async (req,res)=>{
  if(!required(req.body.name,255))return fail(res,400,'Укажите контакт');
  const company=int(req.body.company_id),owner=int(req.body.owner_id??req.user.id);
  if(company&&!await idExists('companies',company)||!await idExists('users',owner))return fail(res,400,'Проверьте контакт');
  if(!await canAssignOwner(req,'contact',owner,'create'))return fail(res,403,'Можно назначать только себе');
  if(company&&!await entityAllowed(req,'company',company))return fail(res,403,'Нет доступа к компании');
  let details;try{details=contactDetails(req.body)}catch(error){return fail(res,400,error.message)}
  const saved={...details,name:req.body.name.trim(),company_id:company,owner_id:owner,phone:value(req.body.phone,80),email:value(req.body.email,254),position:value(req.body.position,255),telegram:value(req.body.telegram,120),notes:value(req.body.notes,5000),tags:value(req.body.tags,1000)};
  const id=await db.transaction(async ()=>{const row=await db.prepare('INSERT INTO contacts (name,company_id,owner_id,phone,email,position,telegram,notes,tags,contact_methods,time_zone) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(saved.name,saved.company_id,saved.owner_id,saved.phone,saved.email,saved.position,saved.telegram,saved.notes,saved.tags,JSON.stringify(saved.contact_methods),saved.time_zone);await entityEvent('contact',row.lastInsertRowid,req.user.id,'Контакт создан');return row.lastInsertRowid})();
  res.status(201).json({id});
});
app.patch('/api/contacts/:id',auth,requirePermission('contact','edit'),async (req,res)=>{
  const id=int(req.params.id),old=await entityAllowed(req,'contact',id)?await db.prepare('SELECT * FROM contacts WHERE id=? AND deleted_at IS NULL').get(id):null;
  if(!old)return fail(res,404,'Контакт не найден');
  const x={...old,...req.body},company=int(x.company_id),owner=x.owner_id===null?null:int(x.owner_id);
  if(!required(x.name,255)||company&&company!==old.company_id&&!await idExists('companies',company)||x.owner_id!==null&&!await idExists('users',owner))return fail(res,400,'Проверьте контакт');
  if(!await canAssignOwner(req,'contact',owner,'edit'))return fail(res,403,'Можно назначать только себе');
  if(company&&!await entityAllowed(req,'company',company))return fail(res,403,'Нет доступа к компании');
  let details;try{details=contactDetails({...x,contact_methods:req.body.contact_methods===undefined?storedContactMethods(old.contact_methods):req.body.contact_methods})}catch(error){return fail(res,400,error.message)}
  const saved={...details,name:x.name.trim(),company_id:company,owner_id:owner,phone:value(x.phone,80),email:value(x.email,254),position:value(x.position,255),telegram:value(x.telegram??'',120),notes:value(x.notes,5000),tags:value(x.tags,1000)};
  await db.transaction(async ()=>{await db.prepare('UPDATE contacts SET name=?,company_id=?,owner_id=?,phone=?,email=?,position=?,telegram=?,notes=?,tags=?,contact_methods=?,time_zone=? WHERE id=?').run(saved.name,saved.company_id,saved.owner_id,saved.phone,saved.email,saved.position,saved.telegram,saved.notes,saved.tags,JSON.stringify(saved.contact_methods),saved.time_zone,id);await logEntityChanges('contact',id,req.user.id,old,saved)})();
  res.json({ok:true});
});
app.post('/api/entity-notes/:entity_type/:id',auth,async (req,res) => { const type=req.params.entity_type,id=int(req.params.id);if(!['contact','company'].includes(type))return fail(res,404,'Маршрут не найден');if(!allowed(req,type,'edit'))return fail(res,403,'Нет прав на это действие');if(!await entityAllowed(req,type,id))return fail(res,404,'Запись не найдена');if(!required(req.body.body,10000))return fail(res,400,'Введите заметку'); const r=await db.prepare('INSERT INTO entity_notes (entity_type,entity_id,user_id,body) VALUES (?,?,?,?)').run(type,id,req.user.id,req.body.body.trim());res.status(201).json({id:r.lastInsertRowid}); });

app.get('/api/trash/entities',auth,async (req,res)=>{
  const kind=value(req.query.kind,20);
  if(!['contact','company'].includes(kind))return fail(res,400,'Неизвестный тип записи');
  const table=customTables[kind],scope=req.access.sql(kind,'read','e');
  res.json(await db.prepare(`SELECT e.id,e.name,e.deleted_at FROM ${table} e WHERE e.deleted_at IS NOT NULL AND (${scope.sql}) ORDER BY e.deleted_at DESC,e.id DESC LIMIT 500`).all(...scope.params));
});
for(const table of ['contacts','companies']){
  const entity=table==='contacts'?'contact':'company';
  app.delete(`/api/${table}/:id`,auth,requirePermission(entity,'delete'),async (req,res)=>{
    const id=int(req.params.id);if(!await entityAllowed(req,entity,id))return fail(res,404,'Запись не найдена');
    const result=await db.prepare(`UPDATE ${table} SET deleted_at=CURRENT_TIMESTAMP WHERE id=? AND deleted_at IS NULL`).run(id);
    if(!result.changes)return fail(res,404,'Запись не найдена');
    await entityEvent(entity,id,req.user.id,'Запись перемещена в корзину');
    res.json({ok:true});
  });
  app.post(`/api/${table}/:id/restore`,auth,requirePermission(entity,'create'),async (req,res)=>{
    const id=int(req.params.id),scope=req.access.sql(entity,'read','e');
    const record=await db.prepare(`SELECT merged_into_id FROM ${table} e WHERE e.id=? AND e.deleted_at IS NOT NULL AND (${scope.sql})`).get(id,...scope.params);
    if(record?.merged_into_id)return fail(res,409,'Запись объединена с другой и не восстанавливается отдельно');
    const result=await db.prepare(`UPDATE ${table} AS e SET deleted_at=NULL WHERE e.id=? AND e.deleted_at IS NOT NULL AND (${scope.sql})`).run(id,...scope.params);
    if(!result.changes)return fail(res,404,'Запись не найдена в корзине');
    await entityEvent(entity,id,req.user.id,'Запись восстановлена из корзины');
    res.json({ok:true});
  });
}

app.get('/api/trash/deals',auth,async (req,res)=>{const scope=req.access.sql('deal','read','d');res.json(await db.prepare(`SELECT d.id,d.name,d.amount,d.deleted_at,u.name owner_name,s.name stage_name FROM deals d LEFT JOIN users u ON u.id=d.owner_id JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NOT NULL AND (${scope.sql}) ORDER BY d.deleted_at DESC,d.id DESC LIMIT 500`).all(...scope.params))});
app.post('/api/deals/bulk',auth,async (req,res)=>{
  const ids=req.body.ids,action=req.body.action;
  if(!Array.isArray(ids)||ids.length<1||ids.length>500||ids.some(id=>!int(id))||new Set(ids.map(Number)).size!==ids.length)return fail(res,400,'Выберите от 1 до 500 сделок без повторов');
  if(!['owner','stage','task','delete','field','tags'].includes(action))return fail(res,400,'Неизвестное действие');
  if(!allowed(req,action==='task'?'task':'deal',action==='task'?'create':action==='delete'?'delete':'edit'))return fail(res,403,'Нет прав на это действие');
  const recordAction=action==='delete'?'delete':action==='task'?'read':'edit';
  const rows=await db.prepare(`SELECT d.id,d.owner_id,d.stage_id,d.tags,u.group_id owner_group_id FROM deals d LEFT JOIN users u ON u.id=d.owner_id WHERE d.deleted_at IS NULL AND d.id IN (${ids.map(()=>'?').join(',')})`).all(...ids);
  if(rows.length!==ids.length)return fail(res,404,'Одна из сделок не найдена');
  if(rows.some(row=>!req.access.canRow(recordAction,'deal',row)))return fail(res,403,'Нет доступа к одной из сделок');
  const owner=int(req.body.owner_id),stage=int(req.body.stage_id),title=value(req.body.title,500),due=value(req.body.due_at,40)||null,reason=lossReason(req.body.loss_reason??'');
  const field=int(req.body.field_id),fieldRow=action==='field'?await db.prepare("SELECT * FROM custom_fields WHERE id=? AND entity_type='deal'").get(field):null;
  const fieldValue=typeof req.body.value==='string'?req.body.value.trim():null;
  const tagMode=req.body.mode,tagInput=typeof req.body.tags==='string'?req.body.tags:null;
  let tagUpdates=[];
  if(action==='owner'&&(!await idExists('users',owner)||!await canAssignOwner(req,'deal',owner,'edit')))return fail(res,400,'Проверьте ответственного');
  if(action==='stage'&&!await idExists('stages',stage))return fail(res,400,'Проверьте этап');
  if(action==='stage'&&!req.access.stageAllowed(stage))return fail(res,403,'Этап недоступен для этой роли');
  if(action==='stage'&&reason===null)return fail(res,400,'Проверьте причину отказа');
  if(action==='stage')for(const row of rows){if(row.stage_id!==stage){const missing=await missingFields(stage,row.id);if(missing)return fail(res,400,missing)}const ruleError=await stageRules.transitionError(row.stage_id,stage,{admin:req.user.role==='admin'});if(ruleError)return fail(res,403,ruleError)}
  if(action==='task'&&(!required(req.body.title,500)||!await idExists('users',owner||req.user.id)||!await canAssignOwner(req,'task',owner||req.user.id,'create')))return fail(res,400,'Проверьте задачу');
  if(action==='field'){
    if(!fieldRow||fieldValue===null||fieldValue.length>5000)return fail(res,400,'Проверьте поле');
    const valueError=customValueError(fieldRow,fieldValue);if(valueError)return fail(res,400,valueError);
  }
  if(action==='tags'){
    if(!['add','remove','replace'].includes(tagMode)||tagInput===null||tagInput.length>1000)return fail(res,400,'Проверьте теги');
    const incoming=parseTags(tagInput);
    if(!incoming.length&&tagMode!=='replace')return fail(res,400,'Укажите теги');
    tagUpdates=rows.map(row=>{
      const previous=parseTags(row.tags||'');
      const next=tagMode==='replace'?incoming:tagMode==='add'?parseTags([...previous,...incoming].join(',')):previous.filter(tag=>!incoming.some(item=>item.toLocaleLowerCase('ru')===tag.toLocaleLowerCase('ru')));
      return {id:row.id,tags:next.join(', ')};
    });
    if(tagUpdates.some(row=>row.tags.length>1000))return fail(res,400,'Слишком много тегов');
  }
  if(!['owner','stage','task','delete','field','tags'].includes(action))return fail(res,400,'Неизвестное действие');
  await db.transaction(async ()=>{
    for(const row of rows){
      if(action==='owner'){
        await db.prepare('UPDATE deals SET owner_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(owner,row.id);
        await event(row.id,req.user.id,'Ответственный изменён');
      }else if(action==='stage'){
        if(row.stage_id===stage)continue;
        const savedReason=await stageKind(stage)==='lost'?reason:'';
        await db.prepare('UPDATE deals SET stage_id=?,loss_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(stage,savedReason,row.id);
        await event(row.id,req.user.id,`Этап изменён: ${(await db.prepare('SELECT name FROM stages WHERE id=?').get(stage)).name}${savedReason?` · ${savedReason}`:''}`);
        await runStageAutomation(row.id,stage,row.owner_id,req.user.id);
      }else if(action==='task'){
        await db.prepare('INSERT INTO tasks (title,task_type,due_at,deal_id,owner_id) VALUES (?,\'Связаться\',?,?,?)').run(title,due,row.id,owner||req.user.id);
        await event(row.id,req.user.id,'Задача создана массовым действием');
      }else if(action==='field'){
        await db.prepare('INSERT INTO custom_field_values (field_id,entity_id,value) VALUES (?,?,?) ON CONFLICT(field_id,entity_id) DO UPDATE SET value=excluded.value').run(field,row.id,fieldValue);
        await event(row.id,req.user.id,`Поле «${fieldRow.name}» изменено`);
      }else if(action==='tags'){
        await db.prepare('UPDATE deals SET tags=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(tagUpdates.find(item=>item.id===row.id).tags,row.id);
        await event(row.id,req.user.id,'Теги изменены');
      }else{
        await event(row.id,req.user.id,'Сделка перемещена в корзину');
        await db.prepare('UPDATE deals SET deleted_at=CURRENT_TIMESTAMP WHERE id=?').run(row.id);
      }
    }
  })();
  res.json({ok:true,updated:rows.length});
});
app.post('/api/deals/:id/restore',auth,requirePermission('deal','create'),async (req,res)=>{const id=int(req.params.id),deal=await db.prepare('SELECT d.id,d.owner_id,d.stage_id,d.deleted_at,u.group_id owner_group_id FROM deals d LEFT JOIN users u ON u.id=d.owner_id WHERE d.id=?').get(id);if(!deal||!deal.deleted_at)return fail(res,404,'Сделка не найдена в корзине');if(!req.access.canRow('read','deal',deal)||!req.access.stageAllowed(deal.stage_id))return fail(res,403,'Нет доступа к сделке');await db.prepare('UPDATE deals SET deleted_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(id);await event(id,req.user.id,'Сделка восстановлена');res.json({ok:true})});
app.post('/api/deals/quick',auth,requirePermission('deal','create'),async (req,res)=>{
  const stage=int(req.body.stage_id),stageRow=await db.prepare('SELECT kind FROM stages WHERE id=?').get(stage),money=amount(req.body.amount??0);
  const name=value(req.body.name,255),contactName=value(req.body.contact_name,255),phone=value(req.body.contact_phone,80),email=value(req.body.contact_email,254),companyName=value(req.body.company_name,255),address=value(req.body.company_address,500);
  const existingContact=int(req.body.contact_id),existingCompany=int(req.body.company_id),owner=int(req.body.owner_id)||req.user.id;
  if(!name||!stageRow||stageRow.kind!=='active'||money===null||email&&!email.includes('@')||address&&!companyName||existingContact&&(contactName||phone||email)||existingCompany&&companyName||existingContact&&!await idExists('contacts',existingContact)||existingCompany&&!await idExists('companies',existingCompany)||!await idExists('users',owner))return fail(res,400,'Проверьте данные быстрого добавления');
  if(!await canAssignOwner(req,'deal',owner,'create'))return fail(res,403,'Можно назначать только себе');
  if(!req.access.stageAllowed(stage))return fail(res,403,'Этап недоступен для этой роли');
  if(!await linkedEntityAllowed(req,existingContact,existingCompany))return fail(res,403,'Нет доступа к контакту или компании');
  if((contactName||phone||email)&&!allowed(req,'contact','create'))return fail(res,403,'Нет прав на создание контакта');
  if(companyName&&!allowed(req,'company','create'))return fail(res,403,'Нет прав на создание компании');
  if((contactName||phone||email)&&!await canAssignOwner(req,'contact',owner,'create'))return fail(res,403,'Можно назначать только себе');
  if(companyName&&!await canAssignOwner(req,'company',owner,'create'))return fail(res,403,'Можно назначать только себе');
  const values=req.body.custom_values??{};
  if(typeof values!=='object'||Array.isArray(values))return fail(res,400,'Проверьте дополнительные поля');
  const extra=[];
  if(Object.keys(values).length){
    const fields=await db.prepare("SELECT * FROM custom_fields WHERE entity_type='deal'").all();
    for(const [key,raw] of Object.entries(values)){
      const field=fields.find(f=>String(f.id)===key);
      if(!field||typeof raw!=='string'||raw.length>5000)return fail(res,400,'Проверьте дополнительные поля');
      const error=customValueError(field,raw.trim());
      if(error)return fail(res,400,field.name+' — '+error);
      if(raw.trim())extra.push([field.id,raw.trim()]);
    }
  }
  const missing=await missingFields(stage,null,values);
  if(missing)return fail(res,400,missing);
  const dealId=await db.transaction(async ()=>{
    let companyId=existingCompany||null,contactId=existingContact||null;
    if(companyName){companyId=(await db.prepare('INSERT INTO companies (name,owner_id,address) VALUES (?,?,?)').run(companyName,owner,address)).lastInsertRowid;await entityEvent('company',companyId,owner,'Компания создана при быстром добавлении сделки')}
    if(contactName||phone||email){contactId=(await db.prepare('INSERT INTO contacts (name,company_id,owner_id,phone,email) VALUES (?,?,?,?,?)').run(contactName||email||phone,companyId,owner,phone,email)).lastInsertRowid;await entityEvent('contact',contactId,owner,'Контакт создан при быстром добавлении сделки')}
    const created=await db.prepare('INSERT INTO deals (name,stage_id,company_id,contact_id,owner_id,amount,source,tags,description) VALUES (?,?,?,?,?,?,?,?,?)').run(name,stage,companyId,contactId,owner,money,value(req.body.source,255),value(req.body.tags,1000),value(req.body.description,10000));
    if(contactId)await db.prepare('INSERT INTO deal_contacts (deal_id,contact_id) VALUES (?,?)').run(created.lastInsertRowid,contactId);
    for(const [key,val] of extra)await db.prepare('INSERT INTO custom_field_values (field_id,entity_id,value) VALUES (?,?,?)').run(key,created.lastInsertRowid,val);
    await event(created.lastInsertRowid,owner,'Сделка создана');await runStageAutomation(created.lastInsertRowid,stage,owner,owner);await queueDistribution(db,created.lastInsertRowid,'manual');
    return created.lastInsertRowid;
  })();
  res.status(201).json({id:dealId});
});
app.use('/api/deals/:id',auth,async (req,res,next)=>{const id=int(req.params.id);if(!await liveDeal(id))return fail(res,404,'Сделка не найдена');if(!await dealAllowed(req,id))return fail(res,403,'Нет доступа к сделке');next()});
app.get('/api/deals/:id/history-search',auth,async(req,res)=>{
  const term=value(req.query.q,160),id=int(req.params.id);
  if(term.length<2)return res.json({activity:[],emails:[]});
  const offset=Math.min(int(req.query.page)||0,10000)*50;
  const activity=await db.prepare(`SELECT a.*,u.name author FROM activity a LEFT JOIN users u ON u.id=a.user_id
    WHERE a.deal_id=? AND position(lower(?) in lower(a.event))>0 ORDER BY a.created_at DESC,a.id DESC LIMIT 51 OFFSET ?`).all(id,term,offset);
  const rows=req.access.canMail('read')?await db.prepare(`${emailSelect} WHERE e.deal_id=? AND e.deleted_at IS NULL AND
    position(lower(?) in lower(concat_ws(' ',e.subject,e.body,e.from_address)))>0 ORDER BY e.sent_at DESC,e.id DESC LIMIT 51 OFFSET ?`).all(id,term,offset):[];
  const emails=(await hydrateEmails(db,rows.slice(0,50))).map(row=>{
    const item=emailView(row,{preview:true});
    const at=row.body?.toLocaleLowerCase('ru-RU').indexOf(term.toLocaleLowerCase('ru-RU'))??-1;
    if(at>=0&&at+term.length>item.text.length)item.text='…'+row.body.slice(Math.max(0,at-90),at+term.length+90)+'…';
    return item;
  });
  res.json({activity:activity.slice(0,50),emails,more:activity.length>50||rows.length>50});
});
app.post('/api/deals/:id/duplicate',auth,requirePermission('deal','create'),async (req,res)=>{
  const sourceId=int(req.params.id),source=await db.prepare('SELECT * FROM deals WHERE id=? AND deleted_at IS NULL').get(sourceId);
  const stage=await db.prepare("SELECT id FROM stages WHERE pipeline_id=(SELECT pipeline_id FROM stages WHERE id=?) AND kind='active' ORDER BY sort_order,id LIMIT 1").get(source.stage_id);
  if(!stage)return fail(res,409,'В воронке нет активного этапа');
  if(!req.access.stageAllowed(stage.id))return fail(res,403,'Этап недоступен для этой роли');
  const contacts=await dealContactsFor(req,sourceId),contactId=contacts.some(item=>item.id===source.contact_id)?source.contact_id:contacts[0]?.id||null;
  const companyId=source.company_id&&await entityAllowed(req,'company',source.company_id)?source.company_id:null;
  const ownerId=await canAssignOwner(req,'deal',source.owner_id,'create')?source.owner_id||req.user.id:req.user.id;
  const missing=await missingFields(stage.id,sourceId);if(missing)return fail(res,400,missing);
  const suffix=' (копия)',name=source.name.slice(0,255-suffix.length)+suffix;
  const id=await db.transaction(async ()=>{
    const created=await db.prepare('INSERT INTO deals (name,stage_id,company_id,contact_id,owner_id,amount,source,tags,description) VALUES (?,?,?,?,?,?,?,?,?)').run(name,stage.id,companyId,contactId,ownerId,source.amount,source.source,source.tags,source.description);
    const dealId=created.lastInsertRowid;
    const addContact=db.prepare('INSERT INTO deal_contacts (deal_id,contact_id) VALUES (?,?)');
    for(const contact of contacts)await addContact.run(dealId,contact.id);
    await db.prepare("INSERT INTO custom_field_values (field_id,entity_id,value) SELECT v.field_id,?,v.value FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id AND f.entity_type='deal' WHERE v.entity_id=?").run(dealId,sourceId);
    await event(dealId,req.user.id,`Сделка создана как копия #${sourceId}`);
    await runStageAutomation(dealId,stage.id,ownerId,req.user.id);
    return dealId;
  })();
  res.status(201).json({id});
});
const dealSelect=(req)=>{
  const linkedRead=req.access.sql('contact','read','linked'),contactRead=req.access.sql('contact','read','c'),companyRead=req.access.sql('company','read','co'),taskRead=req.access.sql('task','read','t');
  const sql=`SELECT d.*,s.name stage_name,s.color stage_color,s.pipeline_id,s.kind,
p.name pipeline_name,u.name owner_name,c.name contact_name,co.name company_name,co.phone company_phone,co.email company_email,co.website company_website,co.address company_address,
  (SELECT group_concat(linked.name,' ') FROM deal_contacts dc JOIN contacts linked ON linked.id=dc.contact_id AND linked.deleted_at IS NULL AND (${linkedRead.sql}) WHERE dc.deal_id=d.id) contact_names,
  (SELECT COUNT(*) FROM deal_contacts dc JOIN contacts linked ON linked.id=dc.contact_id AND linked.deleted_at IS NULL AND (${linkedRead.sql}) WHERE dc.deal_id=d.id) contact_count,
  (SELECT json_group_object(v.field_id,v.value) FROM custom_field_values v JOIN custom_fields f ON f.id=v.field_id AND f.entity_type='deal' WHERE v.entity_id=d.id) custom_values,
  (SELECT c.kind FROM deal_communications c WHERE c.deal_id=d.id ORDER BY c.id DESC LIMIT 1) last_communication_kind,
  (SELECT substr(COALESCE(NULLIF(c.subject,''),c.body),1,160) FROM deal_communications c WHERE c.deal_id=d.id ORDER BY c.id DESC LIMIT 1) last_communication_text,
  (SELECT COUNT(*) FROM tasks t WHERE t.deal_id=d.id AND t.deleted_at IS NULL AND t.completed_at IS NULL AND (${taskRead.sql})) open_tasks_count,
  (SELECT COUNT(*) FROM tasks t WHERE t.deal_id=d.id AND t.deleted_at IS NULL AND t.completed_at IS NULL AND datetime(t.due_at)<datetime('now') AND (${taskRead.sql})) overdue_tasks_count,
  (SELECT MIN(t.due_at) FROM tasks t WHERE t.deal_id=d.id AND t.deleted_at IS NULL AND t.completed_at IS NULL AND t.due_at IS NOT NULL AND (${taskRead.sql})) next_task_at
  FROM deals d JOIN stages s ON s.id=d.stage_id JOIN pipelines p ON p.id=s.pipeline_id LEFT JOIN users u ON u.id=d.owner_id LEFT JOIN contacts c ON c.id=d.contact_id AND c.deleted_at IS NULL AND (${contactRead.sql}) LEFT JOIN companies co ON co.id=d.company_id AND co.deleted_at IS NULL AND (${companyRead.sql})`;
  return {sql,params:[...linkedRead.params,...linkedRead.params,...taskRead.params,...taskRead.params,...taskRead.params,...contactRead.params,...companyRead.params]};
};
app.get('/api/dashboard',auth,async (req,res)=>{
  const from=value(req.query.from,10),to=value(req.query.to,10),scope=value(req.query.scope,10),q=value(req.query.q,120);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>=to||!['all','mine'].includes(scope))return fail(res,400,'Проверьте период рабочего стола');
  const bounds=await accountRange(db,from,to);
  const dealRead=req.access.sqlText('deal','read','d');
  const dealWhere=`d.deleted_at IS NULL AND (${dealRead})${scope==='mine'?` AND d.owner_id=${req.user.id}`:''}`;
  const taskWhere=`t.deleted_at IS NULL AND (${req.access.sqlText('task','read','t')}) AND (t.deal_id IS NULL OR (d.id IS NOT NULL AND d.deleted_at IS NULL AND (${dealRead}))) AND (t.contact_id IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL AND (${req.access.sqlText('contact','read','c')}))) AND (t.company_id IS NULL OR (co.id IS NOT NULL AND co.deleted_at IS NULL AND (${req.access.sqlText('company','read','co')})))${scope==='mine'?` AND t.owner_id=${req.user.id}`:''}`;
  const taskFrom=`FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN companies co ON co.id=t.company_id`;
  const taskCount=async (condition,params=[])=>(await db.prepare(`SELECT COUNT(*) n ${taskFrom} WHERE ${taskWhere} AND ${condition}`).get(...params)).n;
  const overdue=await taskCount("t.completed_at IS NULL AND t.due_at IS NOT NULL AND julianday(t.due_at)<julianday('now')");
  const completed=await taskCount('t.completed_at IS NOT NULL AND sqlite_ts(t.completed_at)>=?::timestamp AND sqlite_ts(t.completed_at)<?::timestamp',bounds);
  // Удалённые задачи не попадают в списки и не раскрываются через сводку сотрудника.
  const deletedCompletions=req.access.isAdmin&&scope==='all'
    ?(await db.prepare(`SELECT COUNT(DISTINCT h.task_id) n FROM amo_task_completions h
        JOIN tasks t ON t.id=h.task_id WHERE t.deleted_at IS NOT NULL
        AND h.occurred_at>=?::timestamp AND h.occurred_at<?::timestamp`).get(...bounds)).n:0;
  const todo=await taskCount('t.completed_at IS NULL');
  const dueInPeriod=await taskCount('t.completed_at IS NULL AND t.due_at IS NOT NULL AND sqlite_ts(t.due_at)>=?::timestamp AND sqlite_ts(t.due_at)<?::timestamp',bounds);
  const without=await db.prepare(`SELECT COUNT(*) n,COALESCE(SUM(d.amount),0) amount FROM deals d JOIN stages s ON s.id=d.stage_id WHERE ${dealWhere} AND s.kind='active' AND NOT EXISTS(SELECT 1 FROM tasks t WHERE t.deal_id=d.id AND t.deleted_at IS NULL AND t.completed_at IS NULL${scope==='mine'?` AND t.owner_id=${req.user.id}`:''})`).get();
  const sources=await db.prepare(`SELECT COALESCE(NULLIF(TRIM(d.source),''),'Без источника') name,COUNT(*) count FROM deals d WHERE ${dealWhere} AND sqlite_ts(d.created_at)>=?::timestamp AND sqlite_ts(d.created_at)<?::timestamp GROUP BY 1 ORDER BY 2 DESC,1 LIMIT 6`).all(...bounds);
  const periodDealCount=(await db.prepare(`SELECT COUNT(*) n FROM deals d WHERE ${dealWhere} AND sqlite_ts(d.created_at)>=?::timestamp AND sqlite_ts(d.created_at)<?::timestamp`).get(...bounds)).n;
  const managerRows=await db.prepare(`SELECT d.owner_id id,COALESCE(u.name,'Другие') name,COUNT(*) count,COALESCE(SUM(d.amount),0) amount FROM deals d JOIN stages s ON s.id=d.stage_id LEFT JOIN users u ON u.id=d.owner_id WHERE ${dealWhere} AND s.kind='active' GROUP BY d.owner_id,u.name ORDER BY 4 DESC`).all();
  const pattern=`%${q}%`;
  const recent=await db.prepare(`SELECT d.id,d.name,d.amount,d.source,d.created_at,s.name stage_name,u.name owner_name,c.name contact_name,co.name company_name FROM deals d JOIN stages s ON s.id=d.stage_id LEFT JOIN users u ON u.id=d.owner_id LEFT JOIN contacts c ON c.id=d.contact_id AND c.deleted_at IS NULL AND (${req.access.sqlText('contact','read','c')}) LEFT JOIN companies co ON co.id=d.company_id AND co.deleted_at IS NULL AND (${req.access.sqlText('company','read','co')}) WHERE ${dealWhere} AND (d.name LIKE ? OR d.source LIKE ? OR c.name LIKE ? OR co.name LIKE ?) ORDER BY d.created_at DESC,d.id DESC LIMIT 6`).all(pattern,pattern,pattern,pattern);
  const events=await db.prepare(`SELECT t.id,t.title,t.due_at,d.name deal_name,c.name contact_name,co.name company_name ${taskFrom} WHERE ${taskWhere} AND t.completed_at IS NULL ORDER BY t.due_at IS NULL,t.due_at,t.id DESC LIMIT 12`).all();
  const zone=(await accountSettings()).time_zone,month=(await db.prepare("SELECT to_char(now() AT TIME ZONE ?, 'YYYY-MM') AS month_key,to_char(now() AT TIME ZONE ?, 'DD') AS day_number").get(zone,zone));
  const personal=scope==='mine'||req.access.scope('deal','read')!=='all'||req.access.stages().length>0;
  const goal=(await db.prepare('SELECT COALESCE(SUM(amount),0) amount,COALESCE(SUM(deals),0) deals FROM sales_goals WHERE month=? AND (?=0 OR user_id=?)').get(month.month_key,personal?1:0,req.user.id));
  const won=(await db.prepare(`SELECT COALESCE(SUM(d.amount),0) amount,COUNT(*) deals FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND s.kind='won' AND (${dealRead}) AND (?=0 OR d.owner_id=?) AND to_char(sqlite_ts(d.closed_at) AT TIME ZONE 'UTC' AT TIME ZONE ?,'YYYY-MM')=?`).get(personal?1:0,req.user.id,zone,month.month_key));
  const [year,number]=month.month_key.split('-').map(Number),days=new Date(Date.UTC(year,number,0)).getUTCDate();
  const sales_goal={month:month.month_key,personal,goal_amount:Number(goal.amount),goal_deals:Number(goal.deals),won_amount:Number(won.amount),won_deals:Number(won.deals),forecast:Math.round(Number(won.amount)/Number(month.day_number)*days)};
  const latest_files=req.access.policy.files.read?await db.prepare(`SELECT a.id,a.filename,a.created_at,d.id deal_id,d.name deal_name FROM attachments a JOIN deals d ON a.entity_type='deal' AND d.id=a.entity_id WHERE d.deleted_at IS NULL AND (${dealRead}) ORDER BY a.created_at DESC,a.id DESC LIMIT 6`).all():[];
  res.json({overdue,completed,deletedCompletions,todo,dueInPeriod,without,sources,periodDealCount,managerRows,recent,events,sales_goal,latest_files});
});
app.post('/api/deal-pages',auth,async(req,res)=>{
  const body=req.body||{};
  if(!validDealFilter(body.filter)||!['all','active','won','lost','closed'].includes(body.kind)||
    body.pipeline!=null&&!int(body.pipeline)||typeof body.search!=='string'||body.search.length>1000)return fail(res,400,'Проверьте фильтр сделок');
  res.json(await dealPage(db,dealSelect(req),req.access.sql('deal','read','d'),req.user.id,(await accountSettings()).time_zone,body));
});
app.get('/api/deals',auth,async (req,res) => {
  const pid=int(req.query.pipeline_id), q=value(req.query.q,120), owner=int(req.query.owner_id);
  if (!pid) return fail(res,400,'Укажите воронку');
  const view=dealSelect(req),scope=req.access.sql('deal','read','d'),linked=req.access.sql('contact','read','linked');
  if(req.query.page_kind){
    const kind=req.query.page_kind,before=int(req.query.before);
    if(!['active','won','lost','all'].includes(kind)||req.query.before&&!before)return fail(res,400,'Проверьте параметры страницы');
    const cond=['d.deleted_at IS NULL','('+scope.sql+')','s.pipeline_id=?'];
    const params=[...view.params,...scope.params,pid];
    if(kind!=='all'){cond.push('s.kind=?');params.push(kind)}
    if(before){cond.push('d.id<?');params.push(before)}
    return res.json(await db.prepare(view.sql+' WHERE '+cond.join(' AND ')+' ORDER BY d.id DESC LIMIT 500').all(...params));
  }
  res.json(await db.prepare(`${view.sql} WHERE d.deleted_at IS NULL AND (${scope.sql}) AND s.pipeline_id=? AND (d.name LIKE ? OR co.name LIKE ? OR c.name LIKE ? OR EXISTS(SELECT 1 FROM deal_contacts dc JOIN contacts linked ON linked.id=dc.contact_id AND linked.deleted_at IS NULL AND (${linked.sql}) WHERE dc.deal_id=d.id AND linked.name LIKE ?)) AND (? IS NULL OR d.owner_id=?) AND (s.kind='active' OR d.id IN (SELECT closed.id FROM deals closed JOIN stages cs ON cs.id=closed.stage_id WHERE closed.deleted_at IS NULL AND cs.pipeline_id=? AND cs.kind<>'active' ORDER BY closed.updated_at DESC,closed.id DESC LIMIT 1000)) ORDER BY d.updated_at DESC,d.id DESC LIMIT 6000`).all(...view.params,...scope.params,pid,`%${q}%`,`%${q}%`,`%${q}%`,...linked.params,`%${q}%`,owner,owner,pid));
});
app.get('/api/deals/:id',auth,async (req,res) => {
  const id=int(req.params.id),view=dealSelect(req),dealRead=req.access.sql('deal','read','d');
  const deal=await db.prepare(`${view.sql} WHERE d.id=? AND d.deleted_at IS NULL AND (${dealRead.sql})`).get(...view.params,id,...dealRead.params);
  if(!deal)return fail(res,404,'Сделка не найдена');
  const relatedScope=req.access.sql('deal','read','d');
  const relatedDeals=await db.prepare(`SELECT d.id,d.name,d.amount,d.updated_at,s.kind stage_kind,s.name stage_name,s.color stage_color,p.name pipeline_name,u.name owner_name FROM deals d JOIN stages s ON s.id=d.stage_id JOIN pipelines p ON p.id=s.pipeline_id LEFT JOIN users u ON u.id=d.owner_id WHERE d.deleted_at IS NULL AND d.id<>? AND ((?::bigint IS NOT NULL AND d.company_id=?) OR EXISTS(SELECT 1 FROM deal_contacts candidate JOIN deal_contacts linked ON linked.contact_id=candidate.contact_id WHERE candidate.deal_id=d.id AND linked.deal_id=?)) AND (${relatedScope.sql}) ORDER BY d.updated_at DESC,d.id DESC LIMIT 100`).all(deal.id,deal.company_id,deal.company_id,deal.id,...relatedScope.params);
  const changes=req.access.stages().length?[]:await db.prepare(`SELECT h.id,h.changed_at,h.to_stage_id,h.external_event_id,
    src.name before_name,dest.name after_name,pp.name pipeline_name,u.name author
    FROM deal_stage_changes h LEFT JOIN stages src ON src.id=h.from_stage_id
    JOIN stages dest ON dest.id=h.to_stage_id JOIN pipelines pp ON pp.id=dest.pipeline_id
    LEFT JOIN users u ON u.id=h.user_id WHERE h.deal_id=? AND h.origin IN ('native','amo')
    AND h.from_stage_id IS NOT NULL ORDER BY h.changed_at DESC,h.id DESC`).all(deal.id);
  const stageSince=changes.find(row=>row.to_stage_id===deal.stage_id)?.changed_at||
    (await db.prepare("SELECT created_at FROM activity WHERE deal_id=? AND event LIKE 'Этап изменён:%' ORDER BY created_at DESC,id DESC LIMIT 1").get(deal.id))?.created_at||deal.created_at;
  const contacts=await dealContactsFor(req,deal.id);
  const companyId=deal.company_id&&await entityAllowed(req,'company',deal.company_id)?Number(deal.company_id):0;
  const relatedActivity=await db.prepare("SELECT a.id,a.entity_type,a.entity_id,a.event,a.created_at,u.name author,COALESCE(c.name,co.name) entity_name FROM entity_activity a LEFT JOIN users u ON u.id=a.user_id LEFT JOIN contacts c ON a.entity_type='contact' AND c.id=a.entity_id LEFT JOIN companies co ON a.entity_type='company' AND co.id=a.entity_id WHERE (a.entity_type='contact' AND a.entity_id = ANY(?::bigint[])) OR (a.entity_type='company' AND a.entity_id=?) ORDER BY a.created_at DESC,a.id DESC LIMIT 300").all(contacts.map(c=>Number(c.id)),companyId);
  const taskScope=taskReadCondition(req,{task:'t',deal:'d',contact:'c',company:'co'});
  const tasks=await db.prepare(`SELECT t.*,u.name owner_name,cu.name completed_by_name FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN companies co ON co.id=t.company_id LEFT JOIN users u ON u.id=t.owner_id LEFT JOIN users cu ON cu.id=t.completed_by WHERE t.deal_id=? AND t.deleted_at IS NULL AND ${taskScope.sql} ORDER BY t.completed_at IS NOT NULL,t.due_at`).all(deal.id,...taskScope.params);
  const renewalScope=req.access.sql('deal','read','other');
  const renewals=await db.prepare(`SELECT other.id,other.name,
   (SELECT json_agg(msg ORDER BY msg.created_at DESC,msg.id DESC) FROM
    (SELECT c.id,c.created_at,c.direction,c.subject,c.body,u.name author
     FROM deal_communications c LEFT JOIN users u ON u.id=c.user_id
     WHERE c.deal_id=other.id AND c.kind='message' ORDER BY c.created_at DESC,c.id DESC LIMIT 50) msg) messages
   FROM renewal_links l
   JOIN deals other ON other.id=CASE WHEN l.deal_id=? THEN l.source_id ELSE l.deal_id END
   WHERE (l.deal_id=? OR l.source_id=?) AND other.deleted_at IS NULL AND (${renewalScope.sql}) ORDER BY other.id`).all(deal.id,deal.id,deal.id,...renewalScope.params);
  for(const row of renewals)row.messages=JSON.parse(row.messages||'[]');
  res.json({...deal,renewals,stage_changes:changes,can_view_mail:req.access.canMail('read'),chat:await dealChat(db,deal.id,req.user.id),stage_since:stageSince,contacts,related_activity:relatedActivity,related_deals:relatedDeals,notes:await db.prepare('SELECT n.*,u.name author FROM notes n LEFT JOIN users u ON u.id=n.user_id WHERE deal_id=? ORDER BY n.id DESC').all(deal.id),communications:[...await sharedTelegram(db,req,deal.id,contacts),...await db.prepare('SELECT c.*,u.name author,tc.name telegram_name FROM deal_communications c LEFT JOIN users u ON u.id=c.user_id LEFT JOIN telegram_messages tm ON tm.communication_id=c.id LEFT JOIN telegram_chats tc ON tc.id=tm.chat_id WHERE c.deal_id=?').all(deal.id)].sort((a,b)=>b.id-a.id),activity:await db.prepare('SELECT a.*,u.name author FROM activity a LEFT JOIN users u ON u.id=a.user_id WHERE deal_id=? ORDER BY a.created_at DESC,a.id DESC LIMIT 500').all(deal.id),tasks,custom_fields:await customFieldsFor('deal',deal.id),attachments:req.access.policy?.files?.read===true?await attachmentsFor('deal',deal.id):[],emails:req.access.canMail('read')?await dealEmails(db,deal.id):[]});
});
app.post('/api/deals',auth,requirePermission('deal','create'),async (req,res) => { const stage=int(req.body.stage_id), contact=int(req.body.contact_id), company=int(req.body.company_id), owner=int(req.body.owner_id)||req.user.id, money=amount(req.body.amount??0),reason=lossReason(req.body.loss_reason??''); if (!required(req.body.name,255)||!await idExists('stages',stage)||money===null||reason===null||contact&&!await idExists('contacts',contact)||company&&!await idExists('companies',company)||!await idExists('users',owner)) return fail(res,400,'Проверьте данные сделки'); if(!req.access.stageAllowed(stage))return fail(res,403,'Этап недоступен для этой роли'); const missing=await missingFields(stage);if(missing)return fail(res,400,missing); if(!await canAssignOwner(req,'deal',owner,'create'))return fail(res,403,'Можно назначать только себе'); if(!await linkedEntityAllowed(req,contact,company))return fail(res,403,'Нет доступа к контакту или компании'); const r=await db.transaction(async ()=>{const created=await db.prepare('INSERT INTO deals (name,stage_id,contact_id,company_id,owner_id,amount,source,tags,description,loss_reason) VALUES (?,?,?,?,?,?,?,?,?,?)').run(req.body.name.trim(),stage,contact,company,owner,money,value(req.body.source,255),value(req.body.tags,1000),value(req.body.description,10000),await stageKind(stage)==='lost'?reason:'');if(contact)await db.prepare('INSERT OR IGNORE INTO deal_contacts (deal_id,contact_id) VALUES (?,?)').run(created.lastInsertRowid,contact);await event(created.lastInsertRowid,req.user.id,'Сделка создана');await runStageAutomation(created.lastInsertRowid,stage,owner,req.user.id);await queueDistribution(db,created.lastInsertRowid,'manual');return created})(); res.status(201).json({id:r.lastInsertRowid}); });
app.patch('/api/deals/:id',auth,requirePermission('deal','edit'),async (req,res)=>{
  const id=int(req.params.id),old=await db.prepare('SELECT * FROM deals WHERE id=?').get(id);
  if(!old)return fail(res,404,'Сделка не найдена');
  const x={...old,...req.body},stage=int(x.stage_id),contact=int(x.contact_id),company=int(x.company_id),owner=int(x.owner_id),money=amount(x.amount),reason=lossReason(x.loss_reason);
  if(!required(x.name,255)||!await idExists('stages',stage)||money===null||reason===null||contact&&contact!==old.contact_id&&!await idExists('contacts',contact)||company&&company!==old.company_id&&!await idExists('companies',company)||owner&&!await idExists('users',owner))return fail(res,400,'Проверьте данные сделки');
  if(!await canAssignOwner(req,'deal',owner,'edit'))return fail(res,403,'Можно назначать только себе');
  if(contact!==old.contact_id&&contact&&!await entityAllowed(req,'contact',contact)||company!==old.company_id&&company&&!await entityAllowed(req,'company',company))return fail(res,403,'Нет доступа к контакту или компании');
  if(stage!==old.stage_id){if(!req.access.stageAllowed(stage))return fail(res,403,'Этап недоступен для этой роли');const missing=await missingFields(stage,id);if(missing)return fail(res,400,missing);const ruleError=await stageRules.transitionError(old.stage_id,stage,{admin:req.user.role==='admin'});if(ruleError)return fail(res,403,ruleError)}
  const savedReason=await stageKind(stage)==='lost'?(stage!==old.stage_id&&req.body.loss_reason===undefined?'':reason):'';
  const saved={name:x.name.trim(),stage_id:stage,contact_id:contact,company_id:company,owner_id:owner,amount:money,source:value(x.source,255),tags:value(x.tags,1000),description:value(x.description,10000),loss_reason:savedReason};
  await db.transaction(async ()=>{
    await db.prepare("UPDATE deals SET name=?,stage_id=?,contact_id=?,company_id=?,owner_id=?,amount=?,source=?,tags=?,description=?,loss_reason=?,updated_at=CURRENT_TIMESTAMP WHERE id=?").run(saved.name,saved.stage_id,saved.contact_id,saved.company_id,saved.owner_id,saved.amount,saved.source,saved.tags,saved.description,saved.loss_reason,id);
    if(contact!==old.contact_id){
      if(contact)await db.prepare('INSERT OR IGNORE INTO deal_contacts (deal_id,contact_id) VALUES (?,?)').run(id,contact);
      else if(old.contact_id){
        await db.prepare('DELETE FROM deal_contacts WHERE deal_id=? AND contact_id=?').run(id,old.contact_id);
        const next=await db.prepare('SELECT contact_id FROM deal_contacts WHERE deal_id=? ORDER BY created_at,contact_id LIMIT 1').get(id);
        await db.prepare('UPDATE deals SET contact_id=? WHERE id=?').run(next?.contact_id||null,id);
      }
    }
    if(stage!==old.stage_id){
      const previous=await db.prepare('SELECT s.pipeline_id FROM stages s WHERE s.id=?').get(old.stage_id);
      const current=await db.prepare('SELECT s.name,s.pipeline_id,p.name pipeline_name FROM stages s JOIN pipelines p ON p.id=s.pipeline_id WHERE s.id=?').get(stage);
      await event(id,req.user.id,`Этап изменён: ${current.name}${previous.pipeline_id!==current.pipeline_id?` · Перенос в воронку «${current.pipeline_name}»`:''}${savedReason?` · ${savedReason}`:''}`);
      await runStageAutomation(id,stage,owner,req.user.id);
    }else if(savedReason!==old.loss_reason)await event(id,req.user.id,`Причина отказа: ${savedReason||'Без причины'}`);
    await logDealChanges(id,req.user.id,old,await db.prepare('SELECT * FROM deals WHERE id=?').get(id));
  })();
  res.json({ok:true});
});
app.post('/api/deals/:id/contacts',auth,requirePermission('deal','edit'),async (req,res)=>{const dealId=int(req.params.id),contactId=int(req.body.contact_id),contact=await db.prepare('SELECT id,name FROM contacts WHERE id=? AND deleted_at IS NULL').get(contactId);if(!contact||!await entityAllowed(req,'contact',contactId))return fail(res,400,'Контакт не найден');if(await db.prepare('SELECT 1 FROM deal_contacts WHERE deal_id=? AND contact_id=?').get(dealId,contactId))return fail(res,409,'Контакт уже связан со сделкой');await db.transaction(async ()=>{await db.prepare('INSERT INTO deal_contacts (deal_id,contact_id) VALUES (?,?)').run(dealId,contactId);if(!(await db.prepare('SELECT contact_id FROM deals WHERE id=?').get(dealId)).contact_id)await db.prepare('UPDATE deals SET contact_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(contactId,dealId);await event(dealId,req.user.id,`Контакт добавлен: ${contact.name}`)})();res.status(201).json({ok:true})});
app.post('/api/deals/:id/contacts/new',auth,requirePermission('deal','edit'),requirePermission('contact','create'),async (req,res)=>{
  if(!required(req.body?.name,255))return fail(res,400,'Укажите контакт');
  const dealId=int(req.params.id),deal=await liveDeal(dealId);
  const company=deal.company_id&&await entityAllowed(req,'company',deal.company_id)?deal.company_id:null;
  const saved={name:req.body.name.trim(),company_id:company,owner_id:req.user.id,phone:value(req.body.phone,80),email:value(req.body.email,254),position:value(req.body.position,255)};
  const id=await db.transaction(async ()=>{
    const row=await db.prepare('INSERT INTO contacts (name,company_id,owner_id,phone,email,position) VALUES (?,?,?,?,?,?)').run(saved.name,saved.company_id,saved.owner_id,saved.phone,saved.email,saved.position);
    const contactId=row.lastInsertRowid;
    await entityEvent('contact',contactId,req.user.id,'Контакт создан');
    await db.prepare('INSERT INTO deal_contacts (deal_id,contact_id) VALUES (?,?)').run(dealId,contactId);
    if(!deal.contact_id)await db.prepare('UPDATE deals SET contact_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(contactId,dealId);
    await event(dealId,req.user.id,`Контакт добавлен: ${saved.name}`);
    return contactId;
  })();
  res.status(201).json({id,deal_id:dealId});
});
app.post('/api/deals/:id/company/new',auth,requirePermission('deal','edit'),requirePermission('company','create'),async (req,res)=>{
  if(!required(req.body?.name,255))return fail(res,400,'Укажите компанию');
  if(!await canAssignOwner(req,'company',req.user.id,'create'))return fail(res,403,'Нет прав на создание компании с этим ответственным');
  const dealId=int(req.params.id);
  const id=await db.transaction(async ()=>{
    const row=await db.prepare('INSERT INTO companies (name,owner_id,phone,email,website) VALUES (?,?,?,?,?)').run(req.body.name.trim(),req.user.id,value(req.body.phone,80),value(req.body.email,254),value(req.body.website,255));
    await db.prepare('UPDATE deals SET company_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(row.lastInsertRowid,dealId);
    await entityEvent('company',row.lastInsertRowid,req.user.id,'Компания создана');
    await event(dealId,req.user.id,`Компания добавлена: ${req.body.name.trim()}`);
    return row.lastInsertRowid;
  })();
  res.status(201).json({id,deal_id:dealId});
});
app.delete('/api/deals/:id/contacts/:contactId',auth,requirePermission('deal','edit'),async (req,res)=>{const dealId=int(req.params.id),contactId=int(req.params.contactId);if(!await entityAllowed(req,'contact',contactId))return fail(res,404,'Контакт не связан со сделкой');const linked=await db.prepare('SELECT c.name FROM deal_contacts dc JOIN contacts c ON c.id=dc.contact_id WHERE dc.deal_id=? AND dc.contact_id=?').get(dealId,contactId);if(!linked)return fail(res,404,'Контакт не связан со сделкой');await db.transaction(async ()=>{await db.prepare('DELETE FROM deal_contacts WHERE deal_id=? AND contact_id=?').run(dealId,contactId);if((await db.prepare('SELECT contact_id FROM deals WHERE id=?').get(dealId)).contact_id===contactId){const next=await db.prepare('SELECT contact_id FROM deal_contacts WHERE deal_id=? ORDER BY created_at,contact_id LIMIT 1').get(dealId);await db.prepare('UPDATE deals SET contact_id=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').run(next?.contact_id||null,dealId)}await event(dealId,req.user.id,`Контакт удалён из сделки: ${linked.name}`)})();res.json({ok:true})});
app.post('/api/deals/:id/communications',auth,requirePermission('deal','edit'),async (req,res)=>{
  const id=int(req.params.id),kind=req.body?.kind,direction=req.body?.direction,subject=value(req.body?.subject,255),body=value(req.body?.body,10000);
  if(!['call','email','message'].includes(kind)||!['incoming','outgoing'].includes(direction)||!body)return fail(res,400,'Заполните запись о коммуникации');
  if(kind!=='email'&&subject)return fail(res,400,'Тема доступна только для письма');
  const row=await db.prepare('INSERT INTO deal_communications (deal_id,user_id,kind,direction,subject,body) VALUES (?,?,?,?,?,?)').run(id,req.user.id,kind,direction,subject,body);
  res.status(201).json({id:row.lastInsertRowid});
});
app.post('/api/deals/:id/notes',auth,requirePermission('deal','edit'),async (req,res) => { const id=int(req.params.id); if (!await idExists('deals',id)||!required(req.body.body,10000)) return fail(res,400,'Введите заметку'); const r=await db.prepare('INSERT INTO notes (deal_id,user_id,body) VALUES (?,?,?)').run(id,req.user.id,req.body.body.trim()); await event(id,req.user.id,'Добавлена заметка'); res.status(201).json({id:r.lastInsertRowid}); });
app.patch('/api/deals/:id/notes/:noteId',auth,requirePermission('deal','edit'),async (req,res)=>{
  const dealId=int(req.params.id),noteId=int(req.params.noteId);
  if(typeof req.body.pinned!=='boolean')return fail(res,400,'Укажите, нужно ли закрепить примечание');
  const note=await db.prepare('SELECT id,pinned FROM notes WHERE id=? AND deal_id=?').get(noteId,dealId);
  if(!note)return fail(res,404,'Примечание не найдено');
  const pinned=req.body.pinned?1:0;
  if(note.pinned!==pinned){await db.prepare('UPDATE notes SET pinned=? WHERE id=?').run(pinned,noteId);await event(dealId,req.user.id,pinned?'Примечание закреплено':'Примечание откреплено')}
  res.json({id:noteId,pinned:!!pinned});
});
app.delete('/api/deals/:id',auth,requirePermission('deal','delete'),async (req,res)=>{const id=int(req.params.id);await db.transaction(async ()=>{await event(id,req.user.id,'Сделка перемещена в корзину');await db.prepare('UPDATE deals SET deleted_at=CURRENT_TIMESTAMP WHERE id=?').run(id)})();res.json({ok:true})});
app.get('/api/tasks',auth,async (req,res) => {
  const state=value(req.query.state,20);
  const paged=req.query.paged==='1';
  const before=Number(req.query.before);
  if(paged&&req.query.before!==undefined&&(!Number.isSafeInteger(before)||before<1))return fail(res,400,'Неверная страница задач');
  const order=paged?'t.id DESC':'t.completed_at IS NOT NULL,t.due_at IS NULL,t.due_at,t.id DESC';
  const contact=req.access.sql('contact','read','c'),dealContact=req.access.sql('contact','read','dc'),company=req.access.sql('company','read','co'),dealCompany=req.access.sql('company','read','dco'),contactCompany=req.access.sql('company','read','cco');
  const taskScope=taskReadCondition(req,{task:'t',deal:'d',contact:'c',company:'co'});
  res.json(await db.prepare(`SELECT t.*,(SELECT creator.name FROM users creator WHERE creator.id=t.created_by) creator_name,d.stage_id,s.pipeline_id,d.name deal_name,c.name contact_name,dc.name deal_contact_name,COALESCE(co.name,dco.name,cco.name) company_name,s.name stage_name,s.color stage_color,u.name owner_name FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN contacts c ON c.id=t.contact_id AND c.deleted_at IS NULL AND (${contact.sql}) LEFT JOIN contacts dc ON dc.id=d.contact_id AND dc.deleted_at IS NULL AND (${dealContact.sql}) LEFT JOIN companies co ON co.id=t.company_id AND co.deleted_at IS NULL AND (${company.sql}) LEFT JOIN companies dco ON dco.id=d.company_id AND dco.deleted_at IS NULL AND (${dealCompany.sql}) LEFT JOIN companies cco ON cco.id=c.company_id AND cco.deleted_at IS NULL AND (${contactCompany.sql}) LEFT JOIN stages s ON s.id=d.stage_id LEFT JOIN users u ON u.id=t.owner_id WHERE t.deleted_at IS NULL AND (t.deal_id IS NULL OR d.deleted_at IS NULL) AND (t.contact_id IS NULL OR c.id IS NOT NULL) AND (t.company_id IS NULL OR co.id IS NOT NULL) AND (?='all' OR (?='done' AND t.completed_at IS NOT NULL) OR (? NOT IN ('all','done') AND t.completed_at IS NULL)) AND ${taskScope.sql}
    ${paged&&before?'AND t.id < ?':''} ORDER BY ${order} LIMIT 1000`).all(...contact.params,...dealContact.params,...company.params,...dealCompany.params,...contactCompany.params,state,state,state,...taskScope.params,...(paged&&before?[before]:[])));
});
app.post('/api/tasks',auth,requirePermission('task','create'),async (req,res) => { const deal=int(req.body.deal_id),contact=int(req.body.contact_id),company=int(req.body.company_id),owner=int(req.body.owner_id)||req.user.id; if (!required(req.body.title,500)||deal&&!await idExists('deals',deal)||contact&&!await idExists('contacts',contact)||company&&!await idExists('companies',company)||company&&(deal||contact)||!await idExists('users',owner)) return fail(res,400,'Проверьте задачу'); if(!await canAssignOwner(req,'task',owner,'create'))return fail(res,403,'Можно назначать только себе');if(deal&&!await dealAllowed(req,deal))return fail(res,403,'Нет доступа к сделке');if(!await linkedEntityAllowed(req,contact,company))return fail(res,403,'Нет доступа к контакту или компании');const schedule=taskSchedule(req.body);if(!schedule)return fail(res,400,'Проверьте срок задачи'); const r=await db.prepare('INSERT INTO tasks (title,description,task_type,due_at,duration_minutes,all_day,deal_id,contact_id,company_id,owner_id,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(req.body.title.trim(),value(req.body.description,5000),value(req.body.task_type,50)||'Связаться',schedule.due_at,schedule.duration_minutes,schedule.all_day,deal,contact,company,owner,req.user.id); if (deal) await event(deal,req.user.id,'Задача создана'); res.status(201).json({id:r.lastInsertRowid}); });
app.post('/api/tasks/bulk',auth,async (req,res)=>{
  const ids=req.body.ids,action=req.body.action;
  if(!Array.isArray(ids)||!ids.length||ids.length>1000||ids.some(id=>!Number.isInteger(id)||id<1)||new Set(ids).size!==ids.length||!['complete','delete','owner','date','type'].includes(action))return fail(res,400,'Проверьте выбранные задачи');
  if(!allowed(req,'task',action==='delete'?'delete':'edit'))return fail(res,403,'Нет прав на изменение задач');
  const tasks=await db.prepare(`SELECT id,deal_id,contact_id,company_id,owner_id,completed_at,due_at,duration_minutes,all_day FROM tasks WHERE deleted_at IS NULL AND id IN (${ids.map(()=>'?').join(',')})`).all(...ids);
  if(tasks.length!==ids.length)return fail(res,404,'Одна из задач не найдена');
  if(await someAsync(tasks,async task=>!await taskAllowed(req,task)||task.deal_id&&!await dealAllowed(req,task.deal_id)||!await linkedEntityAllowed(req,task.contact_id,task.company_id)))return fail(res,403,'Нет доступа к одной из задач');
  const owner=int(req.body.owner_id),type=value(req.body.task_type,50),result=value(req.body.result,5000),schedule=action==='date'?taskSchedule(req.body):null;
  if(action==='owner'&&(!await idExists('users',owner)||!await canAssignOwner(req,'task',owner,'edit'))||action==='type'&&!required(type,50)||action==='date'&&(!schedule||!schedule.due_at)||action==='complete'&&(!required(result,5000)||tasks.some(task=>task.completed_at)))return fail(res,400,'Проверьте массовое действие');
  await db.transaction(async ()=>{for(const task of tasks){
    if(action==='delete'){await db.prepare('UPDATE tasks SET deleted_at=CURRENT_TIMESTAMP WHERE id=?').run(task.id);if(task.deal_id)await event(task.deal_id,req.user.id,'Задача перемещена в корзину')}
    if(action==='complete'){await db.prepare('UPDATE tasks SET completed_at=?,completion_result=?,completed_by=? WHERE id=?').run(new Date().toISOString(),result.trim(),req.user.id,task.id);if(task.deal_id)await event(task.deal_id,req.user.id,`Задача выполнена: ${result.trim()}`)}
    if(action==='owner')await db.prepare('UPDATE tasks SET owner_id=? WHERE id=?').run(owner,task.id);
    if(action==='type')await db.prepare('UPDATE tasks SET task_type=? WHERE id=?').run(type.trim(),task.id);
    if(action==='date')await db.prepare('UPDATE tasks SET due_at=?,duration_minutes=?,all_day=? WHERE id=?').run(schedule.due_at,schedule.duration_minutes,schedule.all_day,task.id);
  }})()
  res.json({ok:true,count:tasks.length});
});
app.patch('/api/tasks/:id',auth,requirePermission('task','edit'),async (req,res) => { const id=int(req.params.id),old=await db.prepare('SELECT * FROM tasks WHERE id=? AND deleted_at IS NULL').get(id); if (!old) return fail(res,404,'Задача не найдена'); if(!await taskAllowed(req,old,'edit')||old.deal_id&&!await dealAllowed(req,old.deal_id)||!await linkedEntityAllowed(req,old.contact_id,old.company_id))return fail(res,403,'Нет доступа к задаче');
  if(req.body.schedule_only===true){
    const schedule=taskSchedule(req.body);
    if(!schedule?.due_at)return fail(res,400,'Проверьте срок задачи');
    if(old.completed_at||old.due_at!==req.body.previous_due_at||old.duration_minutes!==req.body.previous_duration||old.all_day!==req.body.previous_all_day)return fail(res,409,'Задача изменилась. Обновите список.');
    const updated=await db.prepare(`UPDATE tasks SET due_at=?,duration_minutes=?,all_day=?
      WHERE id=? AND completed_at IS NULL AND deleted_at IS NULL
      AND due_at IS NOT DISTINCT FROM ? AND owner_id IS NOT DISTINCT FROM ?
      AND deal_id IS NOT DISTINCT FROM ? AND contact_id IS NOT DISTINCT FROM ? AND company_id IS NOT DISTINCT FROM ?
      AND all_day=? AND duration_minutes=? RETURNING id`).get(schedule.due_at,schedule.duration_minutes,schedule.all_day,id,old.due_at,old.owner_id,old.deal_id,old.contact_id,old.company_id,old.all_day,old.duration_minutes);
    if(!updated)return fail(res,409,'Задача изменилась. Обновите список.');
    return res.json({ok:true,...schedule});
  }
  const x={...old,...req.body},owner=int(x.owner_id),deal=int(x.deal_id),contact=int(x.contact_id),company=int(x.company_id); if (!required(x.title,500)||owner&&!await idExists('users',owner)||deal&&!await idExists('deals',deal)||contact&&contact!==old.contact_id&&!await idExists('contacts',contact)||company&&company!==old.company_id&&!await idExists('companies',company)||company&&(deal||contact)) return fail(res,400,'Проверьте задачу');if(!await canAssignOwner(req,'task',owner,'edit'))return fail(res,403,'Можно назначать только себе');if(deal&&!await dealAllowed(req,deal))return fail(res,403,'Нет доступа к сделке');if(!await linkedEntityAllowed(req,contact,company))return fail(res,403,'Нет доступа к контакту или компании'); const result=req.body.completed===true?value(req.body.result,5000):req.body.completed===false?'':old.completion_result;if(req.body.completed===true&&!required(req.body.result,5000))return fail(res,400,'Укажите результат задачи');const completed=req.body.completed===true?new Date().toISOString():req.body.completed===false?null:old.completed_at,schedule=taskSchedule(x);if(!schedule)return fail(res,400,'Проверьте срок задачи'); await db.prepare('UPDATE tasks SET title=?,description=?,task_type=?,due_at=?,duration_minutes=?,all_day=?,owner_id=?,deal_id=?,contact_id=?,company_id=?,completed_at=?,completion_result=?,completed_by=CASE WHEN ?::text IS NULL THEN NULL WHEN completed_at IS NULL THEN ? ELSE completed_by END WHERE id=?').run(x.title.trim(),value(x.description??'',5000),value(x.task_type,50)||'Связаться',schedule.due_at,schedule.duration_minutes,schedule.all_day,owner,deal,contact,company,completed,result,completed,req.user.id,id); if (deal && req.body.completed!==undefined) await event(deal,req.user.id,completed?`Задача выполнена: ${result}`:'Задача возвращена в работу'); res.json({ok:true,completion_result:result}); });
app.get('/api/trash/tasks',auth,async (req,res)=>{const scope=taskReadCondition(req,{task:'t',deal:'d',contact:'c',company:'co'});res.json(await db.prepare(`SELECT t.id,t.title name,t.deleted_at,t.owner_id,t.deal_id,u.name owner_name FROM tasks t LEFT JOIN users u ON u.id=t.owner_id LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN companies co ON co.id=t.company_id WHERE t.deleted_at IS NOT NULL AND ${scope.sql} ORDER BY t.deleted_at DESC,t.id DESC LIMIT 500`).all(...scope.params))});
app.delete('/api/tasks/:id',auth,requirePermission('task','delete'),async (req,res)=>{const id=int(req.params.id),task=await db.prepare('SELECT id,owner_id,deal_id,contact_id,company_id FROM tasks WHERE id=? AND deleted_at IS NULL').get(id);if(!task)return fail(res,404,'Задача не найдена');if(!await taskAllowed(req,task,'delete')||task.deal_id&&!await dealAllowed(req,task.deal_id)||!await linkedEntityAllowed(req,task.contact_id,task.company_id))return fail(res,403,'Нет доступа к задаче');await db.prepare('UPDATE tasks SET deleted_at=CURRENT_TIMESTAMP WHERE id=?').run(id);if(task.deal_id)await event(task.deal_id,req.user.id,'Задача перемещена в корзину');res.json({ok:true})});
app.post('/api/tasks/:id/restore',auth,requirePermission('task','create'),async (req,res)=>{const id=int(req.params.id),task=await db.prepare('SELECT id,owner_id,deal_id,contact_id,company_id FROM tasks WHERE id=? AND deleted_at IS NOT NULL').get(id);if(!task)return fail(res,404,'Задача не найдена в корзине');if(!await taskAllowed(req,task)||task.deal_id&&!await dealAllowed(req,task.deal_id)||!await linkedEntityAllowed(req,task.contact_id,task.company_id))return fail(res,403,'Нет доступа к задаче');await db.prepare('UPDATE tasks SET deleted_at=NULL WHERE id=?').run(id);if(task.deal_id)await event(task.deal_id,req.user.id,'Задача восстановлена');res.json({ok:true})});
app.get('/api/stats',auth,async (req,res) => {
  const pid=int(req.query.pipeline_id),dealRead=req.access.sqlText('deal','read','d');
  const taskVisible=`(${req.access.sqlText('task','read','t')}) AND (t.deal_id IS NULL OR (d.id IS NOT NULL AND d.deleted_at IS NULL AND (${dealRead}))) AND (t.contact_id IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL AND (${req.access.sqlText('contact','read','c')}))) AND (t.company_id IS NULL OR (co.id IS NOT NULL AND co.deleted_at IS NULL AND (${req.access.sqlText('company','read','co')})))`;
  const totals=db.prepare(`SELECT COUNT(*) count,COALESCE(SUM(d.amount),0) amount FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND (${dealRead}) AND s.pipeline_id=? AND s.kind=?`);
  const tasks=`FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN companies co ON co.id=t.company_id WHERE t.deleted_at IS NULL AND t.completed_at IS NULL AND ${taskVisible}`;
  res.json({active:await totals.get(pid,'active'),won:await totals.get(pid,'won'),lost:await totals.get(pid,'lost'),overdue:(await db.prepare(`SELECT COUNT(*) n ${tasks} AND datetime(t.due_at)<datetime('now')`).get()).n,upcoming:(await db.prepare(`SELECT COUNT(*) n ${tasks}`).get()).n,summary:await boardSummary(req,pid)});
});
// The line above the board, as in amoCRM: open tasks of the pipeline's working deals due today and
// overdue, working deals without an open task, deals created today and yesterday (Moscow days), and
// the month's won budget against the employees' goals.
async function boardSummary(req,pid){
  const zone=(await accountSettings()).time_zone;
  const calendar=(await db.prepare("SELECT (now() AT TIME ZONE ?)::date::text today,((now() AT TIME ZONE ?)::date-1)::text yesterday").get(zone,zone));
  const [today,tomorrow]=await accountRange(db,calendar.today,calendar.today,{inclusiveEnd:true}),[yesterday]=await accountRange(db,calendar.yesterday,calendar.today);
  const me=req.user.id;
  const dealRead=req.access.sqlText('deal','read','d');
  const taskVisible=`(${req.access.sqlText('task','read','t')}) AND (t.deal_id IS NULL OR (d.id IS NOT NULL AND d.deleted_at IS NULL AND (${dealRead}))) AND (t.contact_id IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL AND (${req.access.sqlText('contact','read','c')}))) AND (t.company_id IS NULL OR (co.id IS NOT NULL AND co.deleted_at IS NULL AND (${req.access.sqlText('company','read','co')})))`;
  const live=`FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND (${dealRead}) AND s.pipeline_id=?`;
  const open=`FROM tasks t JOIN deals d ON d.id=t.deal_id JOIN stages s ON s.id=d.stage_id LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN companies co ON co.id=t.company_id WHERE t.deleted_at IS NULL AND t.completed_at IS NULL AND d.deleted_at IS NULL AND ${taskVisible} AND s.kind='active' AND s.pipeline_id=?`;
  const count=async(sql,...args)=>Number((await db.prepare(sql).get(pid,...args)).n)||0;
  const month=calendar.today.slice(0,7),[y,m]=month.split('-').map(Number),next=m===12?`${y+1}-01`:`${y}-${String(m+1).padStart(2,'0')}`;
  const dealScope=req.access.scope('deal','read');
  let goal=0;
  if(dealScope==='all')goal=Number((await db.prepare('SELECT COALESCE(SUM(amount),0) n FROM sales_goals WHERE month=?').get(month)).n)||0;
  else if(dealScope==='own')goal=Number((await db.prepare('SELECT COALESCE(SUM(amount),0) n FROM sales_goals WHERE month=? AND user_id=?').get(month,me)).n)||0;
  else if(dealScope==='group'&&req.user.group_id!=null)goal=Number((await db.prepare('SELECT COALESCE(SUM(g.amount),0) n FROM sales_goals g JOIN users u ON u.id=g.user_id WHERE g.month=? AND u.group_id=?').get(month,req.user.group_id)).n)||0;
  const monthBounds=await accountRange(db,`${month}-01`,`${next}-01`);
  const won=goal?Number((await db.prepare(`SELECT COALESCE(SUM(d.amount),0) n ${live} AND s.kind='won' AND sqlite_ts(d.closed_at)>=?::timestamp AND sqlite_ts(d.closed_at)<?::timestamp`).get(pid,...monthBounds)).n)||0:0;
  return {
    tasks_today:await count(`SELECT COUNT(*) n ${open} AND datetime(t.due_at)>=? AND datetime(t.due_at)<?`,today,tomorrow),
    without_tasks:await count(`SELECT COUNT(*) n ${live} AND s.kind='active' AND NOT EXISTS (SELECT 1 FROM tasks t WHERE t.deal_id=d.id AND t.deleted_at IS NULL AND t.completed_at IS NULL)`),
    overdue_tasks:await count(`SELECT COUNT(*) n ${open} AND datetime(t.due_at)<datetime('now')`),
    new_today:await count(`SELECT COUNT(*) n ${live} AND d.created_at>=?`,today),
    new_yesterday:await count(`SELECT COUNT(*) n ${live} AND d.created_at>=? AND d.created_at<?`,yesterday,today),
    forecast:goal?{goal,won}:null,
  };
}
import {salesMovements} from './sales-movements.js';
app.get('/api/analytics/tasks',auth,async (req,res) => {
  if(req.access.scope('deal','read')!=='all'||req.access.scope('task','read')!=='all'||req.access.stages().length)return fail(res,403,'Аналитика доступна только при полном доступе к сделкам и задачам');
  const pid=int(req.query.pipeline_id),from=req.query.from,to=req.query.to;
  if(!await idExists('pipelines',pid)||typeof from!=='string'||typeof to!=='string'||!/^(\d{4})-(\d{2})-(\d{2})$/.test(from)||!/^(\d{4})-(\d{2})-(\d{2})$/.test(to)||!Number.isFinite(Date.parse(from))||!Number.isFinite(Date.parse(to))||from>to||Date.parse(to)-Date.parse(from)>366*864e5)return fail(res,400,'Проверьте период аналитики');
  const range=[from,to],bounds=await accountRange(db,from,to,{inclusiveEnd:true});
  res.json(await taskReport(db,taskReadCondition(req),pid,bounds,req.query,(await accountSettings()).time_zone));
});
app.get('/api/analytics/movements',auth,async (req,res) => {
  if(req.access.scope('deal','read')!=='all'||req.access.scope('task','read')!=='all'||req.access.stages().length)return fail(res,403,'Аналитика доступна только при полном доступе к сделкам и задачам');
  const pid=int(req.query.pipeline_id),from=req.query.from,to=req.query.to;
  if(!await idExists('pipelines',pid)||typeof from!=='string'||typeof to!=='string'||!/^(\d{4})-(\d{2})-(\d{2})$/.test(from)||!/^(\d{4})-(\d{2})-(\d{2})$/.test(to)||!Number.isFinite(Date.parse(from))||!Number.isFinite(Date.parse(to))||from>to||Date.parse(to)-Date.parse(from)>366*864e5)return fail(res,400,'Проверьте период аналитики');
  const range=[from,to],bounds=await accountRange(db,from,to,{inclusiveEnd:true});
  for(const key of ['start','end','owner','actor','field','page']){
    const val=req.query[key];
    if(!val||(['owner','actor'].includes(key)&&val==='none'))continue;
    if(!/^\d{1,15}$/.test(val))return fail(res,400,'Проверьте отбор');
  }
  if(['tag','value'].some(k=>req.query[k]!=null&&(typeof req.query[k]!=='string'||req.query[k].length>255)))return fail(res,400,'Проверьте фильтр');
  res.json(await salesMovements(db,pid,bounds,req.query));
});
app.get('/api/analytics',auth,async (req,res) => {
  if(req.access.scope('deal','read')!=='all'||req.access.scope('task','read')!=='all'||req.access.stages().length)return fail(res,403,'Аналитика доступна только при полном доступе к сделкам и задачам');
  const pid=int(req.query.pipeline_id),from=req.query.from,to=req.query.to;
  if(!await idExists('pipelines',pid)||typeof from!=='string'||typeof to!=='string'||!/^(\d{4})-(\d{2})-(\d{2})$/.test(from)||!/^(\d{4})-(\d{2})-(\d{2})$/.test(to)||!Number.isFinite(Date.parse(from))||!Number.isFinite(Date.parse(to))||from>to||Date.parse(to)-Date.parse(from)>366*864e5)return fail(res,400,'Проверьте период аналитики');
  const range=[from,to],bounds=await accountRange(db,from,to,{inclusiveEnd:true});
  if(req.query.report==='people')return res.json({staff:await staff(db,req.query.all==='1'?0:pid,bounds)});
  if(req.query.report==='events')return res.json(await eventReport(db,req,pid,bounds,taskReadCondition(req)));
  const stageRows=await db.prepare('SELECT s.id,s.name,s.color,s.kind,s.sort_order,COUNT(d.id) count,COALESCE(SUM(d.amount),0) amount FROM stages s LEFT JOIN deals d ON d.stage_id=s.id AND d.deleted_at IS NULL WHERE s.pipeline_id=? GROUP BY s.id ORDER BY s.sort_order,s.id').all(pid);
  const zone=(await accountSettings()).time_zone;
  const movement=await db.prepare(`WITH history AS (
    SELECT c.*,CASE WHEN LEAD(c.origin) OVER(PARTITION BY c.deal_id ORDER BY c.changed_at,c.id) IN ('native','amo') THEN LEAD(c.changed_at) OVER(PARTITION BY c.deal_id ORDER BY c.changed_at,c.id) END exited_at FROM deal_stage_changes c JOIN deals d ON d.id=c.deal_id WHERE d.deleted_at IS NULL
  ), timeline AS (SELECT * FROM history WHERE origin IN ('native','amo')) SELECT s.id,s.name,s.color,s.kind,
    (SELECT COUNT(DISTINCT c.deal_id) FROM timeline c WHERE c.to_stage_id=s.id AND (c.changed_at::timestamp AT TIME ZONE 'UTC' AT TIME ZONE ?)::date BETWEEN ?::date AND ?::date) entered,
    (SELECT COUNT(DISTINCT c.deal_id) FROM timeline c JOIN stages dest ON dest.id=c.to_stage_id WHERE c.from_stage_id=s.id AND dest.kind='lost' AND (c.changed_at::timestamp AT TIME ZONE 'UTC' AT TIME ZONE ?)::date BETWEEN ?::date AND ?::date) lost,
    (SELECT COUNT(DISTINCT c.deal_id) FROM timeline c JOIN stages dest ON dest.id=c.to_stage_id WHERE c.from_stage_id=s.id AND dest.pipeline_id=s.pipeline_id AND (dest.kind='won' OR dest.kind='active' AND dest.sort_order>s.sort_order) AND (c.changed_at::timestamp AT TIME ZONE 'UTC' AT TIME ZONE ?)::date BETWEEN ?::date AND ?::date) advanced,
    (SELECT AVG(GREATEST(0,EXTRACT(EPOCH FROM (c.exited_at::timestamp-c.changed_at::timestamp))/86400)) FROM timeline c WHERE c.to_stage_id=s.id AND c.exited_at IS NOT NULL AND (c.exited_at::timestamp AT TIME ZONE 'UTC' AT TIME ZONE ?)::date BETWEEN ?::date AND ?::date) average_days
    FROM stages s WHERE s.pipeline_id=? ORDER BY s.sort_order,s.id`).all(zone,...range,zone,...range,zone,...range,zone,...range,pid);
  const created=await db.prepare(`SELECT to_char(sqlite_ts(d.created_at) AT TIME ZONE 'UTC' AT TIME ZONE ?,'YYYY-MM-DD') AS day,COUNT(*) count,COALESCE(SUM(d.amount),0) amount FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND s.pipeline_id=? AND sqlite_ts(d.created_at)>=?::timestamp AND sqlite_ts(d.created_at)<?::timestamp GROUP BY day ORDER BY day`).all(zone,pid,...bounds);
  const newDeals=await db.prepare('SELECT COUNT(*) count,COALESCE(SUM(d.amount),0) amount FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND s.pipeline_id=? AND sqlite_ts(d.created_at)>=?::timestamp AND sqlite_ts(d.created_at)<?::timestamp').get(pid,...bounds);
  const people=await db.prepare(`SELECT u.id,u.name,
    (SELECT COUNT(*) FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND d.owner_id=u.id AND s.pipeline_id=? AND s.kind='active') active_deals,
    (SELECT COUNT(*) FROM notes n JOIN deals d ON d.id=n.deal_id JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND n.user_id=u.id AND s.pipeline_id=? AND sqlite_ts(n.created_at)>=?::timestamp AND sqlite_ts(n.created_at)<?::timestamp) notes_added,
    (SELECT COUNT(*) FROM tasks t JOIN deals d ON d.id=t.deal_id JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND t.deleted_at IS NULL AND t.owner_id=u.id AND t.completed_at IS NULL AND s.pipeline_id=?) open_tasks,
    (SELECT COALESCE(SUM(d.amount),0) FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND d.owner_id=u.id AND s.pipeline_id=? AND s.kind='won' AND sqlite_ts(d.closed_at)>=?::timestamp AND sqlite_ts(d.closed_at)<?::timestamp) won_amount
    FROM users u ORDER BY u.name`).all(pid,pid,...bounds,pid,pid,...bounds);
  const journal=await eventReport(db,req,pid,bounds,taskReadCondition(req));
  const sources=await db.prepare("SELECT COALESCE(NULLIF(trim(d.source),''),'Без источника') name,COUNT(*) count FROM deals d JOIN stages s ON s.id=d.stage_id WHERE d.deleted_at IS NULL AND s.pipeline_id=? GROUP BY 1 ORDER BY count DESC,name LIMIT 10").all(pid);
  const contactScope=req.access.sql('contact','read','c');
  const contacts=(await db.prepare(`SELECT COUNT(*) n FROM contacts c WHERE c.deleted_at IS NULL AND (${contactScope.sql}) AND sqlite_ts(c.created_at)>=?::timestamp AND sqlite_ts(c.created_at)<?::timestamp`).get(...contactScope.params,...bounds)).n;
  const insights=req.query.report==='pipeline'?{forecast:await forecast(db,pid)}:req.query.report==='summary'?{breakdown:await breakdown(db,req,pid,bounds)}:{};
  res.json({...insights,from,to,stages:stageRows,movement,created,new_deals:newDeals,people,...journal,sources,new_contacts:contacts});
});
app.get('/api/export/deals.csv',auth,requirePermission('deal','export'),async (req,res) => { const view=dealSelect(req),scope=req.access.sql('deal','read','d'); const rows=await db.prepare(`${view.sql} WHERE d.deleted_at IS NULL AND (${scope.sql}) ORDER BY d.id`).all(...view.params,...scope.params); const fields=['id','name','stage_name','loss_reason','amount','company_name','contact_name','owner_name','source','tags','description']; await audit(req,'export.deals',{details:`Строк: ${rows.length}`});res.type('text/csv; charset=utf-8').set('Content-Disposition','attachment; filename="deals.csv"').send('\uFEFF'+[fields.join(','),...rows.map(r=>fields.map(f=>quoteCsvCell(r[f])).join(','))].join('\r\n')); });
// A single import runs in one synchronous transaction, so its size is capped to keep the server responsive.
const importMaxRows=()=>{const raw=Number(process.env.IMPORT_MAX_ROWS);return Number.isSafeInteger(raw)&&raw>0?raw:5000};
app.post('/api/import/deals.csv',auth,requirePermission('deal','create'),async (req,res) => {
  const pid=int(req.body.pipeline_id);
  if(!await idExists('pipelines',pid)||typeof req.body.csv!=='string'||req.body.csv.length>900000)return fail(res,400,'Неверный CSV или воронка');
  let rows;try{rows=parseCsv(req.body.csv)}catch(e){return fail(res,400,e.message)}
  if(rows.length<2)return fail(res,400,'CSV должен содержать заголовок и хотя бы одну строку');
  if(rows.length-1>importMaxRows())return fail(res,413,`За один раз можно импортировать не больше ${importMaxRows()} строк. Разделите файл на части`);
  const aliases={name:['name','название','название сделки','сделка'],stage:['stage_name','этап','статус'],lossReason:['loss_reason','причина отказа'],amount:['amount','бюджет','сумма','цена'],company:['company_name','компания'],contact:['contact_name','контакт'],owner:['owner_name','ответственный'],source:['source','источник'],tags:['tags','теги'],description:['description','описание']};
  const header=rows[0].map(x=>x.trim().toLowerCase());
  const index=Object.fromEntries(Object.entries(aliases).map(([key,names])=>[key,header.findIndex(h=>names.includes(h))]));
  if(index.name<0)return fail(res,400,'В CSV нужна колонка name или «Название сделки»');
  const getCompany=db.prepare(`SELECT e.id FROM companies e WHERE e.deleted_at IS NULL AND lower(e.name)=lower(?) AND (${req.access.sqlText('company','read','e')}) LIMIT 1`);
  const getContact=db.prepare(`SELECT e.id FROM contacts e WHERE e.deleted_at IS NULL AND lower(e.name)=lower(?) AND e.company_id IS ? AND (${req.access.sqlText('contact','read','e')}) LIMIT 1`);
  if(index.company>=0&&!allowed(req,'company','create')&&await someAsync(rows.slice(1),async row=>String(row[index.company]||'').trim()&&!await getCompany.get(String(row[index.company]).trim())))return fail(res,403,'Нет прав на создание компании');
  if(index.contact>=0&&!allowed(req,'contact','create')&&await someAsync(rows.slice(1),async row=>{const name=String(row[index.contact]||'').trim();if(!name)return false;const companyName=index.company<0?'':String(row[index.company]||'').trim();const companyId=companyName?(await getCompany.get(companyName))?.id:null;return companyName&&!companyId||!await getContact.get(name,companyId)}))return fail(res,403,'Нет прав на создание контакта');
  const stages=(await db.prepare('SELECT id,name,kind FROM stages WHERE pipeline_id=? ORDER BY sort_order').all(pid)).filter(stage=>req.access.stageAllowed(stage.id));
  if(!stages.length)return fail(res,403,'Нет доступных этапов для импорта');
  const insertDeal=db.prepare('INSERT INTO deals (name,stage_id,company_id,contact_id,owner_id,amount,source,tags,description,loss_reason) VALUES (?,?,?,?,?,?,?,?,?,?)');
  const addCompany=db.prepare('INSERT INTO companies (name,owner_id) VALUES (?,?)');
  const addContact=db.prepare('INSERT INTO contacts (name,company_id,owner_id) VALUES (?,?,?)');
  const getOwner=db.prepare('SELECT id FROM users WHERE lower(name)=lower(?) LIMIT 1');
  const imported=db.transaction(async ()=>{let count=0;for(const row of rows.slice(1)){
    const col=key=>index[key]<0?'':String(row[index[key]]||'').trim();
    const name=col('name').slice(0,255);if(!name)continue;
    const stage=stages.find(s=>s.name.toLowerCase()===col('stage').toLowerCase())||stages[0];
    const rawAmount=col('amount').replace(/[\s\u00a0₽]/g,'').replace(',','.');const moneyValue=Math.round(Number(rawAmount||0));
    if(!Number.isSafeInteger(moneyValue)||moneyValue<0)continue;
    let owner=(await getOwner.get(col('owner')))?.id||req.user.id;
    if(!await canAssignOwner(req,'deal',owner,'create'))owner=req.user.id;
    if(!await canAssignOwner(req,'deal',owner,'create'))continue;
    let company=null,contact=null;
    if(col('company'))company=(await getCompany.get(col('company')))?.id||await (async ()=>{const companyOwner=await canAssignOwner(req,'company',owner,'create')?owner:req.user.id;const created=(await addCompany.run(col('company').slice(0,255),companyOwner)).lastInsertRowid;await entityEvent('company',created,req.user.id,'Компания импортирована из CSV');return created})();
    if(col('contact'))contact=(await getContact.get(col('contact'),company))?.id||await (async ()=>{const contactOwner=await canAssignOwner(req,'contact',owner,'create')?owner:req.user.id;const created=(await addContact.run(col('contact').slice(0,255),company,contactOwner)).lastInsertRowid;await entityEvent('contact',created,req.user.id,'Контакт импортирован из CSV');return created})();
    const result=await insertDeal.run(name,stage.id,company,contact,owner,moneyValue,col('source').slice(0,255),col('tags').slice(0,1000),col('description').slice(0,10000),stage.kind==='lost'?col('lossReason').slice(0,120):'');
    if(contact)await db.prepare('INSERT OR IGNORE INTO deal_contacts (deal_id,contact_id) VALUES (?,?)').run(result.lastInsertRowid,contact);await event(result.lastInsertRowid,req.user.id,'Сделка импортирована из CSV');count++;
  }return count});
  const count=await imported();await audit(req,'import.deals',{details:`Импортировано: ${count}`});res.json({imported:count,skipped:rows.length-1-count});
});
const entityCsv={contacts:{table:'contacts',fields:['id','name','company_name','position','phone','email','notes','tags','owner_name','created_at'],aliases:{name:['name','имя','имя контакта','контакт'],company:['company_name','компания'],position:['position','должность'],phone:['phone','телефон'],email:['email','почта','e-mail'],notes:['notes','примечание','описание'],tags:['tags','теги'],owner:['owner_name','ответственный']}},companies:{table:'companies',fields:['id','name','website','phone','email','notes','tags','owner_name','created_at'],aliases:{name:['name','название','название компании','компания'],website:['website','сайт'],phone:['phone','телефон'],email:['email','почта','e-mail'],notes:['notes','примечание','описание'],tags:['tags','теги'],owner:['owner_name','ответственный']}}};
app.get('/api/export/:kind.csv',auth,async (req,res)=>{
  const config=entityCsv[req.params.kind];if(!config)return fail(res,404,'Неизвестный список');
  if(!allowed(req,config.table==='contacts'?'contact':'company','export'))return fail(res,403,'Нет прав на это действие');
  const rows=req.params.kind==='contacts'
    ?await db.prepare(`SELECT c.*,co.name company_name,u.name owner_name FROM contacts c LEFT JOIN companies co ON co.id=c.company_id AND co.deleted_at IS NULL AND (${req.access.sqlText('company','read','co')}) LEFT JOIN users u ON u.id=c.owner_id WHERE c.deleted_at IS NULL AND (${req.access.sqlText('contact','read','c')}) ORDER BY c.id`).all()
    :await db.prepare(`SELECT co.*,u.name owner_name FROM companies co LEFT JOIN users u ON u.id=co.owner_id WHERE co.deleted_at IS NULL AND (${req.access.sqlText('company','read','co')}) ORDER BY co.id`).all();
  await audit(req,`export.${req.params.kind}`,{details:`Строк: ${rows.length}`});
  res.type('text/csv; charset=utf-8').set('Content-Disposition',`attachment; filename="${req.params.kind}.csv"`).send('\uFEFF'+[config.fields.join(','),...rows.map(row=>config.fields.map(field=>quoteCsvCell(row[field])).join(','))].join('\r\n'));
});
app.post('/api/import/:kind.csv',auth,async (req,res)=>{
  const config=entityCsv[req.params.kind];if(!config)return fail(res,404,'Неизвестный список');
  if(!allowed(req,config.table==='contacts'?'contact':'company','create'))return fail(res,403,'Нет прав на это действие');
  if(typeof req.body.csv!=='string'||req.body.csv.length>900000)return fail(res,400,'Неверный CSV');
  let rows;try{rows=parseCsv(req.body.csv)}catch(error){return fail(res,400,error.message)}
  if(rows.length<2)return fail(res,400,'CSV должен содержать заголовок и хотя бы одну строку');
  if(rows.length-1>importMaxRows())return fail(res,413,`За один раз можно импортировать не больше ${importMaxRows()} строк. Разделите файл на части`);
  const header=rows[0].map(column=>column.trim().toLowerCase());
  const index=Object.fromEntries(Object.entries(config.aliases).map(([key,names])=>[key,header.findIndex(column=>names.includes(column))]));
  if(index.name<0)return fail(res,400,'В CSV нужна колонка name или название записи');
  const importCompanyScope=req.access.sqlText('company','read','e'),importContactScope=req.access.sqlText('contact','read','e');
  if(req.params.kind==='contacts'&&index.company>=0&&!allowed(req,'company','create')&&await someAsync(rows.slice(1),async row=>String(row[index.company]||'').trim()&&!await db.prepare(`SELECT e.id FROM companies e WHERE e.deleted_at IS NULL AND lower(e.name)=lower(?) AND (${importCompanyScope}) LIMIT 1`).get(String(row[index.company]).trim())))return fail(res,403,'Нет прав на создание компании');
  const getCompany=db.prepare(`SELECT e.id FROM companies e WHERE e.deleted_at IS NULL AND lower(e.name)=lower(?) AND (${importCompanyScope}) LIMIT 1`);
  const addCompany=db.prepare('INSERT INTO companies (name,owner_id) VALUES (?,?)');
  const addContact=db.prepare('INSERT INTO contacts (name,company_id,owner_id,position,phone,email,notes,tags) VALUES (?,?,?,?,?,?,?,?)');
  const addCompanyFull=db.prepare('INSERT INTO companies (name,owner_id,website,phone,email,notes,tags) VALUES (?,?,?,?,?,?,?)');
  const getOwner=db.prepare('SELECT id FROM users WHERE lower(name)=lower(?) ORDER BY id LIMIT 1');
  const imported=await db.transaction(async ()=>{let count=0;for(const row of rows.slice(1)){
    const col=key=>index[key]<0?'':String(row[index[key]]||'').trim();
    const name=col('name');if(!name||name.length>255)continue;
    const email=col('email');if(email.length>254)continue;
    const importKind=req.params.kind==='contacts'?'contact':'company';
    let owner=(await getOwner.get(col('owner')))?.id||req.user.id;
    if(!await canAssignOwner(req,importKind,owner,'create'))owner=req.user.id;
    if(!await canAssignOwner(req,importKind,owner,'create'))continue;
    if(req.params.kind==='contacts'){
      const companyName=col('company');if(companyName.length>255)continue;
      const companyId=companyName?((await getCompany.get(companyName))?.id||await (async ()=>{const companyOwner=await canAssignOwner(req,'company',owner,'create')?owner:req.user.id;const created=(await addCompany.run(companyName,companyOwner)).lastInsertRowid;await entityEvent('company',created,req.user.id,'Компания импортирована из CSV');return created})()):null;
      const created=(await addContact.run(name,companyId,owner,col('position').slice(0,255),col('phone').slice(0,80),email,col('notes').slice(0,5000),col('tags').slice(0,1000))).lastInsertRowid;await entityEvent('contact',created,req.user.id,'Контакт импортирован из CSV');
    }else{const created=(await addCompanyFull.run(name,owner,col('website').slice(0,255),col('phone').slice(0,80),email,col('notes').slice(0,5000),col('tags').slice(0,1000))).lastInsertRowid;await entityEvent('company',created,req.user.id,'Компания импортирована из CSV')}
    count++;
  }return count})();
  await audit(req,`import.${req.params.kind}`,{details:`Импортировано: ${imported}`});
  res.json({imported,skipped:rows.length-1-imported});
});
// Permanent deletion from the trash (admin only): removes the record, its notes, history,
// custom values and attachment files, so a client's personal data can actually be erased.
function registerPurge(){
  const removeFiles=names=>{for(const name of names){try{unlinkSync(resolve(uploadDir,name))}catch(error){if(error.code!=='ENOENT')console.error('Purge file:',error)}}};
  const cleanup=async (type,id)=>{
    const files=(await db.prepare('SELECT stored_name FROM attachments WHERE entity_type=? AND entity_id=?').all(type,id)).map(row=>row.stored_name);
    await db.prepare('DELETE FROM attachments WHERE entity_type=? AND entity_id=?').run(type,id);
    await db.prepare('DELETE FROM custom_field_values WHERE entity_id=? AND field_id IN (SELECT id FROM custom_fields WHERE entity_type=?)').run(id,type);
    if(type!=='deal'){
      const table=type==='contact'?'contacts':'companies';
      await db.prepare(`DELETE FROM entity_merge_log WHERE entity_type=? AND (source_id IN (SELECT id FROM ${table} WHERE id=? OR merged_into_id=?) OR target_id IN (SELECT id FROM ${table} WHERE id=? OR merged_into_id=?))`).run(type,id,id,id,id);
      await db.prepare('DELETE FROM entity_notes WHERE entity_type=? AND entity_id=?').run(type,id);await db.prepare('DELETE FROM entity_activity WHERE entity_type=? AND entity_id=?').run(type,id);
    }
    return files;
  };
  const kinds={
    deals:{table:'deals',purge:async id=>{const files=await cleanup('deal',id);await db.prepare('DELETE FROM inbox_leads WHERE deal_id=?').run(id);await db.prepare('DELETE FROM deals WHERE id=?').run(id);return files}},
    contacts:{table:'contacts',purge:async id=>{const files=await cleanup('contact',id);await db.prepare('DELETE FROM contacts WHERE id=?').run(id);return files}},
    companies:{table:'companies',purge:async id=>{const files=await cleanup('company',id);await db.prepare('DELETE FROM companies WHERE id=?').run(id);return files}},
    tasks:{table:'tasks',purge:async id=>{await db.prepare('DELETE FROM tasks WHERE id=?').run(id);return []}}
  };
  const nameColumn=kind=>kind==='tasks'?'title':'name';
  const purgeRows=async (req,kind,rows)=>{
    const config=kinds[kind];
    const files=await db.transaction(async()=>{const files=[];for(const row of rows)files.push(...await config.purge(row.id));return files})();
    removeFiles(files);
    for(const row of rows)await audit(req,'record.purged',{target:`${kind}:${row.id}`,details:row.name});
    return rows.length;
  };
  app.delete('/api/trash/:kind/:id',auth,admin,async (req,res)=>{
    const kind=req.params.kind,config=kinds[kind];if(!config)return fail(res,404,'Неизвестный тип записи');
    const row=await db.prepare(`SELECT id,${nameColumn(kind)} name FROM ${config.table} WHERE id=? AND deleted_at IS NOT NULL`).get(int(req.params.id));
    if(!row)return fail(res,404,'Запись не найдена в корзине');
    res.json({ok:true,purged:await purgeRows(req,kind,[row])});
  });
  app.delete('/api/trash/:kind',auth,admin,async (req,res)=>{
    const kind=req.params.kind,config=kinds[kind];if(!config)return fail(res,404,'Неизвестный тип записи');
    const rows=await db.prepare(`SELECT id,${nameColumn(kind)} name FROM ${config.table} WHERE deleted_at IS NOT NULL ORDER BY id LIMIT 5000`).all();
    res.json({ok:true,purged:await purgeRows(req,kind,rows)});
  });
}
await registerMetrika(app,db,{auth,admin,audit,secretFile:secretFilePath(uploadDir)});
registerIntegrations(app,db,{auth,admin,audit,event,entityEvent,logEntityChanges,logDealChanges,runStageAutomation,customValueError,parseTags,taskSchedule,stageRules});
// amoCRM sync status and log for administrators (the portal reads the same through /api/v1/sync/*).
app.get('/api/sync/status',auth,admin,async(_req,res)=>res.json(await syncStatus(db)));
app.get('/api/sync/log',auth,admin,async(req,res)=>{const after=Math.max(0,int(req.query.after)||0),limit=Math.min(500,Math.max(1,int(req.query.limit)||100));res.json(await syncLog(db,{after,limit,action:String(req.query.action||'').slice(0,40),entityType:String(req.query.entity_type||'').slice(0,20),amoId:int(req.query.amo_id)||null,direction:String(req.query.direction||'').slice(0,20)}))});
registerMail(app,db,{auth,admin,audit,requirePermission,secretFile:secretFilePath(uploadDir)});
await initTelegram(db);const telegram=registerTelegram(app,db,{auth,admin,audit,requirePermission,dealAllowed,dealContactsFor,secretFile:secretFilePath(uploadDir)});
registerNotifications(app,db,{auth});
registerReports(app,db,{auth,admin,audit});
registerTeamChat(app,db,{auth,dealAllowed});
registerDistribution(app,db,{auth,admin,audit});
registerAutomations(app,db,{auth,admin,audit});
registerCohort(app,db,{auth});
registerDataQuality(app,db,{auth,admin,uploadDir});
registerMerge(app,db,{auth,admin,audit});
const plugins=registerPlugins(app,db,{auth,admin,audit,confirmDangerousAction,uploadDir,secretFile:secretFilePath(uploadDir)});await plugins.start();
registerPurge();
app.use(express.static(resolve(root,'dist')));
app.get('/{*path}',(req,res) => { if (isApiPath(req.path)) return fail(res,404,'Маршрут не найден'); res.sendFile(resolve(root,'dist/index.html')); });
// Postgres rejects malformed or out-of-range values (ids, numbers) instead of silently matching nothing.
const badInputCodes=new Set(['22P02','22003','22007','22008','22021','2201X','2201W']);
app.use((err,req,res,_next) => { if(badInputCodes.has(err?.code))return fail(res,400,'Проверьте введённые данные'); if(err?.status>=400&&err.status<500)return fail(res,err.status,'Неверный запрос');
  // A query cancelled by statement_timeout, or no free database connection in time: one short line in the log, no stack.
  if(err?.code==='57014'||/timeout exceeded when trying to connect/i.test(err?.message||'')){console.warn(`База не ответила вовремя: ${req.method} ${req.path}`);res.set('Retry-After','5');return fail(res,503,'Сервер занят, повторите через несколько секунд')}
  console.error(err); fail(res,500,'Ошибка сервера'); });
if (process.env.NODE_ENV !== 'test') { const port=Number(process.env.PORT)||3001,host=process.env.HOST||'127.0.0.1'; app.listen(port,host,()=>console.log(`OpenCRM: http://${host}:${port}`)); }
// After a move from amoCRM: with AMO_BASE_URL and AMO_ACCESS_TOKEN set, the card history is loaded from
// amoCRM once in the background (see syncHistoryFromAmo). A failed run is tried again an hour later.
if (process.env.NODE_ENV !== 'test' && process.env.AMO_BASE_URL && (process.env.AMO_ACCESS_TOKEN||process.env.AMO_TOKEN)) {
  const amoHistory=async()=>{
    try {
      const {amoClient,syncHistoryFromAmo}=await import('../scripts/amocrm-lib.mjs');
      const client=amoClient({baseUrl:process.env.AMO_BASE_URL,token:process.env.AMO_ACCESS_TOKEN||process.env.AMO_TOKEN,proxyUrl:process.env.AMO_PROXY_URL||'',minIntervalMs:Math.ceil(1000/Math.min(7,Math.max(0.5,Number(process.env.AMO_RPS)||3))),log:message=>console.log(`amoCRM: ${message.trim()}`)});
      await syncHistoryFromAmo(db,client);
    } catch(error) {
      console.error(`amoCRM: история не загружена: ${error.message}`);
      if(!/401|403|AMO_BASE_URL/.test(error.message))setTimeout(amoHistory,60*60*1000).unref();
    }
  };
  setTimeout(amoHistory,10000).unref();
}
// amoCRM ⇄ OpenCRM sync while both CRMs run: AMOCRM_SYNC_MODE=dry_run|amo_to_opencrm|both (off by
// default), with the same AMO_* connection as the history load. See server/amocrm-sync.js.
if (process.env.NODE_ENV !== 'test' && syncConfig().mode !== 'off') {
  try {
    const {amoClient}=await import('../scripts/amocrm-lib.mjs');
    const client=amoClient({baseUrl:process.env.AMO_BASE_URL,token:process.env.AMO_ACCESS_TOKEN||process.env.AMO_TOKEN,proxyUrl:process.env.AMO_PROXY_URL||'',minIntervalMs:Math.ceil(1000/Math.min(7,Math.max(0.5,Number(process.env.AMO_RPS)||3))),log:message=>console.log(`amoCRM sync: ${message.trim()}`)});
    startAmoSync(db,client,syncConfig(),{log:message=>console.log(message)});
  } catch(error) { console.error(`amoCRM sync не запущен: ${error.message}`); }
}
export { app, db, plugins, telegram };
