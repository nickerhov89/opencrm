import CustomFieldEditor from './CustomFieldEditor.jsx';
import {contactMethods} from './contact-methods.js';
import {pathForDeal} from './route.js';
import {accountDateTimeInput,formatTimestamp,parseTimestamp} from './date-time.js';
import {taskBoardSchedule,taskSchedule} from './task-time.js';
import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ArrowLeft, Check, CheckCircle2, ChevronDown, ChevronUp, Clock3, Mail, MessageCircle, MessageSquareText, MoreHorizontal, Phone, Pin, Plus, Search, X} from 'lucide-react';
import CustomFields from './CustomFields.jsx';
import Attachments from './Attachments.jsx';
import TaskResultDialog from './TaskResultDialog.jsx';
import {useDealTelegram} from './DealTelegram.jsx';
import DealContacts from './DealContacts.jsx';
import DealCompany from './DealCompany.jsx';
import DealNote from './DealNote.jsx';
import DealComposer from './DealComposer.jsx';
import {CollapsibleText,decodeEntities} from './note-text.jsx';
import DealEmail from './DealEmail.jsx';
import InlineField from './InlineField.jsx';
import DetailResizer, {useDetailSplit} from './DetailResizer.jsx';
import {DealPluginPanels} from './plugins.jsx';
import './deal-page.css';
import './deal-timeline.css';
import './deal-card-refresh.css';
import {lossReasons} from './loss-reasons.js';
import {stageDuration} from './deal-stage-time.js';

const money=n=>new Intl.NumberFormat('ru-RU').format(Number(n)||0)+' ₽';
const parseStamp=parseTimestamp;
const dt=value=>value?formatTimestamp(value,{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}):'';
const day=value=>formatTimestamp(value,{day:'numeric',month:'long',year:'numeric'});
const dayKey=value=>accountDateTimeInput(value).slice(0,10);

function TimelineTask({task,onInspect,onComplete}){
  const [result,setResult]=useState(''),[busy,setBusy]=useState(false);
  const complete=async event=>{event.preventDefault();if(busy)return;setBusy(true);try{const ok=await onComplete(task,result.trim());if(ok)setResult('')}finally{setBusy(false)}};
  return <div className={'timeline-item task-card timeline-task '+(task.completed_at?'completed':'')}><span className="timeline-icon">{task.completed_at?<CheckCircle2 size={17}/>:<Clock3 size={17}/>}</span><div className="timeline-task-body"><small>{task.completed_at?'Выполнена '+dt(task.completed_at)+' · '+(task.completed_by_name||task.owner_name||'Без ответственного'):taskBoardSchedule(task)+' · '+(task.owner_name||'Без ответственного')}</small><button className="timeline-task-title" onClick={()=>onInspect(task)}><strong>{task.task_type||'Связаться'}</strong> — {task.title}</button>{task.description&&<p className="timeline-task-description">{task.description}</p>}{task.completed_at?<span className="timeline-task-result">Результат — {task.completion_result||'не указан'}</span>:<form className="timeline-task-complete" onSubmit={complete}><input aria-label={`Результат задачи ${task.title}`} placeholder="Добавить результат" value={result} onChange={event=>setResult(event.target.value)}/><button disabled={busy}>{busy?'Сохраняем…':'Выполнить'}</button></form>}</div></div>;
}

const eventNoun=n=>n%10===1&&n%100!==11?'событие':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'события':'событий';
function EntityLink({item,onOpenEntity}){if(!item.entity_type)return null;return <button type="button" className="timeline-related-link" title={item.entity_type==='company'?'Открыть компанию':'Открыть контакт'} onClick={()=>onOpenEntity?.(item.entity_type,item.entity_id)}>{item.entity_name||(item.entity_type==='company'?'Компания':'Контакт')+' #'+item.entity_id}</button>}
// A system event is one line, as in amoCRM: «Вчера 11:29 Аналитика  Для поля … установлено значение …»,
// with the contact or company it belongs to at the right.
const whenShort=s=>{const d=parseStamp(s),today=new Date(),yesterday=new Date(today.getFullYear(),today.getMonth(),today.getDate()-1);const time=d.toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});return (d.toDateString()===today.toDateString()?'Сегодня':d.toDateString()===yesterday.toDateString()?'Вчера':d.toLocaleDateString('ru-RU'))+' '+time};
function ActivityLine({item,onOpenEntity,children}){return <div className="activity-line"><span className="activity-meta">{whenShort(item.created_at)}{item.author!==''&&<b>{item.author||'Система'}</b>}</span><span className="activity-text">{children??decodeEntities(item.event)}</span><EntityLink item={item} onOpenEntity={onOpenEntity}/></div>}
function ActivityEntry({item,onOpenEntity}){return <div className="timeline-item activity-row"><ActivityLine item={item} onOpenEntity={onOpenEntity}/></div>}
// Three and more system events in a row on one day fold into one line, as in amoCRM («Изменение поля: 3 события · Развернуть»).
function ActivityGroup({items,onOpenEntity}){
  const [open,setOpen]=useState(false);
  const kinds=[...new Set(items.map(item=>String(item.event).split(/[:«]/)[0].trim()))];
  const authors=[...new Set(items.map(item=>item.author||'Система'))];
  return <div className="timeline-item activity-row activity-group"><ActivityLine item={{...items[0],author:authors.length===1?authors[0]:'',entity_type:null}}>{kinds.length===1?kinds[0]:'Системные события'}: {items.length} {eventNoun(items.length)} <button type="button" className="text-more" onClick={()=>setOpen(value=>!value)}>{open?'Свернуть':'Развернуть'}</button></ActivityLine>{open&&<div className="activity-group-list">{items.map(item=><ActivityLine key={item.id} item={item} onOpenEntity={onOpenEntity}/>)}</div>}</div>;
}
const groupActivity=list=>{const out=[];for(const item of list){const previous=out[out.length-1];const run=previous?.type==='activity-run'?previous:null;if(item.type==='activity'&&run&&dayKey(run.items[0].sort_at)===dayKey(item.sort_at))run.items.push(item);else if(item.type==='activity')out.push({type:'activity-run',id:item.id,sort_at:item.sort_at,items:[item]});else out.push(item)}return out.flatMap(entry=>entry.type!=='activity-run'?[entry]:entry.items.length>=2?[{type:'activity-group',id:entry.id,sort_at:entry.sort_at,items:entry.items}]:entry.items)};

const communicationNames={call:['Входящий звонок','Исходящий звонок'],email:['Входящее письмо','Исходящее письмо'],message:['Входящее сообщение','Исходящее сообщение']};
const communicationIcons={call:Phone,email:Mail,message:MessageCircle};
function CommunicationEntry({item}){
  if(item.telegram_name)return <div className={'timeline-item deal-tg '+item.direction}><div><small>{dt(item.created_at)} · {item.direction==='incoming'?item.telegram_name:(item.author||'Менеджер')+' → '+item.telegram_name} · Telegram</small><div><span className="deal-tg-bubble">{item.body}</span></div></div></div>;
  const Icon=communicationIcons[item.kind]||MessageCircle;
  return <div className="timeline-item deal-communication"><span className="timeline-icon"><Icon size={16}/></span><div><small>{dt(item.created_at)} · {item.author||'Система'}</small><strong>{communicationNames[item.kind]?.[item.direction==='incoming'?0:1]||'Сообщение'}{item.subject?` · ${decodeEntities(item.subject)}`:''}</strong><CollapsibleText text={item.body}/></div></div>;
}

// «Чат»: a message between employees about the deal, with who it went to and who has read it.
function ChatEntry({item}){
  const read=item.recipients.filter(user=>user.read_at),all=item.recipients.length>0&&read.length===item.recipients.length;
  return <div className="timeline-item note-card deal-chat"><span className="timeline-icon"><MessageCircle size={16}/></span><div><small>{dt(item.created_at)} · От: {item.author||'Сотрудник'} кому: {item.recipients.map(user=>user.name).join(', ')}<span className={all?'chat-read':'chat-unread'} title={read.length?`Прочитали: ${read.map(user=>user.name).join(', ')}`:'Ещё не прочитано'}>{all?'✓✓':read.length?'✓':'○'}</span></small><CollapsibleText text={item.body}/></div></div>;
}

// The first address of every deal contact, then the company's: where a new letter goes by default.
const dealRecipients=deal=>{const first=text=>String(text||'').split(/[,;\s]+/).map(item=>item.trim().toLowerCase()).find(item=>item.includes('@'));const list=(deal.contacts||[]).map(contact=>first(contactMethods(contact).find(method=>method.kind==='email')?.value)).filter(Boolean);if(!list.length&&first(deal.company_email))list.push(first(deal.company_email));return [...new Set(list)]};
function DealStatistics({deal,show,activityCount}){
  const tasks=deal.tasks,done=tasks.filter(t=>t.completed_at);
  const comm=deal.communications||[],calls=comm.filter(c=>c.kind==='call');
  const lines=[
    ['Создана',dt(deal.created_at)],['Обновлена',dt(deal.updated_at)],
    ['Канал привлечения',deal.source||'—'],['Время в работе',stageDuration(deal.created_at,parseTimestamp(deal.closed_at)||new Date())],['На этапе',stageDuration(deal.stage_since||deal.created_at)],
    ['Задач всего',tasks.length,'task'],['В работе',tasks.length-done.length,'openTasks'],
    ['Выполнены',done.length,'doneTasks'],['Завершены позже срока',done.filter(t=>t.due_at&&parseStamp(t.completed_at)>parseStamp(t.due_at)).length,'lateTasks'],
    ['Примечания в ленте',deal.notes.length,'note'],['Звонки в карточке · вх. / исх.',calls.filter(c=>c.direction==='incoming').length+' / '+calls.filter(c=>c.direction==='outgoing').length,'calls'],
    ['Сообщения клиенту и от клиента',comm.filter(c=>c.kind==='message').length,'messages'],
    ['Внутренние сообщения',deal.chat?.length||0,'chat'],
    ['Системные события в ленте',activityCount,'activity']
  ];
  if(deal.can_view_mail)lines.push(['Письма из почты в ленте',deal.emails.length,'email']);
  return <div className="detail-fields deal-stats">
    {lines.map(([title,value,type])=><div className="field-row" key={title}><span>{title}</span>
      {type?<button className="sales-link" onClick={()=>show(type)}>{value}</button>:<b>{value}</b>}</div>)}
    <h3>История этапов</h3>
    {!deal.stage_changes?.length&&<p>Нет доступных переходов</p>}
    {deal.stage_changes?.map(row=><div className="stage-visit" key={row.id}>
      <small>{dt(row.changed_at)} · {row.author||'Автор не указан'}</small>
      <div>{row.before_name||'—'} → <strong>{row.after_name}</strong></div>
      <small>{row.pipeline_name}</small>
    </div>)}
  </div>;
}

const fieldOrder=['Telemost','Telegram','Плательщик Юкасса','Ответственный лид','Start ID','Точка входа в бот','Поисковик','Форма','CTA','Тип конверсии','Первый лендинг','Telegram Chat ID','Сценарий бота','Лендинг','Первичный Start ID','Контур','Источник','Сайт','ИНН','Подысточник'];
function orderedFields(fields=[]){
 const rank=f=>fieldOrder.includes(f.name)?fieldOrder.indexOf(f.name):fieldOrder.length;
 return [...fields].sort((a,b)=>rank(a)-rank(b));
}
export default function DealPage({api,onRelatedCreate,onFieldSettings,onHistorySearch,deal,stages,pipelines,users,contacts,companies,note,setNote,onBack,onUpdate,onMovePipeline,onSaveField,onUploaded,onAddNote,onPinNote,onAddCommunication,onLoadEmail,onReplyEmail,canReplyEmail,onSendEmail,onSendChat,colleagues,me,mail,onTask,onTaskEdit,onTaskComplete,onTaskReopen,onTaskDelete,onTaskReschedule,allTasks,canEditTask,canCreateTask,canDeleteTask,onError,onOpenContact,onOpenCompany,onOpenDeal,onAddContact,onCreateContact,onRemoveContact,onDuplicate,canDuplicate,onDelete}){
  const [tab,setTab]=useState('Основное'),[titleEdit,setTitleEdit]=useState(false),[title,setTitle]=useState(deal.name),[menu,setMenu]=useState(false),[stageOpen,setStageOpen]=useState(false),[pipelineOpen,setPipelineOpen]=useState(false),[movingPipeline,setMovingPipeline]=useState(false),[reasonOpen,setReasonOpen]=useState(false),[pendingStage,setPendingStage]=useState(null),[selectedTask,setSelectedTask]=useState(null),[confirmDelete,setConfirmDelete]=useState(false),[deleting,setDeleting]=useState(false),[duplicating,setDuplicating]=useState(false),[timelineQuery,setTimelineQuery]=useState(''),[timelineType,setTimelineType]=useState('all'),[timelineFilterOpen,setTimelineFilterOpen]=useState(false);
  const layoutKey='opencrm.deal.fields.'+me.id;
  const [layout,setLayout]=useState(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(layoutKey));
      if(Array.isArray(saved?.order)&&Array.isArray(saved?.hidden))return saved;
    }catch{}
    return {order:[],hidden:[]};
  });
  const [layoutDraft,setLayoutDraft]=useState(null),[newField,setNewField]=useState(false),[emailRequest,setEmailRequest]=useState(null);
  const composeEmail=to=>setEmailRequest({to,nonce:Date.now()});
  const saveContact=async(id,patch)=>{try{await api('/contacts/'+id,{method:'PATCH',body:patch});await onUploaded();return true}catch(error){onError(error);return false}};
  const saveContactField=async(id,field,value)=>{try{await api('/custom-fields/'+field.id+'/values/'+id,{method:'PUT',body:{value}});await onUploaded();return true}catch(error){onError(error);return false}};
  const createCompany=async body=>{try{await api('/deals/'+deal.id+'/company/new',{method:'POST',body});await onUploaded();return true}catch(error){onError(error);return false}};
  const createField=async body=>{try{const field=await api('/custom-fields',{method:'POST',body});if(body.entity_type==='deal'){const next={order:[...layout.order,field.id],hidden:layout.hidden.filter(id=>id!==field.id)};setLayout(next);try{localStorage.setItem(layoutKey,JSON.stringify(next))}catch{}}await onUploaded();setNewField(false);setTab('Основное')}catch(error){onError(error)}};
  const fields=orderedFields(deal.custom_fields);
  const arrange=prefs=>{
    const ranks=new Map(prefs.order.map((id,i)=>[id,i]));
    return [...fields].sort((a,b)=>(ranks.get(a.id)??Infinity)-(ranks.get(b.id)??Infinity));
  };
  function moveField(index,offset){
    const order=arrange(layoutDraft).map(f=>f.id);
    const [id]=order.splice(index,1);
    order.splice(index+offset,0,id);
    setLayoutDraft({...layoutDraft,order});
  }
  function saveLayout(){
    try{localStorage.setItem(layoutKey,JSON.stringify(layoutDraft))}
    catch{return onError(Error('Не удалось сохранить настройки на устройстве'))}
    setLayout(layoutDraft);
    setTab('Основное');
  }
  const split=useDetailSplit(480);
  const telegram=useDealTelegram({api,deal,onChange:onUploaded,onError});
  const [movingTask,setMovingTask]=useState(false);
  const moveTask=async(task,schedule)=>{
    setMovingTask(true);
    try{await onTaskReschedule(task,schedule);setSelectedTask(current=>current&&{...current,...schedule})}finally{setMovingTask(false)}
  };
  const openEntity=(type,id)=>type==='company'?onOpenCompany?.(id):onOpenContact?.(id);
  useEffect(()=>{setTitle(deal.name);setTitleEdit(false);setMenu(false);setStageOpen(false);setPipelineOpen(false);setReasonOpen(false);setPendingStage(null)},[deal.id,deal.name,deal.stage_id,deal.loss_reason]);
  useEffect(()=>setTab('Основное'),[deal.id]);
  const query=timelineQuery.trim().toLocaleLowerCase('ru-RU');
  const [deep,setDeep]=useState(null);
  const [searchPage,setSearchPage]=useState(0);
  const key=deal.id+'|'+query;
  useEffect(()=>{
    if(query.length<2||!onHistorySearch)return;
    let live=true;
    const timer=setTimeout(()=>onHistorySearch(deal.id,query,searchPage).then(result=>{
      if(live)setDeep(prev=>{
        const old=searchPage&&prev?.key===key?prev:null;
        return {key,more:result.more,emails:[...(old?.emails||[]),...result.emails],activity:[...(old?.activity||[]),...result.activity]};
      });
    }).catch(error=>{if(live)onError(error)}),300);
    return ()=>{live=false;clearTimeout(timer)};
  },[deal.id,query,searchPage]);
  const extra=deep?.key===key?deep:null;
  const mergeById=(a,b)=>[...new Map([...(a||[]),...(b||[])].map(row=>[row.id,row])).values()];
  const stageEvents=useMemo(()=>new Map((deal.stage_changes||[]).filter(x=>x.external_event_id?.startsWith('amo:')).map(x=>[x.external_event_id.slice(4),x])),[deal]);
  const timeline=useMemo(()=>[...deal.notes.map(n=>({...n,type:'note',sort_at:n.created_at})),...(deal.communications||[]).map(c=>({...c,type:'communication',sort_at:c.created_at})),...(deal.chat||[]).map(c=>({...c,type:'chat',sort_at:c.created_at})),...mergeById(deal.emails,extra?.emails).map(e=>({...e,type:'email',sort_at:e.sent_at,body:[e.text,e.from?.address,e.from?.name,...[...(e.to||[]),...(e.cc||[])].flatMap(person=>[person.name,person.address]),...(e.attachments||[]).map(file=>file.filename)].join(' ')})),...mergeById(deal.activity,extra?.activity).filter(a=>a.event!=='Добавлена заметка'&&!a.event.startsWith('Задача выполнена:')&&a.event!=='Задача возвращена в работу').map(a=>{
    const step=stageEvents.get(a.amo_event_id);
    return {...a,type:'activity',sort_at:a.created_at,event:step?step.before_name+' → '+step.after_name+' · '+step.pipeline_name:a.event};
  }),...(deal.related_activity||[]).map(a=>({...a,id:-a.id,type:'activity',sort_at:a.created_at})),...deal.tasks.map(task=>({...task,type:'task',sort_at:task.completed_at||task.due_at||task.created_at}))].sort((a,b)=>(parseStamp(a.sort_at)?.getTime()??0)-(parseStamp(b.sort_at)?.getTime()??0)||a.id-b.id),[deal,extra]);
  const [resultIndex,setResultIndex]=useState(0);
  const timelineScrollRef=useRef(null),followLatest=useRef(true);
  useLayoutEffect(()=>{followLatest.current=true;setEmailRequest(null)},[deal.id]);
  const changeQuery=value=>{
    setSearchPage(0);setDeep(null);setTimelineQuery(value);
    setResultIndex(0);
  };
  const matchesTimeline=item=>{
    if(['openTasks','doneTasks','lateTasks'].includes(timelineType)){
      if(item.type!=='task'||Boolean(item.completed_at)===(timelineType==='openTasks'))return false;
      if(timelineType==='lateTasks'&&(!item.due_at||parseStamp(item.completed_at)<=parseStamp(item.due_at)))return false;
    }else if(['calls','messages'].includes(timelineType)){
      if(item.type!=='communication'||item.kind!==(timelineType==='calls'?'call':'message'))return false;
    }else if(timelineType!=='all'&&item.type!==timelineType)return false;
    return !query||[item.body,item.description,item.event,item.subject,item.recipients?.map(user=>user.name).join(' '),item.title,item.task_type,item.owner_name,item.author,item.completion_result,item.entity_name].some(value=>String(value||'').toLocaleLowerCase('ru-RU').includes(query));
  };
  const filteredTimeline=timeline.filter(item=>!(item.type==='note'&&item.pinned)&&matchesTimeline(item));
  const visibleTimeline=query?filteredTimeline:groupActivity(filteredTimeline);
  const pinnedNotes=deal.notes.filter(item=>item.pinned&&matchesTimeline({...item,type:'note'}));
  useLayoutEffect(()=>{const container=timelineScrollRef.current;if(container&&!query&&timelineType==='all'&&followLatest.current)container.scrollTop=container.scrollHeight},[deal.id,visibleTimeline.length,query,timelineType]);
  const resultCount=pinnedNotes.length+filteredTimeline.length;
  const activeResult=Math.min(resultIndex,resultCount-1);
  const selectResult=direction=>{
    if(resultCount>1)setResultIndex((activeResult+direction+resultCount)%resultCount);
  };

  useEffect(()=>{
    setTimelineQuery('');
    setTimelineType('all');
    setTimelineFilterOpen(false);
    setResultIndex(0);
  },[deal.id]);

  useEffect(()=>{
    if(!query||activeResult<0)return;
    const container=timelineScrollRef.current;
    const entry=container?.querySelector('[data-history-result="'+activeResult+'"]');
    if(!entry)return;
    const viewport=container.getBoundingClientRect(),bounds=entry.getBoundingClientRect();
    if(bounds.top<viewport.top||bounds.bottom>viewport.bottom){
      container.scrollTop+=bounds.top-viewport.top-12;
    }
  },[activeResult,query,timelineType]);

  const resultEntry=(index,children)=>{
    if(!query)return children;
    return <div data-history-result={index}
      className={index===activeResult?'history-result history-result-active':'history-result'}>
      {children}
    </div>;
  };
  const historySearchKeys=event=>{
    if(event.key==='Enter'&&query){
      event.preventDefault();
      selectResult(event.shiftKey?-1:1);
    }
    if(event.key==='Escape'){
      if(timelineFilterOpen)setTimelineFilterOpen(false);
      else changeQuery('');
    }
  };
  const stage=stages.find(s=>s.id===deal.stage_id),save=patch=>onUpdate(patch);
  return <div ref={split.layoutRef} className="detail-layout deal-detail resizable-detail" style={split.style}><div className="detail-left"><div className="detail-hero"><div className="detail-heading"><button onClick={onBack} title="К сделкам"><ArrowLeft size={18}/></button>{titleEdit?<div className="deal-title-edit"><input autoFocus value={title} onChange={e=>setTitle(e.target.value)} onKeyDown={async e=>{if(e.key==='Escape')setTitleEdit(false);if(e.key==='Enter'&&title.trim()){const ok=await save({name:title.trim()});if(ok!==false)setTitleEdit(false)}}}/><button onClick={async()=>{if(title.trim()){const ok=await save({name:title.trim()});if(ok!==false)setTitleEdit(false)}}}><Check size={16}/></button></div>:<h1 onClick={()=>setTitleEdit(true)} title="Изменить название">{deal.name}</h1>}<button onClick={()=>setMenu(v=>!v)} title="Действия"><MoreHorizontal size={20}/></button></div>{menu&&<div className="deal-hero-menu"><button onClick={()=>{setMenu(false);setTitleEdit(true)}}>Переименовать</button><button onClick={()=>{setMenu(false);onTask()}}>Создать задачу</button>{canDuplicate&&<button disabled={duplicating} onClick={async()=>{setMenu(false);setDuplicating(true);try{await onDuplicate()}finally{setDuplicating(false)}}}>{duplicating?'Копируем…':'Создать копию сделки'}</button>}<button className="deal-menu-delete" onClick={()=>{setMenu(false);setConfirmDelete(true)}}>Удалить сделку</button></div>}<div className="detail-id">#{deal.id} <span>{deal.tags||'#ТЕГИРОВАТЬ'}</span></div><div className="deal-stage-picker"><button className="deal-pipeline-button" aria-label="Выбрать воронку" aria-expanded={pipelineOpen} disabled={movingPipeline} onClick={()=>{setStageOpen(false);setReasonOpen(false);setPipelineOpen(v=>!v)}}>{movingPipeline?'Переносим…':deal.pipeline_name||'Воронка'}<ChevronDown size={13}/></button>{pipelineOpen&&<div className="deal-pipeline-menu">{pipelines.map(item=><button key={item.id} className={item.id===deal.pipeline_id?'selected':''} onClick={async()=>{setPipelineOpen(false);if(item.id===deal.pipeline_id)return;setMovingPipeline(true);try{await onMovePipeline(item.id)}finally{setMovingPipeline(false)}}}>{item.name}</button>)}</div>}<button onClick={()=>{setPipelineOpen(false);setReasonOpen(false);setStageOpen(v=>!v)}}><span>{deal.stage_name} <em className="deal-stage-age">({accountDateTimeInput(deal.stage_since||deal.created_at).slice(0,10)===accountDateTimeInput(new Date()).slice(0,10)?'Сегодня':stageDuration(deal.stage_since||deal.created_at)})</em></span><ChevronDown size={15}/></button>{deal.kind==='lost'&&<button className="deal-loss-reason" onClick={()=>{setStageOpen(false);setPendingStage(null);setReasonOpen(v=>!v)}}>{deal.loss_reason||'Без причины'}<ChevronDown size={13}/></button>}{stageOpen&&<div className="deal-stage-menu">{stages.map(item=><button key={item.id} className={item.id===deal.stage_id?'selected':''} onClick={async()=>{setStageOpen(false);if(item.kind==='lost'){setPendingStage(item.id);setReasonOpen(true)}else if(item.id!==deal.stage_id)await save({stage_id:item.id})}}><i style={{background:item.color}}/>{item.name}</button>)}</div>}{reasonOpen&&<div className="deal-reason-menu"><strong>ПРИЧИНА ОТКАЗА</strong>{lossReasons.map(reason=><button key={reason} className={(deal.loss_reason||'Без причины')===reason&&!pendingStage?'selected':''} onClick={async()=>{const next=reason==='Без причины'?'':reason;const ok=await save({stage_id:pendingStage||deal.stage_id,loss_reason:next});if(ok!==false){setReasonOpen(false);setPendingStage(null)}}}>{reason}</button>)}<button className="reason-cancel" onClick={()=>{setReasonOpen(false);setPendingStage(null)}}>Отмена</button></div>}<i className="deal-stage-line" style={{background:stage?.color||'#bcd3f6'}}/></div><div className="detail-tabs">{['Основное','Статистика','Файлы','Другие сделки'].map(t=><button key={t} className={tab===t?'active':''} onClick={()=>setTab(t)}>{t}</button>)}
    <button className={tab==='Настроить'?'active':''} onClick={()=>{setLayoutDraft(layout);setTab('Настроить')}}>Настроить</button>
  </div></div>
  {tab==='Настроить'&&layoutDraft&&<section className="detail-fields deal-layout-settings">
    <h3>Поля сделки</h3>
    {me.role==='admin'&&<button className="deal-add-field" onClick={()=>setNewField(true)}><Plus size={15}/> Добавить поле</button>}
    {onFieldSettings&&<button onClick={onFieldSettings}>Настройка свойств полей</button>}
    <p>Порядок и видимость полей для вашего профиля на этом устройстве. Скрытые значения сохраняются.</p>
    <div className="deal-layout-actions">
      <button className="blue-btn" onClick={saveLayout}>Сохранить</button>
      <button onClick={()=>setLayoutDraft({order:[],hidden:[]})}>По умолчанию</button>
      <button onClick={()=>setTab('Основное')}>Отмена</button>
    </div>
    {arrange(layoutDraft).map((f,i)=><div className="deal-layout-item" key={f.id}>
      <label><input type="checkbox" checked={!layoutDraft.hidden.includes(f.id)} onChange={e=>setLayoutDraft({...layoutDraft,hidden:e.target.checked?layoutDraft.hidden.filter(id=>id!==f.id):[...layoutDraft.hidden,f.id]})}/>{f.name}</label>
      <button disabled={i===0} aria-label={'Выше — '+f.name} onClick={()=>moveField(i,-1)}><ChevronUp size={16}/></button>
      <button disabled={i===fields.length-1} aria-label={'Ниже — '+f.name} onClick={()=>moveField(i,1)}><ChevronDown size={16}/></button>
    </div>)}
  </section>}
  {tab==='Основное'&&<div className="detail-fields deal-inline-fields"><InlineField label="Отв-ный" value={deal.owner_id} display={deal.owner_name} options={users} type="select" onSave={owner_id=>save({owner_id})}/><InlineField label="Бюджет" value={deal.amount} display={money(deal.amount)} type="number" onSave={amount=>save({amount})}/><CustomFields emptyLabel="···" fields={arrange(layout).filter(f=>!layout.hidden.includes(f.id))} onSave={onSaveField}/><InlineField label="Контакт" value={deal.contact_id} display={deal.contact_name} options={contacts} type="select" onSave={contact_id=>save({contact_id})} onOpen={deal.contact_name?()=>onOpenContact(deal.contact_id):undefined}/><InlineField label="Компания" value={deal.company_id} display={deal.company_name} options={companies} type="select" onSave={company_id=>save({company_id})} onOpen={deal.company_name?()=>onOpenCompany(deal.company_id):undefined}/>{!(deal.custom_fields||[]).some(field=>/^источник$/i.test(String(field.name).trim()))&&<InlineField label="Источник" value={deal.source} display={deal.source} onSave={source=>save({source})}/>}<InlineField label="Теги" value={deal.tags} display={deal.tags} onSave={tags=>save({tags})}/><InlineField label="Описание" value={deal.description} display={deal.description} type="textarea" onSave={description=>save({description})}/><DealContacts key={'contacts:'+deal.id} onSaveContact={saveContact} onSaveField={saveContactField} onEmail={composeEmail} onError={onError} deal={deal} contacts={contacts} onOpen={onOpenContact} onAdd={onAddContact} onCreate={onCreateContact} onRemove={onRemoveContact}/><DealCompany key={'company:'+deal.id} deal={deal} companies={companies} onOpen={onOpenCompany} onSave={save} onCreate={createCompany}/>{me.role==='admin'&&<button className="deal-add-field" onClick={()=>setNewField(true)}><Plus size={15}/> Добавить поле</button>}</div>}{tab==='Статистика'&&<DealStatistics deal={deal} activityCount={timeline.filter(i=>i.type==='activity').length} show={type=>{changeQuery('');setTimelineType(type);setTimelineFilterOpen(false)}}/>}{tab==='Файлы'&&<Attachments entityType="deal" entityId={deal.id} items={deal.attachments} onUploaded={onUploaded} onError={onError}/>}{tab==='Другие сделки'&&<div className="deal-related-deals"><h2>Другие сделки контакта и компании</h2>{deal.related_deals?.length?[['active','В работе'],['won','Успешные'],['lost','Потерянные']].map(([kind,label])=>{
    const related=deal.related_deals.filter(item=>(item.stage_kind||'active')===kind);
    if(!related.length)return null;
    return <section key={kind}><h3>{label} · {money(related.reduce((total,item)=>total+Number(item.amount||0),0))}</h3>
    {related.map(item=><button key={item.id} onClick={()=>{setTab('Основное');onOpenDeal(item.id)}}><span className="deal-related-deal-name">{item.name}<small>#{item.id} · {item.pipeline_name}</small></span><span className="deal-related-deal-stage"><i style={{background:item.stage_color}}/>{item.stage_name}</span><b>{money(item.amount)}</b></button>)}</section>}):<p>У этого контакта и компании пока нет других сделок.</p>}
    {onRelatedCreate&&(deal.contact_id||deal.company_id)&&<button className="blue-btn" onClick={onRelatedCreate}>Быстрое добавление сделки</button>}
  </div>}<DealPluginPanels deal={deal}/></div><DetailResizer split={split}/><div className="detail-timeline"><div className="timeline-head"><div className="deal-timeline-search"><Search size={17}/><input aria-label="Поиск по истории" placeholder="Поиск и фильтр" value={timelineQuery} onChange={event=>changeQuery(event.target.value)} onKeyDown={historySearchKeys}/>{extra?.more&&<button onClick={()=>{setDeep({...extra,more:false});setSearchPage(p=>p+1)}}>Ещё</button>}{timelineQuery&&<button aria-label="Очистить поиск"  onClick={()=>changeQuery('')}><X size={14}/></button>}<button className={timelineType!=='all'?'selected':''} aria-label="Фильтр истории" aria-expanded={timelineFilterOpen} onClick={()=>setTimelineFilterOpen(value=>!value)}>Фильтр</button>{timelineFilterOpen&&<div className="deal-timeline-filter">{[['all','Все события'],['note','Примечания'],['task','Задачи'],['openTasks','В работе'],['doneTasks','Выполненные задачи'],['lateTasks','Завершены позже срока'],['calls','Звонки'],['messages','Сообщения клиентов'],['activity','Изменения'],['communication','Коммуникации'],['chat','Чат'],['email','Письма']].map(([value,label])=><button key={value} className={timelineType===value?'selected':''} onClick={()=>{setTimelineType(value);setTimelineFilterOpen(false);setResultIndex(0)}}>{label}</button>)}</div>}</div><button className="deal-timeline-add" onClick={onTask}><Plus size={16}/> Задача</button></div>{query&&<div className="history-result-nav">
      <span role="status">{resultCount?`${activeResult+1} из ${resultCount}`:'Совпадений нет'}</span>
      <button type="button" aria-label="Предыдущее совпадение" disabled={resultCount<2} onClick={()=>selectResult(-1)}><ChevronUp size={16}/></button>
      <button type="button" aria-label="Следующее совпадение" disabled={resultCount<2} onClick={()=>selectResult(1)}><ChevronDown size={16}/></button>
    </div>}{pinnedNotes.length>0&&<div className="deal-pinned-notes"><h3><Pin size={13}/> Закреплено</h3>{pinnedNotes.map((item,index)=><React.Fragment key={item.id}>{resultEntry(index,<DealNote note={item} onPin={onPinNote} formatDate={dt}/>)}</React.Fragment>)}</div>}<div className="timeline-scroll" ref={timelineScrollRef} onScroll={event=>{const el=event.currentTarget;followLatest.current=el.scrollHeight-el.scrollTop-el.clientHeight<60}}>{deal.renewals?.map(row=><div key={row.id}><a className="sales-link" href={pathForDeal(row.id)} target="_blank" rel="noopener noreferrer">История связанной сделки · {row.name}</a>
    {!!row.messages?.length&&<details><summary>Переписка · последние сообщения ({row.messages.length})</summary>
     {row.messages.map(m=><article key={m.id} style={{padding:'8px 12px',overflowWrap:'anywhere'}}>
      <small>{dt(m.created_at)} · {m.direction==='incoming'?'Входящее':'Исходящее'} {m.author}</small>
      <div><strong>{m.subject}</strong></div><div style={{whiteSpace:'pre-wrap'}}>{m.body}</div>
     </article>)}</details>}</div>)}{visibleTimeline.length===0&&pinnedNotes.length===0&&<div className="deal-timeline-empty">{timeline.length===0?'История пока пуста':'Ничего не найдено'}</div>}{visibleTimeline.map((item,index)=><React.Fragment key={item.type+item.id}>{(index===0||dayKey(visibleTimeline[index-1].sort_at)!==dayKey(item.sort_at))&&<div className="date-divider">{day(item.sort_at)}</div>}{resultEntry(pinnedNotes.length+index,item.type==='task'?<TimelineTask task={item} onInspect={task=>setSelectedTask({...task,deal_name:deal.name,deal_contact_name:deal.contact_name,company_name:deal.company_name})} onComplete={onTaskComplete}/>:item.type==='communication'?<CommunicationEntry item={item}/>:item.type==='chat'?<ChatEntry item={item}/>:item.type==='email'?<DealEmail item={item} onLoadEmail={onLoadEmail} onReplyEmail={onReplyEmail} canReply={canReplyEmail&&(mail?.send_mailboxes||[]).some(box=>box.id===item.mailbox_id)}/>:item.type==='note'?<DealNote note={item} onPin={onPinNote} formatDate={dt}/>:item.type==='activity-group'?<ActivityGroup items={item.items} onOpenEntity={openEntity}/>:<ActivityEntry item={item} onOpenEntity={openEntity}/>)}</React.Fragment>)}</div><DealComposer key={deal.id} emailRequest={emailRequest} signature={me.email_signature||''} telegram={telegram} note={note} setNote={setNote} onAddNote={onAddNote} onAddCommunication={onAddCommunication} onSendEmail={onSendEmail} onSendChat={onSendChat} mail={mail} recipients={dealRecipients(deal)} colleagues={(colleagues||[]).filter(user=>!user.disabled&&Number(user.id)!==Number(me?.id))} defaultColleague={Number(deal.owner_id)!==Number(me?.id)?deal.owner_id:null} onError={onError}/></div>{newField&&<CustomFieldEditor initial={{entity_type:'deal'}} onClose={()=>setNewField(false)} onSave={createField}/>} {selectedTask&&<TaskResultDialog task={selectedTask} onClose={()=>setSelectedTask(null)} onEdit={onTaskEdit} onDeal={onOpenDeal} onEntity={(kind,id)=>kind==='company'?onOpenCompany(id):onOpenContact(id)} onComplete={onTaskComplete} onReopen={onTaskReopen} onDelete={onTaskDelete} canDelete={canDeleteTask} canEdit={canEditTask} canCreate={canCreateTask} tasks={allTasks} moving={movingTask} onMove={moveTask}/>} {confirmDelete&&<div className="deal-delete-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)setConfirmDelete(false)}}><section className="deal-delete-confirm" role="alertdialog" aria-modal="true" aria-labelledby="delete-deal-title"><h2 id="delete-deal-title">Удалить сделку?</h2><p>«{deal.name}» исчезнет из воронки, задач и отчётов. Её можно восстановить в настройках.</p><div><button onClick={()=>setConfirmDelete(false)} disabled={deleting}>Отмена</button><button className="deal-delete-button" disabled={deleting} onClick={async()=>{setDeleting(true);try{await onDelete()}finally{setDeleting(false)}}}>{deleting?'Удаляем…':'Удалить сделку'}</button></div></section></div>}</div>;
}
