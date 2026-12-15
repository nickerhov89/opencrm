import {parseTimestamp} from '../src/date-time.js';
export function cohortReport(deals,changes,stages,until){
 const end=parseTimestamp(until).getTime(),byDeal=new Map(),kind=new Map(stages.map(stage=>[Number(stage.id),stage.kind]));
 for(const change of changes){if(parseTimestamp(change.changed_at)?.getTime()>=end)continue;const list=byDeal.get(Number(change.deal_id))||[];list.push(change);byDeal.set(Number(change.deal_id),list)}
 const rows=stages.map(stage=>({...stage,reached:0,advanced:0,lost:0,intervals:[],denominator:0})),rowById=new Map(rows.map(row=>[Number(row.id),row]));let won=0,known=0;const cycles=[];
 const active=stages.filter(stage=>stage.kind==='active');
 for(const deal of deals){
  const list=(byDeal.get(Number(deal.id))||[]).sort((a,b)=>parseTimestamp(a.changed_at)-parseTimestamp(b.changed_at)||a.id-b.id),reached=new Map(),advanced=new Set(),lost=new Set();
  if(list.length&&list.every(change=>!['unknown','snapshot','inferred'].includes(change.origin)))known++;
  for(let i=0;i<list.length;i++){
   const event=list[i];if(['unknown','snapshot','inferred'].includes(event.origin))continue;const at=parseTimestamp(event.changed_at).getTime(),stage=Number(event.to_stage_id);
   // Synthetic current-state seeds cannot establish historical visits.
   if(!['unknown','snapshot'].includes(event.origin)&&!reached.has(stage))reached.set(stage,at);
   const previous=rowById.get(Number(event.from_stage_id)),target=rowById.get(stage);
   if(previous&&kind.get(stage)==='lost')lost.add(previous.id);
   if(previous&&target&&target.pipeline_id===previous.pipeline_id&&(target.kind==='won'||target.kind==='active'&&target.sort_order>previous.sort_order))advanced.add(previous.id);
   const next=list[i+1];if(next&&target&&!['unknown','snapshot','inferred'].includes(next.origin)){const duration=(parseTimestamp(next.changed_at)-at)/864e5;if(duration>=0)target.intervals.push(duration)}
  }
  for(const [id] of reached){if(rowById.has(id))rowById.get(id).reached++}
  for(const id of advanced)rowById.get(Number(id)).advanced++;
  for(const id of lost)rowById.get(Number(id)).lost++;
  // Sequential conversion requires an observed next-stage visit after the previous visit.
  for(let i=1;i<active.length;i++){const before=reached.get(Number(active[i-1].id)),row=rowById.get(Number(active[i].id));if(before!==undefined){row.denominator++;const beforeIndex=list.findIndex(event=>Number(event.to_stage_id)===Number(active[i-1].id)&&!['unknown','snapshot'].includes(event.origin));if(list.some((event,index)=>index>beforeIndex&&Number(event.to_stage_id)===Number(active[i].id)&&!['unknown','snapshot'].includes(event.origin)))row.converted=(row.converted||0)+1}}
  const wins=list.filter(event=>kind.get(Number(event.to_stage_id))==='won'&&!['unknown','snapshot'].includes(event.origin));
  if(wins.length){won++;const days=(parseTimestamp(wins[0].changed_at)-parseTimestamp(deal.created_at))/864e5;if(days>=0)cycles.push(days)}
 }
 const average=list=>list.length?list.reduce((sum,value)=>sum+value,0)/list.length:null;
 const median=list=>{const sorted=[...list].sort((a,b)=>a-b),n=sorted.length;return n?(sorted[Math.floor((n-1)/2)]+sorted[Math.floor(n/2)])/2:null};
 return {cohort_size:deals.length,won,conversion:deals.length?won/deals.length:null,coverage:{complete:known,total:deals.length},cycle:{count:cycles.length,average_days:average(cycles),median_days:median(cycles)},stages:rows.map(({intervals,...row})=>({...row,average_days:average(intervals),visits:intervals.length,conversion:row.denominator?(row.converted||0)/row.denominator:null}))};
}
export function registerCohort(app,db,{auth}){
 app.get('/api/reports/cohort',auth,async(req,res)=>{
  const from=String(req.query.from||''),to=String(req.query.to||''),until=String(req.query.until||to),pid=Number(req.query.pipeline_id);
  const valid=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value).toISOString().slice(0,10)===value;
  if(![from,to,until].every(value=>{try{return valid(value)}catch{return false}})||from>to||to>until||Date.parse(until)-Date.parse(from)>5*366*864e5||!Number.isSafeInteger(pid))return res.status(400).json({error:'Проверьте период когорты и наблюдения'});
  const zone=(await db.prepare("SELECT value FROM app_settings WHERE key='time_zone'").get())?.value||'Europe/Moscow';
  const scope=req.access.sqlText('deal','read','d');
  const deals=await db.prepare(`SELECT d.id,d.created_at FROM deals d WHERE d.deleted_at IS NULL AND (${scope}) AND EXISTS(SELECT 1 FROM deal_stage_changes first WHERE first.deal_id=d.id AND first.from_stage_id IS NULL AND first.to_pipeline_id=?) AND (sqlite_ts(d.created_at) AT TIME ZONE 'UTC' AT TIME ZONE ?)::date BETWEEN ?::date AND ?::date ORDER BY d.id LIMIT 20001`).all(pid,zone,from,to);
  if(deals.length>20000)return res.status(400).json({error:'Сузьте период: до 20000 сделок в отчёте'});
  const stages=await db.prepare('SELECT * FROM stages WHERE pipeline_id=? ORDER BY sort_order,id').all(pid);
  const ids=deals.map(deal=>deal.id),changes=ids.length?await db.prepare('SELECT * FROM deal_stage_changes WHERE deal_id = ANY(?::bigint[]) ORDER BY changed_at,id').all([ids]):[];
  const boundary=await db.prepare(`SELECT to_char(timezone('UTC',((?::date+1)::timestamp AT TIME ZONE ?)),'YYYY-MM-DD"T"HH24:MI:SS"Z"') value`).get(until,zone);
  const result=cohortReport(deals,changes,stages,boundary.value);
  res.json({from,to,until,time_zone:zone,...result});
 });
}
