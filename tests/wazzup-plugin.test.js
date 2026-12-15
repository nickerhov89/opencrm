import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {writeZip} from '../server/zip.js';
import {processQueues} from '../examples/plugins/wazzup/server.js';
test('Wazzup: packaged plugin, authenticated inbox, ACL, idempotent reply, receipts and ambiguous delivery',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'crm-wazzup-'));process.env.PGLITE_DIR=join(dir,'pg');process.env.UPLOAD_DIR=join(dir,'uploads');process.env.PLUGINS_DIR=join(dir,'plugins');process.env.NODE_ENV='test';
 const {app,db,plugins}=await import('../server/index.js');const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));const base=`http://127.0.0.1:${server.address().port}/api`;let cookie='';
 const request=async(path,method='GET',body,status=200,extra={})=>{const raw=Buffer.isBuffer(body);const response=await fetch(base+path,{method,headers:{'Content-Type':raw?'application/zip':'application/json',Cookie:cookie,...extra},body:body===undefined?undefined:raw?body:JSON.stringify(body)});const data=await response.json();assert.equal(response.status,status,JSON.stringify(data));if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];return data};
 const settings={api_key:'fictional-api-key',webhook_secret:'fictional-long-webhook-secret',channel_ids:'channel-test'},ctx={db,settings};let sends=0;
 const deliver=async(url,options)=>{sends++;assert.equal(url,'https://api.wazzup24.com/v3/message');assert.equal(JSON.parse(options.body).channelId,'channel-test');return new Response(JSON.stringify({messageId:'outgoing-test'}),{status:200,headers:{'Content-Type':'application/json'}})};
 const hook=body=>request('/plugins/wazzup/public/hook','POST',body,200,{Authorization:'Bearer '+settings.webhook_secret});
 try{
  const admin=await request('/setup','POST',{name:'Админ',email:'admin@example.test',password:'test-password-123'}),adminCookie=cookie;
  const zip=writeZip(['plugin.json','server.js','client/index.js'].map(name=>({name,data:readFileSync(new URL('../examples/plugins/wazzup/'+name,import.meta.url))})));
  await request('/admin/plugins','POST',zip,201,{'X-Confirm-Password':'test-password-123'});const configured=await request('/admin/plugins/wazzup','PATCH',{settings});assert.ok(!JSON.stringify(configured).includes(settings.api_key));assert.equal((await request('/admin/plugins/wazzup','PATCH',{enabled:true})).status,'active');
  const pipeline=(await request('/pipelines'))[0],stage=(await request('/stages?pipeline_id='+pipeline.id))[0];
  const contact=await request('/contacts','POST',{name:'Клиент',phone:'+7 900 111-22-33'},201);const deal=await request('/deals','POST',{name:'Заявка',stage_id:stage.id,contact_id:contact.id},201);
  const message={messages:[{messageId:'incoming-test',channelId:'channel-test',chatType:'whatsapp',chatId:'79001112233',text:'Здравствуйте',isEcho:false}]};
  await request('/plugins/wazzup/public/hook','POST',message,403);await hook({test:true});await hook(message);await hook(message);await processQueues(ctx,{fetcher:deliver});
  const list=await request('/plugins/wazzup/messages');assert.equal(list.length,1);assert.equal(list[0].deal_id,deal.id);assert.equal(list[0].can_send,true);
  const body={text:'Добрый день',request_key:'fictional-request-key-0001'};await request('/plugins/wazzup/messages/'+list[0].id+'/reply','POST',body,201);await request('/plugins/wazzup/messages/'+list[0].id+'/reply','POST',body);
  await hook({statuses:[{messageId:'outgoing-test',status:'delivered'}]});await processQueues(ctx,{fetcher:deliver});assert.equal(sends,1);await processQueues(ctx,{fetcher:deliver});assert.equal(sends,1);
  assert.equal((await request('/plugins/wazzup/messages')).find(item=>item.external_id==='outgoing-test').status,'delivered');
  const second={text:'Следующее сообщение',request_key:'fictional-request-key-0002'};await request('/plugins/wazzup/messages/'+list[0].id+'/reply','POST',second,201);await processQueues(ctx,{fetcher:async()=>{sends++;throw Error('timeout')}});assert.equal((await request('/plugins/wazzup/queue')).find(item=>item.request_key===second.request_key).status,'unknown');await processQueues(ctx,{fetcher:deliver});assert.equal(sends,2);
  await request('/users','POST',{name:'Другой',email:'other@example.test',password:'test-password-123',role:'member',deal_access:'own'},201);await request('/login','POST',{email:'other@example.test',password:'test-password-123'});assert.deepEqual(await request('/plugins/wazzup/messages'),[]);await request('/plugins/wazzup/messages/'+list[0].id+'/reply','POST',{text:'x',request_key:'fictional-request-key-0003'},404);
  cookie=adminCookie;
 }finally{await plugins.deactivate('wazzup');await new Promise(resolve=>server.close(resolve));await db.close();rmSync(dir,{recursive:true,force:true})}
});
