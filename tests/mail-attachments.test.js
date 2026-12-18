import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadAttachment,mailHooks} from '../server/mail.js';
test('IMAP attachment: exact message identity, part, byte limit and stored bytes',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'mail-files-')),old=mailHooks.imapClient;let downloads=0,stored;
 const db={prepare:sql=>({get:async()=>({id:1,email:'crm@example.test',auth_type:'password',imap_host:'imap.example.test',imap_port:993,username:'crm',secret:'sealed'}),run:async(...values)=>{stored=values;return {changes:1}}})};
 let id='<correct@example.test>';
 mailHooks.imapClient=async()=>({mailbox:{uidValidity:7n},async connect(){},async getMailboxLock(){return {release(){}}},async fetchOne(){return {envelope:{messageId:id},bodyStructure:{part:'2',disposition:'attachment',dispositionParameters:{filename:'Документ.txt'},type:'text/plain'}}},async download(uid,part){downloads++;assert.equal(uid,'42');assert.equal(part,'2');return {content:Readable.from([Buffer.from('exact bytes')])}},async logout(){}});
 const email={mailbox_id:1,folder:'INBOX',uid:42,uidvalidity:'7',message_id:id},file={id:1,filename:'Документ.txt',part_id:'2',mime_type:'text/plain',byte_size:11};
 try{const result=await loadAttachment(db,{open:()=>({password:'fictional'})},email,file,{storageDir:dir});assert.equal(result.bytes.toString(),'exact bytes');assert.ok(stored[0].startsWith('mail-'));assert.equal(stored[1].length,64);
  const cached=await loadAttachment(db,{},email,{...file,storage_key:stored[0]},{storageDir:dir});assert.equal(cached.bytes.toString(),'exact bytes');assert.equal(downloads,1);
  id='<wrong@example.test>';await assert.rejects(loadAttachment(db,{open:()=>({password:'fictional'})},email,{...file,id:2},{storageDir:dir}),/Идентификатор/);assert.equal(downloads,1);
 }finally{mailHooks.imapClient=old;rmSync(dir,{recursive:true,force:true})}
});
