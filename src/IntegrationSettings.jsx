import MetrikaSettings from './MetrikaSettings.jsx';
import React, {useEffect, useState} from 'react';
import {Copy, Plus, RefreshCw, Send, Trash2} from 'lucide-react';
import './integrations.css';

const scopeLabels={'leads:write':'Создавать заявки','deals:read':'Читать сделки и воронки','deals:write':'Создавать и менять сделки','contacts:read':'Читать контакты','contacts:write':'Создавать и менять контакты','companies:read':'Читать компании','companies:write':'Создавать и менять компании','tasks:read':'Читать задачи','tasks:write':'Создавать и менять задачи','users:read':'Читать список сотрудников','pipelines:write':'Настраивать воронки, этапы и переходы','fields:write':'Создавать дополнительные поля','emails:read':'Читать письма из подключённых ящиков','mirror:write':'Мост с amoCRM: номера и авторы из amoCRM, без правил этапов и автоматики'};
const eventLabels={'lead.created':'Новая заявка','deal.created':'Новая сделка','deal.updated':'Сделка изменена','deal.stage_changed':'Смена этапа сделки','deal.deleted':'Сделка удалена','contact.created':'Новый контакт','contact.updated':'Контакт изменён','contact.deleted':'Контакт удалён','company.created':'Новая компания','company.updated':'Компания изменена','company.deleted':'Компания удалена','task.created':'Новая задача','task.updated':'Задача изменена','task.completed':'Задача выполнена','task.deleted':'Задача удалена','note.created':'Новое примечание','note.updated':'Примечание изменено','note.deleted':'Примечание удалено'};
const defaultEvents=['lead.created','deal.created','deal.stage_changed'];

export default function IntegrationSettings({api,onError,openPlugins}) {
  const [sync,setSync]=useState(null);
  useEffect(()=>{
    let active=true;
    const refresh=()=>api('/sync/status').then(data=>{if(active)setSync(data)}).catch(()=>{if(active)setSync(null)});
    refresh();const timer=setInterval(refresh,60000);
    return ()=>{active=false;clearInterval(timer)};
  },[]);
  const [keys,setKeys]=useState([]),[hooks,setHooks]=useState([]),[deliveries,setDeliveries]=useState([]);
  const [keyName,setKeyName]=useState(''),[selectedScopes,setSelectedScopes]=useState(['leads:write']);
  const [hookName,setHookName]=useState(''),[hookUrl,setHookUrl]=useState(''),[selectedEvents,setSelectedEvents]=useState(defaultEvents);
  const [selectedHook,setSelectedHook]=useState(null),[revealed,setRevealed]=useState(null),[busy,setBusy]=useState(false);
  const load=async()=>{const [newKeys,newHooks]=await Promise.all([api('/integrations/keys'),api('/integrations/webhooks')]);setKeys(newKeys);setHooks(newHooks)};
  const loadDeliveries=async id=>{if(id)setDeliveries(await api(`/integrations/webhooks/${id}/deliveries`));else setDeliveries([])};
  useEffect(()=>{load().catch(onError)},[]);
  useEffect(()=>{loadDeliveries(selectedHook).catch(onError)},[selectedHook]);
  const action=async work=>{setBusy(true);try{await work();await load()}catch(error){onError(error)}finally{setBusy(false)}};
  const toggle=(value,list,setList)=>setList(list.includes(value)?list.filter(item=>item!==value):[...list,value]);
  const copy=async value=>{try{await navigator.clipboard.writeText(value)}catch(error){onError(error)}};
  const createKey=event=>{event.preventDefault();void action(async()=>{const key=await api('/integrations/keys',{method:'POST',body:{name:keyName,scopes:selectedScopes}});setRevealed({label:'Новый ключ API',value:key.token});setKeyName('')})};
  const createHook=event=>{event.preventDefault();void action(async()=>{const hook=await api('/integrations/webhooks',{method:'POST',body:{name:hookName,url:hookUrl,events:selectedEvents}});setRevealed({label:'Секрет подписи webhook',value:hook.secret});setHookName('');setHookUrl('');setSelectedHook(hook.id)})};
  const revokeKey=id=>{if(window.confirm('Отозвать ключ API? Подключённые системы перестанут работать.'))void action(()=>api(`/integrations/keys/${id}`,{method:'DELETE'}))};
  const removeHook=id=>{if(window.confirm('Удалить webhook и историю его доставок?'))void action(async()=>{await api(`/integrations/webhooks/${id}`,{method:'DELETE'});if(selectedHook===id)setSelectedHook(null)})};
  const toggleHook=hook=>void action(()=>api(`/integrations/webhooks/${hook.id}`,{method:'PATCH',body:{active:!hook.active}}));
  const rotate=hook=>{if(window.confirm('Поменять секрет? Старые подписи больше не пройдут проверку.'))void action(async()=>{const result=await api(`/integrations/webhooks/${hook.id}/rotate-secret`,{method:'POST'});setRevealed({label:`Новый секрет: ${hook.name}`,value:result.secret})})};
  const test=hook=>void action(async()=>{await api(`/integrations/webhooks/${hook.id}/test`,{method:'POST'});setSelectedHook(hook.id);setTimeout(()=>loadDeliveries(hook.id).catch(onError),1000)});
  return <div className="settings-body integrations-page">
    <section className="settings-card">
      <h2>Обмен с amoCRM</h2>
      {sync?<><p>amoCRM → OpenCRM · {sync.mode==='off'?'выключено':sync.mode==='dry_run'?'проверка без записи':'включено'} · отставание {sync.lag_seconds.amo_to_opencrm??'—'} сек.</p>
        <p>OpenCRM → amoCRM · {sync.writes_to_amo?'запись включена':sync.to_amo==='dry_run'?'проверка без записи':'выключено'}</p>
        <p>Последний успешный цикл · {sync.last_ok_at?new Date(sync.last_ok_at).toLocaleString('ru-RU'):'—'}</p>
        <p>За час · ошибок {sync.errors_last_hour}, конфликтов {sync.conflicts_last_hour}. Ожидают повтора {sync.retry_queue}</p>
        {sync.last_error&&<p role="alert">Последний цикл не завершён. Проверьте журнал синхронизации.</p>}</>:<p>Состояние обмена недоступно</p>}
    </section>
    <ProviderCheck api={api} openPlugins={openPlugins}/>
    <MetrikaSettings api={api} onError={onError}/>
    <div className="settings-section-heading"><div><h2>Интеграции</h2><p>Подключайте сайт, автоматизации и внешние сервисы через API и webhooks.</p></div></div>
    <div className="integrations-note">Доступ к настройкам есть только у администратора. Ключи и секреты показываются один раз — сохраните их в менеджере секретов. Используйте HTTPS для внешних webhook-адресов.</div>
    {revealed&&<section className="integrations-revealed"><strong>{revealed.label}</strong><p>Скопируйте сейчас: после закрытия значение больше не появится в интерфейсе.</p><div><code>{revealed.value}</code><button type="button" onClick={()=>copy(revealed.value)}><Copy size={15}/> Скопировать</button><button type="button" onClick={()=>setRevealed(null)}>Закрыть</button></div></section>}
    <section className="settings-card integrations-card"><div className="settings-card-title"><div><h2>Ключи API</h2><p>Для серверных систем. Права ключа ограничивают доступ к данным.</p></div></div>
      <form onSubmit={createKey} className="integrations-form"><label>Название ключа<input value={keyName} onChange={event=>setKeyName(event.target.value)} maxLength={120} placeholder="Например, сайт" required/></label><fieldset><legend>Права</legend>{Object.entries(scopeLabels).map(([scope,label])=><label key={scope}><input type="checkbox" checked={selectedScopes.includes(scope)} onChange={()=>toggle(scope,selectedScopes,setSelectedScopes)}/>{label}</label>)}</fieldset><button className="blue-btn" disabled={busy||!selectedScopes.length}><Plus size={15}/> СОЗДАТЬ КЛЮЧ</button></form>
      <div className="integrations-list">{keys.map(key=><div className="integrations-row" key={key.id}><div><strong>{key.name}</strong><small>{key.prefix}… · {key.scopes.map(scope=>scopeLabels[scope]).join(', ')}{key.revoked_at?' · отозван':''}</small></div>{!key.revoked_at&&<button type="button" disabled={busy} onClick={()=>revokeKey(key.id)} title="Отозвать ключ"><Trash2 size={15}/> Отозвать</button>}</div>)}{!keys.length&&<p className="integrations-empty">Ключей пока нет.</p>}</div>
      <p className="integrations-help">В запросах передавайте <code>Authorization: Bearer &lt;ключ&gt;</code>. API v1 работает со сделками, контактами, компаниями, задачами, примечаниями, сотрудниками, дополнительными полями, воронками и правилами переходов: <code>/api/v1/deals</code>, <code>/api/v1/contacts</code>, <code>/api/v1/companies</code>, <code>/api/v1/tasks</code>, <code>/api/v1/pipelines</code>. Проверить ключ: <code>GET /api/v1/me</code>. Описание — в docs/INTEGRATIONS.md.</p>
    </section>
    <section className="settings-card integrations-card"><div className="settings-card-title"><div><h2>Исходящие webhooks</h2><p>OpenCRM отправляет подписанные JSON-события на ваш HTTPS-адрес и повторяет неудачные доставки.</p></div></div>
      <form onSubmit={createHook} className="integrations-form"><label>Название<input value={hookName} onChange={event=>setHookName(event.target.value)} maxLength={120} placeholder="Например, n8n" required/></label><label>Адрес HTTPS<input type="url" value={hookUrl} onChange={event=>setHookUrl(event.target.value)} placeholder="https://example.com/webhook" required/></label><fieldset><legend>События</legend>{Object.entries(eventLabels).map(([type,label])=><label key={type}><input type="checkbox" checked={selectedEvents.includes(type)} onChange={()=>toggle(type,selectedEvents,setSelectedEvents)}/>{label}</label>)}</fieldset><button className="blue-btn" disabled={busy||!selectedEvents.length}><Plus size={15}/> ДОБАВИТЬ WEBHOOK</button></form>
      <div className="integrations-list">{hooks.map(hook=><div className="integrations-row integrations-hook" key={hook.id}><div><strong>{hook.name}</strong><small>{hook.url}</small><small>{hook.events.map(type=>eventLabels[type]).join(', ')}</small></div><div className="integrations-actions"><label><input type="checkbox" checked={!!hook.active} disabled={busy} onChange={()=>toggleHook(hook)}/> Включён</label><button type="button" disabled={busy||!hook.active} onClick={()=>test(hook)}><Send size={14}/> Тест</button><button type="button" disabled={busy} onClick={()=>setSelectedHook(hook.id)}><RefreshCw size={14}/> Доставки</button><button type="button" disabled={busy} onClick={()=>rotate(hook)}>Сменить секрет</button><button type="button" disabled={busy} onClick={()=>removeHook(hook.id)} title="Удалить webhook"><Trash2 size={14}/></button></div></div>)}{!hooks.length&&<p className="integrations-empty">Webhook-адресов пока нет.</p>}</div>
    </section>
    {selectedHook&&<section className="settings-card integrations-card"><div className="settings-card-title"><div><h2>Последние доставки</h2><p>{hooks.find(hook=>hook.id===selectedHook)?.name||'Webhook'}</p></div><button type="button" onClick={()=>loadDeliveries(selectedHook).catch(onError)}><RefreshCw size={15}/> Обновить</button></div><div className="integrations-list">{deliveries.map(item=><div className="integrations-row" key={item.id}><div><strong>{item.event_type}</strong><small>#{item.id} · попыток: {item.attempts} · {item.created_at}</small>{item.last_error&&<small className="integrations-error">{item.last_error}</small>}</div><span className={`integrations-status ${item.status}`}>{item.status==='delivered'?'Доставлено':item.status==='failed'?'Ошибка':'В очереди'}{item.response_status?` · HTTP ${item.response_status}`:''}</span>{item.status==='failed'&&<button type="button" onClick={()=>void action(async()=>{await api(`/integrations/webhooks/${selectedHook}/deliveries/${item.id}/retry`,{method:'POST'});await loadDeliveries(selectedHook)})}>Повторить</button>}</div>)}{!deliveries.length&&<p className="integrations-empty">Доставок пока нет.</p>}</div></section>}
  </div>;
}

function ProviderCheck({api,openPlugins}){
 const [rows,setRows]=useState(null);
 useEffect(()=>{
  let current=true;
  api('/admin/plugins/readiness').then(list=>{if(current)setRows(list)}).catch(()=>{if(current)setRows([])});
  return ()=>{current=false};
 },[]);
 const labels={absent:'Не установлен',active:'Запущен',disabled:'Выключен',stopped:'Остановлен',error:'Ошибка запуска'};
 return <section className="settings-card">
  <div className="settings-card-title"><h2>Мессенджеры и телефония</h2><button type="button" onClick={openPlugins}>Открыть плагины</button></div>
  <p>Локальная проверка настроек. Соединение с провайдерами и доставка событий проверяются отдельно.</p>
  {!rows?<p>Проверяем настройки…</p>:!rows.length?<p role="alert">Статус плагинов недоступен</p>:rows.map(r=><div className="settings-form-row" key={r.id}>
   <div><b>{r.id==='wazzup'?'Wazzup':'Mango Office'}</b> · {labels[r.status]||'Проверьте плагин'}
    {r.status==='absent'&&<p>{r.bundled?'Доступен в поставке. Установку подтверждает администратор.':'В поставке отсутствует.'}</p>}
    {r.missing.length>0&&<p>Заполните поля «{r.missing.join('», «')}».</p>}
    {r.warnings.map(text=><p key={text}>{text}</p>)}
   </div>
  </div>)}
 </section>
}
