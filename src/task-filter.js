import {accountDateTimeInput,accountCalendarDate,parseTimestamp} from './date-time.js';
export const emptyTaskFilter={preset:'',owner:'',type:'',dueFrom:'',dueTo:''};

export function matchTaskFilter(task,filter,currentUserId,now=new Date()){
  if(filter.owner==='none'?task.owner_id!=null:filter.owner&&String(task.owner_id)!==String(filter.owner))return false;
  if(filter.type&&task.task_type!==filter.type)return false;
  const due=parseTimestamp(task.due_at);
  const date=accountDateTimeInput(due).slice(0,10);
  if(filter.dueFrom&&(!date||date<filter.dueFrom)||filter.dueTo&&(!date||date>filter.dueTo))return false;
  if(filter.preset==='today'||filter.preset==='tomorrow'){
    const target=accountCalendarDate(now);
    if(filter.preset==='tomorrow')target.setDate(target.getDate()+1);
    if(!date||date!==[target.getFullYear(),String(target.getMonth()+1).padStart(2,'0'),String(target.getDate()).padStart(2,'0')].join('-'))return false;
  }
  if(filter.preset==='mine'&&String(task.owner_id)!==String(currentUserId))return false;
  if(filter.preset==='overdue'&&(task.completed_at||!due||due>=now))return false;
  return true;
}

export function filterTasks(tasks, state, filter, userId, search, now = new Date()) {
  const query = search.trim().toLowerCase();
  return tasks.filter(task => {
    if (state !== 'all' && Boolean(task.completed_at) !== (state === 'done')) return false;
    if (!matchTaskFilter(task, filter, userId, now)) return false;
    return !query || [task.title, task.description, task.task_type, task.completion_result,
      task.deal_name, task.contact_name, task.deal_contact_name, task.company_name, task.owner_name]
      .some(value => value?.toLowerCase().includes(query));
  });
}

export function taskFilterLabel(filter,state,users){
  const {owner,type,dueFrom,dueTo,preset}=filter;
  return [
    owner==='none'?'Без ответственного':owner&&users.find(u=>String(u.id)===String(owner))?.name,
    ({today:'Сегодня',tomorrow:'Завтра',overdue:'Просроченные',mine:'Только мои'})[preset],
    type,dueFrom&&'с '+dueFrom,dueTo&&'по '+dueTo,
    state==='done'?'Выполненные':state==='all'?'Все статусы':''
  ].filter(Boolean).join(' · ');
}
export async function loadTaskPages(api,state,isCurrent){
  let before='',tasks=[];
  while(isCurrent()){
    const page=await api('/tasks?state='+state+'&paged=1'+(before?'&before='+before:''));
    tasks.push(...page);
    if(page.length<1000)break;
    const next=Number(page.at(-1).id);
    if(!next||before&&next>=before)throw Error('Обновите страницу для загрузки всех задач');
    before=next;
  }
  return tasks.sort(sortByDue);
}
export function sortByDue(a,b){
  return (!a.due_at)-(!b.due_at)||String(a.due_at).localeCompare(String(b.due_at))||b.id-a.id;
}
