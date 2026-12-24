import React,{useEffect,useState} from 'react';
import {formatDateTime} from './date-time.js';
import './telegram.css';

export const telegramName=account=>account.username?'@'+account.username:account.name||account.phone;

export function TelegramAccountRow({account,onRemove,busy}){
  return <div className="telegram-account"><span><b>{account.user_name?account.user_name+' · ':''}{telegramName(account)}</b>{account.status==='error'||account.error?<small className="bad">{account.error||'Нужен повторный вход'}</small>:<small>{account.chats?'Диалогов в сделках: '+account.chats:'Диалогов в сделках пока нет'}{account.synced_at?' · обновлено '+formatDateTime(account.synced_at):' · загружаем переписку…'}</small>}</span><button type="button" className="telegram-link" disabled={busy} onClick={()=>onRemove(account)}>Отключить</button></div>;
}

// «Мой профиль»: сотрудник сам подключает свой Telegram. Код и пароль вводит только он.
export default function TelegramAccount({api,onError}){
  const [data,setData]=useState(null),[login,setLogin]=useState(null),[password,setPassword]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const load=()=>api('/telegram').then(setData).catch(onError);
  useEffect(()=>{void load()},[]);
  const accept=view=>{
    if(view.state==='done'){setLogin(null);setPassword('');void load()}
    else if(view.state==='error'){setLogin(null);setError(view.error)}
    else setLogin(view);
  };
  useEffect(()=>{
    if(!login||login.state!=='wait')return;
    const timer=setTimeout(()=>api('/telegram/login/'+login.id).then(accept).catch(e=>{setLogin(null);setError(e.message)}),1500);
    return ()=>clearTimeout(timer);
  },[login]);
  useEffect(()=>{
    if(!data?.accounts.some(item=>item.status==='active'&&!item.synced_at))return;
    const timer=setTimeout(load,4000);
    return ()=>clearTimeout(timer);
  },[data]);
  const run=async work=>{setBusy(true);setError('');try{await work()}catch(e){setError(e.message)}finally{setBusy(false)}};
  const start=()=>run(async()=>accept(await api('/telegram/login',{method:'POST'})));
  const remove=account=>{if(window.confirm(`Отключить ${telegramName(account)}? Переписка останется в сделках, новые сообщения перестанут приходить.`))void run(async()=>{await api('/telegram/accounts/'+account.id,{method:'DELETE'});await load()})};
  if(!data)return null;
  return <section className="settings-card general-card"><div className="settings-card-title"><h2>Telegram</h2><p>Переписка с клиентами в карточке сделки и ответы от вашего имени.</p></div><div className="telegram-body">
    {!data.configured?<p>Администратор ещё не включил Telegram: нужно указать api_id и api_hash в «Настройки → Telegram».</p>:login?<div className="telegram-login">
      {login.state==='wait'?<>{login.qr?<img src={login.qr} alt="QR-код для входа в Telegram"/>:<span className="telegram-qr-wait">Получаем код…</span>}<div><ol><li>Откройте Telegram на телефоне.</li><li>«Настройки» → «Устройства» → «Подключить устройство».</li><li>Наведите камеру на код.</li></ol><button type="button" className="telegram-link" onClick={()=>{void api('/telegram/login/'+login.id,{method:'DELETE'}).catch(()=>{});setLogin(null)}}>Отмена</button></div></>:
      <div><p>Включена двухэтапная проверка. Введите облачный пароль Telegram — в CRM он не сохраняется.</p><form onSubmit={event=>{event.preventDefault();void run(async()=>accept(await api('/telegram/login/'+login.id+'/password',{method:'POST',body:{password}})))}}><input type="password" autoFocus required name="telegram-cloud-password" autoComplete="new-password" aria-label="Облачный пароль Telegram" value={password} onChange={event=>setPassword(event.target.value)}/><button className="blue-btn" disabled={busy||!password}>{busy?'ПРОВЕРЯЕМ…':'ВОЙТИ'}</button></form></div>}
    </div>:<>
      <p>В CRM попадает переписка только с людьми, которые есть в контактах и сделках (по имени пользователя или телефону), и диалоги, которые вы сами привяжете к сделке. Остальные чаты CRM не сохраняет.</p>
      {data.accounts.map(account=><TelegramAccountRow key={account.id} account={account} busy={busy} onRemove={remove}/>)}
      <button type="button" className="blue-btn" disabled={busy} onClick={start}>{data.accounts.length?'ПОДКЛЮЧИТЬ ЕЩЁ ОДИН':'ПОДКЛЮЧИТЬ TELEGRAM'}</button>
    </>}
    {error&&<p role="alert">{error}</p>}
  </div></section>;
}
