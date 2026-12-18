import {accountDateTimeInput,fromAccountDateTime} from './date-time.js';

// Календарная арифметика без влияния часового пояса браузера.
export function taskDay(offset=0,now=new Date()){
  const day=new Date(accountDateTimeInput(now).slice(0,10)+'T00:00Z');
  day.setUTCDate(day.getUTCDate()+offset);
  return day.toISOString().slice(0,10);
}

export function dropDate(group,now=new Date()){
  const today=taskDay(0,now);
  const monday=7-(new Date(today).getUTCDay()+6)%7;
  switch(group){
    case 'today': return today;
    case 'tomorrow': return taskDay(1,now);
    case 'week': return taskDay(Math.min(2,monday-1),now);
    case 'nextweek': return taskDay(monday,now);
    case 'month': return taskDay(monday+7,now).slice(0,7)===today.slice(0,7)?taskDay(monday+7,now):today;
    case 'future': {
      const next=new Date(today);
      next.setUTCMonth(next.getUTCMonth()+1,1);
      return [next.toISOString().slice(0,10),taskDay(monday+7,now)].sort()[1];
    }
    default:return null;
  }
}

export function movedSchedule(task,date,time,allDay){
  const due=fromAccountDateTime(date+'T'+(allDay?'23:59':time));
  return {due_at:due.toISOString(),all_day:!!allDay,duration_minutes:allDay?0:Number(task.duration_minutes||0)};
}
