// Серверная выборка архива. Права на сделку и связанные объекты передаются в view и scope.
export async function dealPage(db,view,scope,uid,zone,body){
  const {filter:f,kind,pipeline,sort,search}=body;
  const args=[...view.params,...scope.params],conditions=[];
  const add=(sql,...values)=>{conditions.push(sql);args.push(...values)};
  if(pipeline)add('pipeline_id=?',pipeline);
  if(kind==='closed')add("kind IN ('won','lost')");
  else if(kind!=='all')add('kind=?',kind);
  if(f.preset==='mine')add('owner_id=?',uid);
  if(f.preset==='overdue')add('overdue_tasks_count>0');
  if(f.preset==='noTasks')add('open_tasks_count=0');
  if(f.owner){
    const ids=f.owner.split(',');
    add('(owner_id=ANY(?::bigint[])'+(ids.includes('none')?' OR owner_id IS NULL':'')+')',ids.filter(k=>k!=='none').map(Number));
  }
  if(f.stageIds.length)add('stage_id=ANY(?::bigint[])',f.stageIds);
  if(f.amountFrom)add('amount>=?',Number(f.amountFrom));
  if(f.amountTo)add('amount<=?',Number(f.amountTo));
  for(const [k,col] of [['closed','closed_at'],['created','created_at']]){
    for(const [side,op] of [['From','>='],['To','<=']]){
      if(f[k+side])add(`(sqlite_ts(${col}) AT TIME ZONE 'UTC' AT TIME ZONE ?)::date ${op} ?::date`,zone,f[k+side]);
    }
  }
  if(search)add("position(lower(?) in lower(concat_ws(' ',name,company_name,contact_names,source,tags)))>0",search);
  for(const key of ['name','source'])if(f[key])add('position(lower(?) in lower('+key+'))>0',f[key]);
  const tokens="regexp_split_to_array(lower(trim(tags)), '[[:space:]]*,[[:space:]]*')";
  const list=s=>s.split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(f.tag&&['all','any'].includes(f.tagMode))add(tokens+(f.tagMode==='all'?' @> ':' && ')+'?::text[]',list(f.tag));
  else if(f.tag)add('position(lower(?) in lower(tags))>0',f.tag);
  if(f.excludeTags)add('NOT ('+tokens+' && ?::text[])',list(f.excludeTags));
  for(const rule of [{field:f.field,mode:f.fieldMode,value:f.fieldValue},...(f.fieldRules||[])]){
    if(!rule.field)continue;
    const col="trim(coalesce(custom_values::jsonb->>?::text,''))";
    if(rule.mode==='empty')add(col+"=''",rule.field);
    else if(rule.mode==='filled')add(col+"<>''",rule.field);
    else if(rule.mode==='equals')add("lower("+col+")=lower(?)",rule.field,rule.value?.trim()||'');
    else add(col+"<>'' AND position(lower(?) in lower("+col+"))>0",rule.field,rule.value||'',rule.field);
  }
  const columns=new Map(Object.entries({name:'name',company:'company_name',contact:'contact_name',stage:'stage_name',amount:'amount',owner:'owner_name',pipeline:'pipeline_name',created:'created_at',updated:'updated_at',source:'source',tags:'tags',loss_reason:'loss_reason',closed_at:'closed_at',next_task_at:'next_task_at'}));
  const field=/^field:([0-9]{1,15})$/.exec(sort?.key||'');
  const order=field?"custom_values::jsonb->>'"+field[1]+"'":columns.get(sort?.key)||'updated_at';
  const dir=sort?.direction==='asc'?'ASC':'DESC';
  const offset=Math.max(0,Math.min(100000,parseInt(body.page,10)||0))*100;
  const rows=await db.prepare(`SELECT v.*,count(*) OVER() total_count,sum(amount) OVER() total_amount FROM
    (${view.sql} WHERE d.deleted_at IS NULL AND (${scope.sql})) v WHERE ${conditions.join(' AND ')||'TRUE'}
    ORDER BY ${order} ${dir} NULLS LAST,id ${dir} LIMIT 100 OFFSET ?`).all(...args,offset);
  return {rows,count:Number(rows[0]?.total_count||0),amount:Number(rows[0]?.total_amount||0)};
}
