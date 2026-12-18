import {lookup} from 'node:dns/promises';
import https from 'node:https';
import {isIP} from 'node:net';
import {createHash,randomBytes} from 'node:crypto';
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status})};
export const maxMedia=10*1024*1024;
export function mediaUrl(value){
 let url;try{url=new URL(value)}catch{fail('Некорректная ссылка вложения')}
 if(url.protocol!=='https:'||url.hostname!=='store.wazzup24.com'||url.port&&url.port!=='443'||url.username||url.password)fail('Источник вложения не разрешён');
 return url;
}
const publicIp=ip=>{
 if(isIP(ip)!==4)return false;const [a,b,c]=ip.split('.').map(Number);
 return !(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===0||b===168||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
};
export async function downloadMedia(value){
 const url=mediaUrl(value),addresses=await lookup(url.hostname,{all:true,family:4});
 if(!addresses.length||addresses.some(item=>!publicIp(item.address)))fail('Адрес вложения не разрешён');
 return new Promise((resolve,reject)=>{
  const request=https.get(url,{lookup:(_host,opts,done)=>opts.all?done(null,[{address:addresses[0].address,family:4}]):done(null,addresses[0].address,4),timeout:15000},response=>{
   if(response.statusCode!==200){response.resume();reject(Object.assign(Error('Не удалось скачать вложение: HTTP '+response.statusCode),{status:502}));return}
   if(Number(response.headers['content-length'])>maxMedia){response.destroy();reject(Object.assign(Error('Вложение больше 10 МБ'),{status:413}));return}
   const chunks=[];let size=0;response.on('data',part=>{size+=part.length;if(size>maxMedia){response.destroy(Object.assign(Error('Вложение больше 10 МБ'),{status:413}));return}chunks.push(part)});response.on('end',()=>resolve(Buffer.concat(chunks)));response.on('error',reject);
  });const timer=setTimeout(()=>request.destroy(Error('Истекло время скачивания')),15000);request.on('close',()=>clearTimeout(timer));request.on('timeout',()=>request.destroy(Error('Истекло время скачивания')));request.on('error',reject);
 });
}
export async function initMedia(db){await db.exec(`CREATE TABLE IF NOT EXISTS plugin_wazzup_media(message_id BIGINT PRIMARY KEY REFERENCES plugin_wazzup_messages(id) ON DELETE CASCADE,source_uri TEXT NOT NULL DEFAULT '',filename TEXT NOT NULL,content_base64 TEXT NOT NULL DEFAULT '',size BIGINT NOT NULL DEFAULT 0,sha256 TEXT NOT NULL DEFAULT '',token_hash TEXT UNIQUE,expires_at BIGINT NOT NULL DEFAULT 0)`)}
export const digest=value=>createHash('sha256').update(value).digest('hex');
export const filename=value=>String(value||'attachment').replace(/[\/\x00-\x1f\x7f]/g,'_').slice(0,180)||'attachment';
export async function storeMedia(db,messageId,body,{sourceUri='',name='attachment',publish=false}={}){
 if(body&&(!Buffer.isBuffer(body)||body.length>maxMedia))fail('Вложение до 10 МБ',413);
 // The lock prevents concurrent uploads from exceeding the account quota.
 await db.prepare('LOCK TABLE plugin_wazzup_media IN SHARE ROW EXCLUSIVE MODE').run();
 const used=Number((await db.prepare('SELECT COALESCE(SUM(size),0) n FROM plugin_wazzup_media WHERE message_id<>?').get(messageId)).n);
 if(body&&used+body.length>250*1024*1024)fail('Хранилище мессенджера заполнено (250 МБ)',413);
 const token=publish?randomBytes(32).toString('hex'):null;
 await db.prepare('INSERT INTO plugin_wazzup_media(message_id,source_uri,filename,content_base64,size,sha256,token_hash,expires_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(message_id) DO UPDATE SET content_base64=excluded.content_base64,size=excluded.size,sha256=excluded.sha256').run(messageId,sourceUri,filename(name),body?.toString('base64')||'',body?.length||0,body?digest(body):'',token?digest(token):null,token?Date.now()+48*3600e3:0);
 return token;
}
export function parseUpload(input){
 if(!input||typeof input.content!=='string'||input.content.length>14*1024*1024||typeof input.filename!=='string')fail('Некорректное вложение');
 const bytes=Buffer.from(input.content,'base64');if(!bytes.length||bytes.length>maxMedia||bytes.toString('base64')!==input.content)fail('Вложение до 10 МБ');
 return {bytes,name:filename(input.filename)};
}
export function mediaResponse(res,row){
 res.set({'Content-Type':'application/octet-stream','X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(row.filename)}).send(Buffer.from(row.content_base64,'base64'));
}
