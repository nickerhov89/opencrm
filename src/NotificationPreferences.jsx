import React,{useState} from 'react';
export default function NotificationPreferences({auth,api,onAuthChange,onError}){
 let existing={};try{existing=JSON.parse(auth.notification_preferences||'{}')}catch{}
 const [draft,setDraft]=useState({reminder_minutes:60,task_due:true,task_overdue:true,email:true,chat:true,lead:true,quiet_from:'00:00',quiet_to:'00:00',...existing}),[busy,setBusy]=useState(false),[saved,setSaved]=useState(false);
 const set=(key,value)=>{setDraft(old=>({...old,[key]:value}));setSaved(false)};
 return <section className="settings-card notification-preferences"><div className="settings-card-title"><h2>Мои уведомления</h2><p>Тихие часы отключают счётчик новых уведомлений. Задачи и письма остаются доступны.</p></div><form onSubmit={async event=>{event.preventDefault();setBusy(true);try{onAuthChange(await api('/me/notification-preferences',{method:'PUT',body:draft}));setSaved(true)}catch(error){onError(error)}finally{setBusy(false)}}}>{[['task_due','Срок задачи'],['task_overdue','Просроченные задачи'],['email','Входящие письма'],['chat','Чат'],['lead','Новые заявки']].map(([key,name])=><div className="settings-form-row" key={key}><label><input type="checkbox" checked={draft[key]} onChange={event=>set(key,event.target.checked)}/> {name}</label></div>)}
 <div className="settings-form-row">
   <label htmlFor="task-reminder">Напомнить до срока</label>
   <select id="task-reminder" value={draft.reminder_minutes} disabled={!draft.task_due||busy} onChange={e=>set('reminder_minutes',Number(e.target.value))}>
     {[[5,'5 минут'],[10,'10 минут'],[15,'15 минут'],[30,'30 минут'],[60,'1 час'],[120,'2 часа'],[1440,'1 день']].map(([value,label])=><option key={value} value={value}>{label}</option>)}
   </select>
 </div>
 <div className="settings-form-row"><label>Тихие часы: с <input type="time" value={draft.quiet_from} onChange={event=>set('quiet_from',event.target.value)}/></label><label>до <input type="time" value={draft.quiet_to} onChange={event=>set('quiet_to',event.target.value)}/></label><span>По времени аккаунта. Одинаковое время отключает тихие часы.</span></div><div className="settings-save">{saved&&<span role="status">Сохранено</span>}<button className="blue-btn" disabled={busy}>Сохранить уведомления</button></div></form></section>;
}
