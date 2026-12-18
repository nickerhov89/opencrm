import {reconcileHistory} from '../server/reconcile-history.js';
// No remote API calls. Default mode is a PostgreSQL read-only transaction.
import pg from 'pg';
import {readDump,transform} from './amocrm-lib.mjs';
import {readFile} from 'node:fs/promises';
import {backfillStageHistory,stageHistoryRows} from '../server/stage-history.js';
import {translate} from '../server/db.js';
pg.types.setTypeParser(20,value=>Number(value));
const args=process.argv.slice(2),apply=args.includes('--apply'),dir=args[args.indexOf('--dir')+1];
const eventsFile=args.includes('--events-file')?args[args.indexOf('--events-file')+1]:null;
if(args.includes('--reconcile')&&(!eventsFile||eventsFile.startsWith('--')))throw Error('Для сверки нужен --events-file с полным журналом переходов');
if(!eventsFile&&!args.includes('--dir')||!eventsFile&&(!dir||dir.startsWith('--'))||!process.env.DATABASE_URL)throw Error('Укажите --dir с готовой выгрузкой и DATABASE_URL; --apply только после проверки отчёта и разрешения на перенос');
const client=new pg.Client({connectionString:process.env.DATABASE_URL,statement_timeout:30000});
await client.connect();
const db={prepare:sql=>({get:async(...values)=>(await client.query(translate(sql),values)).rows[0],all:async(...values)=>(await client.query(translate(sql),values)).rows,run:async(...values)=>({changes:(await client.query(translate(sql),values)).rowCount})})};
try{
 await client.query(apply?'BEGIN':'BEGIN READ ONLY');
 const users=await db.prepare('SELECT id,name,email FROM users').all(),stages=await db.prepare('SELECT * FROM stages').all();
 const rows=eventsFile?stageHistoryRows(JSON.parse(await readFile(eventsFile,'utf8')).filter(e=>e.type==='lead_status_changed'),{users,stages,userIds:users.map(u=>u.id),deals:await db.prepare('SELECT id,stage_id,created_at FROM deals').all(),links:await db.prepare("SELECT entity_type,amo_id,opencrm_id FROM amocrm_sync_links WHERE entity_type='deal'").all()}):transform(await readDump(dir),{users,stages}).rows.deal_stage_changes;
 const report=args.includes('--reconcile')?await reconcileHistory(client,rows,apply):await backfillStageHistory(db,rows,{dryRun:!apply});
 await client.query(apply?'COMMIT':'ROLLBACK');console.log(JSON.stringify({mode:apply?'apply':'read-only',...report}));
}catch(error){await client.query('ROLLBACK');throw error}finally{await client.end()}
