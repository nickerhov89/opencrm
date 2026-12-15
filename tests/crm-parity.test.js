import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {formatTimestamp,setAccountTimeZone,parseTimestamp} from '../src/date-time.js';
import {emailHtml} from '../src/email-format.js';
import {entityHistoryItems} from '../src/entity-history-filter.js';

test('UTC timestamps, calendar dates and safe outgoing formatting',()=>{
 setAccountTimeZone('Europe/Moscow');assert.equal(formatTimestamp('2026-12-15 07:04:00',{hour:'2-digit',minute:'2-digit'}),'10:04');
 assert.equal(parseTimestamp('2026-12-15T07:04:00Z').getTime(),parseTimestamp('2026-12-15 07:04:00').getTime());
 setAccountTimeZone('America/New_York');assert.equal(formatTimestamp('2026-12-15',{day:'2-digit',month:'2-digit',year:'numeric'}),'15.12.2026');setAccountTimeZone('Europe/Moscow');
 assert.match(emailHtml('**договор** <img src=x onerror=alert(1)>'),/<strong>договор<\/strong> &lt;img/);assert.ok(!emailHtml('<script>x</script>').includes('<script>'));
 const items=entityHistoryItems({created_at:'2026-12-01',related_activity:[{id:1,event:'Сделка создана',created_at:'2026-12-02'}],emails:[{id:1,subject:'Договор',text:'Материалы',sent_at:'2026-12-03'}]},'contact');
 assert.deepEqual(items.map(item=>item.type),['email','event','event']);
});

test('CRM parity: profiles, scoped linked history, conversations, attachments, trash and individual sessions',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'opencrm-parity-'));process.env.PGLITE_DIR=join(dir,'pg');process.env.UPLOAD_DIR=join(dir,'uploads');process.env.NODE_ENV='test';
 const {app,db}=await import('../server/index.js');const {mailHooks,createSecretBox,outgoingAttachments}=await import('../server/mail.js');
 const sent=[];mailHooks.smtpTransport=()=>({async sendMail(message){sent.push(message)},close(){}});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base=`http://127.0.0.1:${server.address().port}/api`;let cookie='';
 const call=async(path,method='GET',body,status=200,as=cookie)=>{const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',Cookie:as,'User-Agent':'Parity test'},body:body?JSON.stringify(body):undefined});const json=await response.json();assert.equal(response.status,status,JSON.stringify(json));if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];return json};
 try{
 const admin=await call('/setup','POST',{name:'Администратор',email:'admin@example.test',password:'test-password-123'});const adminCookie=cookie;
 assert.equal((await call('/me/profile','PATCH',{name:'Новое имя',phone:'+7 000',profile_note:'Примечание',email_signature:'С уважением'})).email_signature,'С уважением');assert.equal((await call('/me')).name,'Новое имя');
 await call('/settings','PATCH',{name:'Тест CRM',time_zone:'Europe/Minsk'});assert.equal((await call('/settings')).time_zone,'Europe/Minsk');await call('/settings','PATCH',{name:'Тест CRM',time_zone:'Wrong/Zone'},400);
 const member=await call('/users','POST',{name:'Менеджер',email:'member@example.test',password:'test-password-123',role:'member',deal_access:'own'},201);
 const pipeline=(await call('/pipelines'))[0],stages=await call('/stages?pipeline_id='+pipeline.id),active=stages.filter(stage=>stage.kind==='active');
 const company=await call('/companies','POST',{name:'Демо компания'},201),contact=await call('/contacts','POST',{name:'Демо контакт',company_id:company.id},201);
 const makeDeal=owner=>call('/deals','POST',{name:'Демо сделка',stage_id:active[0].id,owner_id:owner,company_id:company.id,contact_id:contact.id},201);
 const own=await makeDeal(member.id),other=await makeDeal(admin.id);
 await call('/deals/'+own.id+'/notes','POST',{body:'Разрешённая заметка'},201);await call('/deals/'+other.id+'/notes','POST',{body:'Чужая заметка'},201);
 await call('/deals/'+own.id+'/communications','POST',{kind:'call',direction:'outgoing',body:'Обсудили предложение'},201);
 // registerMail uses the same secret file under UPLOAD_DIR (see secretFilePath).
 const {secretFilePath}=await import('../server/mail.js');const realBox=createSecretBox(secretFilePath(process.env.UPLOAD_DIR));
 const mailbox=(await db.prepare("INSERT INTO mailboxes(email,auth_type,secret) VALUES (?,'password',?)").run('crm@example.test',realBox.seal({password:'fictional'}))).lastInsertRowid;
 for(const [index,deal] of [[1,own],[2,own],[3,other]])await db.prepare("INSERT INTO emails(mailbox_id,deal_id,direction,message_id,from_address,to_json,subject,subject_key,body,sent_at) VALUES (?,?,'incoming',?,'client@example.test','[]','Тест','тест',? ,?)").run(mailbox,deal.id,`<parity-${index}@example.test>`,deal.id===own.id?'Доступное письмо':'Чужое письмо',`2026-12-${10+index} 09:00:00`);
 const adminHistory=await call('/contacts/'+contact.id);assert.equal(adminHistory.related_notes.length,2);assert.equal(adminHistory.emails.length,3);
 await call('/login','POST',{email:'member@example.test',password:'test-password-123'});const memberCookie=cookie;
 const history=await call('/companies/'+company.id);assert.deepEqual(history.related_notes.map(note=>note.body),['Разрешённая заметка']);assert.equal(history.emails.length,2);assert.equal(history.communications.length,1);
 const grouped=await call('/mail/emails?folder=inbox&grouped=1');assert.equal(grouped.items.length,1);assert.equal(grouped.items[0].thread_count,2);
 const id=grouped.items[0].id;assert.equal((await call('/mail/emails/'+id)).thread.length,1);
 await call('/mail/emails/'+id+'/trash','POST');assert.equal((await call('/mail/emails?folder=trash')).items.length,1);assert.equal((await call('/mail/summary')).unread,1);
 await call('/mail/emails/'+id+'/trash','POST',{restore:true});assert.equal((await call('/mail/emails?folder=trash')).items.length,0);
 await call('/mail/emails/3/trash','POST',{},404);
 cookie=adminCookie;
 const attachment={filename:'proposal.txt',content:Buffer.from('Hello').toString('base64'),content_type:'text/plain'};
 await call('/mail/send','POST',{mailbox_id:mailbox,to:['client@example.test'],subject:'Документ',text:'**Предложение**',attachments:[attachment]},201);
 assert.equal(sent.length,1);assert.equal(sent[0].attachments[0].content.toString(),'Hello');assert.equal(sent[0].disableFileAccess,true);assert.match(sent[0].html,/<strong>Предложение/);
 assert.throws(()=>outgoingAttachments([{filename:'x',content:'abcd='}]),/вложение/);assert.throws(()=>outgoingAttachments([{filename:'x',path:'C:\\secret'}]),/вложение/);
 await call('/login','POST',{email:'admin@example.test',password:'test-password-123'});
 const sessions=await call('/me/sessions');assert.equal(sessions.items.length,2);assert.ok(!JSON.stringify(sessions).includes('token_hash'));assert.ok(sessions.items.every(item=>item.user_agent==='Parity test'));
 const previous=sessions.items.find(item=>!item.current);await call('/me/sessions/'+previous.id,'DELETE');await call('/me','GET',undefined,401,adminCookie);await call('/me/sessions/'+sessions.items.find(item=>item.current).id,'DELETE',undefined,400);
 await call('/deals/'+own.id,'PATCH',{stage_id:active[1].id});await call('/deals/'+own.id,'PATCH',{stage_id:stages.find(stage=>stage.kind==='lost').id});
 const report=await call('/analytics?pipeline_id='+pipeline.id+'&from=2020-01-01&to=2020-12-31');assert.ok(report.movement.every(stage=>Number(stage.entered)===0));
 const today=new Date().toISOString().slice(0,10);const current=await call('/analytics?pipeline_id='+pipeline.id+'&from='+today+'&to='+today);assert.equal(Number(current.movement.find(stage=>stage.id===active[0].id).advanced),1);assert.equal(Number(current.movement.find(stage=>stage.id===active[1].id).lost),1);
 cookie=memberCookie;await call('/me/sessions/'+sessions.items.find(item=>item.current).id,'DELETE',undefined,404);
 }finally{await new Promise(resolve=>server.close(resolve));await db.close();rmSync(dir,{recursive:true,force:true})}
});
