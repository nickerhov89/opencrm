import React, {useState} from 'react';
import {useAnalyticsReport} from './useAnalyticsReport.js';

const days = value => value == null ? '—' : Number(value).toLocaleString('ru-RU', {maximumFractionDigits: 1});
const percent = value => value == null ? '—' : (value * 100).toLocaleString('ru-RU', {maximumFractionDigits: 1}) + '%';

export default function CohortReport({pipeline, from, to, revision}) {
  const [observationEnd, setObservationEnd] = useState('');
  const until = observationEnd > to ? observationEnd : to;
  const path = pipeline && from && to && from <= to
    ? '/api/reports/cohort?' + new URLSearchParams({pipeline_id: pipeline, from, to, until})
    : null;
  const {report, error, loading} = useAnalyticsReport(path, revision);

  return <section className="analytics-white">
    <h2>Когортная конверсия</h2>
    <label>Наблюдать до <input type="date" min={to} value={until} onChange={event => setObservationEnd(event.target.value === to ? '' : event.target.value)}/></label>
    <p className="analytics-movement-help">Сделки, созданные в выбранной воронке за период. Успех — первый наблюдаемый вход в успешный этап. Переходная конверсия требует посещения следующего этапа после предыдущего; пропуски не считаются прохождением.</p>
    {error && <p role="alert">{error}</p>}
    {loading && <p role="status">Загружаем отчёт…</p>}
    {report && <>
      <p>Сделок: <b>{report.cohort_size}</b> · Успешных: <b>{report.won}</b> · Конверсия: <b>{percent(report.conversion)}</b></p>
      <p>Цикл до первого успеха: среднее {days(report.cycle.average_days)} дн., медиана {days(report.cycle.median_days)} дн. · Наблюдений: {report.cycle.count}</p>
      {report.coverage.complete < report.coverage.total && <p role="status">История неполная: подтверждённая история у {report.coverage.complete} из {report.coverage.total} сделок. Неизвестные посещения не восстанавливаются предположениями.</p>}
      <div className="analytics-movement">
        <div><b>Этап</b><b>Достигли</b><b>Основание</b><b>Конверсия</b><b>Среднее, дней</b></div>
        {report.stages.map(stage => <div key={stage.id}>
          <span>{stage.name}</span><span>{stage.reached}</span><span>{stage.denominator || '—'}</span>
          <span>{percent(stage.conversion)}</span><span>{days(stage.average_days)}</span>
        </div>)}
      </div>
    </>}
  </section>;
}
