// По каждому этапу берём первое подтверждённое посещение за год с полными 90 днями наблюдения.
// Одна и та же выборка для всех горизонтов сохраняет монотонность прогноза.
export async function forecast(db,pid){
 const stages=await db.prepare(`WITH observations AS (
   SELECT c.deal_id,c.to_stage_id stage_id,min(sqlite_ts(c.changed_at)) entered
   FROM deal_stage_changes c JOIN stages s ON s.id=c.to_stage_id JOIN deals d ON d.id=c.deal_id
   WHERE s.pipeline_id=? AND s.kind='active' AND d.deleted_at IS NULL AND c.origin IN ('native','amo')
     AND sqlite_ts(c.changed_at) BETWEEN (now() AT TIME ZONE 'UTC')-interval '455 days' AND (now() AT TIME ZONE 'UTC')-interval '90 days'
   GROUP BY c.deal_id,c.to_stage_id
 ), wins AS (
   SELECT o.deal_id,o.stage_id,o.entered,min(sqlite_ts(h.changed_at))-o.entered elapsed
   FROM observations o LEFT JOIN deal_stage_changes h ON h.deal_id=o.deal_id AND h.origin IN ('native','amo')
    AND h.to_stage_id IN (SELECT id FROM stages WHERE pipeline_id=? AND kind='won') AND sqlite_ts(h.changed_at)>=o.entered
   GROUP BY o.deal_id,o.stage_id,o.entered
 ), rates AS (
   SELECT stage_id,count(*) sample,count(*) FILTER(WHERE elapsed<=interval '30 days') w30,
    count(*) FILTER(WHERE elapsed<=interval '60 days') w60,count(*) FILTER(WHERE elapsed<=interval '90 days') w90
   FROM wins GROUP BY stage_id
 ), active AS (
   SELECT s.id,s.name,s.sort_order,count(*) n,sum(d.amount) amount FROM stages s JOIN deals d ON d.stage_id=s.id AND d.deleted_at IS NULL
   WHERE s.pipeline_id=? AND s.kind='active' GROUP BY s.id
 ) SELECT a.*,r.sample,r.w30,r.w60,r.w90 FROM active a LEFT JOIN rates r ON r.stage_id=a.id ORDER BY a.sort_order`).all(pid,pid,pid);
 return stages;
}

export async function staff(db,pid,bounds){
 // Задача или сделка была открыта хотя бы часть периода. Владелец и бюджет текущие.
 return db.prepare(`WITH period AS (SELECT ?::timestamp lo,?::timestamp hi,?::bigint pid),
 deals_in_scope AS (
  SELECT d.*,s.kind FROM deals d JOIN stages s ON s.id=d.stage_id CROSS JOIN period p
  WHERE d.deleted_at IS NULL AND (p.pid=0 OR s.pipeline_id=p.pid)
 ), work AS (
  SELECT d.owner_id,count(*) n,sum(d.amount) amount FROM deals_in_scope d CROSS JOIN period p
  WHERE sqlite_ts(d.created_at)<p.hi AND (d.kind='active' OR sqlite_ts(d.closed_at)>=p.lo) GROUP BY d.owner_id
 ), sales AS (
  SELECT d.owner_id,count(*) n,sum(d.amount) amount FROM deals_in_scope d CROSS JOIN period p
  WHERE d.kind='won' AND sqlite_ts(d.closed_at)>=p.lo AND sqlite_ts(d.closed_at)<p.hi GROUP BY d.owner_id
 ), notes_added AS (
  SELECT n.user_id,count(*) n FROM notes n JOIN deals_in_scope d ON n.deal_id=d.id CROSS JOIN period p
  WHERE sqlite_ts(n.created_at)>=p.lo AND sqlite_ts(n.created_at)<p.hi GROUP BY n.user_id
 ), task_stats AS (
  SELECT t.owner_id,count(*) n,count(*) FILTER(WHERE sqlite_ts(t.created_at)>=p.lo) added,
   count(*) FILTER(WHERE sqlite_ts(t.completed_at)<p.hi) completed,
   count(*) FILTER(WHERE sqlite_ts(t.completed_at)<p.hi AND trim(t.completion_result)<>'') results,
   count(*) FILTER(WHERE sqlite_ts(t.due_at)<least(p.hi,now() AT TIME ZONE 'UTC') AND
     (t.completed_at IS NULL OR sqlite_ts(t.completed_at)>sqlite_ts(t.due_at))) late
  FROM tasks t CROSS JOIN period p LEFT JOIN deals_in_scope d ON d.id=t.deal_id
  WHERE t.deleted_at IS NULL AND (d.id IS NOT NULL OR (p.pid=0 AND t.deal_id IS NULL))
   AND sqlite_ts(t.created_at)<p.hi AND (t.completed_at IS NULL OR sqlite_ts(t.completed_at)>=p.lo) GROUP BY t.owner_id
 )
 SELECT u.id,u.name,g.name team,w.n working,w.amount budget,n.n notes,t.n tasks,t.added,t.completed,t.results,t.late,s.n purchases,s.amount revenue
 FROM users u LEFT JOIN user_groups g ON g.id=u.group_id LEFT JOIN work w ON w.owner_id=u.id LEFT JOIN sales s ON s.owner_id=u.id
 LEFT JOIN notes_added n ON n.user_id=u.id LEFT JOIN task_stats t ON t.owner_id=u.id
 WHERE u.disabled_at IS NULL OR coalesce(w.n,n.n,t.n,s.n) IS NOT NULL ORDER BY u.name`).all(...bounds,pid);
}

export async function breakdown(db,req,pid,bounds){
 const deals=await db.prepare(`SELECT d.owner_id,u.name owner,s.name stage,s.id stage_id,count(*) n,sum(d.amount) amount
 FROM deals d JOIN stages s ON s.id=d.stage_id LEFT JOIN users u ON u.id=d.owner_id
 WHERE d.deleted_at IS NULL AND s.pipeline_id=? AND sqlite_ts(d.created_at)>=?::timestamp AND sqlite_ts(d.created_at)<?::timestamp
 GROUP BY d.owner_id,u.name,s.id`).all(pid,...bounds);
 const contacts=req.access.sql('contact','read','c');
 const people=await db.prepare(`SELECT u.name owner,c.owner_id,count(*) n FROM contacts c LEFT JOIN users u ON u.id=c.owner_id
 WHERE c.deleted_at IS NULL AND (${contacts.sql}) AND sqlite_ts(c.created_at)>=?::timestamp AND sqlite_ts(c.created_at)<?::timestamp
 GROUP BY c.owner_id,u.name`).all(...contacts.params,...bounds);
 const tasks=await db.prepare(`SELECT u.name owner,t.owner_id,t.task_type,count(*) n FROM tasks t
 JOIN deals d ON d.id=t.deal_id JOIN stages s ON s.id=d.stage_id LEFT JOIN users u ON u.id=t.owner_id
 WHERE d.deleted_at IS NULL AND t.deleted_at IS NULL AND s.pipeline_id=? AND sqlite_ts(t.created_at)>=?::timestamp AND sqlite_ts(t.created_at)<?::timestamp
 GROUP BY t.owner_id,u.name,t.task_type`).all(pid,...bounds);
 return {deals,contacts:people,tasks};
}
