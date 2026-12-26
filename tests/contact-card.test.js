import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {contactDetails} from '../server/contact-details.js';
import {contactMethods,methodLinks} from '../src/contact-methods.js';
import {prepareRichMail} from '../server/rich-mail.js';

test('contact channels preserve formatted phones and generate type-specific actions',()=>{
 const methods=contactMethods({phone:'+7 (915) 964-18-02, +7 999 111-22-33',email:'one@example.test; two@example.test',telegram:'@example_user',contact_methods:[{kind:'max',value:'https://max.ru/u/example-profile'}]});
 assert.equal(methods.length,6);assert.equal(methods[0].value,'+7 (915) 964-18-02');
 assert.deepEqual(methodLinks(methods[0])[0],['Позвонить','tel:+79159641802']);
 assert.ok(methodLinks(methods[0]).some(([,href])=>href==='https://wa.me/79159641802'));
 assert.deepEqual(methodLinks(methods[4]),[['Написать в Telegram','https://t.me/example_user']]);
 assert.deepEqual(methodLinks(methods[5]),[['Написать в MAX','https://max.ru/u/example-profile']]);
 assert.deepEqual(methodLinks({kind:'max',value:'javascript:alert(1)'}),[]);
 assert.throws(()=>contactDetails({contact_methods:[{kind:'email',value:'wrong'}]}),/email/);
 assert.throws(()=>contactDetails({contact_methods:[{kind:'max',value:'https://evil.test/u/123'}]}),/MAX/);
 assert.throws(()=>contactDetails({time_zone:'Unknown/Zone'}),/пояс/);
});

test('outgoing editor formatting survives sanitizing while unsafe styles are discarded',async()=>{
 const result=await prepareRichMail('<p style="text-align:center;position:fixed"><span style="color:#112233;font-size:24px;background-image:url(https://tracker.test)">Текст</span> <mark style="background-color:rgb(255, 242, 168)">важно</mark></p>');
 assert.match(result.html,/text-align:center/);assert.match(result.html,/color:#112233/);assert.match(result.html,/font-size:24px/);assert.match(result.html,/background-color:rgb/);
 assert.doesNotMatch(result.html,/position|background-image|tracker/);assert.match(result.text,/Текст важно/);
});

test('card API saves extra channels, timezone and fields; links companies atomically and respects access',async()=>{
 const folder=mkdtempSync(join(tmpdir(),'opencrm-contact-card-'));
 process.env.NODE_ENV='test';process.env.PGLITE_DIR=join(folder,'pg');process.env.UPLOAD_DIR=join(folder,'uploads');
 const {app,db}=await import('../server/index.js');const {knownAddresses,letterDirection}=await import('../server/mail.js');
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 let cookie='';const base=`http://127.0.0.1:${server.address().port}/api`;
 const request=async(path,method='GET',body,status=200)=>{const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',Cookie:cookie},body:body?JSON.stringify(body):undefined});const result=await response.json();assert.equal(response.status,status,`${method} ${path}: ${JSON.stringify(result)}`);if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];return result};
 try{
  await request('/setup','POST',{name:'Admin',email:'admin@example.test',password:'contact-card-test-password'});
  const pipeline=(await request('/pipelines'))[0],stage=(await request('/stages?pipeline_id='+pipeline.id))[0];
  const contact=await request('/contacts','POST',{name:'Клиент',phone:'+7 (900) 111-22-33',email:'primary@example.test',contact_methods:[{kind:'email',value:'second@example.test',label:'Рабочий'},{kind:'phone',value:'+7 900 444-55-66',label:'Личный'},{kind:'telegram',value:'@example_user'},{kind:'max',value:'https://max.ru/u/profile-id'}],time_zone:'Asia/Yekaterinburg'},201);
  const deal=await request('/deals','POST',{name:'Проверка карточки',stage_id:stage.id,contact_id:contact.id},201);
  const card=await request('/deals/'+deal.id);assert.equal(card.contacts[0].contact_methods.length,4);assert.equal(card.contacts[0].time_zone,'Asia/Yekaterinburg');
  await request('/contacts/'+contact.id,'PATCH',{position:'Директор'});
  assert.equal((await request('/contacts/'+contact.id)).contact_methods.length,4,'unrelated edits preserve all channels');
  assert.equal((await request('/contacts'))[0].contact_methods[0].value,'second@example.test');
  await request('/contacts/'+contact.id,'PATCH',{contact_methods:[{kind:'email',value:'broken'}]},400);
  await request('/contacts/'+contact.id,'PATCH',{time_zone:'Wrong/Zone'},400);
  assert.deepEqual((await knownAddresses(db)).get('second@example.test').contacts,[contact.id]);
  assert.equal(await letterDirection(db,{from_address:'second@example.test'},deal.id,new Set()),'incoming');
  const edited=[...card.contacts[0].contact_methods];edited[0]={...edited[0],value:'updated@example.test'};
  await request('/contacts/'+contact.id,'PATCH',{contact_methods:edited});
  assert.ok((await request('/contacts/'+contact.id)).activity.some(row=>row.event.includes('updated@example.test')));
  const field=await request('/custom-fields','POST',{entity_type:'deal',name:'Пункт из карточки',field_type:'select',options:['Один','Два']},201);
  await request(`/custom-fields/${field.id}/values/${deal.id}`,'PUT',{value:'Два'});
  assert.equal((await request('/deals/'+deal.id)).custom_fields.find(item=>item.id===field.id).value,'Два');
  const company=await request(`/deals/${deal.id}/company/new`,'POST',{name:'Новая компания',email:'company@example.test'},201);
  assert.equal((await request('/deals/'+deal.id)).company_id,company.id);
  await request(`/deals/${deal.id}/company/new`,'POST',{name:''},400);
  assert.equal((await request('/deals/'+deal.id)).company_id,company.id);
  const member=await request('/users','POST',{name:'Reader',email:'reader@example.test',password:'reader-test-password',role:'member',deal_access:'own',contact_access:'own',company_access:'own'},201);
  await request('/login','POST',{email:member.email,password:'reader-test-password'});
  await request(`/deals/${deal.id}/company/new`,'POST',{name:'Forbidden'},403);
  await request('/contacts/'+contact.id,'PATCH',{contact_methods:[]},404);
 }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close();rmSync(folder,{recursive:true,force:true})}
});
