import {accountDateTimeInput,fromAccountDateTime,parseTimestamp} from './date-time.js';
import React, {useEffect,useState} from 'react';
import {CheckCircle2, Clock3, RotateCcw, Trash2, UserRound} from 'lucide-react';
import {taskBoardSchedule} from './task-time.js';
import './task-list.css';
import TaskTypeIcon from './TaskTypeIcon.jsx';

import {taskTypes as types} from './task-types.js';
const localInput=accountDateTimeInput;

export default function TaskList({tasks,state,setState,search,filter,users,currentUserId,onInspect,onDeal,onEntity,onBulk,canDelete,canEdit}){
  const [selected,setSelected]=useState([]),[action,setAction]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [owner,setOwner]=useState(currentUserId),[type,setType]=useState('Связаться'),[date,setDate]=useState(localInput(new Date())),[duration,setDuration]=useState(30),[allDay,setAllDay]=useState(false),[result,setResult]=useState('');
  useEffect(()=>{setSelected([]);setAction('')},[state,search,filter]);
  useEffect(()=>{
    const visible=new Set(tasks.map(task=>task.id));
    setSelected(ids=>ids.every(id=>visible.has(id))?ids:ids.filter(id=>visible.has(id)));
  },[tasks]);
  const selectedSet=new Set(selected),allSelected=tasks.length>0&&tasks.every(task=>selectedSet.has(task.id));
  const toggle=id=>setSelected(current=>current.includes(id)?current.filter(value=>value!==id):[...current,id]);
  const pickAction=value=>{setAction(value);setResult('')};
  const submit=async event=>{event.preventDefault();if(!selected.length)return;setError('');setBusy(true);try{const body={ids:selected,action};if(action==='owner')body.owner_id=Number(owner);if(action==='type')body.task_type=type;if(action==='date')Object.assign(body,{due_at:fromAccountDateTime(allDay?date.slice(0,10)+'T23:59':date).toISOString(),duration_minutes:allDay?0:Number(duration),all_day:allDay});if(action==='complete')body.result=result.trim();if(await onBulk(body)){setSelected([]);setAction('')}}catch(error){setError(error.message)}finally{setBusy(false)}};
  const openTarget=task=>{if(task.deal_id)onDeal(task.deal_id);else if(task.company_id)onEntity('company',task.company_id);else if(task.contact_id)onEntity('contact',task.contact_id)};
  return <div className="amo-task-list-wrap">
    <div className="amo-task-state">{[['open','Активные'],['done','Завершённые'],['all','Все']].map(([value,label])=><button key={value} className={state===value?'active':''} onClick={()=>setState(value)}>{label}</button>)}</div>
    <div className="amo-task-scroll"><div className="amo-task-table">
      {selected.length?<div className="amo-task-bulk"><label><input type="checkbox" checked={allSelected} onChange={()=>setSelected(allSelected?[]:tasks.map(task=>task.id))} aria-label="Выбрать все задачи"/></label>{!tasks.filter(task=>selectedSet.has(task.id)).some(task=>task.completed_at)&&canEdit&&<button onClick={()=>pickAction('complete')}><CheckCircle2 size={15}/> закрыть задачи</button>}{canDelete&&<button onClick={()=>pickAction('delete')}><Trash2 size={14}/> удалить</button>}{canEdit&&<><button onClick={()=>pickAction('owner')}><UserRound size={14}/> сменить ответственного</button><button onClick={()=>pickAction('date')}><Clock3 size={14}/> изм. дату выполнения</button><button onClick={()=>pickAction('type')}><RotateCcw size={14}/> изм. тип задачи</button></>}<span>Выбрано {selected.length}</span></div>:<div className="amo-task-row amo-task-head"><label><input type="checkbox" checked={false} onChange={()=>setSelected(tasks.map(task=>task.id))} aria-label="Выбрать все задачи"/></label><span>ДАТА ИСПОЛНЕНИЯ</span><span>ОТВЕТСТВЕННЫЙ</span><span>ОБЪЕКТ</span><span>ТИП ЗАДАЧИ</span><span>ТЕКСТ ЗАДАЧИ</span><span>РЕЗУЛЬТАТ</span></div>}
      {action&&selected.length>0&&<form className="amo-task-bulk-form" onSubmit={submit}><strong>{action==='delete'?`Удалить ${selected.length} задач?`:action==='complete'?'Результат выполнения':action==='owner'?'Новый ответственный':action==='date'?'Новая дата выполнения':'Новый тип задачи'}</strong>{action==='complete'&&<input value={result} onChange={event=>setResult(event.target.value)} placeholder="Результат выполнения" required maxLength={5000} autoFocus/>}{action==='owner'&&<select value={owner} onChange={event=>setOwner(event.target.value)}>{users.map(user=><option key={user.id} value={user.id}>{user.name}</option>)}</select>}{action==='type'&&<select value={type} onChange={event=>setType(event.target.value)}>{types.map(value=><option key={value}>{value}</option>)}</select>}{action==='date'&&<><input type="datetime-local" value={date} onChange={event=>setDate(event.target.value)} required/><label><input type="checkbox" checked={allDay} onChange={event=>setAllDay(event.target.checked)}/> Весь день</label>{!allDay&&<select value={duration} onChange={event=>setDuration(event.target.value)}><option value="0">Без интервала</option><option value="15">15 минут</option><option value="30">30 минут</option><option value="60">1 час</option></select>}</>}<span role="alert">{error}</span><button type="submit" disabled={busy||action==='complete'&&!result.trim()}>{busy?'Сохраняем…':action==='delete'?'Удалить':'Применить'}</button><button type="button" onClick={()=>setAction('')} disabled={busy}>Отмена</button></form>}
      {tasks.map(task=><div className={'amo-task-row amo-task-data '+(task.due_at&&parseTimestamp(task.due_at)<new Date()&&!task.completed_at?'overdue':'')} key={task.id}><label><input type="checkbox" checked={selectedSet.has(task.id)} onChange={()=>toggle(task.id)} aria-label={`Выбрать задачу ${task.title}`}/></label><button onClick={()=>onInspect(task)}>{taskBoardSchedule(task).replace(', ',' ').replace(' - ','-')}</button><span title={task.owner_name||''}>{task.owner_name||'—'}</span><button className="amo-task-object" onClick={()=>openTarget(task)} disabled={!task.deal_id&&!task.contact_id&&!task.company_id}>{task.deal_name||task.company_name||task.contact_name||'—'}</button><button onClick={()=>onInspect(task)}><TaskTypeIcon type={task.task_type} size={14}/> {task.task_type||'Связаться'}</button><button onClick={()=>onInspect(task)} title={task.title}>{task.title}</button><span title={task.completion_result||''}>{task.completion_result||''}</span></div>)}
      {!tasks.length&&<div className="amo-task-empty">Задач нет</div>}
    </div></div>
  </div>;
}
