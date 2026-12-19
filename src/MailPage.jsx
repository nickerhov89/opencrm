import EmailAttachments from './EmailAttachments.jsx';
import {formatTimestamp,parseTimestamp} from './date-time.js';
import React, {useEffect, useRef, useState} from 'react';
import {ArrowLeft, CheckCheck, Mail, MailOpen, Menu, Paperclip, Plus, Reply, ReplyAll, Search, X} from 'lucide-react';
import ComposeEmail from './ComposeEmail.jsx';
import {ReplyForm} from './DealEmail.jsx';
import './mail-page.css';
import {canMail} from './access.js';

const folders=[['inbox','Входящие'],['unread','Непрочитанные'],['sent','Отправленные'],['unlinked','Без сделки'],['all','Все письма'],['trash','Корзина']];
const parseStamp=parseTimestamp;
const listDate=s=>{const date=parseStamp(s);if(!date)return '';const now=new Date();return date.toDateString()===now.toDateString()?date.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):date.toLocaleDateString('ru-RU',{day:'numeric',month:'short',...(date.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})})};
const fullDate=s=>formatTimestamp(s,{day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit'});
const person=item=>item?.name?`${item.name} <${item.address}>`:item?.address||'';
const short=item=>item?.name||item?.address||'';
const size=bytes=>bytes>=1048576?`${(bytes/1048576).toFixed(1)} МБ`:bytes>=1024?`${Math.round(bytes/1024)} КБ`:`${bytes} Б`;

function Letter({item,canSend,onReply,onDeal,onOpen,onUnread,onTrash,onReadThread,onBack}){
  const [reply,setReply]=useState(null);
  const incoming=item.direction==='incoming';
  return <div className="mail-letter">
    <div className="mail-letter-head"><button className="mail-back" onClick={onBack} title="К списку писем"><ArrowLeft size={18}/></button><h2>{item.subject||'(без темы)'}</h2><button className="outline-btn" onClick={onTrash}>{item.trashed?'ВОССТАНОВИТЬ':'В КОРЗИНУ'}</button>{incoming&&<button className="outline-btn" onClick={onUnread}>НЕПРОЧИТАННОЕ</button>}</div>
    <div className="mail-letter-meta">
      <div><span>От</span><b>{person(item.from)}</b></div>
      <div><span>Кому</span><b>{item.to.map(person).join(', ')||'—'}</b></div>
      {item.cc.length>0&&<div><span>Копия</span><b>{item.cc.map(person).join(', ')}</b></div>}
      <div><span>Дата</span><b>{fullDate(item.sent_at)}{item.mailbox?` · ящик ${item.mailbox}`:''}{item.author?` · ${item.author}`:''}</b></div>
      <div><span>Сделка</span><b>{item.deal_id?<button className="mail-deal-link" onClick={()=>onDeal(item.deal_id)}>{item.deal_name||`Сделка №${item.deal_id}`}</button>:'не привязано'}</b></div>
    </div>
    <p className="mail-letter-text">{item.text||'(без текста)'}</p>
    <EmailAttachments emailId={item.id} files={item.attachments}/>
    {canSend&&item.mailbox&&!reply&&<div className="deal-email-actions"><button type="button" onClick={()=>setReply('one')}><Reply size={14}/> Ответить</button><button type="button" onClick={()=>setReply('all')}><ReplyAll size={14}/> Ответить всем</button></div>}
    {reply&&<ReplyForm item={item} all={reply==='all'} onSend={body=>onReply(item.id,body)} onCancel={()=>setReply(null)}/>}
    {item.thread?.length>0&&<button className="outline-btn" onClick={onReadThread}>Прочитать всю переписку</button>}{item.thread?.length>0&&<div className="mail-thread"><h3>Переписка · {item.thread.length+1}</h3>{item.thread.map(entry=><button key={entry.id} onClick={()=>onOpen(entry.id)} className={entry.direction}><span>{entry.direction==='incoming'?<Mail size={14}/>:<MailOpen size={14}/>} {short(entry.from)}</span><em>{entry.subject} — {entry.text.replace(/\s+/g,' ').slice(0,140)}</em><small>{listDate(entry.sent_at)}</small></button>)}</div>}
  </div>;
}

export default function MailPage({api,auth,summary,openRequest,onOpenDeal,onSettings,onChanged,onError,onMenu}){
  const [folder,setFolder]=useState('inbox'),[mailboxId,setMailboxId]=useState(''),[query,setQuery]=useState(''),[search,setSearch]=useState('');
  const [page,setPage]=useState(null),[loading,setLoading]=useState(true),[listError,setListError]=useState('');
  const [open,setOpen]=useState(null),[opening,setOpening]=useState(false),[compose,setCompose]=useState(false);
  const [revision,setRevision]=useState(0);
  const listRequest=useRef(null),letterRequest=useRef(0),mounted=useRef(false);
  const params=new URLSearchParams({folder,grouped:'1',limit:'50'});
  if(mailboxId)params.set('mailbox_id',mailboxId);
  if(search)params.set('q',search);
  const listPath='/mail/emails?'+params;
  const currentPage=page?.path===listPath?page:null;
  const items=currentPage?.items||[];

  async function load(offset=0) {
    listRequest.current?.abort();
    const controller=new AbortController();
    listRequest.current=controller;
    setLoading(true);
    setListError('');
    try {
      const result=await api(listPath+'&offset='+offset,{signal:controller.signal});
      if(controller.signal.aborted)return;
      setPage(current=>({path:listPath,items:offset?[...current.items,...result.items]:result.items,more:result.more}));
    } catch(error) {
      if(!controller.signal.aborted)setListError(error.message);
    } finally {
      if(!controller.signal.aborted)setLoading(false);
    }
  }

  useEffect(()=>{
    void load();
    return ()=>listRequest.current?.abort();
  },[listPath,revision]);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;letterRequest.current++};
  },[]);
  useEffect(()=>{const timer=setTimeout(()=>setSearch(query.trim()),350);return()=>clearTimeout(timer)},[query]);

  function closeLetter() {
    letterRequest.current++;
    setOpen(null);
    setOpening(false);
  }

  async function openLetter(id) {
    const request=++letterRequest.current;
    setOpening(true);
    try {
      const letter=await api('/mail/emails/'+id);
      if(!mounted.current)return;
      if(request===letterRequest.current)setOpen(letter);
      setRevision(value=>value+1);
      onChanged();
    } catch(error) {
      if(request===letterRequest.current)onError(error);
    } finally {
      if(request===letterRequest.current)setOpening(false);
    }
  }
  useEffect(()=>{if(openRequest?.id)void openLetter(openRequest.id)},[openRequest]);

  async function updateLetter(action,body) {
    const request=letterRequest.current;
    const id=open.id;
    try {
      await api('/mail/emails/'+id+'/'+action,{method:'POST',body});
      if(request===letterRequest.current&&action==='read-thread'){
        await openLetter(id);
        return;
      }
      if(mounted.current)setRevision(value=>value+1);
      onChanged();
      if(request===letterRequest.current)closeLetter();
    } catch(error) {
      onError(error);
    }
  }

  async function readAll() {
    try {
      await api('/mail/read-all',{method:'POST'});
      setRevision(value=>value+1);
      onChanged();
    } catch(error) {
      onError(error);
    }
  }

  async function reply(id,body) {
    const request=letterRequest.current;
    try {
      await api('/mail/emails/'+id+'/reply',{method:'POST',body});
      if(request===letterRequest.current)await openLetter(id);
      else {
        setRevision(value=>value+1);
        onChanged();
      }
      return true;
    } catch(error) {
      onError(error);
      return false;
    }
  }
  const mailboxes=summary?.mailboxes||[],senders=summary?.send_mailboxes||[],canSend=!!summary?.can_send&&senders.length>0;
  return <div className="mail-page">
    <aside className="mail-navigation"><h2>ПОЧТА</h2>
     <button className={!mailboxId&&folder==='inbox'?'selected':''} onClick={()=>{closeLetter();setFolder('inbox');setMailboxId('')}}>Все входящие <span>{summary?.unread||''}</span></button>
     {mailboxes.map(box=><button key={box.id} title={box.email} className={String(box.id)===String(mailboxId)?'selected':''} onClick={()=>{closeLetter();setFolder('inbox');setMailboxId(String(box.id))}}>{box.email}</button>)}
     <hr/>{folders.slice(1).map(([id,label])=><button key={id} className={folder===id?'selected':''} onClick={()=>{closeLetter();setFolder(id)}}>{label}</button>)}
    </aside>
    <header className="topbar mail-topbar">
      <button className="hamburger" onClick={onMenu}><Menu size={23}/></button>
      <div className="top-title">ПОЧТА</div>
      <select className="mail-folder" aria-label="Папка" value={folder} onChange={event=>{closeLetter();setFolder(event.target.value)}}>{folders.map(([key,label])=><option key={key} value={key}>{label}{key==='unread'&&summary?.unread?` (${summary.unread})`:''}</option>)}</select>
      {mailboxes.length>1&&<select className="mail-folder" aria-label="Ящик" value={mailboxId} onChange={event=>{closeLetter();setMailboxId(event.target.value)}}><option value="">Все ящики</option>{mailboxes.map(box=><option key={box.id} value={box.id}>{box.email}</option>)}</select>}
      <div className="top-search"><Search size={18}/><input aria-label="Поиск по почте" placeholder="Поиск по теме, адресу и тексту" value={query} onChange={event=>setQuery(event.target.value)}/>{query&&<button onClick={()=>setQuery('')}><X size={15}/></button>}</div>
      <div className="top-actions">
        {summary?.unread>0&&<button className="icon-btn" title="Отметить все прочитанными" aria-label="Отметить все прочитанными" onClick={readAll}><CheckCheck size={18}/></button>}
        {canMail(auth,'manage')&&<button className="outline-btn" onClick={onSettings}>НАСТРОЙКИ</button>}
        {canSend&&<button className="blue-btn" onClick={()=>setCompose(true)}><Plus size={16}/> НАПИСАТЬ</button>}
      </div>
    </header>
    {opening&&<div className="empty" role="status">Открываем письмо…</div>}
    {open?<Letter key={open.id} item={open} canSend={canSend&&senders.some(box=>box.id===open.mailbox_id)} onReply={reply} onDeal={onOpenDeal} onOpen={openLetter} onUnread={()=>updateLetter('read',{read:false})} onTrash={()=>updateLetter('trash',{restore:open.trashed})} onReadThread={()=>updateLetter('read-thread')} onBack={closeLetter}/>:
    <div className="mail-list">
      <div className="mail-row mail-head"><span>От кого</span><span>Сделка, тема и сообщение</span><span>Дата</span></div>
      {items.map(item=><div role="button" tabIndex={0} key={item.id} className={'mail-row'+(item.read?'':' unread')} onClick={()=>openLetter(item.id)} onKeyDown={event=>{if(event.target===event.currentTarget&&['Enter',' '].includes(event.key)){event.preventDefault();openLetter(item.id)}}}>
        <span className="mail-from">{item.direction==='incoming'?<Mail size={14}/>:<MailOpen size={14}/>}<b>{item.direction==='incoming'?short(item.from):`Кому: ${item.to.map(short).join(', ')}`}</b></span>
        <span className="mail-summary">{item.deal_id?<button className="mail-deal" onClick={event=>{event.stopPropagation();onOpenDeal(item.deal_id)}} title="Открыть сделку">{item.deal_name||`№${item.deal_id}`}</button>:<i className="mail-deal none">без сделки</i>}<b>{item.subject||'(без темы)'}{item.thread_count>1&&<small> · {item.thread_count}</small>}</b><em>{item.text.replace(/\s+/g,' ').slice(0,200)}</em>{item.attachments.length>0&&<Paperclip size={12}/>}</span>
        <span className="mail-date">{listDate(item.sent_at)}</span>
      </div>)}
      {!loading&&!listError&&items.length===0&&<div className="empty">{mailboxes.length===0?<>Почтовые ящики не подключены.{canMail(auth,'manage')&&<><br/><button className="mail-link" onClick={onSettings}>Подключить в настройках</button></>}</>:search?'Ничего не найдено':'Писем нет'}</div>}
      {loading&&<div className="empty" role="status">Загружаем письма…</div>}
      {listError&&!loading&&<div className="empty" role="alert">{listError} <button className="mail-link" onClick={()=>load()}>Повторить</button></div>}
      {currentPage?.more&&!loading&&!listError&&<button className="mail-more" onClick={()=>load(items.length)}>Показать ещё</button>}
    </div>}
    {compose&&<ComposeEmail api={api} mailboxes={senders} onClose={()=>setCompose(false)} onError={onError} onSent={()=>{setCompose(false);setRevision(value=>value+1);onChanged()}}/>}
  </div>;
}
