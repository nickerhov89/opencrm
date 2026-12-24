import React,{useEffect,useState} from 'react';
import {TelegramAccountRow,telegramName} from './TelegramAccount.jsx';

export default function TelegramSettings({api,onError}){
  const [data,setData]=useState(null),[form,setForm]=useState({api_id:'',api_hash:'',proxy:''}),[changeProxy,setChangeProxy]=useState(false),[busy,setBusy]=useState(false),[saved,setSaved]=useState(false);
  const load=async()=>{const result=await api('/telegram/settings');setData(result);setForm({api_id:String(result.api_id||''),api_hash:'',proxy:''});setChangeProxy(!result.has_proxy)};
  useEffect(()=>{load().catch(onError)},[]);
  const run=async work=>{setBusy(true);setSaved(false);try{await work();await load();return true}catch(error){onError(error);return false}finally{setBusy(false)}};
  const set=(key,value)=>{setForm({...form,[key]:value});setSaved(false)};
  const save=async event=>{event.preventDefault();if(await run(()=>api('/telegram/settings',{method:'PUT',body:{api_id:Number(form.api_id),api_hash:form.api_hash,...(changeProxy?{proxy:form.proxy}:{})}})))setSaved(true)};
  const remove=account=>{if(window.confirm(`Отключить ${telegramName(account)} (${account.user_name})? Переписка останется в сделках.`))void run(()=>api('/telegram/accounts/'+account.id,{method:'DELETE'}))};
  if(!data)return null;
  return <div className="settings-body"><div className="settings-section-heading"><div><h2>Telegram</h2><p>Менеджеры подключают свои аккаунты в «Мой профиль» и переписываются с клиентами из карточки сделки.</p></div></div>
    <section className="settings-card"><div className="settings-card-title"><h2>Приложение Telegram</h2><p>api_id и api_hash выдаёт сам Telegram, бесплатно и один раз на всю компанию: my.telegram.org → API development tools.</p></div>
      <form className="telegram-body telegram-settings" onSubmit={save}>
        <label>api_id<input required inputMode="numeric" name="telegram-api-id" autoComplete="off" value={form.api_id} onChange={event=>set('api_id',event.target.value)}/></label>
        <label>api_hash<input required={!data.has_hash} name="telegram-api-hash" autoComplete="new-password" type="password" value={form.api_hash} placeholder={data.has_hash?'Сохранён. Заполните, чтобы заменить':''} onChange={event=>set('api_hash',event.target.value)}/></label>
        {changeProxy?<label>Прокси, если Telegram недоступен с сервера<input autoComplete="off" value={form.proxy} placeholder="socks5://логин:пароль@сервер:порт" onChange={event=>set('proxy',event.target.value)}/></label>:<p>Прокси указан. <button type="button" className="telegram-link" onClick={()=>setChangeProxy(true)}>Изменить или убрать</button></p>}
        <button className="blue-btn" disabled={busy}>{busy?'СОХРАНЯЕМ…':'СОХРАНИТЬ'}</button> {saved&&<span role="status">Сохранено</span>}
      </form></section>
    <section className="settings-card"><div className="settings-card-title"><h2>Аккаунты сотрудников</h2><p>Отвечать клиенту может только владелец аккаунта. Переписку видят все, кому доступна сделка.</p></div><div className="telegram-body">{data.accounts.length?data.accounts.map(account=><TelegramAccountRow key={account.id} account={account} busy={busy} onRemove={remove}/>):<p>Пока никто не подключился.</p>}</div></section>
  </div>;
}
