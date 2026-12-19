import React,{useEffect,useState} from 'react';
import {formatDateTime} from './date-time.js';
import './dialogs.css';

export default function Dialogs({api,onOpen}){
  const [thread,setThread]=useState(null);
  const [filters,setFilters]=useState({q:'',source:'',mine:false,waiting:false});
  const [page,setPage]=useState(0),[refresh,setRefresh]=useState(0);
  const [data,setData]=useState(null),[error,setError]=useState('');
  function change(key,value){
    setPage(0);
    setFilters(prev=>({...prev,[key]:value}));
  }
  useEffect(()=>{
    let active=true;
    setData(null);
    setError('');
    const query=new URLSearchParams({q:filters.q,source:filters.source,mine:+filters.mine,waiting:+filters.waiting,page});
    const timer=setTimeout(()=>api('/dialogs?'+query)
      .then(result=>{if(active)setData(result)})
      .catch(err=>{if(active)setError(err.message)}),200);
    return ()=>{active=false;clearTimeout(timer)};
  },[api,filters,page,refresh]);
  if(thread)return <Thread row={thread} api={api} onBack={()=>setThread(null)} onOpen={onOpen}/>;
  return <section className="dialogs-page">
    <header>
      <strong>Диалоги</strong>
      <input type="search" placeholder="Сделка, тема или текст сообщения" aria-label="Поиск по диалогам" maxLength={120} value={filters.q} onChange={e=>change('q',e.target.value)}/>
      <select aria-label="Источник" value={filters.source} onChange={e=>change('source',e.target.value)}>
        <option value="">Все источники</option><option value="amo">События amoCRM</option><option value="local">Сообщения OpenCRM</option>
      </select>
      <label><input type="checkbox" checked={filters.mine} onChange={e=>change('mine',e.target.checked)}/> Мои сделки</label>
      <label><input type="checkbox" checked={filters.waiting} onChange={e=>change('waiting',e.target.checked)}/> Последнее сообщение входящее</label>
      <button onClick={()=>setRefresh(v=>v+1)}>Обновить</button>
    </header>
    <p>Для чатов amoCRM показано последнее событие по сделке. Текст переписки в событиях не передаётся.</p>
    {error?<p role="alert">{error}</p>:!data?<p>Загрузка…</p>:!data.items.length?<p>Сообщений не найдено</p>:
      data.items.map(row=><button className="dialog-preview" key={row.source+'-'+row.id} onClick={()=>setThread(row)}>
        <b>{row.name}</b><time>{formatDateTime(row.created_at)}</time>
        <span>{row.channel} · {row.owner||'Без ответственного'}</span>
        <span>{row.direction==='incoming'?'Входящее':'Исходящее'}</span>
        <span>{row.source==='amo'?'Открыть историю чата':row.preview}</span>
      </button>)}
    {(page>0||data?.more)&&<footer>
      <button disabled={!page} onClick={()=>setPage(page-1)}>Назад</button> {page+1} <button disabled={!data?.more} onClick={()=>setPage(page+1)}>Далее</button>
    </footer>}
  </section>
}

function Thread({row,api,onBack,onOpen}){
  const [page,setPage]=useState(0),[query,setQuery]=useState('');
  const [data,setData]=useState(null),[error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    setData(null);setError('');
    const params=new URLSearchParams({deal_id:row.deal_id,source:row.source,channel:row.channel,page,q:query});
    const timer=setTimeout(()=>api('/dialogs?'+params).then(result=>{if(active)setData(result)}).catch(e=>{if(active)setError(e.message)}),150);
    return ()=>{active=false;clearTimeout(timer)};
  },[row,api,page,query]);
  return <section className="dialogs-page">
    <header><button onClick={onBack}>← Диалоги</button><strong>{row.name}</strong>
      <span>{row.channel}</span>
      {row.source==='local'&&<input type="search" placeholder="Поиск в переписке" maxLength={120} value={query} onChange={e=>{setQuery(e.target.value);setPage(0)}}/>}
      <button onClick={()=>onOpen(row.deal_id)}>Открыть сделку</button>
    </header>
    {row.source==='amo'&&<p>События чатов этой сделки в amoCRM. Время и направление доступны без текста сообщения.</p>}
    {error?<p role="alert">{error}</p>:!data?<p>Загрузка…</p>:!data.items.length?<p>Нет доступных сообщений</p>:
      data.items.map(item=><article key={item.id} className={'dialog-item '+item.direction}>
        <b>{item.direction==='incoming'?'Входящее':'Исходящее'}</b> · <time>{formatDateTime(item.created_at)}</time>
        {item.preview&&<div>{item.preview}</div>}
      </article>)}
    {(page>0||data?.more)&&<footer><button disabled={!page} onClick={()=>setPage(page-1)}>Новее</button> {page+1} <button disabled={!data?.more} onClick={()=>setPage(page+1)}>Старее</button></footer>}
  </section>
}
