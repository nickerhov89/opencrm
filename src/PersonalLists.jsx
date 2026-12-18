import React,{useEffect,useState} from 'react';
import './personal-lists.css';

export default function PersonalLists({api,onError}){
  const [lists,setLists]=useState([]),[doc,setDoc]=useState(null);
  const [dirty,setDirty]=useState(false),[busy,setBusy]=useState(false),[query,setQuery]=useState('');
  const [order,setOrder]=useState(null);
  const refresh=()=>api('/me/lists').then(setLists);
  useEffect(()=>{refresh().catch(onError)},[]);
  useEffect(()=>{
    if(!dirty)return;
    const warn=e=>{e.preventDefault();e.returnValue=''};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  const work=async action=>{
    setBusy(true);
    try{await action()}catch(e){onError(e)}finally{setBusy(false)}
  };
  const open=id=>work(async()=>{
    if(dirty&&!window.confirm('Оставить изменения без сохранения?'))return;
    setDoc(id?await api('/me/lists/'+id):{name:'',columns:['Название'],rows:[]});
    setQuery('');setOrder(null);setDirty(false);
  });
  const update=patch=>{setDirty(true);setDoc({...doc,...patch})};
  const save=()=>work(async()=>{
    if(new Blob([JSON.stringify(doc)]).size>1000000)throw Error('Размер списка превышает 1 МБ');
    const result=await api('/me/lists',{method:'POST',body:doc});
    setDoc({...doc,...result});setDirty(false);await refresh();
  });
  const remove=()=>work(async()=>{
    if(!window.confirm('Удалить список «'+doc.name+'» вместе со всеми строками?'))return;
    await api('/me/lists/'+doc.id+'?revision='+doc.revision,{method:'DELETE'});
    setDoc(null);setDirty(false);await refresh();
  });
  const visible=(doc?.rows||[]).map((row,i)=>({row,i})).filter(({row})=>row.some(v=>v.toLowerCase().includes(query.trim().toLowerCase())));
  if(order)visible.sort((a,b)=>order.dir*a.row[order.col].localeCompare(b.row[order.col],'ru',{numeric:true}));
  return <section className="personal-lists">
    <header><h2>Мои списки</h2>
      <select aria-label="Мои списки" disabled={busy} value={doc?.id||''} onChange={e=>open(e.target.value)}>
        <option value="" disabled>Выберите список</option>
        {lists.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <button disabled={busy} onClick={()=>open(null)}>+ Добавить список</button>
    </header>
    <p>Списки видны только вам. {dirty&&'Есть несохранённые изменения.'}</p>
    {doc&&<fieldset disabled={busy}>
      <header>
        <input placeholder="Название списка" aria-label="Название списка" maxLength={80} value={doc.name} onChange={e=>update({name:e.target.value})}/>
        <input type="search" placeholder="Поиск по строкам" value={query} onChange={e=>setQuery(e.target.value)}/>
        <button disabled={doc.columns.length>=20} onClick={()=>update({columns:[...doc.columns,''],rows:doc.rows.map(r=>[...r,''])})}>+ Столбец</button>
        <button disabled={doc.rows.length>=1000} onClick={()=>{setQuery('');setOrder(null);update({rows:[doc.columns.map(()=>''),...doc.rows]})}}>+ Строка</button>
        <button className="blue-btn" disabled={!dirty} onClick={save}>Сохранить</button>
        {doc.id&&<button onClick={remove}>Удалить список</button>}
      </header>
      <p>Найдено {visible.length} из {doc.rows.length}. Первый столбец обязателен.</p>
      <table><thead><tr>{doc.columns.map((col,c)=><th key={c}>
        <input value={col} placeholder="Название столбца" maxLength={80} onChange={e=>update({columns:doc.columns.map((v,j)=>j===c?e.target.value:v)})}/>
        <button aria-label={'Сортировать по '+col} onClick={()=>setOrder({col:c,dir:order?.col===c?-order.dir:1})}>{order?.col===c?(order.dir===1?'↑':'↓'):'↕'}</button>
        {c>0&&<button aria-label={'Удалить столбец '+col} onClick={()=>{
          if(doc.rows.some(r=>r[c])&&!window.confirm('Убрать столбец вместе с данными?'))return;
          setOrder(null);update({columns:doc.columns.filter((_,j)=>j!==c),rows:doc.rows.map(r=>r.filter((_,j)=>j!==c))})
        }}>×</button>}
      </th>)}<th/></tr></thead><tbody>
        {visible.map(({row,i})=><tr key={i}>{row.map((v,c)=><td key={c}><input value={v} aria-label={doc.columns[c]+' '+(i+1)} maxLength={2000} onChange={e=>{
          const rows=doc.rows.slice();rows[i]=row.slice();rows[i][c]=e.target.value;update({rows});
        }}/></td>)}<td><button onClick={()=>update({rows:doc.rows.filter((_,j)=>j!==i)})}>Убрать</button></td></tr>)}
      </tbody></table>
    </fieldset>}
  </section>
}
