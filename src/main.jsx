import {accountDateTimeInput,fromAccountDateTime,parseTimestamp} from './date-time.js';
import DealViewOptions from './DealViewOptions.jsx';
import {formatDate,formatTimestamp,setAccountTimeZone} from './date-time.js';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useDragScroll } from './drag-scroll.js';
import { createRoot } from 'react-dom/client';
import { Gauge, DollarSign, Check, TrendingUp, Wrench, MessageCircleMore, Search, Plus, ArrowLeft, Clock3, LogOut, X, Menu, Download, Upload, MessageSquareText, UserRound, List, Columns3, MoreHorizontal, Mail } from 'lucide-react';
import MailPage from './MailPage.jsx';
import NotificationsPanel from './NotificationsPanel.jsx';
import ThemeSwitcher from './ThemeSwitcher.jsx';
import {setTheme} from './theme.js';
import TasksView, {taskNoun} from './TasksView.jsx';
import EntityPage from './EntityPage.jsx';
import PersonalLists from './PersonalLists.jsx';
import Dialogs from './Dialogs.jsx';
import Dashboard from './Dashboard.jsx';
import Analytics from './Analytics.jsx';
import DealFilter, {emptyDealFilter, matchDealFilter} from './DealFilter.jsx';
import DealPage from './DealPage.jsx';
import DealTable from './DealTable.jsx';
import DealCard from './DealCard.jsx';
import QuickDealForm from './QuickDealForm.jsx';
import NewDealForm from './NewDealForm.jsx';
import EntityList, {entityNoun} from './EntityList.jsx';
import EntityFilter, {emptyEntityFilter} from './EntityFilter.jsx';
import FilesView from './FilesView.jsx';
import SettingsPage from './SettingsPage.jsx';
import PipelineDesigner from './PipelineDesigner.jsx';
import InboxPage from './InboxPage.jsx';
import PublicLeadForm from './PublicLeadForm.jsx';
import LandingPage from './LandingPage.jsx';
import './style.css';
import './deal-list.css';
import TaskScheduleFields from './TaskScheduleFields.jsx';
import TaskComposer from './TaskComposer.jsx';
import CustomFieldEditor from './CustomFieldEditor.jsx';
import TaskFilter from './TaskFilter.jsx';
import {emptyTaskFilter,filterTasks,taskFilterLabel,loadTaskPages,sortByDue} from './task-filter.js';
import './user-rights.css';
import './csv-actions.css';
import {lossReasons} from './loss-reasons.js';
import DealCardLayoutEditor from './DealCardLayoutEditor.jsx';
import {defaultDealCardFields} from './deal-card-layout.js';
import GlobalSearch from './GlobalSearch.jsx';
import {PluginNav,PluginPage} from './plugins.jsx';
import {parseRoute,pathForView,pathForDeal,pathForEntity} from './route.js';
import {appBase,appPath} from './app-base.js';
import './demo.css';
import './theme.css';
import '@fontsource/pt-sans/400.css';
import '@fontsource/pt-sans/700.css';
import '@fontsource/pt-sans-caption/400.css';
import '@fontsource/pt-sans-caption/700.css';
import './workspace.css';
import UserAccessActions from './UserAccessActions.jsx';
import { analyticsAllowed, can, scopeOf, assignableUsers, policySummary, stageAllowed, canMail, canFile } from './access.js';

async function api(path, options={}) {
  const response=await fetch(appPath('/api'+path),{credentials:'same-origin',headers:{'Content-Type':'application/json'},...options,body:options.body?JSON.stringify(options.body):undefined});
  if (!response.ok) { const data=await response.json().catch(()=>({})); const error=new Error(data.error||`Ошибка ${response.status}`); error.status=response.status; error.data=data; throw error; }
  return response.json();
}
const money=n=>new Intl.NumberFormat('ru-RU').format(Number(n)||0)+' ₽';
const dealNoun=n=>n%10===1&&n%100!==11?'сделка':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'сделки':'сделок';
const fileNoun=n=>n%10===1&&n%100!==11?'файл':n%10>=2&&n%10<=4&&(n%100<12||n%100>14)?'файла':'файлов';
const day=formatDate;
const dt=s=>formatTimestamp(s,{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
const localInput=accountDateTimeInput;
const today=()=>localInput(new Date());
const storedDealMode=userId=>{try{return localStorage.getItem(`opencrm.dealMode.${userId}`)==='list'?'list':'board'}catch{return 'board'}};
const storedPipeline=userId=>{try{const id=Number(localStorage.getItem(`opencrm.pipeline.${userId}`));return Number.isInteger(id)&&id>0?id:null}catch{return null}};
function TaskCardOptions({fields,onChange}){
  const menu=useRef(null);
  useEffect(()=>{
    const outside=event=>{
      if(menu.current&&!menu.current.contains(event.target))menu.current.open=false;
    };
    document.addEventListener('pointerdown',outside);
    return ()=>document.removeEventListener('pointerdown',outside);
  },[]);
  const labels={client:'Клиент',deal:'Сделка',stage:'Этап',date:'Срок',owner:'Ответственный',type:'Тип задачи'};
  return <details className="task-card-options" ref={menu} onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.open=false}}>
    <summary aria-label="Настроить карточки" title="Настроить карточки"><MoreHorizontal size={18}/></summary>
    <div><strong>Поля карточки</strong>
      {Object.entries(labels).map(([key,label])=><label key={key}>
        <input type="checkbox" checked={fields[key]!==false}
          onChange={e=>onChange({...fields,[key]:e.target.checked})}/>{label}
      </label>)}
    </div>
  </details>;
}

async function loadActiveDeals(id,current){
  const rows=[];
  let before='';
  while(current()){
    const page=await api('/deals?pipeline_id='+id+'&page_kind=active'+(before?'&before='+before:''));
    rows.push(...page);
    if(page.length<500)break;
    const last=Number(page.at(-1).id);
    if(!last||before&&last>=before)throw Error('Неполная выборка сделок');
    before=last;
  }
  return rows;
}

function App(){
  const [auth,setAuth]=useState(null),[setup,setSetup]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [showSummary,setShowSummary]=useState(()=>localStorage.getItem('opencrm.board.summary')==='1');
  const [viewPreferences,setViewPreferences]=useState({sort_key:'updated',direction:'desc',density:'comfortable',task_visibility:'all'});
  const [accountOpen,setAccountOpen]=useState(false);
  useEffect(()=>{
    if(!accountOpen)return;
    const close=e=>{if(e.key==='Escape')setAccountOpen(false)};
    window.addEventListener('keydown',close);
    return ()=>window.removeEventListener('keydown',close);
  },[accountOpen]);
  const [accountName,setAccountName]=useState('OpenCRM');
  const [view,setView]=useState('deals'),[pipelines,setPipelines]=useState([]),[pipeline,setPipeline]=useState(null),[stages,setStages]=useState([]),[deals,setDeals]=useState([]),[users,setUsers]=useState([]),[groups,setGroups]=useState([]),[contacts,setContacts]=useState([]),[companies,setCompanies]=useState([]),[tasks,setTasks]=useState([]),[stats,setStats]=useState(null),[customFields,setCustomFields]=useState([]),[inbox,setInbox]=useState([]),[inboxId,setInboxId]=useState(null);
  const [search,setSearch]=useState(''),[dealFilter,setDealFilter]=useState({...emptyDealFilter,preset:'open'}),[taskFilter,setTaskFilter]=useState(emptyTaskFilter),[entityFilter,setEntityFilter]=useState(emptyEntityFilter),[filterOpen,setFilterOpen]=useState(false),[dealId,setDealId]=useState(null),[deal,setDeal]=useState(null),[modal,setModal]=useState(null),[editing,setEditing]=useState(null),[note,setNote]=useState(''),[mobileMenu,setMobileMenu]=useState(false),[taskState,setTaskState]=useState('open'),[taskMode,setTaskMode]=useState('line');
  const [savedDealFilters,setSavedDealFilters]=useState([]),[activeSavedDealFilterId,setActiveSavedDealFilterId]=useState(null);
  const [dealCardFields,setDealCardFields]=useState(defaultDealCardFields),[dealCardShowAvatar,setDealCardShowAvatar]=useState(true),[cardLayoutOpen,setCardLayoutOpen]=useState(false);
  const [globalSearch,setGlobalSearch]=useState(null);
  const [mailSummary,setMailSummary]=useState(null),[mailOpenRequest,setMailOpenRequest]=useState(null),[notifyOpen,setNotifyOpen]=useState(false),[notifyCount,setNotifyCount]=useState(0),[settingsSection,setSettingsSection]=useState(null);
  const [detailStages,setDetailStages]=useState([]);
  const [entity,setEntity]=useState(null),[entityId,setEntityId]=useState(null),[entityKind,setEntityKind]=useState(null),[returnDealId,setReturnDealId]=useState(null);
  const [listMenu,setListMenu]=useState(false),[dealMenu,setDealMenu]=useState(false),[dealMode,setDealMode]=useState('board'),[allDeals,setAllDeals]=useState([]),[columnsOpen,setColumnsOpen]=useState(false),[entityTotal,setEntityTotal]=useState(0),[entityRevision,setEntityRevision]=useState(0),[fileTotal,setFileTotal]=useState(0),[fileUploadOpen,setFileUploadOpen]=useState(false);
  const [boardElement,setBoardElement]=useState(null);useDragScroll(boardElement);
  const importRef=useRef(null),entityImportRef=useRef(null),routeReady=useRef(false),dealReturnContext=useRef(null);
  const [entityMenuOpen,setEntityMenuOpen]=useState(false);
  const [quickAddStageId,setQuickAddStageId]=useState(null);
  const [draggingDealId,setDraggingDealId]=useState(null),[dropStageId,setDropStageId]=useState(null);
  const message=e=>{setError(e.message||String(e));setTimeout(()=>setError(''),5000)};
  const requestedPipeline=useRef(null), refreshRequest=useRef(0);
  const refresh=async(pid,skipDetail=false)=>{
    if(!auth)return;
    const request=++refreshRequest.current;
    if(pid!=null)requestedPipeline.current=pid;
    const route=parseRoute(location.pathname,location.search);
    const requested=pid??requestedPipeline.current??route.pipelineId??storedPipeline(auth.id);
    try{
      const [pp,uu,gg,cc,co,tt,ff]=await Promise.all([
        api('/pipelines'),api('/users'),api('/user-groups'),api('/contacts'),
        api('/companies'),loadTaskPages(api,'open',()=>request===refreshRequest.current),api('/custom-fields'),
      ]);
      if(request!==refreshRequest.current)return;
      setPipelines(pp);setUsers(uu);setGroups(gg);setContacts(cc);setCompanies(co);
      setTasks(tt);setCustomFields(ff);setEntityRevision(value=>value+1);
      const selected=pp.some(item=>item.id===requested)?requested:pp[0]?.id;
      if(selected){
        const [ss,dd,st,ii]=await Promise.all([
          api('/stages?pipeline_id='+selected),loadActiveDeals(selected,()=>request===refreshRequest.current),
          api('/stats?pipeline_id='+selected),api('/inbox?pipeline_id='+selected+'&state=all'),
        ]);
        if(request!==refreshRequest.current)return;
        requestedPipeline.current=selected;
        setPipeline(selected);setStages(ss);setDeals(dd);setStats(st);setInbox(ii);
      }
      if(dealId&&!skipDetail){
        const item=await api('/deals/'+dealId);
        if(request===refreshRequest.current)setDeal(current=>current?.id===dealId?item:current);
      }
      if(entityId&&entityKind&&!skipDetail){
        const item=await api(`/${entityKind==='contact'?'contacts':'companies'}/${entityId}`);
        if(request===refreshRequest.current)setEntity(current=>current===entity?item:current);
      }
    }catch(error){
      if(request===refreshRequest.current)message(error);
    }
  };
  useEffect(()=>{(async()=>{try{const status=await api('/status');setSetup(status.setup);if(!status.setup){const me=await api('/me').catch(()=>null);setAuth(me)}}catch(e){message(e)}finally{setLoading(false)}})()},[]);
  useEffect(()=>{if(auth)void refresh();else{requestedPipeline.current=null;refreshRequest.current++}},[auth]);
  const taskOwnerKey=id=>'opencrm.tasks.owner.'+id;
  function rememberTaskOwner(owner){
    try{localStorage.setItem(taskOwnerKey(auth.id),owner||'')}catch{}
  }
  const [taskPrefsUser,setTaskPrefsUser]=useState(null);
  useEffect(()=>{
    if(!auth?.id)return;
    const params=new URLSearchParams(location.search);
    const read=key=>params.get(key)||'';
    const state=read('status'),mode=read('mode');
    setTaskMode(['day','week','month','list'].includes(mode)?mode:'line');
    setTaskState(['done','all'].includes(state)?state:'open');
    const filter={...emptyTaskFilter};
    for(const k of Object.keys(filter))filter[k]=read('task_'+k).slice(0,120);
    if(!params.has('status')&&!params.has('task_owner')&&!filter.preset){
      let saved=null;
      try{saved=localStorage.getItem(taskOwnerKey(auth.id))}catch{}
      filter.owner=saved??(auth.role==='member'?String(auth.id):'');
    }
    setTaskFilter(filter);
    setTaskPrefsUser(auth.id);
  },[auth?.id]);
  useEffect(()=>{
    if(view!=='tasks'||!auth||taskPrefsUser!==auth.id||!location.pathname.endsWith('/tasks'))return;
    const params=new URLSearchParams({mode:taskMode,status:taskState});
    for(const [k,v] of Object.entries(taskFilter))if(v)params.set('task_'+k,v);
    const date=new URLSearchParams(location.search).get('date');
    if(date&&['day','week','month'].includes(taskMode))params.set('date',date);
    history.replaceState(history.state,'','?'+params);
  },[view,taskMode,taskState,taskFilter,taskPrefsUser,auth]);
  useEffect(()=>{if(auth?.id)setDealMode(storedDealMode(auth.id))},[auth?.id]);
  useEffect(()=>{if(!auth)return;try{if(pipeline)localStorage.setItem(`opencrm.pipeline.${auth.id}`,String(pipeline));}catch{}},[auth?.id,pipeline]);
  const loadMailSummary=()=>api('/mail/summary').then(setMailSummary).catch(()=>{});
  const loadNotifyCount=()=>api('/notifications/count').then(result=>setNotifyCount(result.unseen)).catch(()=>{});
  useEffect(()=>{if(!auth)return;loadMailSummary();loadNotifyCount();const timer=setInterval(()=>{if(document.visibilityState!=='hidden'){loadMailSummary();loadNotifyCount()}},60000);return()=>clearInterval(timer)},[auth]);
  useEffect(()=>{if(auth)api('/settings').then(data=>{setAccountName(data.name);setAccountTimeZone(data.time_zone)}).catch(message)},[auth]);
  useEffect(()=>{if(auth?.theme)setTheme(auth.theme)},[auth?.id]);
  useEffect(()=>{if(auth)api('/me/deal-filters').then(setSavedDealFilters).catch(message);else{setSavedDealFilters([]);setActiveSavedDealFilterId(null)}},[auth]);
  useEffect(()=>{if(!auth)return;const keydown=event=>{if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){event.preventDefault();setGlobalSearch({section:null,query:''})}};window.addEventListener('keydown',keydown);return()=>window.removeEventListener('keydown',keydown)},[auth]);
  useEffect(()=>{if(!auth||!pipeline)return;let live=true;api('/pipelines/'+pipeline+'/card-layout').then(result=>{if(live){setDealCardFields(result.fields);setDealCardShowAvatar(result.show_avatar)}}).catch(message);return()=>{live=false}},[auth,pipeline]);
  useEffect(()=>{if(!auth||!pipeline||!['deals','inbox'].includes(view))return;let cancelled=false;const load=()=>api('/inbox?pipeline_id='+pipeline+'&state=all').then(items=>{if(!cancelled)setInbox(items)}).catch(()=>{});load();const timer=setInterval(load,15000);return()=>{cancelled=true;clearInterval(timer)}},[auth,pipeline,view]);
  const navigate=(path,push=true)=>{if(!push)return;const target=appBase && !path.startsWith(`${appBase}/`) ? appPath(path) : path;if(location.pathname+location.search!==target)window.history.pushState(null,'',target)};
  const chooseDealMode=mode=>{
    setDealMode(mode);
    if(!auth?.id)return;
    try{localStorage.setItem('opencrm.dealMode.'+auth.id,mode)}catch{}
  };
  const openDeal=async(id,push=true)=>{try{if(view==='deals'&&boardElement)dealScroll.current={pipeline,x:boardElement.scrollLeft,y:[...boardElement.querySelectorAll('.column-body')].map(el=>el.scrollTop)};
    const item=await api('/deals/'+id);if(push&&view!=='deal')dealReturnContext.current=view==='deals'?{mode:dealMode,pipeline,search}:null;setDealId(id);setDeal(item);setNote('');setReturnDealId(null);setDetailStages(item.pipeline_id===pipeline?stages:await api('/stages?pipeline_id='+item.pipeline_id));setView('deal');setMobileMenu(false);navigate(pathForDeal(id),push)}catch(e){message(e)}};
  const openEntity=async(kind,id,fromDeal,push=true)=>{try{const item=await api(`/${kind==='contact'?'contacts':'companies'}/${id}`);setReturnDealId(fromDeal||null);setEntity(item);setEntityId(id);setEntityKind(kind);setDealId(null);setDeal(null);setView('entity');setMobileMenu(false);navigate(pathForEntity(kind,id),push)}catch(e){message(e)}};
  function openTaskResult(item){
    go('tasks');
    setTaskFilter(emptyTaskFilter);
    setTaskState(item.completed_at?'done':'open');
    setTaskMode('list');
    setSearch('#'+item.id);
  }
  const go=(view,push=true)=>{setAccountOpen(false);dealReturnContext.current=null;setView(view);if(view!=='settings')setSettingsSection(null);setMailOpenRequest(null);setNotifyOpen(false);if(view==='deals'&&dealMode==='all'&&push)setDealMode(storedDealMode(auth?.id));setDealId(null);setDeal(null);setEntity(null);setEntityId(null);setEntityKind(null);setReturnDealId(null);setEntityTotal(0);setSearch('');setFilterOpen(false);setColumnsOpen(false);setMobileMenu(false);setListMenu(false);setDealMenu(false);setEntityMenuOpen(false);setFileUploadOpen(false);setQuickAddStageId(null);navigate(view==='deals'&&pipeline?`/deals?pipeline=${pipeline}`:pathForView(view),push)};
  const selectPipeline=async(id,push=true)=>{
    go('deals',false);
    if(dealMode==='all')setDealMode(storedDealMode(auth.id));
    navigate(`/deals?pipeline=${id}`,push);
    await refresh(id,true);
  };
  const openAllDeals=(push=true)=>{go('deals',false);setDealMode('all');navigate('/deals/all',push)};
  const returnFromDeal=async()=>{const context=dealReturnContext.current;dealReturnContext.current=null;if(context?.mode==='all'||!context&&dealMode==='all')await openAllDeals();else{const target=context?.pipeline||deal?.pipeline_id||pipeline;if(target&&target!==pipeline)await selectPipeline(target);else go('deals')}if(context)setSearch(context.search)};
  useEffect(()=>{if(!auth||location.pathname.startsWith(appPath('/forms/')))return;const apply=()=>{const route=parseRoute(location.pathname,location.search);if(route.kind==='deal')void openDeal(route.id,false);else if(route.kind==='entity')void openEntity(route.entityKind,route.id,null,false);else if(route.kind==='allDeals')void openAllDeals(false);else if(route.kind==='view'&&route.view==='deals'&&route.pipelineId)void selectPipeline(route.pipelineId,false);else if(route.kind==='view'){if(route.view==='deals')setDealMode(storedDealMode(auth.id));go(route.view,false)}else{setDealMode(storedDealMode(auth.id));go('deals',false)}};window.addEventListener('popstate',apply);if(!routeReady.current){routeReady.current=true;apply()}return()=>window.removeEventListener('popstate',apply)});
  const save=async(path,body,method='POST')=>{try{const result=await api(path,{method,body});setModal(null);setEditing(null);await refresh();return result}catch(e){message(e);return null}};
  const updateEntity=async patch=>{if(!entity||!entityKind)return false;try{const path=`/${entityKind==='contact'?'contacts':'companies'}/${entity.id}`;await api(path,{method:'PATCH',body:patch});setEntity(await api(path));await refresh(undefined,true);return true}catch(error){message(error);return false}};
  const updateDeal=async patch=>{if(!deal)return false;try{await api('/deals/'+deal.id,{method:'PATCH',body:patch});const refreshed=await api('/deals/'+deal.id);setDeal(refreshed);if(refreshed.pipeline_id!==deal.pipeline_id)setDetailStages(await api('/stages?pipeline_id='+refreshed.pipeline_id));await refresh();return true}catch(e){message(e);return false}};
  const moveDealToPipeline=async pipelineId=>{try{const targetStages=await api('/stages?pipeline_id='+pipelineId);const first=targetStages.find(item=>item.kind==='active');if(!first)throw new Error('В новой воронке нет рабочего этапа');return await updateDeal({stage_id:first.id})}catch(error){message(error);return false}};
  const saveCustomField=async(field,entityType,id,fieldValue)=>{try{await api(`/custom-fields/${field.id}/values/${id}`,{method:'PUT',body:{value:fieldValue}});if(entityType==='deal')setDeal(await api('/deals/'+id));else setEntity(await api(`/${entityType==='contact'?'contacts':'companies'}/${id}`));return true}catch(e){message(e);return false}};
  const moveDeal=async(id,stageId)=>{try{await api('/deals/'+id,{method:'PATCH',body:{stage_id:stageId}});await refresh()}catch(e){message(e)}};
  const finishDealDrag=()=>{setDraggingDealId(null);setDropStageId(null)};
  const quickAddDeal=async data=>{try{await api('/deals/quick',{method:'POST',body:data});setQuickAddStageId(null);await refresh(undefined,true);return true}catch(e){message(e);return false}};
  useEffect(()=>{let alive=true;if(auth&&pipeline)api('/pipelines/'+pipeline+'/view-preferences').then(value=>{if(alive)setViewPreferences(value)}).catch(message);return()=>{alive=false}},[auth?.id,pipeline]);
  const saveViewPreferences=async patch=>{const next={...viewPreferences,...patch};try{const saved=await api('/pipelines/'+pipeline+'/view-preferences',{method:'PUT',body:next});setViewPreferences(saved)}catch(error){message(error)}};
  const [loadingArchive,setLoadingArchive]=useState(false);
  const archiveKind=['won','lost'].includes(dealFilter.preset)?dealFilter.preset:
    dealFilter.closedFrom||dealFilter.closedTo?'closed':!dealFilter.preset?'all':'active';
  const useArchive=dealMode==='all'||archiveKind!=='active';
  const dealScroll=useRef(null);
  const [archiveSort,setArchiveSort]=useState({key:'',direction:'asc'});
  const [archiveCursor,setArchiveCursor]=useState({}),[archiveTotals,setArchiveTotals]=useState({count:0,amount:0});
  const archiveKey=JSON.stringify([pipeline,dealMode,archiveKind,search,dealFilter,archiveSort,viewPreferences]);
  const archivePage=archiveCursor.key===archiveKey?archiveCursor.page:0;
  const changePage=page=>setArchiveCursor({key:archiveKey,page});
  useEffect(()=>{
    if(!useArchive||view!=='deals'||!pipeline)return;
    let active=true;
    setLoadingArchive(true);
    setAllDeals([]);
    const timer=setTimeout(()=>api('/deal-pages',{method:'POST',body:{
      filter:dealFilter,kind:archiveKind,pipeline:dealMode==='all'?null:pipeline,search,page:archivePage,
      sort:archiveSort.key?archiveSort:{key:viewPreferences.sort_key,direction:viewPreferences.direction}
    }}).then(result=>{
      if(!active)return;
      if(!result.count&&archivePage){changePage(0);return}
      setAllDeals(result.rows);setArchiveTotals({count:result.count,amount:result.amount});
    }).catch(e=>{if(active){setArchiveTotals({count:0,amount:0});message(e)}}).finally(()=>{if(active)setLoadingArchive(false)}),150);
    return ()=>{active=false;clearTimeout(timer)};
  },[view,useArchive,archiveKey,archivePage,deals]);
  useEffect(()=>{
    const pos=dealScroll.current;
    if(!boardElement||view!=='deals'||!pos||pipeline!==pos.pipeline)return;
    boardElement.scrollLeft=pos.x;
    boardElement.querySelectorAll('.column-body').forEach((el,i)=>el.scrollTop=pos.y[i]||0);
    dealScroll.current=null;
  },[view,boardElement,pipeline]);
  const visibleDeals=useMemo(()=>useArchive?allDeals:(deals.filter(d=>d.kind==='active')).filter(d=>matchDealFilter(d,dealFilter,tasks,auth?.id)&&(!search||String(d.id)===search.trim().replace(/^#/,'')||[d.name,d.company_name,d.contact_names,d.source,d.tags].join(' ').toLowerCase().includes(search.toLowerCase()))).sort((a,b)=>{const key=viewPreferences.sort_key;const result=key==='name'?a.name.localeCompare(b.name,'ru'):key==='amount'?Number(a.amount)-Number(b.amount):parseTimestamp(a[key==='created'?'created_at':'updated_at'])-parseTimestamp(b[key==='created'?'created_at':'updated_at']);return (viewPreferences.direction==='asc'?1:-1)*(result||a.id-b.id)}),[deals,allDeals,useArchive,dealMode,search,dealFilter,tasks,auth,viewPreferences]);
  const boardStages=stages.filter(stage=>stage.kind==='active'&&!(/^неразобранное$/i.test(stage.name.trim())&&!visibleDeals.some(item=>item.stage_id===stage.id)));
  const closedStages=stages.filter(stage=>stage.kind!=='active');
  const totalDeals=dealMode==='board'?visibleDeals.filter(item=>boardStages.some(stage=>stage.id===item.stage_id)):visibleDeals;
  const dealLabel=[({mine:'Мои',won:'Успешные',lost:'Закрыто без продажи',noTasks:'Без задач',overdue:'Просроченные'})[dealFilter.preset],
    ...(dealFilter.owner||'').split(',').filter(Boolean).map(id=>id==='none'?'Без ответственного':users.find(u=>u.id==id)?.name),
    dealFilter.tag,dealFilter.name,dealFilter.source,...[{field:dealFilter.field,mode:dealFilter.fieldMode,value:dealFilter.fieldValue},...(dealFilter.fieldRules||[])].filter(r=>r.field).map(r=>[customFields.find(f=>f.id==r.field)?.name,({empty:"не заполнено",filled:"заполнено",equals:"="})[r.mode],r.value].filter(Boolean).join(" ")),dealFilter.closedFrom,dealFilter.closedTo,
    ...stages.filter(s=>dealFilter.stageIds.includes(s.id)).map(s=>s.name)].filter(Boolean).join(' · ');
  const activeFilterCount=Object.entries(dealFilter).filter(([key,value])=>!['fieldValue','fieldMode','fieldRules','tagMode'].includes(key)&&(Array.isArray(value)?value.length:value!==''&&value!=null)).length+(dealFilter.fieldRules||[]).filter(r=>r.field).length;
  const [doneTasks,setDoneTasks]=useState([]);
  const [loadingDone,setLoadingDone]=useState(false);
  const [clock,setClock]=useState(Date.now);
  useEffect(()=>{
    if(!auth)return;
    setClock(Date.now());
    const timer=setInterval(()=>setClock(Date.now()),30000);
    return ()=>clearInterval(timer);
  },[auth?.id]);
  useEffect(()=>{
    let active=true;
    setDoneTasks([]);
    if(!auth||view!=='tasks'||taskState==='open'){setLoadingDone(false);return}
    setLoadingDone(true);
    loadTaskPages(api,'done',()=>active).then(data=>{if(active)setDoneTasks(data)})
      .catch(e=>{if(active)message(e)}).finally(()=>{if(active)setLoadingDone(false)});
    return ()=>{active=false};
  },[auth,view,tasks,taskState]);
  const taskRows=useMemo(()=>taskState==='open'?tasks:[...tasks,...doneTasks],[tasks,doneTasks,taskState]);
  const visibleTasks=useMemo(()=>filterTasks(taskRows,taskState,taskFilter,auth?.id,search,new Date(clock)),
    [taskRows,taskState,taskFilter,auth?.id,search,clock]);
  const taskLabel=taskFilterLabel(taskFilter,taskState,users);
  const taskOwner=taskFilter.owner||(taskFilter.preset==='mine'?String(auth?.id):'');
  const taskCounts=useMemo(()=>{
    const counts=new Map();
    let overdue=0;
    for(const t of tasks){
      if(t.completed_at)continue;
      const owner=String(t.owner_id??'none');
      counts.set(owner,(counts.get(owner)||0)+1);
      const due=parseTimestamp(t.due_at);
      if((!taskOwner||owner===taskOwner)&&due&&due.getTime()<clock)overdue++;
    }
    return {counts,overdue};
  },[tasks,clock,taskOwner]);
  const taskOwners=users.filter(u=>taskCounts.counts.has(String(u.id))||String(u.id)===taskOwner);
  function selectTaskOwner(owner){
    rememberTaskOwner(owner);
    setTaskFilter(current=>({...current,owner,preset:current.preset==='mine'?'':current.preset}));
    setSearch('');
    setFilterOpen(false);
  }
  const [fields,setFields]=useState({});
  useEffect(()=>{
    if(!auth?.id)return;
    try{setFields(JSON.parse(localStorage.getItem('opencrm-task-fields-'+auth.id))||{})}
    catch{setFields({})}
  },[auth?.id]);
  // Карточка переходит в новую колонку сразу, до ответа сервера; при отказе возвращается на место.
  const reschedule=async(task,schedule)=>{
    const place=values=>setTasks(rows=>rows.map(item=>item.id===task.id?{...item,...values}:item).sort(sortByDue));
    const before={due_at:task.due_at,all_day:Number(task.all_day),duration_minutes:task.duration_minutes},after={...schedule,all_day:Number(schedule.all_day)};
    place(after);
    setClock(Date.now());
    try{await api('/tasks/'+task.id,{method:'PATCH',body:{...schedule,schedule_only:true,previous_due_at:task.due_at,previous_duration:task.duration_minutes,previous_all_day:Number(task.all_day)}})}
    catch(error){place(before);throw error}
    const row={...task,...after};
    return filterTasks([row],taskState,taskFilter,auth.id,search).length>0;
  };
  // Перенос срока из карточки сделки, контакта или компании: сама карточка перечитывается.
  const rescheduleInCard=async(task,schedule)=>{
    await reschedule(task,schedule);
    if(view==='deal'&&dealId)setDeal(await api('/deals/'+dealId));
    else if(view==='entity'&&entityId)setEntity(await api(`/${entityKind==='contact'?'contacts':'companies'}/${entityId}`));
  };
  // «Выполнить» в быстром меню: результат и, если отмечено, следующая задача.
  const completeTask=async(task,result,next)=>{
    try{await api('/tasks/'+task.id,{method:'PATCH',body:{completed:true,result}})}catch(error){message(error);return false}
    if(next)try{await api('/tasks',{method:'POST',body:next})}catch(error){message(Error('Задача выполнена, но следующая не создана: '+error.message))}
    await refresh();
    return true;
  };
  const pendingInbox=inbox.filter(x=>x.status==='pending');
  const dealBadgeCount=Math.max(0,activeFilterCount-Number(dealFilter.preset==='open'));
  const includeInbox=dealMode==='board'&&!search.trim()&&activeFilterCount===Number(dealFilter.preset==='open');
  const dealCount=useArchive?archiveTotals.count:totalDeals.length+(includeInbox?pendingInbox.length:0);
  const activeTaskFilterCount=Object.values(taskFilter).filter(Boolean).length+Number(taskState!=='open');
  const activeEntityFilterCount=Object.values(entityFilter).filter(Boolean).length;
  const openSectionSearch=(event,query=search)=>{const rect=event.currentTarget.parentElement.getBoundingClientRect();const width=Math.min(640,window.innerWidth-24,Math.max(320,window.innerWidth-rect.left-12));setGlobalSearch({section:view,query,anchor:{left:Math.max(12,Math.min(rect.left,window.innerWidth-width-12)),top:rect.bottom+8,width}})};
  const formToken=window.location.pathname.slice(appBase.length).match(/^\/forms\/([a-f0-9]{48})\/?$/)?.[1];
  if(formToken)return <PublicLeadForm api={api} token={formToken}/>;
  if((window.location.pathname.replace(/\/$/, '') || '/') === (appBase || '/'))return <LandingPage/>;
  if(loading)return <div className="center-load">Загружаем OpenCRM…</div>;
  if(!auth)return <Auth setup={setup} onAuth={user=>{setAuth(user);setSetup(false)}} onError={message}/>;
  // Menu icons in thin circles, as in amoCRM's left menu.
  const nav=[['dashboard',Gauge,'Рабочий стол'],['deals',DollarSign,'Сделки'],['tasks',Check,'Задачи'],['lists',List,'Списки'],['mail',Mail,'Почта'],['dialogs',MessageSquareText,'Диалоги'],...(analyticsAllowed(auth)?[['analytics',TrendingUp,'Аналитика']]:[]),['settings',Wrench,'Настройки']];
  return <div className="app-shell">
    <aside className={'side '+(mobileMenu?'show':'')}>
      <button className="account-avatar" aria-expanded={accountOpen} onClick={()=>setAccountOpen(!accountOpen)} title={auth.name}>{auth.avatar_key?<img src={appPath('/api/me/avatar?v='+auth.avatar_key)} width={26} height={26} alt="" style={{borderRadius:'50%'}}/>:<UserRound size={23}/>}<span>Аккаунт</span></button>
      {accountOpen&&<><button className="account-shade" aria-label="Закрыть аккаунт" onClick={()=>setAccountOpen(false)}/>
       <section className="account-panel" aria-label="Аккаунт">
        <strong>{auth.name}</strong><small>{auth.email}</small><small>{accountName} · ID {auth.id}</small>
        <button onClick={()=>{setSettingsSection('profile');go('settings')}}>Профиль</button>
        <button onClick={()=>{setSettingsSection('security');go('settings')}}>Безопасность и сеансы</button>
        <button onClick={()=>{setAccountOpen(false);setMobileMenu(false);setNotifyOpen(true)}}>Уведомления</button>
        <button onClick={async()=>{try{await api('/logout',{method:'POST'});setAccountOpen(false);setAuth(null)}catch(e){message(e)}}}>Выйти</button>
       </section></>}
      <nav><button className="nav-item global-search-nav" title="Общий поиск · ⌘K" aria-label="Общий поиск" onClick={()=>{setMobileMenu(false);setGlobalSearch({section:null,query:''})}}><Search size={24} strokeWidth={1.45}/><span>Поиск</span></button>{nav.map(([key,Icon,label])=><button key={key} className={'nav-item '+((view===key||(['deal','pipeline-settings','inbox'].includes(view)&&key==='deals')||(key==='lists'&&['contacts','companies','all','entity','files','catalogs'].includes(view)))?'active':'')} onClick={()=>{if(key==='lists'){setDealMenu(false);setListMenu(!listMenu)}else if(key==='deals'){setListMenu(false);setDealMenu(!dealMenu)}else go(key)}} title={label}><i className="nav-icon"><Icon size={key==='deals'?17:16} strokeWidth={key==='deals'?2.2:1.7}/></i><span>{label}</span>{key==='tasks'&&taskCounts.overdue>0&&<b className="nav-badge" title="Просроченные задачи">{taskCounts.overdue}</b>}{key==='mail'&&mailSummary?.unread>0&&<b className="nav-badge">{mailSummary.unread>99?'99+':mailSummary.unread}</b>}</button>)}<PluginNav view={view} auth={auth} onOpen={go} notify={text=>message(new Error(text))} openDeal={openDeal}/></nav>
      <button className={'side-messages'+(notifyOpen?' active':'')} title="Уведомления: задачи, письма, заявки" aria-label="Уведомления" onClick={()=>{setMobileMenu(false);setListMenu(false);setDealMenu(false);setNotifyOpen(value=>!value)}}><MessageCircleMore size={24} strokeWidth={1.45}/><span>Сообщения</span>{notifyCount>0&&<b className="nav-badge">{notifyCount>99?'99+':notifyCount}</b>}</button>
      <ThemeSwitcher onSave={theme=>api('/me/theme',{method:'PUT',body:{theme}}).then(()=>setAuth(current=>current&&{...current,theme})).catch(message)}/>
      <div className="side-bottom"><div className="brand-mark">o</div><span>OpenCRM</span></div>
    </aside>
    {listMenu&&<><button className="lists-scrim" aria-label="Закрыть меню списков" onClick={()=>setListMenu(false)}></button><div className="lists-flyout"><h2>СПИСКИ</h2><button className={view==='contacts'?'selected':''} onClick={()=>go('contacts')}>Контакты</button><button className={view==='companies'?'selected':''} onClick={()=>go('companies')}>Компании</button><button className={view==='all'?'selected':''} onClick={()=>go('all')}>Все контакты и компании</button><button className={view==='files'?'selected':''} onClick={()=>go('files')}>Файлы</button><button className={view==='catalogs'?'selected':''} onClick={()=>go('catalogs')}>Мои списки</button></div></>}
    {notifyOpen&&<NotificationsPanel onSettings={()=>{setSettingsSection('notifications');go('settings')}} api={api} onError={message} onClose={()=>setNotifyOpen(false)} onSeen={()=>setNotifyCount(0)} onOpen={item=>{setNotifyOpen(false);if(item.kind==='email'){go('mail');setMailOpenRequest({id:item.email_id,at:Date.now()})}else if(item.kind==='lead'){setInboxId(item.lead_id);go('inbox')}else if(item.task_id)openTaskResult({id:item.task_id});else if(item.deal_id)openDeal(item.deal_id);else if(item.contact_id)openEntity('contact',item.contact_id);else if(item.company_id)openEntity('company',item.company_id);else go('tasks')}}/>}
    {dealMenu&&<><button className="lists-scrim" aria-label="Закрыть меню сделок" onClick={()=>setDealMenu(false)}></button><div className="lists-flyout deals-flyout"><h2>СДЕЛКИ</h2>{pipelines.map(p=><button key={p.id} className={pipeline===p.id&&view==='deals'&&dealMode!=='all'?'selected':''} onClick={()=>selectPipeline(p.id)}>{p.name}</button>)}<button onClick={()=>go('inbox')}>Неразобранное {inbox.filter(x=>x.status==='pending').length>0?'('+inbox.filter(x=>x.status==='pending').length+')':''}</button><button className="flyout-all" onClick={openAllDeals}>Все сделки <List size={16}/></button>{auth.role==='admin'&&<button onClick={()=>{setDealMenu(false);setCardLayoutOpen(true)}}>Внешний вид карточки <MoreHorizontal size={16}/></button>}</div></>}
    <main className="main">
      {import.meta.env.VITE_PUBLIC_DEMO==='1'&&<div className="demo-promo"><span>Демо OpenCRM · вымышленные данные · только просмотр</span><a href="https://polzaagency.ru/opencrm" target="_blank" rel="noopener noreferrer">Проект Polza Agency ↗</a></div>}
      {view==='deal'&&deal?<DealPage api={api} deal={deal}
        onFieldSettings={auth.role==='admin'?()=>{setSettingsSection('fields');go('settings')}:null}
        onRelatedCreate={can(auth,'deal','create')?()=>{
          setEditing({contact_id:deal.contact_id||'',company_id:deal.company_id||''});
          setModal('deal');
        }:null} stages={detailStages} pipelines={pipelines} users={assignableUsers(auth,users,'deal')} contacts={contacts} companies={companies} note={note} setNote={setNote} onBack={returnFromDeal} onUpdate={updateDeal} onMovePipeline={moveDealToPipeline} onSaveField={(field,value)=>saveCustomField(field,'deal',deal.id,value)} onUploaded={async()=>{setDeal(await api('/deals/'+deal.id));await refresh(undefined,true)}} onAddNote={async()=>{if(!note.trim())return;await api('/deals/'+deal.id+'/notes',{method:'POST',body:{body:note}});setNote('');setDeal(await api('/deals/'+deal.id))}} onPinNote={async(id,pinned)=>{try{await api('/deals/'+deal.id+'/notes/'+id,{method:'PATCH',body:{pinned}});setDeal(await api('/deals/'+deal.id));return true}catch(error){message(error);return false}}} onAddCommunication={async entry=>{await api('/deals/'+deal.id+'/communications',{method:'POST',body:entry});setDeal(await api('/deals/'+deal.id))}} onHistorySearch={(id,q,page)=>api('/deals/'+id+'/history-search?q='+encodeURIComponent(q)+'&page='+page)} onLoadEmail={async id=>{try{return await api('/deals/'+deal.id+'/emails/'+id)}catch(error){message(error);return null}}} onReplyEmail={async (id,body)=>{try{await api('/deals/'+deal.id+'/emails/'+id+'/reply',{method:'POST',body});setDeal(await api('/deals/'+deal.id));return true}catch(error){message(error);return false}}} canReplyEmail={canMail(auth,'send')&&can(auth,'deal','edit')} mail={mailSummary} onSendChat={async body=>{try{await api('/deals/'+deal.id+'/chat',{method:'POST',body});setDeal(await api('/deals/'+deal.id));return true}catch(error){message(error);return false}}} colleagues={users} me={auth} onSendEmail={async body=>{try{await api('/mail/send',{method:'POST',body:{...body,deal_id:deal.id}});setDeal(await api('/deals/'+deal.id));return true}catch(error){message(error);return false}}} onTask={()=>{setEditing({deal_id:deal.id,owner_id:deal.owner_id});setModal('task')}} onTaskEdit={task=>{setEditing(task);setModal('task')}} onTaskComplete={completeTask} onTaskReopen={async task=>!!(await save('/tasks/'+task.id,{completed:false},'PATCH'))} onTaskDelete={async task=>{try{await api('/tasks/'+task.id,{method:'DELETE'});await refresh();return true}catch(error){message(error);return false}}} onTaskReschedule={rescheduleInCard} allTasks={tasks} canEditTask={can(auth,'task','edit')} canCreateTask={can(auth,'task','create')} canDeleteTask={auth.role==='admin'||auth.permissions?.task?.delete!==false} onOpenContact={id=>openEntity('contact',id,deal.id)} onOpenCompany={id=>openEntity('company',id,deal.id)} onOpenDeal={openDeal} onAddContact={async contactId=>{try{await api('/deals/'+deal.id+'/contacts',{method:'POST',body:{contact_id:contactId}});setDeal(await api('/deals/'+deal.id));await refresh(undefined,true);return true}catch(error){message(error);return false}}} onCreateContact={async data=>{try{await api('/deals/'+deal.id+'/contacts/new',{method:'POST',body:data});setDeal(await api('/deals/'+deal.id));await refresh(undefined,true);return true}catch(error){message(error);return false}}} onRemoveContact={async contactId=>{try{await api('/deals/'+deal.id+'/contacts/'+contactId,{method:'DELETE'});setDeal(await api('/deals/'+deal.id));await refresh(undefined,true);return true}catch(error){message(error);return false}}} onDuplicate={async()=>{try{const created=await api('/deals/'+deal.id+'/duplicate',{method:'POST'});await refresh(undefined,true);await openDeal(created.id);return true}catch(error){message(error);return false}}} canDuplicate={auth.role==='admin'||auth.permissions?.deal?.create!==false} onDelete={async()=>{try{await api('/deals/'+deal.id,{method:'DELETE'});await returnFromDeal();await refresh(undefined,true)}catch(err){message(err)}}} onError={message}/>:
      view==='entity'&&entity?<EntityPage entity={entity} kind={entityKind} companies={companies} users={users} onUpdate={updateEntity} onBack={()=>returnDealId?(setReturnDealId(null),openDeal(returnDealId)):go(entityKind==='contact'?'contacts':'companies')} onEdit={()=>{setEditing(entity);setModal(entityKind)}} onDelete={async()=>{await api(`/${entityKind==='contact'?'contacts':'companies'}/${entityId}`,{method:'DELETE'});const back=returnDealId;go(back?'deals':entityKind==='contact'?'contacts':'companies');await refresh(undefined,true);if(back)await openDeal(back)}} onDeal={openDeal} onRelated={openEntity} onSaveField={(field,value)=>saveCustomField(field,entityKind,entityId,value)} onUploaded={async()=>setEntity(await api(`/${entityKind==='contact'?'contacts':'companies'}/${entityId}`))} onError={message} onTask={()=>{setEditing({[entityKind+'_id']:entityId,owner_id:auth.id});setModal('task')}} onTaskEdit={task=>{setEditing(task);setModal('task')}} onTaskComplete={completeTask} onTaskReopen={async task=>!!(await save('/tasks/'+task.id,{completed:false},'PATCH'))} onTaskDelete={async task=>{try{await api('/tasks/'+task.id,{method:'DELETE'});await refresh();return true}catch(error){message(error);return false}}} onTaskReschedule={rescheduleInCard} allTasks={tasks} canEditTask={can(auth,'task','edit')} canCreateTask={can(auth,'task','create')} canDeleteTask={can(auth,'task','delete')} onAddNote={async body=>{try{await api(`/entity-notes/${entityKind}/${entityId}`,{method:'POST',body:{body}});setEntity(await api(`/${entityKind==='contact'?'contacts':'companies'}/${entityId}`));return true}catch(e){message(e);return false}}}/>:
      <>{!['dashboard','analytics','settings','pipeline-settings','inbox','mail','dialogs','catalogs'].includes(view)&&!view.startsWith('plugin:')&&<header className="topbar"><button className="hamburger" onClick={()=>setMobileMenu(!mobileMenu)}><Menu size={23}/></button>
        <div className={'top-title '+(view==='tasks'?'tasks-title':'')}>{view==='deals'?<>{dealMode==='all'?<span>ВСЕ СДЕЛКИ</span>:<select className="pipeline-select" value={pipeline||''} onChange={e=>selectPipeline(Number(e.target.value))}>{pipelines.map(p=><option value={p.id} key={p.id}>{p.name.toUpperCase()}</option>)}</select>}<button className={dealMode==='board'?'view-choice selected':'view-choice'} title="Воронка сделок" onClick={()=>{chooseDealMode('board');if(archiveKind!=='active'){setDealFilter({...emptyDealFilter,preset:'open'});setActiveSavedDealFilterId(null)}setColumnsOpen(false);navigate(pipeline?`/deals?pipeline=${pipeline}`:'/deals')}}><Columns3 size={18}/></button><button className={dealMode!=='board'?'view-choice selected':'view-choice'} title="Список сделок" onClick={()=>{if(dealMode==='all')return;chooseDealMode('list');navigate(pipeline?`/deals?pipeline=${pipeline}`:'/deals')}}><List size={18}/></button></>:view==='tasks'?<><button className={taskMode==='line'?'view-choice selected':'view-choice'} title="Линия задач" onClick={()=>setTaskMode('line')}><Columns3 size={18}/></button><button className={taskMode==='list'?'view-choice selected':'view-choice'} title="Список задач" onClick={()=>{setTaskMode('list')}}><List size={19}/></button><span className="task-periods">{[['day','ДЕНЬ'],['week','НЕДЕЛЯ'],['month','МЕСЯЦ']].map(([key,label])=><button key={key} className={taskMode===key?'selected':''} onClick={()=>setTaskMode(key)}>{label}</button>)}</span></>:view==='all'?<><span className="desktop-list-title">Все контакты и компании</span><span className="mobile-list-title">Все записи</span></>:view==='contacts'?'Контакты':view==='companies'?'Компании':view==='files'?'ФАЙЛЫ':nav.find(n=>n[0]===view)?.[2]}</div>
        {['deals','contacts','companies','all','tasks','files'].includes(view)&&<div className={'top-search '+(view==='deals'?'sales-search ':'')+(filterOpen?'filter-active':'')}><button type="button" className="top-search-filter" title={view==='files'?'Поиск по файлам':'Открыть фильтр'} onClick={()=>view==='files'?document.querySelector('.top-search input')?.focus():setFilterOpen(true)}><Search size={18}/>{(view==='deals'?dealBadgeCount:view==='tasks'?activeTaskFilterCount:activeEntityFilterCount)>0&&<b className="filter-count">{view==='deals'?dealBadgeCount:view==='tasks'?activeTaskFilterCount:activeEntityFilterCount}</b>}</button>{view==='deals'&&dealLabel&&<button className="task-active-filter" title={dealLabel} onClick={()=>setFilterOpen(true)}>{dealLabel}</button>}{view==='tasks'&&taskLabel&&<button data-owner-only={taskOwner&&activeTaskFilterCount===1&&taskState==='open'} className="task-active-filter" title={taskLabel} onClick={()=>setFilterOpen(true)}>{taskLabel}</button>}<input aria-label="Поиск и фильтр" placeholder={view==='tasks'?'Фильтр':'Поиск и фильтр'} value={search} onFocus={event=>['deals','tasks','contacts','companies','all'].includes(view)?setFilterOpen(true):openSectionSearch(event)} onClick={event=>['deals','tasks','contacts','companies','all'].includes(view)?setFilterOpen(true):openSectionSearch(event)} onKeyDown={event=>{if(['deals','tasks','contacts','companies','all'].includes(view)){if(event.key==='Escape'||event.key==='Enter'){setFilterOpen(false);event.currentTarget.blur()}return}if(event.key==='Enter'||event.key==='ArrowDown'){event.preventDefault();openSectionSearch(event)}else if(event.key.length===1&&!event.ctrlKey&&!event.metaKey&&!event.altKey){event.preventDefault();openSectionSearch(event,search+event.key)}}} onPaste={event=>{if(['deals','tasks','contacts','companies','all'].includes(view))return;event.preventDefault();openSectionSearch(event,event.clipboardData.getData('text'))}} onChange={event=>setSearch(event.target.value)}/>{search&&<button onClick={()=>setSearch('')}><X size={15}/></button>}</div>}
        <div className="top-actions">{view==='deals'&&<><DealViewOptions summary={dealMode==='board'?showSummary:null} onSummary={flag=>{setShowSummary(flag);localStorage.setItem('opencrm.board.summary',flag?'1':'0')}} value={viewPreferences} onChange={saveViewPreferences}/><span className="total-label" title={dealMode==='board'?('Открытые сделки · '+totalDeals.length+' · Неразобранное · '+(includeInbox?pendingInbox.length:0)):undefined}>{useArchive&&loadingArchive?'Загрузка…':<>{dealCount} {dealNoun(dealCount)}: <strong>{money(useArchive?archiveTotals.amount:totalDeals.reduce((n,d)=>n+d.amount,0))}</strong></>}</span><input ref={importRef} type="file" accept=".csv,text/csv" hidden onChange={async e=>{const file=e.target.files?.[0];if(!file)return;try{const result=await api('/import/deals.csv',{method:'POST',body:{pipeline_id:pipeline,csv:await file.text()}});await refresh();message(`Импортировано: ${result.imported}, пропущено: ${result.skipped}`)}catch(err){message(err)}finally{e.target.value=''}}}/><button className="icon-btn" title="Импорт CSV" onClick={()=>importRef.current?.click()}><Upload size={18}/></button><button className="icon-btn" title="Экспорт CSV" onClick={()=>window.location.assign(appPath('/api/export/deals.csv'))}><Download size={18}/></button><details className="deal-csv-more"><summary aria-label="Импорт и экспорт CSV" title="Импорт и экспорт CSV"><MoreHorizontal size={18}/></summary><div><button onClick={()=>importRef.current?.click()}><Upload size={15}/> Импорт CSV</button><button onClick={()=>window.location.assign(appPath('/api/export/deals.csv'))}><Download size={15}/> Экспорт CSV</button></div></details></>}{view==='tasks'&&<>
          <select className="task-owner-picker" aria-label="Ответственный за задачи" title="Ответственный и число активных задач. Выбор запоминается на этом устройстве" value={taskOwner} onChange={e=>selectTaskOwner(e.target.value)}>
            <option value="">Все сотрудники · {tasks.length}</option>
            {taskOwners.map(u=><option key={u.id} value={u.id}>{u.name} · {taskCounts.counts.get(String(u.id))||0}</option>)}
            {taskOwner&&taskOwner!=='none'&&!taskOwners.some(u=>String(u.id)===taskOwner)&&<option value={taskOwner}>Сотрудник #{taskOwner}</option>}
            {(taskCounts.counts.has('none')||taskOwner==='none')&&<option value="none">Без ответственного · {taskCounts.counts.get('none')||0}</option>}
          </select>
          <span className="total-label">{loadingDone?'Загрузка…':visibleTasks.length+' '+taskNoun(visibleTasks.length)}</span>
          {taskMode==='line'&&<TaskCardOptions fields={fields} onChange={next=>{
            setFields(next);
            try{localStorage.setItem('opencrm-task-fields-'+auth.id,JSON.stringify(next))}
            catch{message('Настройки сохранены до перезагрузки')}
          }}/>}</>}{['contacts','companies','all'].includes(view)&&<span className="total-label">{entityTotal} {entityNoun(view==='contacts'?'contact':view==='companies'?'company':'all',entityTotal)}</span>}
          {view==='files'&&<><span className="total-label">{fileTotal} {fileNoun(fileTotal)}</span><button className="blue-btn" onClick={()=>setFileUploadOpen(true)}><Plus size={16}/> ДОБАВИТЬ ФАЙЛ</button></>}{['contacts','companies'].includes(view)&&<div className="entity-actions"><input ref={entityImportRef} type="file" accept=".csv,text/csv" hidden onChange={async event=>{const file=event.target.files?.[0];if(!file)return;try{const kind=view;const result=await api(`/import/${kind}.csv`,{method:'POST',body:{csv:await file.text()}});await refresh(undefined,true);message(`Импортировано: ${result.imported}, пропущено: ${result.skipped}`)}catch(error){message(error)}finally{event.target.value=''}}}/><button className="entity-more" aria-label="Ещё" aria-expanded={entityMenuOpen} onClick={()=>setEntityMenuOpen(open=>!open)}>Ещё ···</button>{entityMenuOpen&&<div className="entity-actions-menu"><button onClick={()=>{setEntityMenuOpen(false);entityImportRef.current?.click()}}><Upload size={15}/> Импорт CSV</button><button onClick={()=>{setEntityMenuOpen(false);window.location.assign(appPath(`/api/export/${view}.csv`))}}><Download size={15}/> Экспорт CSV</button></div>}</div>}
          {view==='deals'&&dealMode==='board'&&auth.role==='admin'&&<button className="icon-btn" title="Внешний вид карточки" aria-label="Внешний вид карточки" onClick={()=>setCardLayoutOpen(true)}><MoreHorizontal size={20}/></button>}
          {view==='deals'&&(dealMode==='board'?auth.role==='admin':true)&&<button className="outline-btn" onClick={()=>dealMode==='board'?go('pipeline-settings'):setColumnsOpen(value=>!value)}>{dealMode==='board'?'НАСТРОИТЬ ВОРОНКУ':'НАСТРОИТЬ'}</button>}
          {['contacts','companies','all'].includes(view)&&<button className="outline-btn entity-configure" onClick={()=>setColumnsOpen(value=>!value)}>НАСТРОИТЬ</button>}
          {view==='all'&&can(auth,'company','create')&&<button className="blue-btn" onClick={()=>{setEditing(null);setModal('company')}}>+ КОМПАНИЯ</button>}
        {['deals','tasks','contacts','companies','all'].includes(view)&&can(auth,view==='deals'?'deal':view==='tasks'?'task':view==='companies'?'company':'contact','create')&&<button className="blue-btn" onClick={()=>{setEditing(view==='tasks'&&taskOwner?{boardOwner:taskOwner}:null);setModal(view==='deals'?'deal':view==='tasks'?'task':view==='companies'?'company':'contact')}}><Plus size={16}/> {view==='deals'?'НОВАЯ СДЕЛКА':view==='tasks'?'ДОБАВИТЬ ЗАДАЧУ':view==='companies'?'ДОБАВИТЬ КОМПАНИЮ':'ДОБАВИТЬ КОНТАКТ'}</button>}</div>
      </header>}
      {view==='deals'&&filterOpen&&<DealFilter fields={customFields} filter={dealFilter} stages={stages} users={users} deals={dealMode==='all'?allDeals:deals} savedFilters={savedDealFilters} activeSavedFilterId={activeSavedDealFilterId} onApply={(next,savedId=null)=>{if(dealMode==='board'&&(!next.preset||['won','lost'].includes(next.preset)||next.closedFrom||next.closedTo))chooseDealMode('list');
        setDealFilter({...emptyDealFilter,...next});setActiveSavedDealFilterId(savedId);setFilterOpen(false)}} onReset={()=>{setDealFilter({...emptyDealFilter,preset:'open'});setActiveSavedDealFilterId(null);setSearch('');setFilterOpen(false)}} onClose={()=>setFilterOpen(false)} onSave={async(name,filter)=>{try{const saved=await api('/me/deal-filters',{method:'POST',body:{name,filter}});setSavedDealFilters(await api('/me/deal-filters'));if(dealMode==='board'&&(!filter.preset||['won','lost'].includes(filter.preset)||filter.closedFrom||filter.closedTo))chooseDealMode('list');setDealFilter(filter);setActiveSavedDealFilterId(saved.id);setFilterOpen(false);return true}catch(error){message(error);return false}}} onDelete={async id=>{try{await api('/me/deal-filters/'+id,{method:'DELETE'});setSavedDealFilters(items=>items.filter(item=>item.id!==id));if(activeSavedDealFilterId===id)setActiveSavedDealFilterId(null)}catch(error){message(error)}}}/>}
      {view==='tasks'&&filterOpen&&<TaskFilter onDeleted={()=>{setSettingsSection('task-trash');go('settings')}} pipelines={pipelines} filter={taskFilter} state={taskState} tasks={taskRows} users={users} currentUserId={auth.id} onApply={(next,nextState)=>{rememberTaskOwner(next.owner);setTaskFilter(next);setTaskState(nextState);setFilterOpen(false)}} onReset={()=>{rememberTaskOwner('');setTaskFilter(emptyTaskFilter);setTaskState('open');setSearch('');setFilterOpen(false)}} onClose={()=>setFilterOpen(false)}/>}
      {['contacts','companies','all'].includes(view)&&filterOpen&&<EntityFilter kind={view==='contacts'?'contact':view==='companies'?'company':'all'} filter={entityFilter} users={users} api={api} onApply={next=>{setEntityFilter(next);setFilterOpen(false)}} onReset={()=>{setEntityFilter(emptyEntityFilter);setSearch('');setFilterOpen(false)}} onClose={()=>setFilterOpen(false)}/>}
      {view==='deals'&&dealMode==='board'&&showSummary&&stats?.summary&&<div className="board-summary"><div><small>Задач на сегодня:</small><b className="ok">{stats.summary.tasks_today}</b></div><div><small>Без задач:</small><b className="warn">{stats.summary.without_tasks}</b></div><div><small>Просроченных:</small><b className="bad">{stats.summary.overdue_tasks}</b></div><div><small>Новых сегодня / вчера:</small><b>{stats.summary.new_today} / {stats.summary.new_yesterday}</b></div><div className="board-summary-forecast"><small>Прогноз продаж</small><b>{stats.summary.forecast?`${new Intl.NumberFormat('ru-RU').format(stats.summary.forecast.won)} из ${new Intl.NumberFormat('ru-RU').format(stats.summary.forecast.goal)} ₽`:'Нет данных'}</b></div></div>}{view==='deals'&&dealMode==='board'&&<div className={'board density-'+viewPreferences.density} ref={setBoardElement}>{includeInbox&&pendingInbox.length>0&&<section className="column inbox-column"><div className="column-head inbox-column-head"><h3>НЕРАЗОБРАННОЕ</h3><span>Заявок: {inbox.filter(x=>x.status==='pending').length}</span></div><div className="column-body">{inbox.filter(x=>x.status==='pending').map(item=><button className="inbox-board-card" key={item.id} onClick={()=>{setInboxId(item.id);go('inbox')}}><small>{day(item.created_at)}</small><b>{item.title}</b><span>{item.contact_name||item.company_name||item.email||item.phone}</span><em>{item.source||'Без источника'}</em></button>)}</div></section>}{boardStages.map((stage,index)=>{const cards=visibleDeals.filter(d=>d.stage_id===stage.id);return <section key={stage.id} className={'column'+(dropStageId===stage.id?' is-drop-target':'')} onDragOver={e=>{if(!draggingDealId)return;e.preventDefault();e.dataTransfer.dropEffect='move';if(deals.find(item=>item.id===draggingDealId)?.stage_id!==stage.id)setDropStageId(stage.id);else setDropStageId(null)}} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setDropStageId(null)}} onDrop={e=>{e.preventDefault();const id=Number(e.dataTransfer.getData('text/plain'));finishDealDrag();if(id&&id===draggingDealId&&deals.find(item=>item.id===id)?.stage_id!==stage.id)moveDeal(id,stage.id)}}><div className="column-head" style={{borderBottomColor:stage.color}}><h3>{stage.name.toUpperCase()}</h3><span>{cards.length} {dealNoun(cards.length)}: {money(cards.reduce((n,d)=>n+d.amount,0))}</span></div><div className="column-body">{index===0&&(quickAddStageId===stage.id?<QuickDealForm onExpand={draft=>{setEditing(draft);setModal('deal');setQuickAddStageId(null)}} stageId={stage.id} onCancel={()=>setQuickAddStageId(null)} onSubmit={quickAddDeal}/>:<button className="quick-add" onClick={()=>setQuickAddStageId(stage.id)}>Быстрое добавление</button>)}{cards.map(d=><DealCard key={d.id} deal={d} taskVisibility={viewPreferences.task_visibility} fields={dealCardFields} showAvatar={dealCardShowAvatar} customFields={customFields} onOpen={openDeal} dragging={draggingDealId===d.id} onDragStart={id=>{setDraggingDealId(id);setDropStageId(null)}} onDragEnd={finishDealDrag}/>)}{cards.length===0&&<div className="column-empty">{dealBadgeCount||search?'Нет сделок по фильтру':'Перетащите сделку сюда'}</div>}</div></section>})}{draggingDealId&&closedStages.length>0&&<div className="board-close-zones">{closedStages.map(stage=><div key={stage.id} className={'board-close-zone '+stage.kind+(dropStageId===stage.id?' is-drop-target':'')} onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='move';setDropStageId(stage.id)}} onDragLeave={()=>setDropStageId(null)} onDrop={e=>{e.preventDefault();const id=Number(e.dataTransfer.getData('text/plain'));finishDealDrag();if(id)moveDeal(id,stage.id)}}>{stage.name}</div>)}</div>}</div>}
      {view==='deals'&&dealMode!=='board'&&useArchive&&loadingArchive&&<div className="sales-loading">Загрузка сделок…</div>}
      {view==='deals'&&dealMode!=='board'&&(!useArchive||!loadingArchive)&&<DealTable remote={useArchive?{sort:archiveSort,setSort:setArchiveSort,count:archiveTotals.count,page:archivePage,setPage:changePage}:null} deals={visibleDeals} showPipeline={dealMode==='all'} onOpen={openDeal} api={api} users={users} auth={auth} customFields={customFields} columnsOpen={columnsOpen} onCloseColumns={()=>setColumnsOpen(false)} onError={message} onBulk={async(action,ids,payload)=>{try{await api('/deals/bulk',{method:'POST',body:{action,ids,...payload}});await refresh(undefined,true);return true}catch(err){message(err);return false}}}/>}
      {view==='dashboard'&&<Dashboard accountName={accountName} api={api} onError={message} stats={stats} deals={deals} tasks={tasks} users={users} currentUser={auth} onDeal={openDeal} onTasks={(state='open',filter={})=>{
        go('tasks');
        setTaskFilter({...emptyTaskFilter,...filter});
        setTaskState(state);
        setTaskMode(state==='done'?'list':'line');
      }} onMenu={()=>setMobileMenu(!mobileMenu)}/>}
      {view==='tasks'&&<TasksView clock={clock} fields={fields} onReschedule={reschedule} allTasks={tasks} canCreate={can(auth,'task','create')} tasks={visibleTasks} search={search} state={taskState} setState={value=>{setTaskState(value);setTaskFilter(current=>current.preset==='overdue'&&value!=='open'?{...current,preset:''}:current)}} filter={taskFilter} currentUserId={auth.id} mode={taskMode} onModeChange={setTaskMode} onDeal={openDeal} onEntity={openEntity} onEdit={t=>{setEditing(t);setModal('task')}} onComplete={completeTask} onReopen={async t=>!!(await save('/tasks/'+t.id,{completed:false},'PATCH'))} onDelete={async t=>{try{await api('/tasks/'+t.id,{method:'DELETE'});await refresh(undefined,true);return true}catch(error){message(error);return false}}} onBulk={async body=>{try{await api('/tasks/bulk',{method:'POST',body});await refresh(undefined,true);return true}catch(error){message(error);return false}}} users={assignableUsers(auth,users,'task')} canDelete={can(auth,'task','delete')} canEdit={can(auth,'task','edit')}/>}
      {view==='contacts'&&<EntityList kind="contact" filter={entityFilter} columnsOpen={columnsOpen} onCloseColumns={()=>setColumnsOpen(false)} customFields={customFields} api={api} users={users} auth={auth} onTasksCreated={()=>refresh(undefined,true)} onError={message} onCount={setEntityTotal} reloadToken={entityRevision} search={search} onOpen={c=>openEntity('contact',c.id)} onEdit={c=>{setEditing(c);setModal('contact')}}/>}
      {view==='companies'&&<EntityList kind="company" filter={entityFilter} columnsOpen={columnsOpen} onCloseColumns={()=>setColumnsOpen(false)} customFields={customFields} api={api} users={users} auth={auth} onTasksCreated={()=>refresh(undefined,true)} onError={message} onCount={setEntityTotal} reloadToken={entityRevision} search={search} onOpen={c=>openEntity('company',c.id)} onEdit={c=>{setEditing(c);setModal('company')}}/>}
      {view==='catalogs'&&<PersonalLists api={api} onError={message}/>}
      {view==='dialogs'&&<Dialogs api={api} onOpen={openDeal}/>}
      {view==='files'&&<FilesView api={api} search={search} onError={message} onCount={setFileTotal} onOpen={(kind,id)=>kind==='deal'?openDeal(id):openEntity(kind,id)} uploadOpen={fileUploadOpen} onCloseUpload={()=>setFileUploadOpen(false)}/>}
      {view==='all'&&<EntityList kind="all" filter={entityFilter} columnsOpen={columnsOpen} onCloseColumns={()=>setColumnsOpen(false)} customFields={customFields} api={api} users={users} auth={auth} onError={message} onCount={setEntityTotal} reloadToken={entityRevision} search={search} onOpen={c=>openEntity(c._kind,c.id)} onEdit={c=>{setEditing(c);setModal(c._kind)}}/>}
      {view==='mail'&&<MailPage api={api} auth={auth} summary={mailSummary} openRequest={mailOpenRequest} onOpenDeal={openDeal} onSettings={()=>{setSettingsSection('mail');go('settings')}} onChanged={()=>{loadMailSummary();loadNotifyCount()}} onError={message} onMenu={()=>setMobileMenu(!mobileMenu)}/>}
      {view==='analytics'&&<Analytics userId={auth.id} onTask={openTaskResult} users={users} fields={customFields} stageOptions={stages} pipeline={pipeline} pipelines={pipelines} onPipeline={async id=>refresh(id)} onDeal={id=>window.open(pathForDeal(id),'_blank','noopener')} onEntity={(kind,id)=>openEntity(kind,id)} isAdmin={auth.role==='admin'} onMenu={()=>setMobileMenu(!mobileMenu)}/>}
      {view==='inbox'&&<InboxPage items={inbox} selectedId={inboxId} pipeline={pipeline} stages={stages} users={assignableUsers(auth,users,'deal')} auth={auth} api={api} onError={message} onBack={()=>go('deals')} onCreated={()=>refresh()} onChanged={()=>refresh()} onAccepted={async id=>{await refresh();await openDeal(id)}} onOpenDeal={openDeal}/>}
      {view==='pipeline-settings'&&<PipelineDesigner fields={customFields} auth={auth} pipeline={pipeline} pipelines={pipelines} stages={stages} deals={deals} api={api} onError={message} onBack={()=>go('deals')} onSelectPipeline={id=>refresh(id)} onEditPipeline={p=>{setEditing(p);setModal('pipeline')}} onEditStage={stage=>{setEditing(stage);setModal('stage')}} onAddStage={()=>{setEditing({pipeline_id:pipeline});setModal('stage')}} onRefresh={refresh}/>}
      {view.startsWith('plugin:')&&<PluginPage view={view} auth={auth} onMenu={()=>setMobileMenu(!mobileMenu)}/>}
      {view==='settings'&&<SettingsPage key={settingsSection||'settings'} initialSection={settingsSection} auth={auth} users={users} groups={groups} pipelines={pipelines} pipeline={pipeline} stages={stages} customFields={customFields} api={api} onError={message} onAccountChange={setAccountName} onRefresh={refresh} onMenu={()=>setMobileMenu(!mobileMenu)} onAddCustomField={()=>{setEditing(null);setModal('customField')}} onEditCustomField={f=>{setEditing(f);setModal('customField')}} onAddUser={()=>{setEditing(null);setModal('user')}} onEditUser={u=>{setEditing(u);setModal('user')}} onAddPipeline={()=>{setEditing(null);setModal('pipeline')}} onEditPipeline={p=>{setEditing(p);setModal('pipeline')}} onAddStage={id=>{setEditing({pipeline_id:id||pipeline});setModal('stage')}} onEditStage={s=>{setEditing(s);setModal('stage')}} onAuthChange={patch=>setAuth(current=>({...current,...patch}))} onLogout={async()=>{await api('/logout',{method:'POST'});setAuth(null)}}/>}
      </>}
      {view==='dashboard'&&<footer className="crm-footer">
        <a href="https://polzaagency.ru/#contact" target="_blank" rel="noopener noreferrer"><strong>Нужны клиенты B2B?</strong> Polza Agency поможет наполнить воронку <span aria-hidden="true">↗</span></a>
        <a href="https://www.instagram.com/sorichev/" target="_blank" rel="noopener noreferrer" aria-label="Instagram Никиты Соричева">Instagram Никиты ↗</a>
      </footer>}
    </main>
    {error&&<div className="toast" role="alert">{error}<button onClick={()=>setError('')}><X size={15}/></button></div>}
    {globalSearch&&<GlobalSearch onOpenTask={openTaskResult} api={api} initialQuery={globalSearch.query} section={globalSearch.section} anchor={globalSearch.anchor} onSectionSearch={query=>{setSearch(query);setGlobalSearch(null)}} onClose={()=>setGlobalSearch(null)} onOpenDeal={openDeal} onOpenEntity={openEntity} onError={message}/>}
    {cardLayoutOpen&&view==='deals'&&dealMode==='board'&&<DealCardLayoutEditor pipelineName={pipelines.find(item=>item.id===pipeline)?.name} fields={dealCardFields} showAvatar={dealCardShowAvatar} customFields={customFields} onClose={()=>setCardLayoutOpen(false)} onSave={async ({fields,showAvatar})=>{try{const saved=await api('/pipelines/'+pipeline+'/card-layout',{method:'PUT',body:{fields,show_avatar:showAvatar}});setDealCardFields(saved.fields);setDealCardShowAvatar(saved.show_avatar);setCardLayoutOpen(false)}catch(error){message(error)}}}/>}
    {modal&&<Modal customFields={customFields} key={modal+String(editing?.id||'new')} type={modal} initial={editing} stages={stages} groups={groups} users={modal==='deal'?assignableUsers(auth,users,'deal'):modal==='task'?assignableUsers(auth,users,'task'):modal==='contact'?assignableUsers(auth,users,'contact'):modal==='company'?assignableUsers(auth,users,'company'):users} currentUser={auth} deals={deals} api={api} contacts={contacts} companies={companies} pipelines={pipelines} pipeline={pipeline} onRefresh={refresh} onClose={()=>{setModal(null);setEditing(null)}} onSave={async data=>{const path=modal==='deal'?editing?.id?'/deals/'+editing.id:'/deals/quick':modal==='task'?editing?.id?'/tasks/'+editing.id:'/tasks':modal==='contact'?editing?.id?'/contacts/'+editing.id:'/contacts':modal==='company'?editing?.id?'/companies/'+editing.id:'/companies':modal==='user'?editing?.id?'/users/'+editing.id:'/users':modal==='pipeline'?editing?.id?'/pipelines/'+editing.id:'/pipelines':modal==='customField'?editing?.id?'/custom-fields/'+editing.id:'/custom-fields':editing?.id?'/stages/'+editing.id:'/stages';const result=await save(path,data,editing?.id?'PATCH':'POST');if(result&&modal==='deal'&&result.id)openDeal(result.id);if(result&&modal==='pipeline'&&result.id)refresh(result.id)}}/>}
  </div>;
}

function Auth({setup,onAuth,onError}){
  const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[name,setName]=useState(''),[code,setCode]=useState(''),[needCode,setNeedCode]=useState(false),[busy,setBusy]=useState(false);
  const submit=async e=>{e.preventDefault();setBusy(true);try{onAuth(await api(setup?'/setup':'/login',{method:'POST',body:setup?{name,email,password}:{email,password,...(needCode?{code}:{})}}))}catch(err){if(err.data?.totp_required){setNeedCode(true);setCode('');if(!needCode){setBusy(false);return}}onError(err)}finally{setBusy(false)}};
  return <div className="auth-bg"><div className="auth-card"><div className="auth-logo">o</div><h1>OpenCRM</h1><p>{setup?'Создайте первый аккаунт администратора':needCode?'Введите шестизначный код из приложения-аутентификатора':'Войдите в рабочее пространство'}</p><form onSubmit={submit}>{setup&&<label>Имя<input required value={name} onChange={e=>setName(e.target.value)} placeholder="Ваше имя"/></label>}<label>Email<input required type="email" value={email} readOnly={needCode} onChange={e=>setEmail(e.target.value)} placeholder="name@company.ru"/></label><label>Пароль<input required type="password" readOnly={needCode} minLength={setup?10:1} value={password} onChange={e=>setPassword(e.target.value)} placeholder={setup?'Не менее 10 символов':'Пароль'}/></label>{needCode&&<label>Код подтверждения<input required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={e=>setCode(e.target.value)} placeholder="123 456"/></label>}<button className="blue-btn wide" disabled={busy}>{setup?'СОЗДАТЬ АККАУНТ':needCode?'ПОДТВЕРДИТЬ':'ВОЙТИ'}</button>{needCode&&<button type="button" className="auth-secondary" onClick={()=>{setNeedCode(false);setCode('');setPassword('')}}>Войти под другим аккаунтом</button>}</form><small>Данные хранятся на вашем сервере</small></div></div>;
}
function Empty({text}){return <div className="empty">{text}</div>}
function Stat({title,value,sub,danger}){return <div className="stat"><span>{title}</span><b className={danger?'danger':''}>{value}</b><small>{sub}</small></div>}
function Modal({customFields,type,initial,stages,users,groups,currentUser,deals,contacts,companies,pipelines,pipeline,api,onClose,onSave,onRefresh}){const defaults={name:'',title:'',amount:0,stage_id:initial?.stage_id||stages[0]?.id,owner_id:initial?.owner_id||currentUser.id,company_id:'',contact_id:'',pipeline_id:pipeline,source:'',tags:'',description:'',loss_reason:'',due_at:today(),duration_minutes:30,all_day:false,task_type:'Связаться',role:'member',deal_access:'all',task_access:'all',color:'#bcd3f6',entity_type:'deal',field_type:'text'};const [form,setForm]=useState({...defaults,...initial,...(type==='task'&&initial?.due_at?{due_at:localInput(initial.due_at)}:{})});const [busy,setBusy]=useState(false);const set=(key,val)=>setForm(f=>({...f,[key]:val}));const title={deal:initial?.id?'Изменить сделку':'Новая сделка',task:initial?.id?'Изменить задачу':'Новая задача',contact:initial?.id?'Изменить контакт':'Новый контакт',company:initial?.id?'Изменить компанию':'Новая компания',user:initial?.id?'Изменить сотрудника':'Новый сотрудник',pipeline:initial?.id?'Изменить воронку':'Новая воронка',stage:initial?.id?'Изменить этап':'Новый этап',customField:initial?.id?'Изменить поле':'Новое поле'}[type];const submit=async e=>{e.preventDefault();setBusy(true);const data={...form};if(type==='deal'){data.amount=Number(data.amount)||0;data.stage_id=Number(data.stage_id);data.owner_id=Number(data.owner_id)||null;data.company_id=Number(data.company_id)||null;data.contact_id=Number(data.contact_id)||null}if(type==='task'){data.owner_id=Number(data.owner_id)||null;data.deal_id=Number(data.deal_id)||null;data.contact_id=Number(data.contact_id)||null;data.company_id=Number(data.company_id)||null;if(data.due_at){const due=fromAccountDateTime(data.all_day?data.due_at.slice(0,10)+'T23:59':data.due_at);data.due_at=due.toISOString()}else data.due_at=null;data.duration_minutes=data.all_day?0:Number(data.duration_minutes)||0;data.all_day=!!data.all_day}if(type==='contact')data.company_id=Number(data.company_id)||null;if(type==='stage')data.pipeline_id=Number(data.pipeline_id);await onSave(data);setBusy(false)};const field=(label,key,props={})=><label key={key}>{label}<input value={form[key]??''} onChange={e=>set(key,e.target.value)} {...props}/></label>;const select=(label,key,opts)=><label key={key}>{label}<select value={form[key]??''} onChange={e=>setForm(current=>type==='task'&&['deal_id','contact_id','company_id'].includes(key)&&e.target.value?{...current,deal_id:'',contact_id:'',company_id:'',[key]:e.target.value}:{...current,[key]:e.target.value})}>{opts.map(([v,t])=><option value={v} key={v}>{t}</option>)}</select></label>;if(type==='task')return <TaskComposer initial={initial} users={users} currentUser={currentUser} deals={deals} contacts={contacts} companies={companies} onClose={onClose} onSave={onSave}/>;if(type==='deal'&&!initial?.id)return <NewDealForm initial={initial} fields={customFields} stages={stages} users={users} currentUser={currentUser} contacts={contacts} companies={companies} onClose={onClose} onSave={onSave}/>;if(type==='customField')return <CustomFieldEditor initial={initial} onClose={onClose} onSave={onSave}/>;if(type==='user')return <UserEditor initial={initial} groups={groups} currentUser={currentUser} api={api} onClose={onClose} onSave={onSave} onRefresh={onRefresh}/>;return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><div className="modal"><div className="modal-head"><h2>{title}</h2><button onClick={onClose}><X size={19}/></button></div><form onSubmit={submit} className="modal-form">{type==='deal'&&<>{field('Название сделки','name',{required:true,autoFocus:true})}{select('Этап','stage_id',stages.map(s=>[s.id,s.name]))}{stages.find(stage=>stage.id===Number(form.stage_id))?.kind==='lost'&&select('Причина отказа','loss_reason',lossReasons.map(reason=>[reason==='Без причины'?'':reason,reason]))}{field('Бюджет, ₽','amount',{type:'number',min:0})}{select('Ответственный','owner_id',users.map(u=>[u.id,u.name]))}{select('Контакт','contact_id',[['','—'],...contacts.map(c=>[c.id,c.name])])}{select('Компания','company_id',[['','—'],...companies.map(c=>[c.id,c.name])])}{field('Источник','source',{placeholder:'Сайт, рекомендация, outreach…'})}{field('Теги','tags',{placeholder:'Через запятую'})}<label>Описание<textarea value={form.description||''} onChange={e=>set('description',e.target.value)}/></label></>}{type==='task'&&<>{select('Тип задачи','task_type',[['Связаться','Связаться'],['Встреча','Встреча'],['Письмо','Письмо'],['Другое','Другое']])}{field('Что нужно сделать','title',{required:true,autoFocus:true})}<TaskScheduleFields form={form} set={set}/>{select('Ответственный','owner_id',users.map(u=>[u.id,u.name]))}{select('Сделка','deal_id',[['','—'],...deals.map(d=>[d.id,d.name]),...(initial?.deal_id&&!deals.some(d=>d.id===initial.deal_id)?[[initial.deal_id,'Сделка #'+initial.deal_id]]:[])])}{select('Контакт','contact_id',[['','—'],...contacts.map(c=>[c.id,c.name]),...(initial?.contact_id&&!contacts.some(c=>c.id===initial.contact_id)?[[initial.contact_id,'Контакт #'+initial.contact_id]]:[])])}{select('Компания','company_id',[['','—'],...companies.map(c=>[c.id,c.name]),...(initial?.company_id&&!companies.some(c=>c.id===initial.company_id)?[[initial.company_id,'Компания #'+initial.company_id]]:[])])}</>}{type==='contact'&&<>{field('Имя','name',{required:true,autoFocus:true})}{select('Компания','company_id',[['','—'],...companies.map(c=>[c.id,c.name])])}{select('Ответственный','owner_id',users.map(u=>[u.id,u.name]))}{field('Должность','position')}{field('Телефон','phone')}{field('Email','email',{type:'email'})}{field('Теги','tags',{placeholder:'Через запятую'})}<label>Примечание<textarea value={form.notes||''} onChange={e=>set('notes',e.target.value)}/></label></>}{type==='company'&&<>{field('Название компании','name',{required:true,autoFocus:true})}{select('Ответственный','owner_id',users.map(u=>[u.id,u.name]))}{field('Сайт','website')}{field('Адрес','address')}{field('Телефон','phone')}{field('Email','email',{type:'email'})}{field('Теги','tags',{placeholder:'Через запятую'})}<label>Примечание<textarea value={form.notes||''} onChange={e=>set('notes',e.target.value)}/></label></>}{type==='user'&&<>{field('Имя','name',{required:true,autoFocus:true})}{field('Email','email',{required:true,type:'email'})}{!initial?.id&&field('Пароль (от 10 символов)','password',{required:true,type:'password',minLength:10})}{select('Роль','role',[['member','Сотрудник'],['admin','Администратор']])}{form.role==='member'&&<>{select('Доступ к сделкам','deal_access',[['all','Все сделки'],['own','Если ответственный']])}{select('Доступ к задачам','task_access',[['all','Все задачи'],['own','Если ответственный']])}</>}</>}{type==='pipeline'&&field('Название воронки','name',{required:true,autoFocus:true})}{type==='customField'&&<>{!initial?.id&&select('Раздел','entity_type',[['deal','Сделка'],['contact','Контакт'],['company','Компания']])}{field('Название поля','name',{required:true,autoFocus:true})}{!initial?.id&&select('Тип','field_type',[['text','Текст'],['number','Число'],['date','Дата'],['url','Ссылка']])}</>}{type==='stage'&&<>{field('Название этапа','name',{required:true,autoFocus:true})}{field('Цвет','color',{type:'color'})}</>}<div className="modal-actions"><button type="button" onClick={onClose}>Отмена</button><button className="blue-btn" disabled={busy}>Сохранить</button></div></form></div></div>}

const newMemberPermissions=()=>Object.fromEntries(['deal','contact','company','task'].map(entity=>[entity,{create:true,edit:true,delete:false,export:false}]));
function UserEditor({initial,groups,currentUser,api,onClose,onSave,onRefresh}){
  const [form,setForm]=useState({name:initial?.name||'',email:initial?.email||'',password:'',role:initial?.role||'member',deal_access:initial?.deal_access||'all',task_access:initial?.task_access||'all',contact_access:initial?.contact_access||'all',company_access:initial?.company_access||'all',group_id:initial?.group_id||'',access_role_id:initial?.access_role_id||'',permissions:initial?.permissions||newMemberPermissions()});
  const [busy,setBusy]=useState(false),[roles,setRoles]=useState([]);
  useEffect(()=>{api('/access-roles').then(setRoles).catch(()=>setRoles([]))},[]);
  const set=(key,value)=>setForm(current=>({...current,[key]:value}));
  const setPermission=(entity,action,enabled)=>setForm(current=>({...current,permissions:{...current.permissions,[entity]:{...current.permissions[entity],[action]:enabled}}}));
  const selectedRole=roles.find(role=>Number(role.id)===Number(form.access_role_id));
  const submit=async event=>{event.preventDefault();setBusy(true);try{const payload={name:form.name,email:form.email,role:form.role,deal_access:form.deal_access,task_access:form.task_access,contact_access:form.contact_access,company_access:form.company_access,group_id:Number(form.group_id)||null,access_role_id:Number(form.access_role_id)||null,permissions:form.permissions};await onSave(initial?.id?payload:{...payload,password:form.password})}finally{setBusy(false)}};
  const matrix=[['deal','Сделки / Покупатели','deal_access'],['contact','Контакты','contact_access'],['company','Компании','company_access'],['task','Задачи','task_access']];
  const accessCell=(entity,action)=>entity==='task'&&action==='export'?<span className="user-rights-unavailable" title="Это действие недоступно для задач">—</span>:<button type="button" className={'user-permission-button '+(form.permissions?.[entity]?.[action]===false?'denied':'granted')} aria-label={`${action==='create'?'Создание':action==='edit'?'Правка':action==='delete'?'Удаление':'Экспорт'}: ${entity}`} aria-pressed={form.permissions?.[entity]?.[action]!==false} title={form.permissions?.[entity]?.[action]===false?'Запрещено':'Разрешено'} onClick={()=>setPermission(entity,action,form.permissions?.[entity]?.[action]===false)}>{form.permissions?.[entity]?.[action]===false?'×':'✓'}</button>;
  return <div className="modal-backdrop user-rights-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}}><aside className="user-rights-panel"><form onSubmit={submit}><header className="user-rights-top"><button type="button" onClick={onClose}>Отменить</button><button className="user-rights-save" disabled={busy}>{busy?'Сохраняем…':'Сохранить'}</button></header><div className="user-rights-scroll"><section className="user-profile-card"><div className="user-avatar">{(form.name||'?').trim().slice(0,1).toUpperCase()}</div><div className="user-profile-fields"><label>Имя<input required maxLength={120} value={form.name} onChange={event=>set('name',event.target.value)}/></label><label>Email<input required type="email" autoComplete="off" maxLength={254} value={form.email} onChange={event=>set('email',event.target.value)}/></label><label>Группа<select value={form.group_id} onChange={event=>set('group_id',event.target.value)}><option value="">Без группы</option>{groups.map(group=><option key={group.id} value={group.id}>{group.name}</option>)}</select></label>{!initial?.id&&<label>Пароль<input required type="password" autoComplete="new-password" minLength={10} value={form.password} onChange={event=>set('password',event.target.value)} placeholder="Не менее 10 символов"/></label>}</div></section><div className="user-role-switch"><button type="button" className={form.role==='admin'?'active':''} onClick={()=>set('role','admin')}>Администратор</button><button type="button" className={form.role==='member'?'active':''} onClick={()=>set('role','member')}>Свои права</button></div>{form.role==='member'&&<section className="user-rights-card"><label>Сохранённая роль доступа<select value={form.access_role_id} onChange={event=>set('access_role_id',event.target.value)}><option value="">Без роли — прежние права</option>{roles.map(role=><option key={role.id} value={role.id}>{role.name}</option>)}</select></label>{selectedRole&&<div className="access-role-summary"><h4>Итоговые права роли «{selectedRole.name}»</h4>{policySummary(selectedRole.policy).map(line=><p key={line}>{line}</p>)}</div>}{!selectedRole&&<p className="security-hint">Матрица ниже задаёт прежние права; при выборе роли она не применяется.</p>}</section>}{form.role==='member'?<section className="user-rights-card"><div className="user-rights-matrix"><div className="user-rights-heading"><strong>РАЗДЕЛ</strong><strong>СОЗДАНИЕ</strong><strong>ПРОСМОТР</strong><strong>ПРАВКА</strong><strong>УДАЛЕНИЕ</strong><strong>ЭКСПОРТ</strong></div>{matrix.map(([entity,label,scope])=><div className="user-rights-row" key={entity}><strong>{label}</strong>{accessCell(entity,'create')}<div className="user-rights-view">{scope?<select aria-label={`Просмотр: ${label}`} value={form[scope]} onChange={event=>set(scope,event.target.value)}><option value="all">Разрешено</option><option value="own">Если ответственный</option></select>:<span>Разрешено</span>}</div>{accessCell(entity,'edit')}{accessCell(entity,'delete')}{accessCell(entity,'export')}</div>)}</div><p>Зелёная отметка разрешает действие, крестик запрещает. Просмотр сделок, контактов, компаний и задач можно ограничить ответственным. Удаление и экспорт новым сотрудникам выключены — включайте их только тем, кому они нужны.</p></section>:<section className="user-rights-card user-admin-note">Администратор имеет полный доступ ко всем разделам и настройкам.</section>}{initial?.id&&<UserAccessActions user={initial} api={api} isSelf={initial.id===currentUser?.id} onChanged={onRefresh}/>}</div></form></aside></div>;
}

createRoot(document.getElementById('root')).render(<App/>);
