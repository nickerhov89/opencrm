import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,readFileSync,rmSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {Window} from 'happy-dom';
import React,{act} from 'react';

test('card UI: latest history, fixed pinned note, contact actions, company creation and rich email payload',async()=>{
 const cache=resolve('node_modules/.cache');mkdirSync(cache,{recursive:true});const folder=mkdtempSync(join(cache,'card-ui-'));
 const dom=new Window({url:'http://localhost/'});
 const previous=new Map();
 for(const [key,value] of Object.entries({window:dom,document:dom.document,navigator:dom.navigator,localStorage:dom.localStorage,HTMLElement:dom.HTMLElement,Element:dom.Element,Node:dom.Node,DOMParser:dom.DOMParser,MutationObserver:dom.MutationObserver,FileReader:dom.FileReader,getComputedStyle:dom.getComputedStyle.bind(dom),requestAnimationFrame:dom.requestAnimationFrame.bind(dom),cancelAnimationFrame:dom.cancelAnimationFrame.bind(dom),IS_REACT_ACT_ENVIRONMENT:true,fetch:async()=>new Response('[]',{headers:{'Content-Type':'application/json'}})})){
  previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
 }
 let root;
 try{
  await build({stdin:{contents:"export {default as DealPage} from './src/DealPage.jsx'; export {default as DealComposer} from './src/DealComposer.jsx'; export {default as ContactDetails} from './src/ContactDetails.jsx'; export {default as DealCompany} from './src/DealCompany.jsx';",resolveDir:process.cwd(),loader:'jsx'},bundle:true,platform:'node',format:'esm',packages:'external',loader:{'.css':'empty'},outfile:join(folder,'ui.mjs'),logLevel:'silent'});
  const {DealPage,DealComposer,ContactDetails,DealCompany}=await import(pathToFileURL(join(folder,'ui.mjs')));
  const {createRoot}=await import('react-dom/client');
  const container=dom.document.createElement('div');dom.document.body.append(container);root=createRoot(container);
  const contactStyles=dom.document.createElement('style');contactStyles.textContent=['src/deal-contacts.css','src/contact-details.css','src/deal-card-refresh.css'].map(path=>readFileSync(path,'utf8')).join('\n');dom.document.head.append(contactStyles);
  Object.defineProperty(dom.HTMLElement.prototype,'scrollHeight',{configurable:true,get(){return this.classList.contains('timeline-scroll')?1800:0}});
  Object.defineProperty(dom.HTMLElement.prototype,'clientHeight',{configurable:true,get(){return this.classList.contains('timeline-scroll')?400:0}});
  const render=async(Component,props)=>act(async()=>{root.render(React.createElement(Component,props))});
  const click=async element=>{assert.ok(element,'control exists');await act(async()=>element.click())};
  const input=async(element,value)=>{assert.ok(element,'input exists');await act(async()=>{const setter=Object.getOwnPropertyDescriptor(element.tagName==='TEXTAREA'?dom.HTMLTextAreaElement.prototype:dom.HTMLInputElement.prototype,'value').set;setter.call(element,value);element.dispatchEvent(new dom.Event('input',{bubbles:true}));element.dispatchEvent(new dom.Event('change',{bubbles:true}))})};
  const button=text=>[...container.querySelectorAll('button')].find(el=>el.textContent.trim()===text);
  const errors=[];
  const deal={id:1,name:'Тестовая карточка',notes:[{id:1,pinned:true,body:'Закреплённое примечание',created_at:'2026-12-20T12:00:00Z'},{id:2,body:'Последнее событие',created_at:'2026-12-21T12:00:00Z'}],contacts:[{id:1,name:'Клиент',phone:'+7 900 111-22-33',email:'one@example.test',contact_methods:[],custom_fields:[]}],custom_fields:[],tasks:[],activity:[],emails:[],stage_changes:[],contact_id:1};
  const createdFields=[],savedFields=[];
  const props={deal,me:{id:1,role:'admin'},stages:[],pipelines:[],contacts:[],companies:[],users:[],note:'',setNote:()=>{},api:async(path,options)=>{if(path==='/custom-fields'){const field={id:19,...options.body};createdFields.push(field);return field}return {configured:false,accounts:[],others:[]}},onSaveField:async(field,value)=>{savedFields.push({id:field.id,value});return true},mail:{},onError:error=>errors.push(error),onUploaded:async()=>{}};
  await render(DealPage,props);
  assert.equal(dom.getComputedStyle(container.querySelector('.contact-details')).display,'block','contact wrapper must not become a two-column field row');
  assert.equal(dom.getComputedStyle(container.querySelector('.contact-channel')).display,'grid','each phone/email gets its own label and value row');
  assert.equal(dom.getComputedStyle(container.querySelector('.contact-add-channels')).display,'flex','add-channel buttons stay together in their own row');
  const scroll=container.querySelector('.timeline-scroll'),pin=container.querySelector('.deal-pinned-notes');
  assert.ok(pin);assert.equal(scroll.contains(pin),false);assert.equal(scroll.scrollTop,1800,'card opens at the latest event');
  assert.equal(container.querySelector('.detail-layout').style.getPropertyValue('--detail-left-width'),'480px');
  await act(async()=>{scroll.scrollTop=200;scroll.dispatchEvent(new dom.Event('scroll',{bubbles:true}))});
  await render(DealPage,{...props,deal:{...deal,notes:[...deal.notes,{id:3,body:'Ещё событие',created_at:'2026-12-22T12:00:00Z'}]}});
  assert.equal(scroll.scrollTop,200,'refresh preserves the position while reading older events');
  await click(button('Добавить поле'));assert.ok(container.querySelector('[role=dialog]'));assert.match(container.textContent,/Новое поле/);
  await input(container.querySelector('[role=dialog] input'),'Новый пункт');
  await act(async()=>container.querySelector('[role=dialog] form').dispatchEvent(new dom.Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(createdFields[0].name,'Новый пункт');assert.equal(createdFields[0].entity_type,'deal');
  assert.equal(container.querySelector('[role=dialog]'),null,'field editor closes after saving');
  await render(DealPage,{...props,deal:{...deal,custom_fields:[{...createdFields[0],value:''}]}});
  await click(container.querySelector('.custom-field-value'));
  await input(container.querySelector('.custom-editor input'),'Значение пункта');
  await click(container.querySelector('.custom-editor button[title="Сохранить"]'));
  assert.deepEqual(savedFields,[{id:19,value:'Значение пункта'}]);


  let saved;
  await render(ContactDetails,{contact:deal.contacts[0],onSave:async patch=>{saved=patch;return true},onError:error=>errors.push(error),onEmail:()=>{}});
  await click(container.querySelector('.contact-channel-link'));
  assert.equal(container.querySelector('a[href="tel:+79001112233"]')?.textContent,'Позвонить');
  assert.ok(container.querySelector('a[href="https://wa.me/79001112233"]'));
  await click(button('Редактировать'));await input(container.querySelector('input[type=tel]'),'+7 900 222-33-44');
  await act(async()=>container.querySelector('form').dispatchEvent(new dom.Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(saved.phone,'+7 900 222-33-44');
  await click([...container.querySelectorAll('.contact-add-channels button')].find(el=>el.textContent.includes('Email')));
  await input(container.querySelector('input[type=email]'),'second@example.test');
  await act(async()=>container.querySelector('form').dispatchEvent(new dom.Event('submit',{bubbles:true,cancelable:true})));
  assert.deepEqual(saved.contact_methods,[{kind:'email',value:'second@example.test',label:''}]);
  await render(ContactDetails,{contact:{...deal.contacts[0],contact_methods:saved.contact_methods},onSave:async patch=>{saved=patch;return true},onError:error=>errors.push(error)});
  await click([...container.querySelectorAll('.contact-channel-link')].find(el=>el.textContent==='second@example.test'));
  await click(button('Удалить значение'));assert.deepEqual(saved.contact_methods,[]);
  await act(async()=>{const zone=container.querySelector('.contact-zone select');zone.value='Asia/Yekaterinburg';zone.dispatchEvent(new dom.Event('change',{bubbles:true}))});
  assert.equal(saved.time_zone,'Asia/Yekaterinburg');
  await render(ContactDetails,{contact:{...deal.contacts[0],time_zone:saved.time_zone},onSave:async()=>false,onError:error=>errors.push(error)});
  assert.match(container.querySelector('.contact-zone time').textContent,/GMT\+5/);
  await click(container.querySelector('.contact-channel-link'));await click(button('Редактировать'));
  await input(container.querySelector('input[type=tel]'),'+7 900 333-44-55');
  await act(async()=>container.querySelector('form').dispatchEvent(new dom.Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(container.querySelector('input[type=tel]').value,'+7 900 333-44-55','failed contact save preserves the draft');


  let company;
  await render(DealCompany,{deal:{id:1},companies:[],onCreate:async data=>{company=data;return true},onSave:async()=>true});
  await click(button('Добавить компанию'));await click(button('Создать новую компанию'));
  await input(container.querySelector('input[aria-label="Название *"]'),'Новая компания');
  await act(async()=>container.querySelector('form').dispatchEvent(new dom.Event('submit',{bubbles:true,cancelable:true})));
  assert.equal(company.name,'Новая компания');
  let linkedCompany;
  await render(DealCompany,{deal:{id:1},companies:[{id:12,name:'Существующая компания'}],onCreate:async()=>false,onSave:async patch=>{linkedCompany=patch;return true}});
  await click(button('Добавить компанию'));await click(button('Существующая компания'));
  assert.deepEqual(linkedCompany,{company_id:12});
  await render(DealCompany,{deal:{id:1,company_id:12,company_name:'Существующая компания'},companies:[],onSave:async patch=>{linkedCompany=patch;return true}});
  await click(container.querySelector('button[aria-label="Убрать компанию из сделки"]'));
  assert.deepEqual(linkedCompany,{company_id:null});


  let sent,sendAttempts=0;
  await render(DealComposer,{note:'',setNote:()=>{},onError:error=>errors.push(error),mail:{can_send:true,send_mailboxes:[{id:1,email:'sender@example.test'}]},recipients:['one@example.test'],onSendEmail:async payload=>{sent=payload;return ++sendAttempts>1}});
  await click(container.querySelector('[role=tab][aria-selected=false]:nth-child(4)'));
  await input(container.querySelector('input[aria-label="Тема письма"]'),'Материалы');
  // Lazy editor initialization is asynchronous; wait only for its module and effects, with no network.
  for(let attempt=0;attempt<10&&!container.querySelector('.tiptap');attempt++)await act(async()=>{await new Promise(resolve=>setImmediate(resolve))});
  assert.ok(container.querySelector('.tiptap'),'rich editor opens');
  assert.ok(button('Прикрепить'),'attachments are available inside the deal');
  await act(async()=>{const editable=container.querySelector('.tiptap');editable.innerHTML='<p>Письмо клиенту</p>';editable.dispatchEvent(new dom.Event('input',{bubbles:true}));await new Promise(resolve=>setImmediate(resolve))});
  await act(async()=>{const editable=container.querySelector('.tiptap');editable.focus();const range=dom.document.createRange();range.selectNodeContents(editable);const selection=dom.getSelection();selection.removeAllRanges();selection.addRange(range);dom.document.dispatchEvent(new dom.Event('selectionchange'));await new Promise(resolve=>setImmediate(resolve))});
  await click(container.querySelector('button[title="Жирный"]'));
  await act(async()=>{await new Promise(resolve=>dom.requestAnimationFrame(resolve))});
  await click(container.querySelector('[role=tab]:nth-child(3)'));
  await input(container.querySelector('textarea'),'Внутренняя запись о звонке');
  await click(container.querySelector('[role=tab]:nth-child(4)'));
  for(let attempt=0;attempt<10&&!container.querySelector('.tiptap');attempt++)await act(async()=>{await new Promise(resolve=>setImmediate(resolve))});
  assert.equal(container.querySelector('.tiptap').textContent,'Письмо клиенту','email draft stays separate from call and chat notes');
  assert.ok(container.querySelector('.tiptap strong'),'switching modes preserves formatting');
  await click(container.querySelector('.deal-compose-record input'));
  await input(container.querySelector('textarea'),'Обновлённое письмо клиенту');
  await click(container.querySelector('.deal-compose-record input'));
  for(let attempt=0;attempt<10&&!container.querySelector('.tiptap');attempt++)await act(async()=>{await new Promise(resolve=>setImmediate(resolve))});
  assert.equal(container.querySelector('.tiptap').textContent,'Обновлённое письмо клиенту','plain-text email edits replace the earlier rich draft');
  await act(async()=>{const files=container.querySelector('input[type=file][multiple]');Object.defineProperty(files,'files',{value:[new dom.File(['Материалы для клиента'],'brief.txt',{type:'text/plain'})],configurable:true});files.dispatchEvent(new dom.Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,20))});
  assert.match(container.querySelector('.email-editor-files').textContent,/brief.txt/);
  await act(async()=>{container.querySelector('form').dispatchEvent(new dom.Event('submit',{bubbles:true,cancelable:true}))});
  assert.equal(sendAttempts,1);assert.ok(container.querySelector('.tiptap'),'failed send keeps the editor open');
  assert.match(container.querySelector('.email-editor-files').textContent,/brief.txt/,'failed send preserves attachments');
  assert.equal(container.querySelector('.tiptap').textContent,'Обновлённое письмо клиенту');
  await act(async()=>{container.querySelector('form').dispatchEvent(new dom.Event('submit',{bubbles:true,cancelable:true}))});
  assert.equal(sendAttempts,2);assert.equal(container.querySelector('.tiptap'),null,'successful send returns to notes');
  assert.ok(sent,'letter submitted');assert.match(sent.html,/Обновлённое письмо клиенту/);assert.doesNotMatch(sent.html,/>Письмо клиенту</);assert.deepEqual(sent.to,['one@example.test']);assert.equal(sent.attachments.length,1);assert.equal(sent.attachments[0].filename,'brief.txt');assert.equal(Buffer.from(sent.attachments[0].content,'base64').toString(),'Материалы для клиента');
  assert.deepEqual(errors,[]);
 }finally{
  if(root)await act(async()=>root.unmount());await dom.happyDOM.close();rmSync(folder,{recursive:true,force:true});
  for(const [key,descriptor] of previous){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key]}
 }
});
