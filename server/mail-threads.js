// Union message references, including missing parents. A late parent merges the same components.
const ids=value=>[].concat(value||[]).flatMap(entry=>String(entry).match(/<[^<>\s]{1,500}>/g)||[]);
export async function assignThread(db,email){
 return db.transaction(async()=>{
  await db.prepare('LOCK TABLE email_thread_members IN SHARE ROW EXCLUSIVE MODE').run();
  const key=String(email.mailbox_id??'detached');let refs=[];try{refs=JSON.parse(email.references_json||'[]')}catch{}
  const members=[...new Set(ids([email.message_id,email.in_reply_to,...refs]))].slice(0,52);
  if(!members.length){await db.prepare('UPDATE emails SET thread_id=? WHERE id=?').run('local:'+email.id,email.id);return;}
  const existing=await db.prepare(`SELECT root_id FROM email_thread_members WHERE mailbox_key=? AND message_id IN (${members.map(()=>'?').join(',')})`).all(key,...members);
  const roots=[...new Set(existing.map(row=>row.root_id))],root=[...roots,...members].sort()[0];
  for(const old of roots){if(old===root)continue;await db.prepare('UPDATE email_thread_members SET root_id=? WHERE mailbox_key=? AND root_id=?').run(root,key,old);await db.prepare('UPDATE emails SET thread_id=? WHERE mailbox_id IS ? AND thread_id=?').run(root,email.mailbox_id,old)}
  for(const message of members)await db.prepare('INSERT INTO email_thread_members(mailbox_key,message_id,root_id) VALUES (?,?,?) ON CONFLICT(mailbox_key,message_id) DO UPDATE SET root_id=excluded.root_id').run(key,message,root);
  await db.prepare('UPDATE emails SET thread_id=? WHERE id=?').run(root,email.id);
 })();
}
export async function ensureThreads(db){
 for(;;){const rows=await db.prepare("SELECT id,mailbox_id,message_id,in_reply_to,references_json FROM emails WHERE thread_id='' ORDER BY id LIMIT 250").all();if(!rows.length)return;for(const row of rows)await assignThread(db,row)}
}
