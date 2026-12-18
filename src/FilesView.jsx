import {formatDateTime} from './date-time.js';
import React, {useEffect, useRef, useState} from 'react';
import {Download, FileText, Paperclip, Upload, X} from 'lucide-react';
import './files.css';
import {appPath} from './app-base.js';

const labels={deal:'Сделка',contact:'Контакт',company:'Компания'};
const size=bytes=>bytes<1024?`${bytes} Б`:bytes<1048576?`${Math.round(bytes/1024)} КБ`:`${(bytes/1048576).toFixed(1)} МБ`;
const date=formatDateTime;

export default function FilesView({api,search,onOpen,onError,onCount,uploadOpen,onCloseUpload}){
  const [page,setPage]=useState(1),[kind,setKind]=useState('all'),[result,setResult]=useState({items:[],total:0,pages:1}),[reload,setReload]=useState(0);
  const [targetKind,setTargetKind]=useState('deal'),[targetQuery,setTargetQuery]=useState(''),[targets,setTargets]=useState([]),[targetId,setTargetId]=useState(''),[file,setFile]=useState(null),[busy,setBusy]=useState(false);
  const input=useRef(null);
  const [sort,setSort]=useState('date'),[dir,setDir]=useState('desc');
  const [checked,setChecked]=useState([]);
  const selected=result.items.filter(row=>checked.includes(row.id));
  const allChecked=!!selected.length&&selected.length===result.items.length;
  useEffect(()=>setChecked([]),[page,search,kind,sort,dir]);
  const download=()=>selected.forEach(item=>{
    const link=document.createElement('a');
    link.href=appPath('/api/attachments/'+item.id+'/download');
    link.download=item.filename;
    link.click();
  });
  const rename=async item=>{
    const filename=window.prompt('Новое имя файла с расширением',item.filename)?.trim();
    if(!filename||filename===item.filename)return;
    try{await api('/attachments/'+item.id+'/name',{method:'PATCH',body:{filename}});setReload(n=>n+1)}catch(e){onError(e)}
  };
  useEffect(()=>setPage(1),[search,kind,sort,dir]);
  useEffect(()=>{let active=true;api(`/files?sort=${sort}&dir=${dir}&page=${page}&kind=${kind}&q=${encodeURIComponent(search)}`).then(data=>{if(active){setResult(data);onCount(data.total)}}).catch(error=>{if(active)onError(error)});return()=>{active=false}},[page,kind,search,reload,sort,dir]);
  useEffect(()=>{if(!uploadOpen)return;let active=true;const timer=setTimeout(()=>api(`/file-targets?kind=${targetKind}&q=${encodeURIComponent(targetQuery)}`).then(rows=>{if(active)setTargets(rows)}).catch(error=>{if(active)onError(error)}),150);return()=>{active=false;clearTimeout(timer)}},[uploadOpen,targetKind,targetQuery]);
  const upload=async event=>{
    event.preventDefault();
    if(!targetId||!file?.length||busy)return;
    if(file.some(f=>!f.size||f.size>15*1024*1024)){onError(new Error('Каждый файл должен быть непустым и не больше 15 МБ'));return}
    let done=0;
    setBusy(true);
    try{
      for(const current of file){
        const response=await fetch(appPath(`/api/attachments/${targetKind}/${targetId}`),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream','x-file-name':encodeURIComponent(current.name),'x-file-type':current.type||'application/octet-stream'},body:current});
        if(!response.ok)throw new Error((await response.json().catch(()=>({}))).error||`Ошибка ${response.status}`);
        done++;
      }
      setFile(null);setTargetId('');setTargetQuery('');onCloseUpload();
    }catch(error){
      setFile(file.slice(done));
      onError(new Error(`Загружено ${done} из ${file.length}. ${error.message}`));
    }finally{
      if(input.current)input.current.value='';
      if(done)setReload(n=>n+1);
      setBusy(false);
    }
  };
  return <div className="files-page">
    <div className="files-filters"><span>{result.total} {result.total===1?'файл':result.total%10>=2&&result.total%10<=4&&(result.total%100<12||result.total%100>14)?'файла':'файлов'} · {size(Number(result.bytes)||0)} · до 15 МБ на файл</span>
      {selected.length>0&&<button type="button" onClick={download}>Скачать выбранные ({selected.length}) · {size(selected.reduce((n,f)=>n+Number(f.byte_size),0))}</button>}
      <label>Сортировка<select value={sort} onChange={e=>setSort(e.target.value)}><option value="date">Дата</option><option value="name">Название</option><option value="owner">Владелец</option><option value="size">Размер</option><option value="record">Связанная запись</option></select><button type="button" aria-label="Изменить порядок" onClick={()=>setDir(dir==='asc'?'desc':'asc')}>{dir==='asc'?'↑':'↓'}</button></label>
      <label>Связано с <select value={kind} onChange={event=>setKind(event.target.value)}><option value="all">Все записи</option><option value="deal">Сделки</option><option value="contact">Контакты</option><option value="company">Компании</option></select></label></div>
    <div className="files-table"><div className="files-row files-head"><span><input type="checkbox" aria-label="Выбрать страницу" checked={allChecked} onChange={()=>setChecked(allChecked?[]:result.items.map(row=>row.id))}/> НАЗВАНИЕ</span><span>ВЛАДЕЛЕЦ</span><span>ИСТОЧНИК</span><span>СВЯЗАННАЯ ЗАПИСЬ</span><span>ТИП</span><span>РАЗМЕР</span><span>ДАТА СОЗДАНИЯ</span></div>{result.items.map(item=><div className="files-row" key={item.id}><div className="files-name"><input type="checkbox" aria-label={"Выбрать "+item.filename} checked={checked.includes(item.id)} onChange={e=>setChecked(e.target.checked?[...checked,item.id]:checked.filter(id=>id!==item.id))}/><FileText size={16}/><a href={appPath(`/api/attachments/${item.id}/download`)} download={item.filename} title={item.filename}>{item.filename}</a>{item.canRename&&<button type="button" className="sales-link" aria-label={'Переименовать '+item.filename} title="Переименовать" onClick={()=>rename(item)}>✎</button>}<a className="files-download"  href={appPath(`/api/attachments/${item.id}/download`)} download={item.filename} aria-label={`Скачать ${item.filename}`}><Download size={14}/></a></div><span>{item.author||'—'}</span><span>{item.author?'OpenCRM':'—'}</span><button className="files-related" onClick={()=>onOpen(item.entity_type,item.entity_id)}>{labels[item.entity_type]}: {item.entity_name}</button><span>{item.filename.split('.').at(-1).toLowerCase()}</span><span>{size(item.byte_size)}</span><time>{date(item.created_at)}</time></div>)}{!result.items.length&&<div className="files-empty"><Paperclip size={28}/><strong>{search?'Файлы не найдены':'Файлов пока нет'}</strong><span>{search?'Попробуйте другой запрос':'Прикрепите файл к сделке, контакту или компании'}</span></div>}</div>
    <div className="files-footer"><span>{result.total?`${(page-1)*50+1}–${Math.min(page*50,result.total)}`:'0'} из {result.total}</span><button disabled={page===1} onClick={()=>setPage(page-1)}>←</button><span>{page} / {result.pages}</span><button disabled={page>=result.pages} onClick={()=>setPage(page+1)}>→</button></div>
    {uploadOpen&&<div className="files-upload-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onCloseUpload()}}><section className="files-upload-dialog" role="dialog" aria-modal="true" aria-label="Добавить файл"><header><h2>Добавить файл</h2><button onClick={onCloseUpload} aria-label="Закрыть"><X size={18}/></button></header><form onSubmit={upload}><label>К какой записи прикрепить<select value={targetKind} onChange={event=>{setTargetKind(event.target.value);setTargetId('');setTargetQuery('')}}><option value="deal">Сделка</option><option value="contact">Контакт</option><option value="company">Компания</option></select></label><label>Найти запись<input value={targetQuery} onChange={event=>{setTargetQuery(event.target.value);setTargetId('')}} placeholder="Название записи"/></label><label>Запись<select required value={targetId} onChange={event=>setTargetId(event.target.value)}><option value="">Выберите запись</option>{targets.map(target=><option key={target.id} value={target.id}>{target.name}</option>)}</select></label><label>Файл<input ref={input} type="file" multiple disabled={busy} onChange={event=>setFile(Array.from(event.target.files))}/>{file?.map((f,i)=><span key={i}>{f.name}</span>)}</label><footer><button type="button" onClick={onCloseUpload}>Отмена</button><button className="blue-btn" disabled={busy||!targetId||!file?.length}><Upload size={15}/>{busy?'Загружаем…':'Загрузить'}</button></footer></form></section></div>}
  </div>;
}
