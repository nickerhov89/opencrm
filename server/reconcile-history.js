// Восстанавливаем только доказуемые цепочки старого опроса. Независимые правки не трогаем.
const time=row=>Date.parse(row.changed_at.replace(' ','T').replace(/Z?$/,'Z'));
export function historyPlan(source,local,activity){
  const known=new Set(local.map(r=>r.external_event_id));
  const byDeal=Map.groupBy(local,r=>Number(r.deal_id));
  const changes=[],review=[];
  const events=Array.from(new Map(source.filter(r=>r.origin==='amo').map(r=>[r.external_event_id,r])).values());
  for(const [id,rows] of Map.groupBy(events,r=>Number(r.deal_id))){
    const history=byDeal.get(id)||[];
    const used=new Set();
    const sorted=rows.sort((a,b)=>time(a)-time(b));
    const holds=r=>activity.has(id+':'+r.external_event_id.slice(4));
    const unresolved=sorted.filter(r=>!known.has(r.external_event_id));
    if(!unresolved.length)continue;
    const proposed=[];
    for(let i=sorted.length-1;i>=0;i--){
      const end=sorted[i];
      if(known.has(end.external_event_id))continue;
      const candidates=history.filter(r=>r.origin==='native'&&!r.external_event_id&&(r.user_id==null||String(r.user_id)===String(activity.get(id+':'+end.external_event_id.slice(4))))&&r.api_key_id==null&&
        Number(r.to_stage_id)===Number(end.to_stage_id)&&time(r)>=time(end)&&time(r)-time(end)<=120000);
      if(candidates.length!==1||used.has(candidates[0].id))break;
      const match=candidates[0];
      let start=i;
      while(start>0&&Number(match.from_stage_id)!==Number(sorted[start].from_stage_id)){
        const before=sorted[start-1];
        if(known.has(before.external_event_id)||before.to_stage_id!==sorted[start].from_stage_id||time(end)-time(before)>180000)break;
        start--;
      }
      const chain=sorted.slice(start,i+1);
      if(!match.from_stage_id||Number(match.from_stage_id)!==Number(chain[0].from_stage_id)||
         chain.some(r=>!r.from_stage_id||!holds(r)||sorted.filter(x=>time(x)===time(r)).length!==1)||
         history.some(r=>r.id!==match.id&&['native','amo'].includes(r.origin)&&time(r)>=time(chain[0])&&time(r)<=time(match)))break;
      proposed.push({match,chain});
      used.add(match.id);
      i=start;
    }
    if(proposed.reduce((n,p)=>n+p.chain.length,0)!==unresolved.length)review.push({id,count:unresolved.length});
    else changes.push(...proposed);
  }
  return {changes,review};
}

export async function reconcileHistory(client,rows,apply=false){
  const ids=[...new Set(rows.filter(r=>r.origin==='amo').map(r=>r.deal_id))];
  const local=(await client.query('SELECT * FROM deal_stage_changes WHERE deal_id=ANY($1::bigint[])'+(apply?' FOR UPDATE':''),[ids])).rows;
  const evidence=(await client.query('SELECT deal_id,amo_event_id,user_id FROM activity WHERE deal_id=ANY($1::bigint[]) AND amo_event_id IS NOT NULL',[ids])).rows;
  const activity=new Map(evidence.map(r=>[r.deal_id+':'+r.amo_event_id,r.user_id]));
  const {changes,review}=historyPlan(rows,local,activity);
  if(apply)for(const {match,chain} of changes){
    for(const row of chain){
      const params=[row.from_stage_id,row.from_pipeline_id,row.to_stage_id,row.to_pipeline_id,row.changed_at,
        activity.get(row.deal_id+':'+row.external_event_id.slice(4)),row.external_event_id,row.deal_id];
      if(row===chain.at(-1)){
        const result=await client.query(`UPDATE deal_stage_changes SET from_stage_id=$1,from_pipeline_id=$2,to_stage_id=$3,
          to_pipeline_id=$4,changed_at=$5,user_id=$6,external_event_id=$7,origin='amo'
          WHERE deal_id=$8 AND id=$9 AND origin='native' AND external_event_id IS NULL`,[...params,match.id]);
        if(result.rowCount!==1)throw Error('Журнал изменился. Повторите сверку.');
      }else await client.query(`INSERT INTO deal_stage_changes(from_stage_id,from_pipeline_id,to_stage_id,to_pipeline_id,changed_at,user_id,external_event_id,deal_id,origin)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'amo')`,params);
    }
  }
  return {matched:changes.length,intermediate:changes.reduce((n,p)=>n+p.chain.length-1,0),review};
}
