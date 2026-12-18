import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const all={read:true,create:true,edit:true,delete:true,export:true};
const policy=(overrides={})=>({
  version:1,
  deal:{scope:'group',actions:{...all},stage_ids:overrides.stage_ids||[]},
  contact:{scope:'group',actions:{...all},stage_ids:[]},
  company:{scope:'group',actions:{...all},stage_ids:[]},
  task:{scope:'group',actions:{...all},stage_ids:[]},
  mail:{read:true,send:false,manage:false},
  files:{read:true,download:true,upload:false,delete:false},
});

test('saved access roles: group scope, stages, bulk atomicity, files and mail',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'opencrm-access-'));
  process.env.PGLITE_DIR=join(dir,'pg');
  process.env.UPLOAD_DIR=join(dir,'uploads');
  process.env.NODE_ENV='test';
  const {app,db}=await import('../server/index.js');
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base=`http://127.0.0.1:${server.address().port}/api`;
  let adminCookie='';
  const request=async(path,method='GET',body,cookie=adminCookie,status=200)=>{
    const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    const text=await response.text();
    assert.equal(response.status,status,`${method} ${path}: ${text}`);
    if(path==='/setup'&&response.headers.get('set-cookie'))adminCookie=response.headers.get('set-cookie').split(';')[0];
    if(!text)return null;
    try{return JSON.parse(text)}catch{return text}
  };
  const login=async(email,password)=>{
    const response=await fetch(base+'/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
    assert.equal(response.status,200,`login ${email}`);
    return response.headers.get('set-cookie').split(';')[0];
  };
  try{
    await request('/setup','POST',{name:'Admin',email:'admin@access.test',password:'admin-passphrase'});
    const pipeline=(await request('/pipelines'))[0];
    const stages=await request('/stages?pipeline_id='+pipeline.id);
    const allowedStage=stages[0].id,forbiddenStage=stages[1].id;
    const groupA=await request('/user-groups','POST',{name:'Group A'},undefined,201);
    const groupB=await request('/user-groups','POST',{name:'Group B'},undefined,201);
    const legacyRights={deal:{create:true,edit:true,delete:true,export:true},contact:{create:true,edit:true,delete:true,export:true},company:{create:true,edit:true,delete:true,export:true},task:{create:true,edit:true,delete:true,export:false}};
    const rights=legacyRights;
    const bob=await request('/users','POST',{name:'Bob',email:'bob@access.test',password:'bob-passphrase',role:'member',deal_access:'own',task_access:'own',contact_access:'own',company_access:'own',group_id:groupA.id,permissions:rights},undefined,201);
    const cara=await request('/users','POST',{name:'Cara',email:'cara@access.test',password:'cara-passphrase',role:'member',deal_access:'own',task_access:'own',contact_access:'own',company_access:'own',group_id:groupB.id,permissions:rights},undefined,201);
    const role=await request('/access-roles','POST',{name:'Group seller',policy:policy({stage_ids:[allowedStage]})},undefined,201);
    assert.equal(role.version,1);
    assert.deepEqual(role.policy.deal.stage_ids,[allowedStage]);
    const alan=await request('/users','POST',{name:'Alan',email:'alan@access.test',password:'alan-passphrase',role:'member',group_id:groupA.id,access_role_id:role.id,permissions:rights},undefined,201);
    assert.equal(alan.access_role_id,role.id);
    const alanCookie=await login('alan@access.test','alan-passphrase');
    const bobCookie=await login('bob@access.test','bob-passphrase');

    const createDeal=async(name,stage,owner)=>(await request('/deals','POST',{name,stage_id:stage,owner_id:owner},undefined,201)).id;
    const bobDeal=await createDeal('Bob allowed stage',allowedStage,bob.id);
    const bobForbidden=await createDeal('Bob forbidden stage',forbiddenStage,bob.id);
    const caraDeal=await createDeal('Cara deal',allowedStage,cara.id);
    const unassigned=await createDeal('Unassigned deal',allowedStage,bob.id);
    await request('/deals/'+unassigned,'PATCH',{owner_id:null});

    // The role overrides the legacy fields and returns effective rights to the employee.
    const me=await request('/me','GET',undefined,alanCookie);
    assert.equal(me.access.deal.scope,'group');
    assert.deepEqual(me.access.deal.stage_ids,[allowedStage]);
    const list=(await request('/deals?pipeline_id='+pipeline.id,'GET',undefined,alanCookie)).map(deal=>deal.id);
    assert.ok(list.includes(bobDeal));
    assert.ok(!list.includes(bobForbidden),'a deal on a forbidden stage is hidden');
    assert.ok(!list.includes(caraDeal),'a deal of another group is hidden');
    assert.ok(!list.includes(unassigned),'a deal without an owner does not belong to the group');
    await request('/deals/'+bobForbidden,'GET',undefined,alanCookie,403);
    await request('/deals/'+caraDeal,'GET',undefined,alanCookie,403);
    assert.ok((await request('/search?q=Bob','GET',undefined,alanCookie)).deals.every(item=>item.id!==bobForbidden));
    // Creating and reassigning stay inside the scope; the target stage must be allowed.
    await request('/deals','POST',{name:'Wrong stage',stage_id:forbiddenStage,owner_id:bob.id},alanCookie,403);
    await request('/deals','POST',{name:'Wrong group',stage_id:allowedStage,owner_id:cara.id},alanCookie,403);
    const alanDeal=await request('/deals','POST',{name:'Alan created',stage_id:allowedStage,owner_id:bob.id},alanCookie,201);
    assert.ok(alanDeal.id);
    await request('/deals/'+bobDeal,'PATCH',{stage_id:forbiddenStage},alanCookie,403);
    await request('/deals/'+bobDeal,'PATCH',{owner_id:cara.id},alanCookie,403);
    // A mixed bulk operation is refused whole, not partially applied.
    await request('/deals/bulk','POST',{ids:[bobDeal,caraDeal],action:'tags',mode:'add',tags:'secret'},alanCookie,403);
    assert.equal((await db.prepare('SELECT tags FROM deals WHERE id=?').get(bobDeal)).tags,'');
    await request('/deals/bulk','POST',{ids:[bobDeal,caraDeal],action:'delete'},alanCookie,403);
    assert.equal((await db.prepare('SELECT deleted_at FROM deals WHERE id=?').get(bobDeal)).deleted_at,null);
    // Files inherit the parent deal and add their own action checks.
    const upload=async(cookie,deal)=>{
      const response=await fetch(`${base}/attachments/deal/${deal}`,{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/octet-stream','x-file-name':encodeURIComponent('brief.txt'),'x-file-type':'text/plain'},body:Buffer.from('hello')});
      assert.equal(response.status,201,`upload to ${deal}`);
      return (await response.json()).id;
    };
    const bobFile=await upload(adminCookie,bobDeal);
    const caraFile=await upload(adminCookie,caraDeal);
    const download=async(cookie,id)=>fetch(`${base}/attachments/${id}/download`,{headers:{Cookie:cookie}});
    assert.equal((await download(alanCookie,bobFile)).status,200,'a download inside the role scope');
    assert.equal((await download(alanCookie,caraFile)).status,403,'a file of another group');
    const deniedUpload=await fetch(`${base}/attachments/deal/${bobDeal}`,{method:'POST',headers:{Cookie:alanCookie,'Content-Type':'application/octet-stream','x-file-name':'no.txt'},body:Buffer.from('x')});
    assert.equal(deniedUpload.status,403,'the role does not allow uploads');
    const files=await request('/files','GET',undefined,alanCookie);
    assert.ok(files.items.some(item=>item.id===bobFile));
    assert.ok(!files.items.some(item=>item.id===caraFile));
    // Mail: read is separate from send; an unlinked letter needs explicit mailbox access.
    const mailbox=(await db.prepare("INSERT INTO mailboxes (email,name,auth_type) VALUES ('sales@access.test','Sales','password') RETURNING id").get()).id;
    await db.prepare('INSERT INTO mailbox_users (mailbox_id,user_id) VALUES (?,?)').run(mailbox,alan.id);
    const email=async(messageId,dealId,subject)=>db.prepare("INSERT INTO emails (mailbox_id,deal_id,direction,message_id,from_address,subject,sent_at) VALUES (?,?,'incoming',?,'client@example.test',?,'2026-12-01 10:00:00')").run(mailbox,dealId,messageId,subject);
    await email('<bob@access.test>',bobDeal,'Bob letter');
    await email('<cara@access.test>',caraDeal,'Cara letter');
    await email('<free@access.test>',null,'Unlinked letter');
    const letters=(await request('/mail/emails?folder=all','GET',undefined,alanCookie)).items.map(item=>item.subject);
    assert.ok(letters.includes('Bob letter'));
    assert.ok(!letters.includes('Cara letter'));
    assert.ok(letters.includes('Unlinked letter'),'explicit mailbox access opens unlinked mail for a saved role');
    await request('/mail/send','POST',{mailbox_id:mailbox,to:['client@example.test'],subject:'No',text:'No'},alanCookie,403);
    // A role that is still assigned cannot be deleted; an update bumps its version.
    await request('/access-roles/'+role.id,'DELETE',undefined,adminCookie,409);
    const updated=await request('/access-roles/'+role.id,'PATCH',{name:'Group seller v2'},undefined,200);
    assert.equal(updated.version,2);
    // Changing the owner's group closes access immediately.
    await request('/users/'+bob.id,'PATCH',{name:'Bob',email:'bob@access.test',role:'member',deal_access:'own',task_access:'own',contact_access:'own',company_access:'own',group_id:groupB.id,permissions:rights},undefined,200);
    await request('/deals/'+bobDeal,'GET',undefined,alanCookie,403);
    // The legacy employee still works without a saved role (own deals only).
    const own=(await request('/deals?pipeline_id='+pipeline.id,'GET',undefined,bobCookie)).map(deal=>deal.id);
    assert.ok(own.includes(bobDeal));
    assert.ok(!own.includes(caraDeal));
    // The assigned role's effective rights are included in the administrator's user list.
    const adminUsers=await request('/users');
    assert.equal(adminUsers.find(user=>user.id===alan.id).access.deal.scope,'group');
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await db.close();
    rmSync(dir,{recursive:true,force:true});
  }
});
