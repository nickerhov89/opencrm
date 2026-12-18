// Все даты в UTC, границы периода уже пересчитаны из часового пояса аккаунта.
export async function taskReport(db,scope,pid,bounds,query,zone){
  const group=new Map([['type','task_type'],['created','created_day'],['closed','closed_day']]).get(query.group)||'employee';
  const metric=['added','done','late','result','overdue'].includes(query.metric)?query.metric:null;
  const args=[zone,zone,...scope.params,pid,...bounds];
  const base=`WITH accessible AS (
    SELECT t.id,t.title,t.task_type,t.deal_id,d.name deal_name,
      coalesce(u.name||' (#'||u.id||')','Без ответственного') employee,
      sqlite_ts(t.created_at) created,sqlite_ts(t.due_at) due,sqlite_ts(t.completed_at) closed,t.completion_result,
      to_char(sqlite_ts(t.created_at) AT TIME ZONE 'UTC' AT TIME ZONE ?, 'YYYY-MM-DD') created_day,
      coalesce(to_char(sqlite_ts(t.completed_at) AT TIME ZONE 'UTC' AT TIME ZONE ?, 'YYYY-MM-DD'),'Не завершены') closed_day
    FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN stages s ON s.id=d.stage_id
      LEFT JOIN contacts c ON c.id=t.contact_id AND c.deleted_at IS NULL
      LEFT JOIN companies co ON co.id=t.company_id AND co.deleted_at IS NULL LEFT JOIN users u ON u.id=t.owner_id
    WHERE t.deleted_at IS NULL AND d.deleted_at IS NULL AND (${scope.sql}) AND (s.pipeline_id=? OR t.deal_id IS NULL)
  ), flags AS (
    SELECT *,created>=lo AND created<hi added,closed>=lo AND closed<hi done,
      closed>=lo AND closed<hi AND closed>due late,
      closed>=lo AND closed<hi AND trim(completion_result)<>'' result,
      due>=lo AND due<hi AND due<timezone('UTC',now()) AND closed IS NULL overdue
    FROM accessible CROSS JOIN (SELECT ?::timestamp lo,?::timestamp hi) period
  ) `;
  if(metric){
    const page=Math.min(100000,Math.max(0,parseInt(query.page,10)||0));
    const rows=await db.prepare(base+`SELECT id,title,employee,deal_id,deal_name,completion_result,
      to_char(due,'YYYY-MM-DD HH24:MI:SS') due_at,to_char(closed,'YYYY-MM-DD HH24:MI:SS') completed_at
      FROM flags WHERE ${metric} AND ${group}=? AND (deal_id IS NULL)=? ORDER BY id DESC LIMIT 51 OFFSET ?`)
      .all(...args,String(query.label||''),query.free==='1',page*50);
    return {items:rows.slice(0,50),more:rows.length>50};
  }
  const rows=await db.prepare(base+`SELECT ${group} label,deal_id IS NULL free,
    count(*) FILTER(WHERE added) added,count(*) FILTER(WHERE done) done,count(*) FILTER(WHERE late) late,
    count(*) FILTER(WHERE result) result,count(*) FILTER(WHERE overdue) overdue
    FROM flags WHERE added OR done OR overdue GROUP BY 1,2 ORDER BY 2,1`).all(...args);
  return {rows};
}
