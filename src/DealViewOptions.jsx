import React from 'react';
export default function DealViewOptions({value,onChange,summary,onSummary}){
 const select=(key,name,options)=><label>{name}<select value={value[key]} onChange={e=>onChange({[key]:e.target.value})}>{options.map(([key,name])=><option key={key} value={key}>{name}</option>)}</select></label>;
 return <details className="deal-view-options"><summary>Вид</summary><div>{summary!=null&&<label><input type="checkbox" checked={summary} onChange={e=>onSummary(e.target.checked)}/> Сводка над воронкой</label>}{select('sort_key','Сортировка',[['updated','По обновлению'],['created','По созданию'],['amount','По бюджету'],['name','По названию']])}{select('direction','Порядок',[['desc','По убыванию'],['asc','По возрастанию']])}{select('density','Плотность',[['comfortable','Обычная'],['compact','Компактная']])}{select('task_visibility','Задачи',[['all','Все'],['urgent','Сегодня и просроченные'],['none','Скрыть']])}</div></details>;
}
