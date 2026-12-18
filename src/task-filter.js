import {accountDateTimeInput,parseTimestamp} from './date-time.js';
export const emptyTaskFilter={preset:'',owner:'',type:'',dueFrom:'',dueTo:''};

export function matchTaskFilter(task,filter,currentUserId,now=new Date()){
  if(filter.owner&&String(task.owner_id)!==String(filter.owner))return false;
  if(filter.type&&task.task_type!==filter.type)return false;
  const due=parseTimestamp(task.due_at);
  const date=accountDateTimeInput(due).slice(0,10);
  if(filter.dueFrom&&(!date||date<filter.dueFrom)||filter.dueTo&&(!date||date>filter.dueTo))return false;
  if(filter.preset==='mine'&&String(task.owner_id)!==String(currentUserId))return false;
  if(filter.preset==='overdue'&&(task.completed_at||!due||due>=now))return false;
  return true;
}
