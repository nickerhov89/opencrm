import React,{useState} from 'react';
import {accountDateTimeInput,getAccountTimeZone} from './date-time.js';
import {taskDay,movedSchedule} from './task-move.js';

export default function TaskDeadline({task,initialDate,onSave,onCancel,busy}){
  const original=accountDateTimeInput(task.due_at);
  const [date,setDate]=useState(initialDate||original.slice(0,10)||taskDay());
  const [time,setTime]=useState(task.all_day?'10:00':original.slice(11,16)||'10:00');
  const [allDay,setAllDay]=useState(!!task.all_day);
  const [error,setError]=useState('');
  async function submit(event){
    event.preventDefault();
    if(busy)return;
    try{
      const schedule=movedSchedule(task,date,time,allDay);
      await onSave(schedule);
    }catch(e){setError(e.message)}
  }
  return <form className="deadline-form" onSubmit={submit}>
    <fieldset disabled={busy}>
      <div className="deadline-quick">
        {[0,1].map(i=><button type="button" key={i} aria-pressed={date===taskDay(i)}
          onClick={()=>setDate(taskDay(i))}>{i?'Завтра':'Сегодня'}</button>)}
        <small>{getAccountTimeZone()}</small>
      </div>
      <div className="deadline-inputs">
        <input aria-label="Дата задачи" required autoFocus type="date" value={date} onChange={e=>setDate(e.target.value)}/>
        {!allDay&&<input aria-label="Время задачи" required type="time" value={time} onChange={e=>setTime(e.target.value)}/>}
        <label><input type="checkbox" checked={allDay} onChange={e=>setAllDay(e.target.checked)}/> Весь день</label>
      </div>
      {error&&<p role="alert">{error}</p>}
      <div className="deadline-actions">
        <button type="button" onClick={onCancel}>Отмена</button>
        <button type="submit">{busy?'Сохраняем…':'Сохранить срок'}</button>
      </div>
    </fieldset>
  </form>;
}
