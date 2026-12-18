import React,{useEffect,useState} from 'react';
import {formatDateTime} from './date-time.js';
import './dialogs.css';

export default function Dialogs({api,onOpen}){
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
  return <section className="dialogs-page">
    <header>
      <strong>Диалоги</strong>
      <input type="search" placeholder="Сделка, тема или последнее сообщение" aria-label="Поиск по диалогам" maxLength={120} value={filters.q} onChange={e=>change('q',e.target.value)}/>
      <select aria-label="Источник" value={filters.source} onChange={e=>change('source',e.target.value)}>
        <option value="">Все источники</option><option value="amo">События amoCRM</option><option value="local">Сообщения OpenCRM</option>
      </select>
      <label><input type="checkbox" checked={filters.mine} onChange={e=>change('mine',e.target.checked)}/> Мои сделки</label>
      <label><input type="checkbox" checked={filters.waiting} onChange={e=>change('waiting',e.target.checked)}/> Последнее сообщение входящее</label>
      <button onClick={()=>setRefresh(v=>v+1)}>Обновить</button>
    </header>
    <p>Для чатов amoCRM показано последнее событие по сделке. Текст переписки в событиях не передаётся.</p>
    {error?<p role="alert">{error}</p>:!data?<p>Загрузка…</p>:!data.items.length?<p>Сообщений не найдено</p>:
      data.items.map(row=><button className="dialog-preview" key={row.source+'-'+row.id} onClick={()=>onOpen(row.deal_id)}>
        <b>{row.name}</b><time>{formatDateTime(row.created_at)}</time>
        <span>{row.channel} · {row.owner||'Без ответственного'}</span>
        <span>{row.direction==='incoming'?'Входящее':'Исходящее'}</span>
        <span>{row.source==='amo'?'Открыть историю сделки':row.preview}</span>
      </button>)}
    {(page>0||data?.more)&&<footer>
      <button disabled={!page} onClick={()=>setPage(page-1)}>Назад</button> {page+1} <button disabled={!data?.more} onClick={()=>setPage(page+1)}>Далее</button>
    </footer>}
  </section>
}
