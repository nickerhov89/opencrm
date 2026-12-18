// Client-side mirror of the effective access policy returned by /api/me and /api/login.
// The server always enforces the same rules; these helpers only hide unavailable actions.
export const accessResources=['deal','contact','company','task'];
export const accessActions=['read','create','edit','delete','export'];
export const accessScopes=['none','own','group','all'];
const scopeLabel={none:'Нет доступа',own:'Только свои',group:'Своей группы',all:'Все'};
const actionLabel={read:'Просмотр',create:'Создание',edit:'Правка',delete:'Удаление',export:'Экспорт'};
const resourceLabel={deal:'Сделки',contact:'Контакты',company:'Компании',task:'Задачи'};

export function policyOf(auth){return auth?.access||null;}
export function can(auth,resource,action){
  if(!auth)return false;
  if(!auth.access)return auth.role==='admin'||action==='read'||auth.permissions?.[resource]?.[action]===true;
  return auth.access?.[resource]?.actions?.[action]===true;
}
export function scopeOf(auth,resource,action='read'){
  if(!auth)return 'none';
  if(!auth.access)return auth.role==='admin'?'all':auth[`${resource}_access`]==='own'?'own':'all';
  const rule=auth.access?.[resource];
  return rule?.actions?.[action]===true?rule.scope:'none';
}
export function canAssignOwner(auth,resource,ownerId,action='create',users=[]){
  const scope=scopeOf(auth,resource,action);
  if(scope==='all')return true;
  if(scope==='none')return false;
  if(scope==='own')return Number(ownerId)===Number(auth.id);
  if(scope==='group'&&auth.group_id!=null){
    const owner=users.find(user=>Number(user.id)===Number(ownerId));
    return !!owner&&Number(owner.group_id)===Number(auth.group_id);
  }
  return false;
}
export function assignableUsers(auth,users,resource,action='read'){
  const scope=scopeOf(auth,resource,action);
  if(scope==='all')return users;
  if(scope==='own')return [auth];
  if(scope==='group')return users.filter(user=>Number(user.id)===Number(auth.id)||auth.group_id!=null&&Number(user.group_id)===Number(auth.group_id));
  return [];
}
export function stageAllowed(auth,stageId){
  const stages=auth?.access?.deal?.stage_ids||[];
  return !stages.length||stages.includes(Number(stageId));
}
export function canMail(auth,action){return auth?.access?.mail?.[action]===true;}
export function canFile(auth,action,entity){
  if(!auth)return false;
  if(!auth.access)return action==='download'?can(auth,entity,'export'):action==='upload'?can(auth,entity,'edit'):action==='delete'?can(auth,entity,'delete'):can(auth,entity,'read');
  if(auth.access.files?.read!==true||!can(auth,entity,'read'))return false;
  if(auth.access.legacy)return action==='read'?true:action==='download'?can(auth,entity,'export'):action==='upload'?can(auth,entity,'edit'):can(auth,entity,'delete');
  return auth.access.files?.[action]===true;
}
export function analyticsAllowed(auth){
  return scopeOf(auth,'deal','read')==='all'&&scopeOf(auth,'task','read')==='all'&&!(auth?.access?.deal?.stage_ids?.length);
}
export function availableStages(auth,stages){
  const allowed=auth?.access?.deal?.stage_ids||[];
  return allowed.length?stages.filter(stage=>allowed.includes(Number(stage.id))):stages;
}
export function policySummary(policy){
  if(!policy)return '';
  const lines=[];
  for(const resource of accessResources){
    const rule=policy[resource];
    const actions=accessActions.filter(action=>rule?.actions?.[action]).map(action=>actionLabel[action]);
    lines.push(`${resourceLabel[resource]}: ${scopeLabel[rule?.scope]||'Нет доступа'}${actions.length?` · ${actions.join(', ')}`:''}`);
  }
  lines.push(`Почта: ${[policy.mail?.read&&'чтение',policy.mail?.send&&'отправка',policy.mail?.manage&&'управление'].filter(Boolean).join(', ')||'нет'}`);
  lines.push(`Файлы: ${['read','download','upload','delete'].filter(action=>policy.files?.[action]).map(action=>({read:'просмотр',download:'скачивание',upload:'загрузка',delete:'удаление'})[action]).join(', ')||'нет'}`);
  return lines;
}
