import React,{useEffect,useRef,useState} from 'react';
import {Check,Copy,Pencil,Plus,X} from 'lucide-react';
import {contactMethods,methodLinks,methodNames} from './contact-methods.js';
import './contact-details.css';

const zones=[...new Set(['UTC','Europe/Moscow','Europe/Kaliningrad','Europe/Samara','Asia/Yekaterinburg','Asia/Omsk','Asia/Novosibirsk','Asia/Krasnoyarsk','Asia/Irkutsk','Asia/Yakutsk','Asia/Vladivostok','Asia/Magadan','Asia/Kamchatka',...(Intl.supportedValuesOf?.('timeZone')||['UTC'])])];
export default function ContactDetails({contact,onSave,onEmail,onError}){
  const [menu,setMenu]=useState(null),[editing,setEditing]=useState(null),[busy,setBusy]=useState(false),[now,setNow]=useState(new Date());
  const root=useRef(null);
  useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),60000);return()=>clearInterval(timer)},[]);
  useEffect(()=>{const close=event=>{if(!root.current?.contains(event.target))setMenu(null)};const escape=event=>{if(event.key==='Escape'){setMenu(null);setEditing(null)}};document.addEventListener('pointerdown',close);document.addEventListener('keydown',escape);return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',escape)}},[]);
  useEffect(()=>{setMenu(null);setEditing(null)},[contact.id]);
  const methods=contactMethods(contact),extras=contact.contact_methods||[];
  const save=async patch=>{setBusy(true);try{const ok=await onSave(patch);if(ok!==false){setEditing(null);setMenu(null)}}catch(error){onError(error)}finally{setBusy(false)}};
  const edit=method=>{setMenu(null);setEditing({...method,label:method.label||'',original:method.value})};
  const submit=event=>{event.preventDefault();const {primary,index,kind,value,label,original}=editing;if(primary){const list=String(contact[primary]||'').split(primary==='email'?/[,;\s]+/:/[,;\n]+/).map(value=>value.trim()).filter(Boolean);void save({[primary]:list.map(item=>item===original?value.trim():item).filter(Boolean).join(', ')})}else{const next={kind,value:value.trim(),label:label.trim()};void save({contact_methods:index==null?[...extras,next]:extras.map((method,i)=>i===index?next:method)})}};
  const remove=method=>{if(method.primary){const list=String(contact[method.primary]||'').split(method.primary==='email'?/[,;\s]+/:/[,;\n]+/).map(value=>value.trim()).filter(Boolean);void save({[method.primary]:list.filter(value=>value!==method.value).join(', ')})}else void save({contact_methods:extras.filter((_,i)=>i!==method.index)})};
  let localTime='';try{if(contact.time_zone)localTime=new Intl.DateTimeFormat('ru-RU',{timeZone:contact.time_zone,hour:'2-digit',minute:'2-digit',timeZoneName:'shortOffset'}).format(now)}catch{}
  return <div className="contact-details" ref={root}>
    {methods.map((method,index)=><div className="contact-channel" key={method.primary?method.kind+index:method.index}>
      <span>{method.label||methodNames[method.kind]}</span><div className="contact-channel-value"><button type="button" className="contact-channel-link" aria-expanded={menu===index} onClick={()=>setMenu(menu===index?null:index)}>{method.value}</button>
        {menu===index&&<div className="contact-channel-menu" role="menu" aria-label={'Действия: '+method.value}>
          {method.kind==='email'&&onEmail&&<button type="button" role="menuitem" onClick={()=>{onEmail(method.value);setMenu(null)}}>Написать из CRM</button>}
          {[...methodLinks(method),...(method.kind==='phone'?extras.filter(item=>item.kind==='max').flatMap(methodLinks):[])].map(([label,href])=><a key={label+href} role="menuitem" href={href} target={href.startsWith('https:')?'_blank':undefined} rel="noopener noreferrer" onClick={()=>setMenu(null)}>{label}</a>)}
          <button type="button" role="menuitem" onClick={async()=>{try{await navigator.clipboard.writeText(method.value);setMenu(null)}catch(error){onError(error)}}}><Copy size={14}/> Копировать</button>
          {onSave&&<><button type="button" role="menuitem" onClick={()=>edit(method)}><Pencil size={14}/> Редактировать</button><button type="button" role="menuitem" disabled={busy} onClick={()=>remove(method)}><X size={14}/> Удалить значение</button></>}
        </div>}
      </div>
    </div>)}
    {onSave&&<div className="contact-add-channels">{Object.entries(methodNames).map(([kind,label])=><button type="button" key={kind} onClick={()=>{setMenu(null);setEditing({kind,value:'',label:''})}}><Plus size={12}/> {label}</button>)}</div>}
    {editing&&<form className="contact-channel-editor" onSubmit={submit}><label>{methodNames[editing.kind]}<input autoFocus required maxLength={editing.kind==='phone'?80:500} type={editing.kind==='email'?'email':editing.kind==='phone'?'tel':'text'} placeholder={editing.kind==='max'?'https://max.ru/u/…':editing.kind==='telegram'?'@username':''} value={editing.value} onChange={event=>setEditing({...editing,value:event.target.value})}/></label>{!editing.primary&&<label>Тип контакта<input maxLength={60} placeholder="Рабочий, личный…" value={editing.label} onChange={event=>setEditing({...editing,label:event.target.value})}/></label>}<div><button type="submit" disabled={busy||!editing.value.trim()} aria-label="Сохранить контактные данные"><Check size={15}/> Сохранить</button><button type="button" disabled={busy} onClick={()=>setEditing(null)}><X size={15}/> Отмена</button></div></form>}
    <div className="contact-zone"><label>Часовой пояс<select aria-label={'Часовой пояс: '+contact.name} value={contact.time_zone||''} disabled={busy||!onSave} onChange={event=>save({time_zone:event.target.value})}><option value="">Выбрать</option>{[...new Set([...(contact.time_zone?[contact.time_zone]:[]),...zones])].map(zone=><option key={zone} value={zone}>{zone}</option>)}</select></label>{localTime&&<time title={contact.time_zone}>{localTime}</time>}</div>
  </div>;
}
