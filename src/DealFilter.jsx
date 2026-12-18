import {accountDateTimeInput} from './date-time.js';
import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {CalendarDays, RotateCcw, X} from 'lucide-react';
import './deal-filter.css';

export const emptyDealFilter={preset:'',name:'',owner:'',source:'',tag:'',tagMode:'',excludeTags:'',stageIds:[],amountFrom:'',amountTo:'',createdFrom:'',createdTo:'',field:'',fieldValue:'',fieldMode:'',fieldRules:[],closedFrom:'',closedTo:''};

export function matchDealFilter(deal,filter,tasks,currentUserId,now=Date.now()){
  const text=value=>String(value||'').toLocaleLowerCase('ru-RU');
  const includes=(value,query)=>!query||text(value).includes(text(query).trim());
  if(!includes(deal.name,filter.name)||!includes(deal.source,filter.source))return false;
  const splitTags=v=>text(v).split(',').map(t=>t.trim()).filter(Boolean);
  const actual=new Set(splitTags(deal.tags)),wanted=splitTags(filter.tag);
  if(splitTags(filter.excludeTags).some(t=>actual.has(t)))return false;
  if(wanted.length&&(filter.tagMode==='all'?!wanted.every(t=>actual.has(t)):filter.tagMode==='any'?!wanted.some(t=>actual.has(t)):!includes(deal.tags,filter.tag)))return false;
  if(filter.owner&&!String(filter.owner).split(',').includes(deal.owner_id==null?'none':String(deal.owner_id)))return false;
  if(filter.field||filter.fieldRules?.length){
    let values={};
    try{values=JSON.parse(deal.custom_values||'{}')||{}}catch{}
    for(const rule of [{field:filter.field,value:filter.fieldValue,mode:filter.fieldMode},...(filter.fieldRules||[])]){
      if(!rule.field)continue;
      const text=String(values[rule.field]??'').trim();
      if(rule.mode==='empty'?!!text:rule.mode==='filled'?!text:rule.mode==='equals'?text.toLowerCase()!==(rule.value||'').trim().toLowerCase():!text||!includes(text,rule.value||''))return false;
    }
  }
  if(filter.closedFrom||filter.closedTo){
    const closed=accountDateTimeInput(deal.closed_at).slice(0,10);
    if(!closed||filter.closedFrom&&closed<filter.closedFrom||filter.closedTo&&closed>filter.closedTo)return false;
  }
  if(filter.stageIds?.length&&!filter.stageIds.includes(Number(deal.stage_id)))return false;
  if(filter.amountFrom!==''&&Number(deal.amount)<Number(filter.amountFrom))return false;
  if(filter.amountTo!==''&&Number(deal.amount)>Number(filter.amountTo))return false;
  const created=accountDateTimeInput(deal.created_at).slice(0,10);
  if(filter.createdFrom&&created<filter.createdFrom||filter.createdTo&&created>filter.createdTo)return false;
  if(filter.preset==='open'&&deal.kind!=='active'||filter.preset==='mine'&&(deal.kind!=='active'||Number(deal.owner_id)!==Number(currentUserId))||filter.preset==='won'&&deal.kind!=='won'||filter.preset==='lost'&&deal.kind!=='lost')return false;
  if(filter.preset==='noTasks'||filter.preset==='overdue'){
    const openCount=deal.open_tasks_count??tasks.filter(task=>Number(task.deal_id)===Number(deal.id)&&!task.completed_at).length;
    const overdueCount=deal.overdue_tasks_count??tasks.filter(task=>Number(task.deal_id)===Number(deal.id)&&!task.completed_at&&task.due_at&&new Date(task.due_at).getTime()<now).length;
    if(filter.preset==='noTasks'&&openCount>0||filter.preset==='overdue'&&overdueCount===0)return false;
  }
  return true;
}

const presets=[['','Все сделки'],['open','Открытые сделки'],['mine','Только мои сделки'],['won','Успешно завершенные'],['lost','Нереализованные сделки'],['noTasks','Сделки без задач'],['overdue','Сделки с просроченными задачами']];

export default function DealFilter({fields,filter,stages,users,deals,savedFilters=[],activeSavedFilterId,onApply,onReset,onClose,onSave,onDelete}){
  const [draft,setDraft]=useState(filter);
  // The panel starts under the magnifier of «Поиск и фильтр», as in amoCRM, and moves left only as
  // far as it needs to fit on the screen. Narrow screens keep the CSS placement.
  const panelRef=useRef(null),[left,setLeft]=useState(null);
  useLayoutEffect(()=>{const place=()=>{const panel=panelRef.current,search=document.querySelector('.top-search'),parent=panel?.offsetParent;if(!panel||!search||!parent||window.innerWidth<=950)return setLeft(null);const box=parent.getBoundingClientRect(),start=search.getBoundingClientRect().left-box.left-12;setLeft(Math.max(10,Math.min(start,box.width-panel.offsetWidth-10)))};place();window.addEventListener('resize',place);return()=>window.removeEventListener('resize',place)},[]);
  const [saveName,setSaveName]=useState(''),[saving,setSaving]=useState(false);
  useEffect(()=>setDraft(filter),[filter]);
  const sources=useMemo(()=>[...new Set(deals.map(d=>String(d.source||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru')).slice(0,30),[deals]);
  const tags=useMemo(()=>{const counts=new Map();deals.forEach(d=>String(d.tags||'').split(',').map(x=>x.trim()).filter(Boolean).forEach(tag=>counts.set(tag,(counts.get(tag)||0)+1)));return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,30)},[deals]);
  const set=(key,value)=>setDraft(old=>({...old,[key]:value,preset:key==='preset'?value:key==='owner'&&old.preset==='mine'?'open':key.startsWith('closed')&&value&&!['won','lost'].includes(old.preset)?'':old.preset}));
  const toggleStage=id=>setDraft(old=>({...old,stageIds:old.stageIds.includes(id)?old.stageIds.filter(x=>x!==id):[...old.stageIds,id]}));
  return <><button className="deal-filter-scrim" aria-label="Закрыть фильтр" onClick={onClose}/><section ref={panelRef} className="deal-filter" style={left==null?undefined:{left}} aria-label="Фильтр сделок"><div className="deal-filter-columns"><div className="deal-filter-presets"><h3>БЫСТРЫЕ ФИЛЬТРЫ</h3>{presets.map(([key,label])=><button key={key} className={draft.preset===key?'selected':''} onClick={()=>{const next={...draft,preset:key,...(key==='mine'?{owner:''}:{}),...(['mine','open'].includes(key)?{closedFrom:'',closedTo:''}:{})};setDraft(next);onApply(next)}}><i className={'filter-dot '+key}/>{label}</button>)}<h3>МОИ ФИЛЬТРЫ</h3>{savedFilters.map(item=><div className="deal-saved-filter" key={item.id}><button className={activeSavedFilterId===item.id?'selected':''} onClick={()=>{setDraft(item.filter);onApply(item.filter,item.id)}} title={item.name}>{item.name}</button><button className="deal-saved-delete" aria-label={`Удалить фильтр ${item.name}`} title="Удалить фильтр" onClick={()=>onDelete(item.id)}><X size={13}/></button></div>)}<form className="deal-filter-save" onSubmit={async event=>{event.preventDefault();if(!saveName.trim()||saving)return;setSaving(true);try{const saved=await onSave(saveName.trim(),draft);if(saved)setSaveName('')}finally{setSaving(false)}}}><input aria-label="Название нового фильтра" placeholder="Название фильтра" value={saveName} maxLength={80} onChange={event=>setSaveName(event.target.value)}/><button type="submit" disabled={!saveName.trim()||saving}>Сохранить</button></form></div><div className="deal-filter-properties"><h3>СВОЙСТВА СДЕЛОК</h3><label>Название сделки<input value={draft.name} onChange={e=>set('name',e.target.value)} placeholder="Название сделки"/></label><label>Дата создания<div className="filter-date-pair"><CalendarDays size={16}/><input type="date" value={draft.createdFrom} max={draft.createdTo||undefined} onChange={e=>set('createdFrom',e.target.value)}/><span>—</span><input type="date" value={draft.createdTo} min={draft.createdFrom||undefined} onChange={e=>set('createdTo',e.target.value)}/></div></label><fieldset><legend>Этапы</legend>{stages.map(stage=><label className="filter-checkbox" key={stage.id}><input type="checkbox" checked={draft.stageIds.includes(stage.id)} onChange={()=>toggleStage(stage.id)}/><i style={{background:stage.color}}/>{stage.name}</label>)}</fieldset><label>Источник сделки<input list="deal-filter-sources" value={draft.source} onChange={e=>set('source',e.target.value)} placeholder="Все значения"/><datalist id="deal-filter-sources">{sources.map(source=><option key={source} value={source}/>)}</datalist></label><fieldset className="sales-owners"><legend>Менеджеры</legend>{[{id:'none',name:'Без ответственного'},...users].map(user=>{
    const chosen=(draft.owner||'').split(',').filter(Boolean),id=String(user.id);
    return <label key={id}><input type="checkbox" checked={chosen.includes(id)} onChange={e=>set('owner',(e.target.checked?[...chosen,id]:chosen.filter(x=>x!==id)).join(','))}/>{user.name}</label>
  })}</fieldset>
  <label>Дата закрытия<div className="filter-amount-pair"><input aria-label="Закрыта с" type="date" value={draft.closedFrom||''} onChange={e=>set('closedFrom',e.target.value)}/><span>—</span><input aria-label="Закрыта до" type="date" value={draft.closedTo||''} onChange={e=>set('closedTo',e.target.value)}/></div></label>
  {[{field:draft.field||'',value:draft.fieldValue||'',mode:draft.fieldMode||'contains'},...(draft.fieldRules||[])].map((rule,i)=>{
    const update=patch=>{
      const next={...rule,...patch};
      if(!i)setDraft({...draft,field:next.field,fieldMode:next.field?next.mode:'',fieldValue:next.value});
      else set('fieldRules',draft.fieldRules.map((r,n)=>n===i-1?next:r));
    };
    return <React.Fragment key={i}>
      <label>Поле сделки {i+1}<select value={rule.field} onChange={e=>update({field:e.target.value,value:''})}><option value="">Все поля</option>{fields.filter(f=>f.entity_type==='deal').map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
      {rule.field&&<label>Условие<select value={rule.mode} onChange={e=>update({mode:e.target.value,value:''})}><option value="contains">Содержит</option><option value="equals">Равно</option><option value="empty">Не заполнено</option><option value="filled">Заполнено</option></select></label>}
      {rule.field&&['contains','equals'].includes(rule.mode)&&<label>Значение<input maxLength={255} value={rule.value} onChange={e=>update({value:e.target.value})}/></label>}
      {i>0&&<button type="button" onClick={()=>set('fieldRules',draft.fieldRules.filter((_,n)=>n!==i-1))}>Удалить условие</button>}
    </React.Fragment>
  })}
  {(draft.fieldRules||[]).length<9&&<button type="button" onClick={()=>set('fieldRules',[...(draft.fieldRules||[]),{field:'',mode:'contains',value:''}])}>+ Ещё поле</button>}
  <label>Бюджет, ₽<div className="filter-amount-pair"><input type="number" min="0" value={draft.amountFrom} onChange={e=>set('amountFrom',e.target.value)} placeholder="от"/><span>—</span><input type="number" min="0" value={draft.amountTo} onChange={e=>set('amountTo',e.target.value)} placeholder="до"/></div></label></div><div className="deal-filter-tags"><h3>ТЕГИ</h3><select value={draft.tagMode||''} aria-label="Условие тегов" onChange={e=>set('tagMode',e.target.value)}><option value="">Часть названия</option><option value="all">Все теги (И)</option><option value="any">Любой тег (ИЛИ)</option></select><input placeholder="Исключить теги через запятую" value={draft.excludeTags||''} onChange={e=>set('excludeTags',e.target.value)}/><input value={draft.tag} onChange={e=>set('tag',e.target.value)} placeholder={draft.tagMode?'Теги через запятую':'Найти тег'}/>{tags.length?<div className="deal-filter-tag-list">{tags.filter(([tag])=>draft.tagMode||!draft.tag||tag.toLocaleLowerCase('ru').includes(draft.tag.toLocaleLowerCase('ru'))).map(([tag,count])=><button key={tag} onClick={()=>set('tag',draft.tagMode?[...new Set([...draft.tag.split(',').map(v=>v.trim()).filter(Boolean),tag])].join(', '):tag)}><span>{tag}</span><small>{count}</small></button>)}</div>:<p>Тегов пока нет</p>}</div></div><footer className="deal-filter-actions"><button onClick={()=>{setDraft(emptyDealFilter);onReset()}}><RotateCcw size={14}/> Сбросить</button><button className="deal-filter-close" onClick={onClose}><X size={15}/> Закрыть</button><button className="blue-btn" onClick={()=>onApply(draft)}>Применить</button></footer></section></>;
}
