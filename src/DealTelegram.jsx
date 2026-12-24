import React,{useEffect,useRef,useState} from 'react';
import {telegramName} from './TelegramAccount.jsx';
import './telegram.css';

// Состояние Telegram для открытой сделки. Раз в 10 секунд проверяет новые сообщения и обновляет ленту.
export function useDealTelegram({api,deal,onChange,onError}){
  const [data,setData]=useState(null);
  const latest=useRef(0),change=useRef(onChange);
  latest.current=(deal.communications||[]).reduce((max,item)=>item.kind==='message'?Math.max(max,Number(item.id)):max,0);
  change.current=onChange;
  const load=async()=>{
    const result=await api('/deals/'+deal.id+'/telegram');
    setData(result);
    if(Number(result.revision)>latest.current)await change.current();
    return result;
  };
  useEffect(()=>{
    let timer,active=true;
    const tick=async()=>{
      let next=10000;
      if(document.visibilityState==='visible')try{const result=await load();if(!result.configured)next=60000}catch{next=30000}
      if(active)timer=setTimeout(tick,next);
    };
    void tick();
    return ()=>{active=false;clearTimeout(timer)};
  },[deal.id]);
  const call=async(path,method,body)=>{try{const result=await api('/deals/'+deal.id+'/telegram'+path,{method,body});await load();return result}catch(error){onError(error);return null}};
  return {data,
    dialogs:account=>api('/telegram/accounts/'+account+'/dialogs'),
    link:body=>call('/link','POST',body),
    unlink:chat=>call('/chats/'+chat,'DELETE'),
    send:body=>call('/messages','POST',{...body,request_key:crypto.randomUUID()})};
}

// Кому и с какого аккаунта: сначала начатые диалоги сделки, затем контакты с именем пользователя.
export function telegramTargets(data){
  if(!data?.configured)return [];
  const accounts=data.accounts.filter(item=>item.status==='active'),from=id=>accounts.length>1?' — с '+telegramName(accounts.find(item=>item.id===id)||{}):'';
  return [...data.chats.map(chat=>({key:'chat:'+chat.chat_id,chat,body:{chat_id:chat.chat_id},label:chat.name+(chat.username?' (@'+chat.username+')':'')+from(chat.account_id)})),
    ...data.people.flatMap(person=>accounts.map(account=>({key:'person:'+account.id+':'+person.contact_id,body:{account_id:account.id,contact_id:person.contact_id},label:person.name+' (@'+person.username+'), новый диалог'+from(account.id)})))];
}

function LinkDialog({telegram,accounts,onClose}){
  const [account,setAccount]=useState(accounts[0].id),[list,setList]=useState(null),[query,setQuery]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  useEffect(()=>{let active=true;setList(null);setError('');telegram.dialogs(account).then(result=>{if(active)setList(result)}).catch(e=>{if(active){setError(e.message);setList([])}});return ()=>{active=false}},[account]);
  const link=async body=>{setBusy(true);const result=await telegram.link({account_id:account,...body});setBusy(false);if(result)onClose()};
  const text=query.trim().toLocaleLowerCase('ru-RU').replace(/^(https?:\/\/)?t\.me\//,'').replace(/^@/,'');
  const found=(list||[]).filter(item=>(item.name+' '+item.username).toLocaleLowerCase('ru-RU').includes(text));
  return <div className="deal-telegram-link" role="group" aria-label="Привязать диалог Telegram">
    {accounts.length>1&&<select aria-label="Аккаунт" value={account} onChange={event=>setAccount(Number(event.target.value))}>{accounts.map(item=><option key={item.id} value={item.id}>{telegramName(item)}</option>)}</select>}
    <input autoFocus aria-label="Имя или @username" placeholder="Имя или @username" value={query} onChange={event=>setQuery(event.target.value)} onKeyDown={event=>{if(event.key==='Enter')event.preventDefault();if(event.key==='Escape')onClose()}}/>
    <div>{!list&&<p>Загружаем ваши диалоги…</p>}{error&&<p role="alert">{error}</p>}{found.map(item=><button type="button" key={item.peer_id} disabled={busy} onClick={()=>link({peer_id:item.peer_id})}><span>{item.name}</span><small>{item.username&&'@'+item.username}</small></button>)}{list&&/^[a-z][a-z0-9_]{3,31}$/.test(text)&&!found.some(item=>item.username.toLowerCase()===text)&&<button type="button" disabled={busy} onClick={()=>link({username:text})}><span>Найти в Telegram</span><small>@{text}</small></button>}{list&&!error&&!found.length&&!text&&<p>Диалогов нет</p>}</div>
    <p>Последние 100 сообщений появятся в ленте сделки, и их увидят все, кому она доступна.</p>
  </div>;
}

export function TelegramTarget({telegram,targets,value,onChange}){
  const [linking,setLinking]=useState(false);
  const accounts=telegram.data.accounts.filter(item=>item.status==='active'),current=targets.find(item=>item.key===value)||targets[0];
  if(!accounts.length)return null;
  return <><div className="deal-telegram">{targets.length>0?<><span>Кому:</span><select aria-label="Получатель в Telegram" value={current.key} onChange={event=>onChange(event.target.value)}>{targets.map(item=><option key={item.key} value={item.key}>{item.label}</option>)}</select></>:<span>У контактов сделки не указан Telegram.</span>}<button type="button" onClick={()=>setLinking(!linking)}>{linking?'Закрыть':'Привязать диалог'}</button>{current?.chat&&<button type="button" onClick={()=>{if(window.confirm(`Отвязать диалог с ${current.chat.name}? Сообщения останутся в ленте, новые приходить не будут.`))void telegram.unlink(current.chat.chat_id)}}>Отвязать</button>}</div>{linking&&<LinkDialog telegram={telegram} accounts={accounts} onClose={()=>setLinking(false)}/>}</>;
}
