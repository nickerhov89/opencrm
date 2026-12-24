import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accountDateTimeInput,setAccountTimeZone} from '../src/date-time.js';
import {addMonths,calendarDays,daySlots,deadlineTemplates,dropDate,dropSchedule} from '../src/task-move.js';

setAccountTimeZone('Europe/Moscow');
const now=new Date('2026-12-09T12:00:00Z'); // среда, 15:00 по Москве
const local=schedule=>accountDateTimeInput(schedule.due_at)+(schedule.all_day?' весь день':'');

test('перетаскивание сразу даёт срок для каждой колонки',()=>{
  const task={due_at:'2026-12-01T15:30:00Z',all_day:0,duration_minutes:30};
  assert.equal(local(dropSchedule(task,'today',now)),'2026-12-09T18:30');
  assert.equal(dropSchedule(task,'today',now).duration_minutes,30);
  assert.equal(local(dropSchedule(task,'tomorrow',now)),'2026-12-10T18:30');
  assert.equal(local(dropSchedule(task,'week',now)),'2026-12-11T18:30');
  assert.equal(local(dropSchedule(task,'nextweek',now)),'2026-12-14T18:30');
  assert.equal(local(dropSchedule(task,'month',now)),'2026-12-21T18:30');
  assert.equal(local(dropSchedule(task,'future',now)),'2027-01-01T18:30');
  assert.equal(dropSchedule(task,'overdue',now),null);
});

test('прошедшее время и задача без срока становятся задачей на весь день',()=>{
  assert.equal(local(dropSchedule({due_at:'2026-12-10T07:00:00Z',duration_minutes:60},'today',now)),'2026-12-09T23:59 весь день');
  assert.equal(dropSchedule({due_at:'2026-12-10T07:00:00Z',duration_minutes:60},'today',now).duration_minutes,0);
  assert.equal(local(dropSchedule({due_at:null},'nextweek',now)),'2026-12-14T23:59 весь день');
  assert.equal(local(dropSchedule({due_at:'2026-12-08T20:59:00Z',all_day:1},'tomorrow',now)),'2026-12-10T23:59 весь день');
});

test('границы недели и месяца',()=>{
  const at=text=>new Date(text+'T09:00:00Z');
  assert.equal(dropDate('week',at('2026-12-11')),'2026-12-13'); // пятница → воскресенье
  assert.equal(dropDate('week',at('2026-12-12')),null);
  assert.equal(dropDate('nextweek',at('2026-12-13')),'2026-12-15'); // понедельник уже в колонке «завтра»
  assert.equal(dropDate('month',at('2026-12-24')),null);
  assert.equal(dropDate('future',at('2026-12-24')),'2027-01-04');
  assert.equal(addMonths('2027-01-31',1),'2027-02-28');
  assert.equal(addMonths('2028-02-29',12),'2029-02-28');
});

test('шаблоны срока считаются от текущего дня аккаунта',()=>{
  const result=Object.fromEntries(deadlineTemplates.map(([label,make])=>[label,local(make({duration_minutes:30},now))]));
  assert.deepEqual(result,{'Через 15 минут':'2026-12-09T15:15','Через 30 минут':'2026-12-09T15:30','Через час':'2026-12-09T16:00',
    'Сегодня':'2026-12-09T23:59 весь день','Завтра':'2026-12-10T23:59 весь день','До конца недели':'2026-12-13T23:59 весь день',
    'Через неделю':'2026-12-16T23:59 весь день','Через месяц':'2027-01-09T23:59 весь день','Через год':'2027-12-09T23:59 весь день'});
});

test('календарь начинается с понедельника, сетка дня показывает задачи и занятое время',()=>{
  assert.equal(calendarDays('2026-12-24')[0],'2026-11-30');
  const {allDay,slots}=daySlots([
    {id:1,due_at:'2026-12-09T07:00:00Z',duration_minutes:60},{id:2,due_at:'2026-12-09T07:10:00Z',duration_minutes:0},
    {id:3,due_at:'2026-12-09T20:59:00Z',all_day:1},{id:4,due_at:'2026-12-10T07:00:00Z'},{id:5,due_at:'2026-12-09T08:00:00Z',completed_at:'x'},
  ],'2026-12-09');
  assert.deepEqual(allDay.map(task=>task.id),[3]);
  assert.deepEqual(slots[20].starts.map(item=>item.task.id),[1,2]);
  assert.deepEqual([slots[19].busy,slots[20].busy,slots[21].busy,slots[22].busy],[false,true,true,false]);
});
