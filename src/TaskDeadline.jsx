import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';
import {accountDateTimeInput} from './date-time.js';
import {addMonths,calendarDays,daySlots,deadlineTemplates,movedSchedule,slotTimes,taskDay} from './task-move.js';
import './task-deadline.css';

const months=['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const names=task=>`${task.task_type||'Связаться'}: ${task.title}`;
const full=day=>day.split('-').reverse().join('.');

// Перенос срока на одном экране, как в amoCRM: шаблоны, месяц и сетка дня с уже стоящими задачами.
export default function TaskDeadline({task,tasks=[],onSave,onCancel,busy}){
  const original=accountDateTimeInput(task.due_at),today=taskDay();
  const [day,setDay]=useState(original.slice(0,10)||today);
  const [month,setMonth]=useState(day);
  const [time,setTime]=useState(!task.all_day&&original.slice(11,16)||'10:00');
  const [error,setError]=useState('');
  const hours=useRef(null);
  const plan=useMemo(()=>daySlots(tasks,day),[tasks,day]);
  const days=useMemo(()=>calendarDays(month),[month]);
  const nowTime=accountDateTimeInput(new Date()).slice(11,16);
  const current=day===original.slice(0,10);
  // Рабочий день начинается с 08:00; ранние часы доступны прокруткой вверх.
  useEffect(()=>{const row=hours.current?.querySelector(`[data-time="${!task.all_day&&original&&original.slice(11)<'08:00'?original.slice(11,14)+'00':'08:00'}"]`);if(row)hours.current.scrollTop=row.offsetTop},[]);
  async function apply(make){
    if(busy)return;
    setError('');
    try{await onSave(make())}catch(e){setError(e.message)}
  }
  const pick=(value,allDay)=>apply(()=>movedSchedule(task,day,value,allDay));
  const show=value=>{setDay(value);setMonth(value)};
  return <section className="deadline-panel" role="dialog" aria-modal="true" aria-label="Срок задачи" aria-busy={!!busy}>
    <div className="deadline-templates">{deadlineTemplates.map(([label,make])=><button type="button" key={label} disabled={busy} onClick={()=>apply(()=>make(task,new Date()))}>{label}</button>)}</div>
    <div className="deadline-calendar">
      <div className="deadline-month"><button type="button" aria-label="Предыдущий месяц" onClick={()=>setMonth(addMonths(month,-1))}><ChevronLeft size={18}/></button><b>{months[Number(month.slice(5,7))-1]} {month.slice(0,4)}</b><button type="button" aria-label="Следующий месяц" onClick={()=>setMonth(addMonths(month,1))}><ChevronRight size={18}/></button></div>
      <div className="deadline-days">{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(name=><small key={name}>{name}</small>)}{days.map(value=><button type="button" key={value} aria-label={full(value)} aria-pressed={value===day} className={(value<today?'past ':'')+(value===today?'today ':'')+(value.slice(0,7)!==month.slice(0,7)?'other':'')} onClick={()=>show(value)}>{Number(value.slice(8))}</button>)}</div>
      <form className="deadline-exact" onSubmit={event=>{event.preventDefault();pick(time,false)}}><span>{full(day)}</span><input type="time" required aria-label="Точное время" value={time} onChange={event=>setTime(event.target.value)}/><button disabled={busy}>{busy?'Сохраняем…':'Поставить'}</button></form>
    </div>
    <div className="deadline-day">
      <button type="button" className={'deadline-all-day'+(current&&task.all_day?' selected':'')} disabled={busy} onClick={()=>pick('',true)}><span>Весь день</span><span className="deadline-chips">{plan.allDay.slice(0,3).map(item=><i key={item.id} title={names(item)}><b>{item.task_type||'Связаться'}</b></i>)}{plan.allDay.length>3&&<i className="more">+{plan.allDay.length-3}</i>}</span></button>
      <div className="deadline-hours" ref={hours}>{plan.slots.map((slot,index)=>{const value=slotTimes[index],chosen=current&&!task.all_day&&slotTimes[Math.floor((Number(original.slice(11,13))*60+Number(original.slice(14,16)))/30)]===value;return <button type="button" key={value} data-time={value} aria-label={'Поставить на '+value} disabled={busy} className={(index%2?'half ':'')+(slot.busy?'busy ':'')+(chosen?'selected ':'')+(day<today||day===today&&value<nowTime?'past':'')} onClick={()=>pick(value,false)}><span>{index%2?'':value}</span><span className="deadline-chips">{slot.starts.slice(0,3).map(({task:item,time:at})=><i key={item.id} title={at+' '+names(item)}>{at} - <b>{names(item)}</b></i>)}{slot.starts.length>3&&<i className="more">+{slot.starts.length-3}</i>}</span></button>})}</div>
    </div>
    {error&&<p role="alert">{error}</p>}
    <button type="button" className="deadline-back" onClick={onCancel} disabled={busy}>Отмена</button>
  </section>;
}
