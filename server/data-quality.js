import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
export function duplicateGroups(rows){
 const groups=new Map();
 for(const row of rows){const tokens=new Set();for(const email of String(row.email||'').toLowerCase().split(/[,;\s]+/)){if(/^[^@]+@[^@]+\.[^@]+$/.test(email))tokens.add('email:'+email)}for(const raw of String(row.phone||'').split(/[,;\n]+/)){let value=raw.replace(/\D/g,'');if(value.length===11&&value.startsWith('8'))value='7'+value.slice(1);if(value.length>=10&&value.length<=15)tokens.add('phone:'+value)}for(const token of tokens){const list=groups.get(token)||[];list.push({id:row.id,name:row.name});groups.set(token,list)}}
 return [...groups].filter(([,list])=>list.length>1).map(([match,records])=>({match,records})).sort((a,b)=>b.records.length-a.records.length||a.match.localeCompare(b.match));
}
export function registerDataQuality(app,db,{auth,admin,uploadDir}){
 app.get('/api/data-quality',auth,admin,async(req,res)=>{
  const kind=req.query.kind==='company'?'company':'contact',table=kind==='company'?'companies':'contacts';
  const rows=await db.prepare(`SELECT id,name,email,phone FROM ${table} WHERE deleted_at IS NULL ORDER BY id LIMIT 10001`).all();
  const groups=duplicateGroups(rows.slice(0,10000));
  const files=await db.prepare("SELECT id,filename,stored_name FROM attachments ORDER BY id LIMIT 1000").all(),missing=[];
  for(const file of files){if(!/^[a-zA-Z0-9_.-]+$/.test(file.stored_name)||file.stored_name.includes('..')||!existsSync(resolve(uploadDir,file.stored_name)))missing.push({id:file.id,filename:file.filename})}
  const summary=await db.prepare("SELECT (SELECT COUNT(*) FROM users WHERE disabled_at IS NULL) active_users,(SELECT COUNT(*) FROM users WHERE disabled_at IS NULL AND group_id IS NULL) users_without_group,(SELECT COUNT(*) FROM attachments) files,(SELECT COUNT(*) FROM mailboxes WHERE enabled=1) enabled_mailboxes,(SELECT COUNT(*) FROM mailboxes WHERE enabled=0) disabled_mailboxes,(SELECT COUNT(*) FROM emails WHERE deleted_at IS NULL) emails").get();
  const mailboxes=await db.prepare('SELECT id,email,name,enabled,last_sync_at,last_error FROM mailboxes ORDER BY id').all();
  res.json({kind,summary,mailboxes,duplicates:groups.slice(0,50).map(group=>({...group,total:group.records.length,records:group.records.slice(0,20)})),duplicate_groups:groups.length,records_checked:Math.min(rows.length,10000),records_truncated:rows.length>10000,files_checked:files.length,missing_files:missing,missing_files_truncated:Number(summary.files)>files.length});
 });
}
