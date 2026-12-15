// No remote API calls. Default mode is a PostgreSQL read-only transaction.
import pg from 'pg';
import {readDump,transform} from './amocrm-lib.mjs';
import {backfillStageHistory} from '../server/stage-history.js';
import {translate} from '../server/db.js';
const args=process.argv.slice(2),apply=args.includes('--apply'),dir=args[args.indexOf('--dir')+1];
if(!args.includes('--dir')||!dir||dir.startsWith('--')||!process.env.DATABASE_URL)throw Error('Укажите --dir с готовой выгрузкой и DATABASE_URL; --apply только после проверки отчёта и разрешения на перенос');
const client=new pg.Client({connectionString:process.env.DATABASE_URL,statement_timeout:30000});
await client.connect();
const db={prepare:sql=>({get:async(...values)=>(await client.query(translate(sql),values)).rows[0],all:async(...values)=>(await client.query(translate(sql),values)).rows,run:async(...values)=>({changes:(await client.query(translate(sql),values)).rowCount})})};
try{
 await client.query(apply?'BEGIN':'BEGIN READ ONLY');
 const users=await db.prepare('SELECT id,name,email FROM users').all(),stages=await db.prepare('SELECT * FROM stages').all();
 const dump=await readDump(dir),transformed=transform(dump,{users,stages});
 const report=await backfillStageHistory(db,transformed.rows.deal_stage_changes,{dryRun:!apply});
 await client.query(apply?'COMMIT':'ROLLBACK');console.log(JSON.stringify({mode:apply?'apply':'read-only',...report}));
}catch(error){await client.query('ROLLBACK');throw error}finally{await client.end()}
