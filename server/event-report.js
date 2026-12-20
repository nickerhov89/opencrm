export async function eventReport(db,req,pid,bounds,taskScope){
  const q=req.query;
  const size=[25,50,100,200].includes(Number(q.size))?Number(q.size):100;
  const offset=Math.min(100000,Math.max(0,parseInt(q.eventPage,10)||0))*size;
  const args=[];
  let sql;
  if(q.entity==='contact'||q.entity==='company'){
    const contact=q.entity==='contact',scope=req.access.sql(q.entity,'read','e');
    sql=`SELECT a.id::text id,a.event,a.created_at,a.user_id,e.name deal_name,NULL::bigint deal_id,e.id entity_id,
      NULL::text before_stage,NULL::text after_stage FROM entity_activity a
      JOIN ${contact?'contacts':'companies'} e ON e.id=a.entity_id
      WHERE a.entity_type=? AND e.deleted_at IS NULL AND (${scope.sql})`;
    args.push(q.entity,...scope.params);
  }else if(q.entity==='task'){
    sql=`SELECT t.id||ev.kind id,ev.kind||' · '||t.title AS event,ev.at_time created_at,ev.actor user_id,
      t.title deal_name,t.deal_id,t.id entity_id,t.completed_at,concat_ws(' ',d.name,c.name,co.name) related_name,NULL::text before_stage,NULL::text after_stage
      FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN stages s ON s.id=d.stage_id
      LEFT JOIN contacts c ON c.id=t.contact_id AND c.deleted_at IS NULL LEFT JOIN companies co ON co.id=t.company_id AND co.deleted_at IS NULL
      CROSS JOIN LATERAL (VALUES ('Создана',t.created_at,t.created_by),('Завершена',t.completed_at,t.completed_by)) ev(kind,at_time,actor)
      WHERE t.deleted_at IS NULL AND d.deleted_at IS NULL AND (s.pipeline_id=? OR t.deal_id IS NULL) AND (${taskScope.sql})`;
    args.push(pid,...taskScope.params);
    if(q.eventType==='created')sql+=" AND ev.kind='Создана'";
    if(q.eventType==='completed')sql+=" AND ev.kind='Завершена'";
  }else{
    sql=`SELECT a.id::text id,a.event,a.created_at,a.user_id,d.name deal_name,a.deal_id,NULL::bigint entity_id,
      src.name before_stage,dst.name after_stage FROM activity a JOIN deals d ON d.id=a.deal_id JOIN stages s ON s.id=d.stage_id
      LEFT JOIN deal_stage_changes h ON h.deal_id=a.deal_id AND h.from_stage_id IS NOT NULL
        AND (h.id=a.stage_change_id OR (a.amo_event_id IS NOT NULL AND a.stage_change_id IS NULL AND h.external_event_id='amo:'||a.amo_event_id))
      LEFT JOIN stages src ON src.id=h.from_stage_id LEFT JOIN stages dst ON dst.id=h.to_stage_id
      WHERE d.deleted_at IS NULL AND coalesce(h.from_pipeline_id,s.pipeline_id)=? ${q.eventType==='transition'?'AND h.id IS NOT NULL':''}`;
    args.push(pid);
  }
  const where=['sqlite_ts(a.created_at)>=?::timestamp','sqlite_ts(a.created_at)<?::timestamp'];
  args.push(...bounds);
  if(Number.isSafeInteger(Number(q.author))&&Number(q.author)>0){where.push('a.user_id=?');args.push(Number(q.author))}
  const number=typeof q.eventSearch==='string' && /^#([0-9]{1,19})$/.exec(q.eventSearch.trim());
  if(number){
    where.push((['task','contact','company'].includes(q.entity)?'a.entity_id':'a.deal_id')+'::text=?');
    args.push(number[1]);
  }else if(typeof q.eventSearch==='string'&&q.eventSearch.trim()){
    where.push(`position(lower(?) in lower(concat_ws(' ',a.event,a.deal_name,a.before_stage,a.after_stage,u.name${q.entity==='task'?',a.related_name':''})))>0`);
    args.push(q.eventSearch.trim().slice(0,150));
  }
  const rows=await db.prepare(`SELECT a.*,u.name author,count(*) OVER() AS event_count FROM (${sql}) a LEFT JOIN users u ON u.id=a.user_id
    WHERE ${where.join(' AND ')} ORDER BY sqlite_ts(a.created_at) DESC,a.id DESC LIMIT ? OFFSET ?`).all(...args,size+1,offset);
  return {totalEvents:Number(rows[0]?.event_count||0),events:rows.slice(0,size).map(({event_count,...event})=>event),moreEvents:rows.length>size};
}
