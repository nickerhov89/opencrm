// Account calendar boundaries, returned as UTC text for the existing timestamp columns.
export async function accountRange(db,from,to,{inclusiveEnd=false}={}){
 const zone=(await db.prepare("SELECT value FROM app_settings WHERE key='time_zone'").get())?.value||'Europe/Moscow';
 const row=await db.prepare(`SELECT to_char(timezone('UTC',?::date::timestamp AT TIME ZONE ?),'YYYY-MM-DD HH24:MI:SS') start_at,to_char(timezone('UTC',(?::date+?::int)::timestamp AT TIME ZONE ?),'YYYY-MM-DD HH24:MI:SS') end_at`).get(from,zone,to,inclusiveEnd?1:0,zone);
 return [row.start_at,row.end_at];
}
