import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { accessResources, accessActions, accessScopes, policySummary } from './access.js';
import './access-roles.css';

const resourceNames = {deal: 'Сделки', contact: 'Контакты', company: 'Компании', task: 'Задачи'};
const actionNames = {read: 'просмотр', create: 'создание', edit: 'правка', delete: 'удаление', export: 'экспорт'};
const scopeNames = {none: 'нет доступа', own: 'только свои', group: 'своей группы', all: 'все'};

function blankPolicy() {
  const policy = {version: 1, mail: {read: false, send: false, manage: false}, files: {read: false, download: false, upload: false, delete: false}};
  for (const resource of accessResources) {
    policy[resource] = {scope: 'none', actions: Object.fromEntries(accessActions.map(action => [action, false])), stage_ids: []};
  }
  return policy;
}
const clone = value => JSON.parse(JSON.stringify(value));

export default function AccessRolesSettings({api, onError}) {
  const [roles, setRoles] = useState([]);
  const [stages, setStages] = useState([]);
  const [pipelines, setPipelines] = useState([]);
  const [editing, setEditing] = useState(null);
  const [name, setName] = useState('');
  const [policy, setPolicy] = useState(blankPolicy());
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      setRoles(await api('/access-roles'));
      const ps = await api('/pipelines');
      setPipelines(ps);
      const lists = await Promise.all(ps.map(p => api('/stages?pipeline_id=' + p.id)));
      setStages(ps.flatMap((p, index) => lists[index].map(stage => ({...stage, pipeline_name: p.name}))));
    } catch (error) { onError(error); }
  };
  useEffect(() => { load(); }, []);
  const open = role => {
    setEditing(role || {});
    setName(role?.name || '');
    setPolicy(role?.policy ? {...clone(role.policy), version: role.policy.version || 1} : blankPolicy());
  };
  const setResource = (resource, patch) => setPolicy(current => ({...current, [resource]: {...current[resource], ...patch}}));
  const setAction = (resource, action, enabled) => setResource(resource, {actions: {...policy[resource].actions, [action]: enabled}});
  const toggleStage = id => {
    const current = policy.deal.stage_ids || [];
    setResource('deal', {stage_ids: current.includes(Number(id)) ? current.filter(item => item !== Number(id)) : [...current, Number(id)]});
  };
  const save = async event => {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const body = {name: name.trim(), policy};
      const saved = editing?.id
        ? await api('/access-roles/' + editing.id, {method: 'PATCH', body})
        : await api('/access-roles', {method: 'POST', body});
      setEditing(saved);
      setName(saved.name);
      setPolicy({...clone(saved.policy), version: saved.policy.version || 1});
      await load();
    } catch (error) { onError(error); } finally { setBusy(false); }
  };
  const remove = async role => {
    if (!window.confirm(`Удалить роль «${role.name}»?`)) return;
    try { await api('/access-roles/' + role.id, {method: 'DELETE'}); if (editing?.id === role.id) open(null); await load(); }
    catch (error) { onError(error); }
  };
  const summary = useMemo(() => policySummary(policy), [policy]);
  const stagesByPipeline = useMemo(() => pipelines.map(p => ({pipeline: p, stages: stages.filter(stage => Number(stage.pipeline_id) === Number(p.id))})), [pipelines, stages]);
  return <div className="settings-body access-roles-page">
    <div className="settings-section-heading"><div><h2>Роли и права</h2><p>Сохранённая роль заменяет старые галочки и области видимости. Сотрудники без роли сохраняют прежние права.</p></div><button type="button" className="blue-btn" onClick={() => open(null)}><Plus size={15}/> НОВАЯ РОЛЬ</button></div>
    <div className="access-roles-layout">
      <section className="settings-card access-roles-list">
        <div className="settings-card-title"><h3>Сохранённые роли</h3><span>Сотрудников: {roles.reduce((total, role) => total + role.assigned_users, 0)}</span></div>
        {roles.map(role => <div className={'access-role-row' + (editing?.id === role.id ? ' selected' : '')} key={role.id}>
          <button type="button" className="access-role-open" onClick={() => open(role)}><strong>{role.name}</strong><small>Версия {role.version} · назначена: {role.assigned_users}</small></button>
          <button type="button" className="access-role-delete" aria-label={`Удалить роль ${role.name}`} title="Удалить роль" onClick={() => remove(role)}><Trash2 size={15}/></button>
        </div>)}
        {!roles.length && <p className="settings-no-results">Сохранённых ролей пока нет</p>}
      </section>
      <form className="settings-card access-role-editor" onSubmit={save}>
        <div className="settings-card-title"><h3>{editing?.id ? `Роль: ${editing.name}` : 'Новая роль'}</h3>{editing?.id && <small>Версия {editing.version}</small>}</div>
        <div className="settings-form-row"><label htmlFor="access-role-name">Название</label><input id="access-role-name" required maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder="Например, Менеджер продаж"/></div>
        <div className="access-role-resources">
          {accessResources.map(resource => <section className="access-role-resource" key={resource}>
            <div className="access-role-resource-head"><h4>{resourceNames[resource]}</h4><label>Область<select value={policy[resource].scope} onChange={event => setResource(resource, {scope: event.target.value})}>{accessScopes.map(scope => <option key={scope} value={scope}>{scopeNames[scope]}</option>)}</select></label></div>
            <div className="access-role-actions">{accessActions.map(action => <label key={action}><input type="checkbox" checked={policy[resource].actions[action] === true} onChange={event => setAction(resource, action, event.target.checked)}/> {actionNames[action]}</label>)}</div>
            {resource === 'deal' && <details className="access-role-stages"><summary>Этапы сделок{policy.deal.stage_ids?.length ? `: выбрано ${policy.deal.stage_ids.length}` : ': без ограничений'}</summary>
              <p>Если выбраны этапы, базовая область дополнительно сужается до сделок на этих этапах. Пустой список — все этапы.</p>
              {stagesByPipeline.map(({pipeline, stages: list}) => <div key={pipeline.id}><strong>{pipeline.name}</strong>{list.map(stage => <label key={stage.id}><input type="checkbox" checked={policy.deal.stage_ids?.includes(Number(stage.id)) === true} onChange={() => toggleStage(stage.id)}/> {stage.name}</label>)}</div>)}
            </details>}
          </section>)}
          <section className="access-role-resource"><div className="access-role-resource-head"><h4>Почта</h4></div><div className="access-role-actions">{[['read','чтение'],['send','отправка'],['manage','управление ящиками']].map(([key, label]) => <label key={key}><input type="checkbox" checked={policy.mail[key] === true} onChange={event => setPolicy(current => ({...current, mail: {...current.mail, [key]: event.target.checked}}))}/> {label}</label>)}</div></section>
          <section className="access-role-resource"><div className="access-role-resource-head"><h4>Файлы</h4></div><div className="access-role-actions">{[['read','просмотр'],['download','скачивание'],['upload','загрузка'],['delete','удаление']].map(([key, label]) => <label key={key}><input type="checkbox" checked={policy.files[key] === true} onChange={event => setPolicy(current => ({...current, files: {...current.files, [key]: event.target.checked}}))}/> {label}</label>)}</div></section>
        </div>
        <div className="access-role-summary"><h4>Итоговые права роли</h4>{summary.map(line => <p key={line}>{line}</p>)}</div>
        <div className="settings-save"><button type="button" onClick={() => open(null)} disabled={busy}>Сбросить</button><button className="blue-btn" disabled={busy || !name.trim()}>{busy ? 'СОХРАНЯЕМ…' : 'СОХРАНИТЬ РОЛЬ'}</button></div>
      </form>
    </div>
  </div>;
}
