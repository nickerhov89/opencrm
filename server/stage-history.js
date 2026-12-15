export async function backfillStageHistory(db,rows,{dryRun=true}={}){
 const report={inserted:0,matched:0,existing:0,skipped:0},seen=new Set();
 for(const row of rows){
  if(!row.external_event_id||seen.has(row.external_event_id)){report.skipped++;continue}seen.add(row.external_event_id);
  if(!await db.prepare('SELECT id FROM deals WHERE id=?').get(row.deal_id)||!await db.prepare('SELECT id FROM stages WHERE id=? AND pipeline_id=?').get(row.to_stage_id,row.to_pipeline_id)){report.skipped++;continue}
  if(await db.prepare('SELECT id FROM deal_stage_changes WHERE external_event_id=?').get(row.external_event_id)){report.existing++;continue}
  const match=await db.prepare("SELECT id FROM deal_stage_changes WHERE deal_id=? AND from_stage_id IS ? AND to_stage_id=? AND changed_at=? AND origin IN ('unknown','native') AND external_event_id IS NULL ORDER BY id LIMIT 1").get(row.deal_id,row.from_stage_id,row.to_stage_id,row.changed_at);
  if(match){report.matched++;if(!dryRun)await db.prepare('UPDATE deal_stage_changes SET origin=?,external_event_id=? WHERE id=?').run(row.origin,row.external_event_id,match.id)}
  else {report.inserted++;if(!dryRun)await db.prepare('INSERT INTO deal_stage_changes(deal_id,from_stage_id,from_pipeline_id,to_stage_id,to_pipeline_id,user_id,changed_at,origin,external_event_id) VALUES (?,?,?,?,?,?,?,?,?)').run(row.deal_id,row.from_stage_id,row.from_pipeline_id,row.to_stage_id,row.to_pipeline_id,row.user_id,row.changed_at,row.origin,row.external_event_id)}
  if(!dryRun&&row.origin==='inferred'&&row.from_stage_id==null)await db.prepare("DELETE FROM deal_stage_changes WHERE deal_id=? AND from_stage_id IS NULL AND origin='unknown'").run(row.deal_id);
 }return report;
}

// Build historical visits without loading or replacing customers, deals or mailboxes.
export function stageHistoryRows(events,{deals,stages,links=[],userIds=[]}){
 stages=stages.map(s=>({...s,id:Number(s.id),pipeline_id:Number(s.pipeline_id)}));
 const pair=new Map(links.filter(l=>l.entity_type==='deal').map(l=>[Number(l.amo_id),Number(l.opencrm_id)])),users=new Set(userIds.map(Number)),group=new Map(),rows=[];
 const mapStage=value=>{if(!value)return null;const pipeline=Number(value.pipeline_id),id=Number(value.id);return stages.find(s=>s.pipeline_id===pipeline&&(id===142?s.kind==='won':id===143?s.kind==='lost':s.id===id))?.id||null};
 for(const event of events){const id=pair.get(Number(event.entity_id))||Number(event.entity_id),list=group.get(id)||[];list.push(event);group.set(id,list)}
 for(const deal of deals){const list=(group.get(Number(deal.id))||[]).sort((a,b)=>a.created_at-b.created_at||String(a.id).localeCompare(String(b.id))),first=list[0]?.value_before?.[0]?.lead_status;
  if(!list.length&&!links.some(l=>l.entity_type==='deal'&&Number(l.opencrm_id)===Number(deal.id)))continue;
  rows.push({deal_id:deal.id,from_stage_id:null,from_pipeline_id:null,to_stage_id:mapStage(first)||deal.stage_id,to_pipeline_id:mapStage(first)?Number(first.pipeline_id):stages.find(s=>s.id===deal.stage_id)?.pipeline_id,user_id:null,changed_at:deal.created_at,origin:mapStage(first)?'inferred':'snapshot',external_event_id:'amo:creation:'+(links.find(l=>l.entity_type==='deal'&&Number(l.opencrm_id)===Number(deal.id))?.amo_id||deal.id)});
  for(const event of list){const before=event.value_before?.[0]?.lead_status,after=event.value_after?.[0]?.lead_status,to=mapStage(after);if(!to||!event.id||!Number.isFinite(Number(event.created_at)))continue;rows.push({deal_id:deal.id,from_stage_id:mapStage(before),from_pipeline_id:before?Number(before.pipeline_id):null,to_stage_id:to,to_pipeline_id:Number(after.pipeline_id),user_id:users.has(Number(event.created_by))?Number(event.created_by):null,changed_at:new Date(Number(event.created_at)*1000).toISOString().slice(0,19).replace('T',' '),origin:'amo',external_event_id:'amo:'+event.id})}
 }return rows;
}
