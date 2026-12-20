import {accountCalendarDate,parseTimestamp} from './date-time.js';
import React, { useEffect, useMemo, useState } from 'react';
import { Check, Trash2 } from 'lucide-react';
import './task-result.css';
import './task-board.css';
import {taskBoardSchedule,taskSchedule} from './task-time.js';

import TaskDeadline from './TaskDeadline.jsx';
import {dropDate,movedSchedule,taskDay} from './task-move.js';
import {accountDateTimeInput} from './date-time.js';
import TaskList from './TaskList.jsx';
import TaskCalendar from './TaskCalendar.jsx';

const dateOnly = date => new Date(date.getFullYear(),date.getMonth(),date.getDate());
const monday = date => { const d=dateOnly(date); d.setDate(d.getDate()-(d.getDay()+6)%7); return d; };
const plusDays = (date,n) => { const d=new Date(date); d.setDate(d.getDate()+n); return d; };
const parseDate = accountCalendarDate;

function classify(task) {
  const now=accountCalendarDate(new Date()), today=dateOnly(now), tomorrow=plusDays(today,1), afterTomorrow=plusDays(today,2), nextWeek=plusDays(monday(now),7), afterNextWeek=plusDays(nextWeek,7), nextMonth=new Date(now.getFullYear(),now.getMonth()+1,1), due=parseDate(task.due_at);
  if(!due) return 'future';
  if(parseTimestamp(task.due_at)<new Date()&&!task.completed_at) return 'overdue';
  if(due<tomorrow) return 'today';
  if(due<afterTomorrow) return 'tomorrow';
  if(due<nextWeek) return 'week';
  if(due<afterNextWeek) return 'nextweek';
  if(due<nextMonth) return 'month';
  return 'future';
}

function TaskCard({task,onDeal,onEntity,onInspect,drag,fields}) {
  const group=classify(task);
  const contact=task.deal_contact_name||task.contact_name;
  const company=task.company_name&&task.company_name!==contact?task.company_name:null;
  return <article className="task-board-card" data-task-id={task.id} draggable={drag.enabled&&!task.completed_at}
    onDragStart={e=>{
      if(e.target!==e.currentTarget||!drag.enabled||task.completed_at){e.preventDefault();return}
      e.dataTransfer.effectAllowed='move';
      e.dataTransfer.setData('application/x-opencrm-task',String(task.id));
      drag.start(task);
    }} onDragEnd={drag.end} tabIndex={0} onClick={()=>onInspect(task)} onKeyDown={e=>{if(e.target===e.currentTarget&&['Enter',' '].includes(e.key)){e.preventDefault();onInspect(task)}}}>
    <div className="task-card-first">{fields.client!==false&&<span className="task-person">{contact||company||task.deal_name||'Без контакта'}{contact&&company&&<span className="task-company">, {company}</span>}</span>}{fields.stage!==false&&task.stage_name&&<span className="task-stage" style={{background:task.stage_color||'#dce7fb'}}>{task.stage_name}</span>}</div>
    {fields.deal!==false&&(task.deal_name||task.company_name||task.contact_name)&&<button className="task-deal" onClick={e=>{e.stopPropagation();if(task.deal_id)onDeal(task.deal_id);else if(task.company_id)onEntity('company',task.company_id);else if(task.contact_id)onEntity('contact',task.contact_id)}}>{task.deal_name||task.company_name||task.contact_name}</button>}
    <div className={'task-due '+(group==='overdue'?'late':group==='today'?'due-today':'')}> {fields.date!==false&&taskBoardSchedule(task)}{fields.owner!==false&&fields.date!==false?', ':''}{fields.owner!==false&&<span>{task.creator_name&&task.created_by!==task.owner_id?'от '+task.creator_name+' ':''}{task.owner_name?'для '+task.owner_name:'Без ответственного'}</span>}</div>
    <div className="task-description">{fields.type!==false&&<span className="task-type">◔ <b>{task.task_type||'Связаться'}:</b></span>} {task.title}</div>
    <button className="task-done" title={task.completed_at?'Посмотреть результат':'Завершить задачу'} onClick={e=>{e.stopPropagation();onInspect(task)}}><Check size={14}/></button>
  </article>;
}

export const taskNoun=count=>count%10===1&&count%100!==11?'задача':count%10>=2&&count%10<=4&&(count%100<12||count%100>14)?'задачи':'задач';

function Group({title,items,accent,initialLimit=10,onDeal,onEntity,onInspect,drag,fields,period}) {
  const [limit,setLimit]=useState(initialLimit);
  const allowed=drag.task&&period!=='overdue'&&classify(drag.task)!==period;
  const active=allowed&&drag.target===period;
  return <section className={'task-group'+(allowed?' drop-ready':'')+(active?' drop-active':'')} data-period={period}
    onDragOver={e=>{if(allowed){e.preventDefault();e.dataTransfer.dropEffect='move';drag.hover(period)}}}
    onDragLeave={e=>{if(active&&(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget)))drag.hover(null)}}
    onDrop={e=>{if(allowed){e.preventDefault();drag.drop(period)}}}><div className="task-group-head" style={{borderBottomColor:accent}}><h3>{title}</h3><span>{items.length} {taskNoun(items.length)}</span></div><div className="task-group-cards">{items.slice(0,limit).map(task=><TaskCard key={task.id} task={task} drag={drag} fields={fields} onDeal={onDeal} onEntity={onEntity} onInspect={onInspect}/>)}</div>{items.length>limit&&<button className="task-group-more" onClick={()=>setLimit(current=>current+initialLimit)}>Показать еще</button>}</section>;
}

export function TaskResultDialog({task,onClose,onEdit,onDeal,onEntity,onComplete,onReopen,onDelete,canDelete,onMove,initialDate,moving=false,canEdit=true}){
  const [editingDate,setEditingDate]=useState(!!initialDate);
  const [result,setResult]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    function escape(event){
      if(event.key!=='Escape'||busy||moving)return;
      if(editingDate&&!initialDate)setEditingDate(false);
      else onClose();
    }
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[busy,moving,editingDate,initialDate,onClose]);
  const submit=async event=>{event.preventDefault();if(!canEdit||busy||!result.trim())return;setBusy(true);try{const saved=await onComplete(task,result.trim());if(saved)onClose()}finally{setBusy(false)}};
  const reopen=async()=>{setBusy(true);try{const saved=await onReopen(task);if(saved)onClose()}finally{setBusy(false)}};
  const remove=async()=>{setBusy(true);try{const saved=await onDelete(task);if(saved)onClose()}finally{setBusy(false)}};
  return <div className="task-result-backdrop" onMouseDown={event=>{if(!moving&&event.target===event.currentTarget)onClose()}}><section className="task-result-dialog" role="dialog" aria-modal="true" aria-label={task.completed_at?'Результат задачи':'Завершить задачу'}><div className="task-result-top"><button className="task-result-link" onClick={()=>{onClose();if(task.deal_id)onDeal(task.deal_id);else if(task.company_id)onEntity('company',task.company_id);else if(task.contact_id)onEntity('contact',task.contact_id)}} disabled={!task.deal_id&&!task.company_id&&!task.contact_id}>{task.deal_name||task.company_name||task.contact_name||'Задача без связи'}</button><span>{task.deal_contact_name||task.contact_name||task.company_name||''}</span></div><p className="task-result-summary">{onMove&&canEdit&&!task.completed_at?<button type="button" className="deadline-link" disabled={busy||moving} onClick={()=>setEditingDate(!editingDate)}>{taskSchedule(task)}</button>:<time>{taskSchedule(task)}</time>} для {task.owner_name||'ответственного'} <b>{task.task_type||'Связаться'} — {task.title}</b></p>{task.description&&<p className="task-description">{task.description}</p>}{editingDate?<TaskDeadline task={task} initialDate={initialDate} busy={moving}
    onCancel={()=>initialDate?onClose():setEditingDate(false)}
    onSave={async schedule=>{await onMove(task,schedule);setEditingDate(false)}}/>:
    task.completed_at?<div className="task-result-completed"><strong>Результат</strong><p>{task.completion_result||'Результат не указан'}</p><button disabled={!canEdit||busy} onClick={reopen}>Вернуть в работу</button></div>:<form onSubmit={submit}><input autoFocus value={result} onChange={event=>setResult(event.target.value)} maxLength={5000} placeholder="Добавить результат" aria-label="Результат задачи"/><button disabled={!canEdit||busy||!result.trim()}>{busy?'Сохраняем…':'Выполнить'}</button></form>}{!editingDate&&<div className="task-result-foot">{canDelete&&<button className="task-result-delete" onClick={remove} disabled={busy}><Trash2 size={13}/> Удалить задачу</button>}<button disabled={!canEdit} onClick={()=>{onClose();onEdit(task)}}>Изменить задачу</button><button onClick={onClose}>Закрыть</button></div>}</section></div>;
}

export default function TasksView({tasks:filtered,search,state,setState,filter,currentUserId,mode,onModeChange,onDeal,onEntity,onEdit,onComplete,onReopen,onDelete,onBulk,users,canDelete,canEdit,onReschedule,fields,clock}) {
  const [selected,setSelected]=useState(null);
  const [dragged,setDragged]=useState(null);
  const [target,setTarget]=useState(null);
  const [initialDate,setInitialDate]=useState('');
  const [moving,setMoving]=useState(false);
  const [notice,setNotice]=useState('');
  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>setNotice(''),5000);
    return ()=>clearTimeout(timer);
  },[notice]);
  const groups=useMemo(()=>Object.groupBy(filtered,classify),[filtered,clock]);
  // В выходные остаток недели уже занят колонками «Сегодня» и «Завтра».
  const showWeek=!!groups.week?.length||![0,6].includes(accountCalendarDate(new Date(clock)).getDay());
  async function move(task,schedule){
    if(moving)return;
    setMoving(true);
    try{
      const visible=await onReschedule(task,schedule);
      const updated={...task,...schedule};
      if(selected&&!initialDate)setSelected(updated);
      if(initialDate){setInitialDate('');setSelected(null)}
      setNotice('Новый срок — '+taskSchedule(updated)+(visible?'':'. Задача за пределами фильтра'));
    }finally{setMoving(false)}
  }
  const drag={
    enabled:canEdit&&!moving,task:dragged,start:setDragged,target,hover:setTarget,
    end(){setDragged(null);setTarget(null)},
    async drop(period){
      const task=dragged;
      drag.end();
      const date=dropDate(period);
      if(!task||!date||moving)return;
      if(['today','tomorrow'].includes(period)&&task.due_at){
        try{
          const schedule=movedSchedule(task,date,accountDateTimeInput(task.due_at).slice(11),task.all_day);
          if(new Date(schedule.due_at)>new Date()){
            await move(task,schedule);
            return;
          }
        }catch(e){setNotice(e.message);return}
      }
      setInitialDate(date);
      setSelected(task);
    }
  };
  const props={onDeal,onEntity,onInspect:setSelected,drag,fields};
  const focusDate=['today','tomorrow'].includes(filter.preset)
    ?taskDay(filter.preset==='tomorrow'?1:0,new Date(clock))
    :filter.dueFrom||filter.dueTo||'';
  let content;
  if(['day','week','month'].includes(mode)) content=<TaskCalendar key={focusDate} focusDate={focusDate} tasks={filtered} mode={mode} onModeChange={onModeChange} onInspect={setSelected}/>;
  else if(mode==='list') content=<TaskList tasks={filtered} state={state} setState={setState} search={search} filter={filter} users={users} currentUserId={currentUserId} onInspect={setSelected} onDeal={onDeal} onEntity={onEntity} onBulk={onBulk} canDelete={canDelete} canEdit={canEdit}/>;
  else content=<div className="tasks-board"><div className="task-lane"><Group title="ПРОСРОЧЕННЫЕ ЗАДАЧИ" period="overdue" items={groups.overdue||[]} accent="#e78b8d" {...props}/></div><div className="task-lane"><Group title="ЗАДАЧИ НА СЕГОДНЯ" period="today" items={groups.today||[]} accent="#a0d1ba" {...props}/></div><div className="task-lane"><Group title="ЗАДАЧИ НА ЗАВТРА" period="tomorrow" items={groups.tomorrow||[]} accent="#c7c8cb" {...props}/></div><div className="task-lane task-lane-upcoming">{showWeek&&<Group title="ЗАДАЧИ НА ЭТУ НЕДЕЛЮ" period="week" items={groups.week||[]} initialLimit={3} accent="#c7c8cb" {...props}/>}<Group title="ЗАДАЧИ НА СЛЕДУЮЩУЮ НЕДЕЛЮ" period="nextweek" items={groups.nextweek||[]} initialLimit={3} accent="#c7c8cb" {...props}/><Group title="ЗАДАЧИ НА МЕСЯЦ" period="month" items={groups.month||[]} initialLimit={3} accent="#c7c8cb" {...props}/><Group title="ЗАДАЧИ НА БУДУЩЕЕ" period="future" items={groups.future||[]} initialLimit={3} accent="#c7c8cb" {...props}/></div></div>;
  return <>{content}{notice&&<div className="task-notice" role="status">{notice}</div>}
    {selected&&<TaskResultDialog task={selected} onMove={move} initialDate={initialDate} moving={moving} canEdit={canEdit} onClose={()=>{setSelected(null);setInitialDate('')}} onEdit={onEdit} onDeal={onDeal} onEntity={onEntity} onComplete={onComplete} onReopen={onReopen} onDelete={onDelete} canDelete={canDelete}/>}</>;
}
