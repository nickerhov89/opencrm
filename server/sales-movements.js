// Сводка и расшифровка используют один набор событий и один период в зоне аккаунта.
export async function salesMovements(db,pipeline,bounds,query){
  const args=[pipeline,...bounds];
  const where=['c.from_pipeline_id=?','c.changed_at::timestamp>=?::timestamp','c.changed_at::timestamp<?::timestamp',
    "c.origin IN ('native','amo')",'d.deleted_at IS NULL','c.from_stage_id IS NOT NULL'];
  for(const [key,column] of Object.entries({start:'c.from_stage_id',end:'c.to_stage_id',owner:'d.owner_id',actor:'c.user_id'})){
    if(!query[key])continue;
    if(query[key]==='none'&&['actor','owner'].includes(key))where.push(column+' IS NULL');
    else {where.push(column+'=?');args.push(Number(query[key]))}
  }
  if(query.tag){where.push("position(lower(?) in lower(d.tags))>0");args.push(query.tag)}
  if(query.field){
    const exists="SELECT 1 FROM custom_field_values v JOIN custom_fields cf ON cf.id=v.field_id AND cf.entity_type='deal' WHERE v.entity_id=d.id AND v.field_id=? AND trim(v.value)<>''";
    args.push(Number(query.field));
    if(query.empty==='1')where.push('NOT EXISTS ('+exists+')');
    else {where.push('EXISTS ('+exists+' AND position(lower(?) in lower(v.value))>0)');args.push(query.value||'')}
  }
  const base=`FROM deal_stage_changes c JOIN deals d ON d.id=c.deal_id
    JOIN stages src ON src.id=c.from_stage_id JOIN stages dest ON dest.id=c.to_stage_id
    LEFT JOIN users actor ON actor.id=c.user_id LEFT JOIN users owner ON owner.id=d.owner_id
    WHERE ${where.join(' AND ')}`;
  const totals=await db.prepare('SELECT count(*) events,count(distinct c.deal_id) deals '+base).get(...args);
  const pairs=await db.prepare(`SELECT src.id start_id,src.name start_name,dest.id end_id,dest.name end_name,
    count(*) events,count(distinct c.deal_id) deals ${base}
    GROUP BY src.id,dest.id ORDER BY src.sort_order,dest.sort_order,src.id,dest.id`).all(...args);
  const items=await db.prepare(`SELECT c.id,c.deal_id,d.name,c.changed_at,src.name start_name,dest.name end_name,
    actor.name author,owner.name owner ${base} ORDER BY c.changed_at DESC,c.id DESC LIMIT 50 OFFSET ?`).all(...args,Number(query.page||0)*50);
  return {...totals,pairs,items};
}
