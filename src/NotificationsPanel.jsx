import React, {useEffect, useState} from 'react';
import {AlarmClock, Clock3, Inbox, Mail, MessageCircle, Settings, X} from 'lucide-react';

import {accountCalendarDate} from './date-time.js';
const parseStamp=s=>s?accountCalendarDate(s):null;
const when=s=>{
  const date=parseStamp(s);
  if(!date)return '';
  const now=accountCalendarDate(new Date().toISOString());
  const time=date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  for(const [offset,label] of [[0,'Сегодня'],[-1,'Вчера'],[1,'Завтра']]){
    const day=new Date(now);
    day.setDate(day.getDate()+offset);
    if(date.toDateString()===day.toDateString())return label+' '+time;
  }
  return date.toLocaleString('ru-RU',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
};
const icons={task_overdue:AlarmClock,task_due:Clock3,email:Mail,lead:Inbox,chat:MessageCircle};
const filters=[['all','Все'],['chat','Чат'],['task','Задачи'],['email','Почта'],['lead','Заявки']];

// The «Сообщения» panel: overdue and due tasks, unread letters, new requests. Opening it marks
// everything seen, so the badge on the menu button counts only what appeared after that.
export default function NotificationsPanel({api,onClose,onOpen,onSeen,onError,onSettings}){
  const [data,setData]=useState(null),[filter,setFilter]=useState('all');
  const [search,setSearch]=useState(''),[onlyNew,setOnlyNew]=useState(false);
  const query=search.trim().toLocaleLowerCase('ru');
  useEffect(()=>{let live=true;api('/notifications').then(result=>{if(!live)return;setData(result);if(result.unseen)api('/notifications/seen',{method:'POST'}).then(onSeen).catch(()=>{})}).catch(onError);return()=>{live=false}},[]);
  useEffect(()=>{const key=event=>{if(event.key==='Escape')onClose()};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)},[]);
  const items=(data?.items||[]).filter(item=>filter==='all'||(filter==='task'?item.kind.startsWith('task'):item.kind===filter))
    .filter(item=>(!onlyNew||item.new)&&[item.title,item.text,item.subtitle].join(' ').toLocaleLowerCase('ru').includes(query));
  return <><button className="lists-scrim" aria-label="Закрыть уведомления" onClick={onClose}></button>
    <div className="notify-flyout" role="dialog" aria-label="Уведомления">
      <div className="notify-head"><h2>УВЕДОМЛЕНИЯ</h2><button className="notify-settings" onClick={onSettings} aria-label="Настройки уведомлений"><Settings size={16}/></button><button onClick={onClose} aria-label="Закрыть"><X size={18}/></button></div>
      <div className="notify-search">
        <input type="search" placeholder="Поиск по уведомлениям" aria-label="Поиск по уведомлениям" value={search} onChange={e=>setSearch(e.target.value)}/>
        <label><input type="checkbox" checked={onlyNew} onChange={e=>setOnlyNew(e.target.checked)}/> Только новые</label>
      </div>
      <div className="notify-filters">{filters.map(([key,label])=><button key={key} aria-pressed={filter===key} className={filter===key?'selected':''} onClick={()=>setFilter(key)}>{label}</button>)}</div>
      <div className="notify-list">
        {!data&&<div className="empty">Загружаем…</div>}
        {data&&items.length===0&&<div className="empty">{query||onlyNew?'Нет совпадений':'Уведомлений нет'}</div>}
        {items.map(item=>{const Icon=icons[item.kind]||Clock3;return <button key={item.id} className={'notify-item '+item.kind+(item.new?' new':'')} onClick={()=>onOpen(item)}>
          <span className="notify-icon"><Icon size={16}/></span>
          <span className="notify-text"><small>{item.title} · {when(item.at)}</small><b>{item.text}</b>{item.subtitle&&<em>{item.subtitle}</em>}</span>
        </button>})}
      </div>
    </div></>;
}
