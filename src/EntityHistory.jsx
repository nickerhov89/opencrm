import React from 'react';
import {CheckCircle2, Clock3, FileText, Mail, Phone} from 'lucide-react';
import {formatTimestamp} from './date-time.js';
import {taskSchedule} from './task-time.js';
import {entityHistoryItems} from './entity-history-filter.js';
import './entity-page.css';

const day=value=>formatTimestamp(value,{day:'numeric',month:'long',year:'numeric'});
const time=value=>formatTimestamp(value,{hour:'2-digit',minute:'2-digit'});

export default function EntityHistory({entity,kind,onTask,onDeal,query='',type='all'}){
  const items=entityHistoryItems(entity,kind,query,type);
  if(!items.length)return <div className="deal-timeline-empty">{query.trim()||type!=='all'?'Ничего не найдено':'История пока пуста'}</div>;
  return <div className="entity-history"><div className="date-divider">История</div>{items.map((item,index)=><React.Fragment key={item.type+':'+item.id}>
    {(index===0||day(item.at)!==day(items[index-1].at))&&<div className="entity-history-day">{day(item.at)}</div>}
    {item.type==='event'?<div className="entity-history-event"><Clock3 size={14}/><span><small>{time(item.at)} · {item.author||'Система'}</small><p>{item.event}</p>{item.deal_id&&<button className="entity-history-deal" onClick={()=>onDeal?.(item.deal_id)}>{item.deal_name}</button>}</span></div>:['note','email','communication'].includes(item.type)?<div className="timeline-item entity-history-note"><span className="timeline-icon">{item.type==='email'?<Mail size={16}/>:item.type==='communication'?<Phone size={16}/>:<FileText size={16}/>}</span><div><small>{time(item.at)} · {item.author||'Система'}</small><p>{item.subject}</p>{item.type==='email'&&<small>От: {item.from?.address} · Кому: {item.to?.map(person=>person.address).join(', ')}</small>}<p className="entity-history-text">{item.body||item.text}</p>{item.deal_id&&<button className="entity-history-deal" onClick={()=>onDeal?.(item.deal_id)}>{item.deal_name}</button>}</div></div>:<button className={'entity-task '+(item.completed_at?'completed':'')} onClick={()=>onTask?.(item)}><CheckCircle2 size={17}/><span><small>{item.completed_at?'Задача выполнена':'Задача в работе'} · {time(item.at)}</small><b>{item.task_type||'Связаться'}: {item.title}</b>{item.completed_at&&item.completion_result&&<em>Результат: {item.completion_result}</em>}</span><small>{taskSchedule(item)}</small></button>}
  </React.Fragment>)}</div>;
}
