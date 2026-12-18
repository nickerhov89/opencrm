import {accountDateTimeInput,accountCalendarDate,parseTimestamp} from './date-time.js';
export const emptyTaskFilter={preset:'',owner:'',type:'',dueFrom:'',dueTo:''};

export function matchTaskFilter(task,filter,currentUserId,now=new Date()){
  if(filter.owner&&String(task.owner_id)!==String(filter.owner))return false;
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
