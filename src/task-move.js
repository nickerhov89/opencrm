import {accountDateTimeInput,fromAccountDateTime} from './date-time.js';

// Календарная арифметика без влияния часового пояса браузера: дни — строки ГГГГ-ММ-ДД.
export function addDays(day,count){
  const date=new Date(day+'T00:00Z');
  date.setUTCDate(date.getUTCDate()+count);
  return date.toISOString().slice(0,10);
}

// 31 января + месяц — последний день февраля, а не начало марта.
export function addMonths(day,count){
  const [year,month,date]=day.split('-').map(Number);
  const last=new Date(Date.UTC(year,month+count,0)).getUTCDate();
  return new Date(Date.UTC(year,month-1+count,Math.min(date,last))).toISOString().slice(0,10);
}

export const weekday=day=>(new Date(day+'T00:00Z').getUTCDay()+6)%7;
export const taskDay=(offset=0,now=new Date())=>addDays(accountDateTimeInput(now).slice(0,10),offset);

// День, на который попадает задача, брошенная в колонку. null — в этот период перенести нельзя:
// в конце месяца колонка «на месяц» не содержит ни одного дня.
export function dropDate(group,now=new Date()){
  const today=taskDay(0,now),monday=7-weekday(today),afterNextWeek=addDays(today,monday+7);
  switch(group){
    case 'today': return today;
    case 'tomorrow': return addDays(today,1);
    case 'week': return monday>2?addDays(today,2):null;
    case 'nextweek': return monday===1?addDays(today,2):addDays(today,monday);
    case 'month': return afterNextWeek.slice(0,7)===today.slice(0,7)?afterNextWeek:null;
    case 'future': return [addMonths(today.slice(0,8)+'01',1),afterNextWeek].sort()[1];
    default:return null;
  }
}

export function movedSchedule(task,date,time,allDay){
  const due=fromAccountDateTime(date+'T'+(allDay?'23:59':time));
  return {due_at:due.toISOString(),all_day:!!allDay,duration_minutes:allDay?0:Number(task.duration_minutes||0)};
}

// Срок после перетаскивания: время задачи сохраняется. Если срока не было, если на сегодня это
// время уже прошло или его нет из-за перевода часов, задача встаёт на весь день.
export function dropSchedule(task,group,now=new Date()){
  const date=dropDate(group,now);
  if(!date)return null;
  if(task.due_at&&!task.all_day){
    try{
      const schedule=movedSchedule(task,date,accountDateTimeInput(task.due_at).slice(11),false);
      if(new Date(schedule.due_at)>now)return schedule;
    }catch{}
  }
  return movedSchedule(task,date,'',true);
}

const inMinutes=count=>(task,now)=>({due_at:new Date(now.getTime()+count*60000).toISOString(),all_day:false,duration_minutes:Number(task.duration_minutes||0)});
const wholeDay=pick=>(task,now)=>movedSchedule(task,pick(taskDay(0,now)),'',true);

export const deadlineTemplates=[
  ['Через 15 минут',inMinutes(15)],
  ['Через 30 минут',inMinutes(30)],
  ['Через час',inMinutes(60)],
  ['Сегодня',wholeDay(day=>day)],
  ['Завтра',wholeDay(day=>addDays(day,1))],
  ['До конца недели',wholeDay(day=>addDays(day,6-weekday(day)))],
  ['Через неделю',wholeDay(day=>addDays(day,7))],
  ['Через месяц',wholeDay(day=>addMonths(day,1))],
  ['Через год',wholeDay(day=>addMonths(day,12))],
];

// Недели календаря: с понедельника недели, в которую попадает первое число.
export function calendarDays(month,weeks=8){
  const first=month.slice(0,8)+'01',start=addDays(first,-weekday(first));
  return Array.from({length:weeks*7},(_,index)=>addDays(start,index));
}

export const slotTimes=Array.from({length:48},(_,index)=>String(index>>1).padStart(2,'0')+(index%2?':30':':00'));

// Задачи выбранного дня для сетки времени: «весь день» отдельно, остальные — по получасовым строкам.
export function daySlots(tasks,day){
  const allDay=[],slots=slotTimes.map(()=>({starts:[],busy:false}));
  for(const task of tasks){
    if(!task.due_at||task.completed_at)continue;
    const local=accountDateTimeInput(task.due_at);
    if(local.slice(0,10)!==day)continue;
    if(task.all_day){allDay.push(task);continue}
    const start=Number(local.slice(11,13))*60+Number(local.slice(14,16)),first=Math.floor(start/30);
    const last=Math.min(47,Math.max(first,Math.ceil((start+Number(task.duration_minutes||0))/30)-1));
    slots[first].starts.push({task,time:local.slice(11,16)});
    for(let index=first;index<=last;index++)slots[index].busy=true;
  }
  return {allDay,slots};
}
