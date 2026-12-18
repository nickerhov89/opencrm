import {pathForDeal} from './route.js';
import React, {useState} from 'react';
import {useAnalyticsReport} from './useAnalyticsReport.js';

const days = value => value == null ? '—' : Number(value).toLocaleString('ru-RU', {maximumFractionDigits: 1});
const percent = value => value == null ? '—' : (value * 100).toLocaleString('ru-RU', {maximumFractionDigits: 1}) + '%';

export default function CohortReport({pipeline, from, to, revision}) {
  const [observationEnd, setObservationEnd] = useState('');
  const [selection,select]=useState(null);
  const [direct,setDirect]=useState(false);
  const until = observationEnd > to ? observationEnd : to;
  const path = pipeline && from && to && from <= to
    ? '/api/reports/cohort?' + new URLSearchParams({pipeline_id: pipeline, from, to, until})
    : null;
  const {report, error, loading} = useAnalyticsReport(path, revision);

  const details=useAnalyticsReport(path&&selection?path+'&'+new URLSearchParams({stage:selection.stage,metric:selection.metric,page:selection.page}):null,revision);
  const link=(stage,metric,count,title)=>count?<button type="button" className="sales-link" onClick={()=>select({stage:stage.id,metric,page:0,title:stage.name+' · '+title})}>{count}</button>:0;
  return <section className="analytics-white">
    <h2>Когортная конверсия</h2>
    <label>Наблюдать до <input type="date" min={to} value={until} onChange={event => {select(null);setObservationEnd(event.target.value === to ? '' : event.target.value)}}/></label>
    <label><input type="checkbox" checked={direct} onChange={e=>{setDirect(e.target.checked);select(null)}}/> Только прямые переходы</label>
    <p className="analytics-movement-help">В когорту входят сделки, созданные в этой воронке за период. Основание — число сделок, побывавших на предыдущем этапе. {direct?'Конверсия учитывает только переходы сразу на следующий этап.':'Конверсия учитывает и последующее достижение этапа через другие этапы.'} Нажмите на число для просмотра сделок.</p>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Загружаем отчёт…</p>}
    {report && <>
      <p>Сделок: <b>{report.cohort_size}</b> · Успешных: <b>{report.won}</b> · Конверсия: <b>{percent(report.conversion)}</b></p>
      <p>Цикл до первого успеха: среднее {days(report.cycle.average_days)} дн., медиана {days(report.cycle.median_days)} дн. · Наблюдений: {report.cycle.count}</p>
      {report.coverage.complete < report.coverage.total && <p role="status">История неполная: подтверждённая история у {report.coverage.complete} из {report.coverage.total} сделок. Неизвестные посещения не восстанавливаются предположениями.</p>}
      <div className="analytics-movement">
        <div><b>Этап</b><b>Достигли</b><b>Основание</b><b>Конверсия</b><b>Среднее, дней</b></div>
        {report.stages.map(stage => <div key={stage.id}>
          <span>{stage.name}</span><span>{link(stage,'reached',stage.reached,'Достигли')}</span><span>{stage.denominator?link(stage,'denominator',stage.denominator,'Основание'):'—'}</span>
          <span>{stage.denominator?<>{link(stage,direct?'direct':'converted',(direct?stage.direct:stage.converted)||0,direct?'Прямой переход':'Достигли после предыдущего')} · {percent(direct?(stage.direct||0)/stage.denominator:stage.conversion)}</>:'—'}</span><span>{days(stage.average_days)}</span>
        </div>)}
      </div>
      {selection&&<section className="settings-card">
        <button className="sales-link" onClick={()=>select(null)}>Закрыть</button>
        <h3>{selection.title} · {details.report?.count??'…'}</h3>
        {details.error&&<p role="alert">{details.error}</p>}
        {details.report?.items.map(d=><p key={d.id}><a href={pathForDeal(d.id)} target="_blank" rel="noopener noreferrer">{d.name} · #{d.id}</a></p>)}
        {selection.page>0&&<button onClick={()=>select({...selection,page:selection.page-1})}>Назад</button>}
        {details.report?.count>(selection.page+1)*50&&<button onClick={()=>select({...selection,page:selection.page+1})}>Далее</button>}
      </section>}
    </>}
  </section>;
}
