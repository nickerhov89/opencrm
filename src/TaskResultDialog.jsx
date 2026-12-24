import React,{useEffect,useState} from 'react';
import {X} from 'lucide-react';
import './task-result.css';
import {taskBoardSchedule} from './task-time.js';
import {parseTimestamp} from './date-time.js';
import {taskDay,movedSchedule} from './task-move.js';
import {taskTypes} from './task-types.js';
import TaskDeadline from './TaskDeadline.jsx';
import TaskTypeIcon from './TaskTypeIcon.jsx';

const nextKey='opencrm.tasks.next';
const remembered=()=>{try{return localStorage.getItem(nextKey)==='1'}catch{return false}};
// «Сегодня», «Завтра, 10:00»: у задачи на весь день время не пишем, как в amoCRM.
const when=task=>taskBoardSchedule(task).replace(', Весь день','');

// Быстрое меню задачи, как в amoCRM: результат, следующая задача, срок и удаление в одном окне.
export default function TaskResultDialog({task,tasks=[],onClose,onEdit,onDeal,onEntity,onComplete,onReopen,onDelete,canDelete,onMove,moving=false,canEdit=true,canCreate=true}){
  const [picking,setPicking]=useState('');
  const [result,setResult]=useState('');
  const [busy,setBusy]=useState(false);
  const [follow,setFollow]=useState(remembered);
  const [next,setNext]=useState(()=>({task_type:task.task_type||'Связаться',...movedSchedule({},taskDay(1),'',true)}));
  useEffect(()=>{
    function escape(event){
      if(event.key!=='Escape'||busy||moving)return;
      if(picking)setPicking('');else onClose();
    }
    window.addEventListener('keydown',escape);
    return ()=>window.removeEventListener('keydown',escape);
  },[busy,moving,picking,onClose]);
  const toggle=value=>{setFollow(value);try{localStorage.setItem(nextKey,value?'1':'0')}catch{}};
  const run=async action=>{if(busy)return;setBusy(true);try{if(await action())onClose()}finally{setBusy(false)}};
  const submit=event=>{
    event.preventDefault();
    if(!canEdit||!result.trim())return;
    void run(()=>onComplete(task,result.trim(),follow&&canCreate?{title:task.title,...next,owner_id:task.owner_id,deal_id:task.deal_id||null,contact_id:task.deal_id?null:task.contact_id||null,company_id:task.deal_id||task.contact_id?null:task.company_id||null}:null));
  };
  const name=task.deal_name||task.company_name||task.contact_name;
  const person=[task.deal_contact_name||task.contact_name,task.company_name].find(value=>value&&value!==name);
  const open=()=>{onClose();if(task.deal_id)onDeal(task.deal_id);else if(task.company_id)onEntity('company',task.company_id);else if(task.contact_id)onEntity('contact',task.contact_id)};
  const late=!task.completed_at&&task.due_at&&parseTimestamp(task.due_at)<new Date();
  const types=[...new Set([...taskTypes,next.task_type])];
  return <div className="task-result-backdrop" onMouseDown={event=>{if(busy||moving||event.target!==event.currentTarget)return;if(picking)setPicking('');else onClose()}}>
    {picking?<TaskDeadline task={picking==='next'?next:task} tasks={tasks.filter(item=>item.owner_id===task.owner_id)} busy={moving} onCancel={()=>setPicking('')} onSave={async schedule=>{if(picking==='next'){setNext(value=>({...value,...schedule}));toggle(true)}else await onMove(task,schedule);setPicking('')}}/>:
    <section className="task-result-dialog" role="dialog" aria-modal="true" aria-label={task.completed_at?'Результат задачи':'Завершить задачу'}>
      <button type="button" className="task-result-close" aria-label="Закрыть" onClick={onClose}><X size={16}/></button>
      <div className="task-result-top"><button type="button" className="task-result-link" onClick={open} disabled={!task.deal_id&&!task.company_id&&!task.contact_id}>{name||'Задача без связи'}</button>{person&&<span>, {person}</span>}</div>
      <p className="task-result-summary">{onMove&&canEdit&&!task.completed_at?<button type="button" className={'task-result-when'+(late?' late':'')} title="Перенести срок" onClick={()=>setPicking('task')}>{when(task)}</button>:<time className={late?'late':''}>{when(task)}</time>} для {task.owner_name||'ответственного'} <TaskTypeIcon type={task.task_type}/> <b>{task.task_type||'Связаться'}</b> — {task.title}</p>
      {task.description&&<p className="task-result-description">{task.description}</p>}
      {task.completed_at?<div className="task-result-completed"><small>Результат</small><p>{task.completion_result||'Результат не указан'}</p></div>:
      <form onSubmit={submit}><input autoFocus value={result} onChange={event=>setResult(event.target.value)} maxLength={5000} placeholder="Добавить результат" aria-label="Результат задачи"/><button disabled={!canEdit||busy||!result.trim()}>{busy?'Сохраняем…':'Выполнить'}</button></form>}
      <div className="task-result-foot">
        {task.completed_at?<button type="button" disabled={!canEdit||busy} onClick={()=>run(()=>onReopen(task))}>Вернуть в работу</button>:canEdit&&canCreate&&<div className={'task-result-next'+(follow?' active':'')}>
          <input type="checkbox" checked={follow} onChange={event=>toggle(event.target.checked)} aria-label="Поставить следующую задачу" title="Поставить следующую задачу"/>
          <select aria-label="Тип следующей задачи" value={next.task_type} onChange={event=>{setNext({...next,task_type:event.target.value});toggle(true)}}>{types.map(type=><option key={type}>{type}</option>)}</select>
          <button type="button" aria-label="Срок следующей задачи" onClick={()=>setPicking('next')}>{when(next)}</button>
          <small>{follow?'Поставим следующую задачу':'Следующая задача'}</small>
        </div>}
        <span className="task-result-links">{canEdit&&<button type="button" disabled={busy} onClick={()=>{onClose();onEdit(task)}}>Изменить</button>}{canDelete&&<button type="button" className="task-result-delete" disabled={busy} onClick={()=>run(()=>onDelete(task))}>Удалить</button>}</span>
      </div>
    </section>}
  </div>;
}
