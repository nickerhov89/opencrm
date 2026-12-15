export async function backfillStageHistory(db,rows,{dryRun=true}={}){
 const report={inserted:0,matched:0,existing:0,skipped:0},seen=new Set();
 for(const row of rows){
  if(!row.external_event_id||seen.has(row.external_event_id)){report.skipped++;continue}seen.add(row.external_event_id);
  if(!await db.prepare('SELECT id FROM deals WHERE id=?').get(row.deal_id)||!await db.prepare('SELECT id FROM stages WHERE id=? AND pipeline_id=?').get(row.to_stage_id,row.to_pipeline_id)){report.skipped++;continue}
  if(await db.prepare('SELECT id FROM deal_stage_changes WHERE external_event_id=?').get(row.external_event_id)){report.existing++;continue}
  const match=await db.prepare("SELECT id FROM deal_stage_changes WHERE deal_id=? AND from_stage_id IS ? AND to_stage_id=? AND changed_at=? AND origin='unknown' ORDER BY id LIMIT 1").get(row.deal_id,row.from_stage_id,row.to_stage_id,row.changed_at);
  if(match){report.matched++;if(!dryRun)await db.prepare('UPDATE deal_stage_changes SET origin=?,external_event_id=? WHERE id=?').run(row.origin,row.external_event_id,match.id)}
  else {report.inserted++;if(!dryRun)await db.prepare('INSERT INTO deal_stage_changes(deal_id,from_stage_id,from_pipeline_id,to_stage_id,to_pipeline_id,user_id,changed_at,origin,external_event_id) VALUES (?,?,?,?,?,?,?,?,?)').run(row.deal_id,row.from_stage_id,row.from_pipeline_id,row.to_stage_id,row.to_pipeline_id,row.user_id,row.changed_at,row.origin,row.external_event_id)}
  if(!dryRun&&row.origin==='inferred'&&row.from_stage_id==null)await db.prepare("DELETE FROM deal_stage_changes WHERE deal_id=? AND from_stage_id IS NULL AND origin='unknown'").run(row.deal_id);
 }return report;
}
