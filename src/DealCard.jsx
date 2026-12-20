import {accountCalendarDate,formatDate,formatTimestamp,parseTimestamp} from './date-time.js';
import React from 'react';
import {defaultDealCardFields} from './deal-card-layout.js';
import './deal-card.css';

const parseStamp=parseTimestamp;
const sameDay=(left,right)=>left.getFullYear()===right.getFullYear()&&left.getMonth()===right.getMonth()&&left.getDate()===right.getDate();
const time=date=>formatTimestamp(date,{hour:'2-digit',minute:'2-digit'});
const money=amount=>new Intl.NumberFormat('ru-RU').format(Number(amount)||0)+' ₽';
const taskNoun=count=>count%10===1&&count%100!==11?'открытая задача':count%10>=2&&count%10<=4&&(count%100<12||count%100>14)?'открытые задачи':'открытых задач';

// Deals moved from amoCRM keep the source in the custom field «Источник»; the card shows it when the built-in one is empty.
const sourceField=(customFields,values)=>{const field=customFields.find(item=>item.entity_type==='deal'&&/^источник/i.test(String(item.name).trim()));return field?String(values[field.id]||'').trim():''};

function updatedLabel(value){
  const date=accountCalendarDate(value);
  if(!date)return '';
  const today=accountCalendarDate(new Date());
  const yesterday=new Date(today);
  yesterday.setDate(yesterday.getDate()-1);
  if(sameDay(date,today))return 'Сегодня '+time(value);
  if(sameDay(date,yesterday))return 'Вчера '+time(value);
  return formatDate(value);
}

function taskStatus(deal){
  if(!deal.open_tasks_count)return null;
  // Overdue: days since the earliest open task was due, as the red «3дн» on amoCRM cards.
  if(deal.overdue_tasks_count){const due=parseStamp(deal.next_task_at),days=due&&Number.isFinite(due.getTime())?Math.floor((Date.now()-due.getTime())/864e5):0;return {label:days>=1?`${days} дн.`:'Просрочено',kind:'overdue'}}
  const due=accountCalendarDate(deal.next_task_at);
  if(!due)return {label:'Без срока',kind:'undated'};
  const today=accountCalendarDate(new Date());
  const tomorrow=new Date(today);
  tomorrow.setDate(tomorrow.getDate()+1);
  return {label:sameDay(due,today)?'Сегодня':sameDay(due,tomorrow)?'Завтра':formatDate(deal.next_task_at),kind:'upcoming'};
}

export default function DealCard({deal,onOpen,onDragStart,onDragEnd,dragging=false,fields=defaultDealCardFields,showAvatar=true,customFields=[],taskVisibility='all'}){
  const status=taskStatus(deal),tags=String(deal.tags||'').split(',').map(tag=>tag.trim()).filter(Boolean);
  let customValues={};try{customValues=JSON.parse(deal.custom_values||'{}')||{}}catch{}
  const person=deal.contact_name||deal.company_name||'Сделка #'+deal.id;
  const caption=deal.contact_name&&deal.company_name&&deal.company_name!==deal.contact_name?`${person}, ${deal.company_name}`:person;
  const renderField=key=>{
    if(key==='client')return <span className="card-client" title={caption}>{showAvatar&&<i className="card-client-avatar" aria-hidden="true">{person.trim().slice(0,1).toLocaleUpperCase('ru-RU')}</i>}<span className="card-client-label">{/^Контакт #\d+$/.test(caption)?'...':caption}</span>{deal.contact_count>1&&<em>+{deal.contact_count-1}</em>}</span>;
    if(key==='created')return <small className="card-updated">{formatTimestamp(deal.created_at,{day:'2-digit',month:'2-digit',year:'numeric'})}</small>;
    if(key==='updated')return <small className="card-updated" title="Время последнего обновления">{updatedLabel(deal.updated_at)}</small>;
    if(key==='owner')return <span className="card-owner-name" title={deal.owner_name||undefined}>{deal.owner_name||'Без ответственного'}</span>;
    if(key==='amount')return Number(deal.amount)>0?<b className="card-amount">{money(deal.amount)}</b>:null;
    if(key==='source'){const value=deal.source||sourceField(customFields,customValues);return value?<span className="card-source" title={value}>{value}</span>:null}
    if(key==='tags')return tags.length?<span className="card-tags">{tags.slice(0,2).map(tag=><span className="card-tag" key={tag} title={tag}>{tag}</span>)}{tags.length>2&&<span className="card-extra-tags">+{tags.length-2}</span>}</span>:null;
    if(key==='task'&&(taskVisibility==='none'||taskVisibility==='urgent'&&status?.kind!=='overdue'&&status?.label!=='Сегодня'))return null;
    if(key==='task')return status?<span className={'card-task-status '+status.kind} title={`${deal.open_tasks_count} ${taskNoun(deal.open_tasks_count)}${deal.overdue_tasks_count?`, просрочено: ${deal.overdue_tasks_count}`:''}`}><i/>{status.label}</span>:<span className="card-no-task">Нет задач</span>;
    if(key==='last_communication')return deal.last_communication_text?<span className="card-last-communication" title={deal.last_communication_text}><small>{({call:'Звонок',email:'Письмо',message:'Сообщение'})[deal.last_communication_kind]||'Контакт'}:</small> {deal.last_communication_text}</span>:null;
    if(key.startsWith('field:')){const id=Number(key.slice(6)),field=customFields.find(item=>item.id===id&&item.entity_type==='deal');if(!field)return null;const raw=customValues[id]||'',display=field.field_type==='date'&&/^\d{4}-\d{2}-\d{2}$/.test(raw)?new Date(raw+'T00:00:00').toLocaleDateString('ru-RU'):raw||'—';return <span className="card-custom-field" title={`${field.name}: ${display}`}><small>{field.name}:</small> {display}</span>}
    return null;
  };
  const rows=[];
  // В стандартном виде срок находится справа от источника и тегов.
  const standard=fields.join(',')===defaultDealCardFields.join(',');
  const lines=standard?[fields.slice(0,2),fields.slice(2,4),fields.slice(4)]
    :Array.from({length:Math.ceil(fields.length/2)},(_,i)=>fields.slice(i*2,i*2+2));
  for(const [i,line] of lines.entries()){
    const fieldsInRow=line.flatMap(key=>{
      const content=renderField(key);
      return content?[<React.Fragment key={key}>{content}</React.Fragment>]:[];
    });
    rows.push(fieldsInRow.length?<div className="card-data-row" key={i}>{fieldsInRow}</div>:null);
  }
  return <article role="button" tabIndex={0} aria-label={`Открыть сделку ${deal.name}`} draggable onDragStart={event=>{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',String(deal.id));onDragStart?.(deal.id)}} onDragEnd={()=>onDragEnd?.()} className={'deal-card'+(standard?' standard-deal-card':'')+(dragging?' is-dragging':'')} onClick={()=>onOpen(deal.id)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();onOpen(deal.id)}}}>
    {rows[0]}
    <div className="card-title">{deal.name}</div>
    {rows.slice(1)}
  </article>;
}
