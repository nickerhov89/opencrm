// Unified access policy for employees. A saved role (users.access_role_id -> access_roles.policy_json)
// replaces the old *_access + permissions_json pair. Employees without a role keep their old policy,
// derived from those columns, so the migration does not silently widen or narrow existing access.
//
// Every resource has one record scope (none/own/group/all) and a set of actions. A deal additionally
// may be limited to a list of stages: the base scope is checked first, then the stage list narrows it.
export const accessResources = ['deal', 'contact', 'company', 'task'];
export const accessActions = ['read', 'create', 'edit', 'delete', 'export'];
export const accessScopes = ['none', 'own', 'group', 'all'];
export const policyVersion = 1;

const parseJson = raw => {
  if (raw && typeof raw === 'object') return raw;
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
};
const bool = value => value === true;
const uniqueIds = list => [...new Set((Array.isArray(list) ? list : []).map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];

function defaultActions() {
  return Object.fromEntries(accessActions.map(action => [action, false]));
}
function allActions(resource) {
  return Object.assign(defaultActions(), {
    read: true, create: true, edit: true, delete: true,
    // There is no task export endpoint; keep the historic matrix intact.
    export: resource !== 'task',
  });
}

function normalizeResource(input, base) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const fallback = base || { scope: 'none', actions: defaultActions(), stage_ids: [] };
  const scope = accessScopes.includes(source.scope) ? source.scope : fallback.scope;
  const actions = {};
  for (const action of accessActions) {
    const raw = source.actions && typeof source.actions === 'object' && !Array.isArray(source.actions)
      ? source.actions[action]
      : source[action];
    actions[action] = typeof raw === 'boolean' ? raw : bool(fallback.actions?.[action]);
  }
  const stageIds = Object.prototype.hasOwnProperty.call(source, 'stage_ids')
    ? uniqueIds(source.stage_ids)
    : uniqueIds(fallback.stage_ids);
  return { scope, actions, stage_ids: stageIds };
}

function normalizeMail(input, base) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const fallback = base || { read: false, send: false, manage: false };
  const out = {};
  for (const action of ['read', 'send', 'manage']) {
    const raw = source[action];
    out[action] = typeof raw === 'boolean' ? raw : bool(fallback[action]);
  }
  return out;
}

function normalizeFiles(input, base) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const fallback = base || { read: false, download: false, upload: false, delete: false };
  const out = {};
  for (const action of ['read', 'download', 'upload', 'delete']) {
    const raw = source[action];
    out[action] = typeof raw === 'boolean' ? raw : bool(fallback[action]);
  }
  return out;
}

// Accepts the stored policy or user input. Missing parts are taken from base (or denied).
export function normalizePolicy(input, base = null, { legacy = false } = {}) {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const basePolicy = base && typeof base === 'object' ? base : null;
  const policy = { version: policyVersion, legacy: !!legacy };
  for (const resource of accessResources) policy[resource] = normalizeResource(source[resource], basePolicy?.[resource]);
  policy.mail = normalizeMail(source.mail, basePolicy?.mail);
  policy.files = normalizeFiles(source.files, basePolicy?.files);
  return policy;
}

export function emptyPolicy() {
  return normalizePolicy({}, null);
}

export function fullPolicy() {
  const policy = emptyPolicy();
  for (const resource of accessResources) {
    policy[resource] = {
      scope: 'all',
      actions: allActions(resource),
      stage_ids: [],
    };
  }
  policy.mail = { read: true, send: true, manage: true };
  policy.files = { read: true, download: true, upload: true, delete: true };
  return policy;
}

// The policy an employee had before access roles existed.
export function legacyPolicy(user) {
  const admin = user.role === 'admin';
  const permissions = parseJson(user.permissions_json);
  const actionsFor = resource => {
    if (admin) return allActions(resource);
    const p = permissions?.[resource] && typeof permissions[resource] === 'object' ? permissions[resource] : {};
    return {
      read: true,
      create: bool(p.create),
      edit: bool(p.edit),
      delete: bool(p.delete),
      export: resource === 'task' ? false : bool(p.export),
    };
  };
  const scopeFor = resource => admin || user[`${resource}_access`] !== 'own' ? 'all' : 'own';
  const policy = {
    version: policyVersion,
    legacy: true,
    deal: { scope: scopeFor('deal'), actions: actionsFor('deal'), stage_ids: [] },
    contact: { scope: scopeFor('contact'), actions: actionsFor('contact'), stage_ids: [] },
    company: { scope: scopeFor('company'), actions: actionsFor('company'), stage_ids: [] },
    task: { scope: scopeFor('task'), actions: actionsFor('task'), stage_ids: [] },
    mail: {
      read: true,
      send: admin || bool(permissions?.deal?.edit),
      manage: admin,
    },
    // Legacy file access is checked per parent entity (download = export, upload = edit, delete = delete)
    // in createAccess(). These flags only describe the separate new-role model.
    files: { read: true, download: true, upload: true, delete: true },
  };
  return policy;
}

// rolePolicyJson is the value of access_roles.policy_json joined into the user row.
export function policyForUser(user) {
  if (user.role === 'admin') return fullPolicy();
  if (user.access_role_policy != null) {
    try {
      return normalizePolicy(parseJson(user.access_role_policy));
    } catch {
      // A broken saved role must not fall back to the wider legacy policy.
      return emptyPolicy();
    }
  }
  return legacyPolicy(user);
}

// Access checks and parameterised SQL for one request. The SQL API uses "?" placeholders and returns
// { sql, params } so callers can append it to queries without interpolating user-controlled values.
export function createAccess(user, policy = policyForUser(user)) {
  const groupId = user.group_id == null ? null : Number(user.group_id);
  const userId = Number(user.id);
  const aliasName = alias => {
    if (!/^[a-z_][a-z0-9_]*$/i.test(alias)) throw new Error('Неверный псевдоним таблицы');
    return alias;
  };
  const rule = resource => policy?.[resource] || null;
  const inScope = (current, ctx = {}) => {
    if (!current || current.scope === 'none') return false;
    if (current.scope === 'all') return true;
    if (current.scope === 'own') return ctx.ownerId != null && Number(ctx.ownerId) === userId;
    if (current.scope === 'group') {
      return groupId != null && ctx.ownerGroupId != null && Number(ctx.ownerGroupId) === groupId;
    }
    return false;
  };
  const stageAllowed = stageId => {
    const stages = policy.deal?.stage_ids || [];
    if (!stages.length) return true;
    return stageId != null && stages.includes(Number(stageId));
  };
  return {
    user,
    policy,
    isAdmin: user.role === 'admin',
    can(action, resource, ctx = {}) {
      const current = rule(resource);
      if (!current || current.actions?.[action] !== true) return false;
      if (!inScope(current, ctx)) return false;
      if (resource === 'deal' && ctx.stageId !== undefined && !stageAllowed(ctx.stageId)) return false;
      return true;
    },
    // The base scope an action applies to (for interfaces and explicit decision messages).
    scope(resource, action = 'read') {
      const current = rule(resource);
      return current?.actions?.[action] === true ? current.scope : 'none';
    },
    stages() { return policy.deal?.stage_ids || []; },
    stageAllowed,
    canMail(action) { return policy?.mail?.[action] === true; },
    canFile(action, entity, ctx = {}) {
      if (!accessResources.includes(entity)) return false;
      if (policy?.files?.read !== true) return false;
      if (!this.can('read', entity, ctx)) return false;
      if (policy.legacy) {
        if (action === 'read') return true;
        if (action === 'download') return this.can('export', entity, ctx);
        if (action === 'upload') return this.can('edit', entity, ctx);
        if (action === 'delete') return this.can('delete', entity, ctx);
        return false;
      }
      return policy?.files?.[action] === true;
    },
    // SQL condition for a list/query over table alias. Caller adds deleted_at and other filters.
    sql(resource, action, alias = 't', ownerColumn = 'owner_id') {
      const table = aliasName(alias);
      const column = aliasName(ownerColumn);
      const current = rule(resource);
      if (!current || current.actions?.[action] !== true || current.scope === 'none') {
        return { sql: 'FALSE', params: [] };
      }
      let sql, params;
      if (current.scope === 'all') {
        sql = 'TRUE';
        params = [];
      } else if (current.scope === 'own') {
        sql = `${table}.${column} = ?`;
        params = [user.id];
      } else if (current.scope === 'group') {
        if (groupId == null) return { sql: 'FALSE', params: [] };
        sql = `${table}.${column} IN (SELECT gu.id FROM users gu WHERE gu.group_id = ?)`;
        params = [groupId];
      } else {
        return { sql: 'FALSE', params: [] };
      }
      if (resource === 'deal' && current.stage_ids?.length) {
        sql = `(${sql} AND ${table}.stage_id IN (${current.stage_ids.map(() => '?').join(',')}))`;
        params = [...params, ...current.stage_ids];
      }
      return { sql, params };
    },
    // Same condition with the caller's numeric ids written as SQL literals. For complex composed
    // subqueries (lists, reports) where threading a parameter array through every branch is fragile.
    // Every value here comes from the session/DB and is already a validated integer.
    sqlText(resource, action, alias = 't', ownerColumn = 'owner_id') {
      const table = aliasName(alias);
      const column = aliasName(ownerColumn);
      const current = rule(resource);
      if (!current || current.actions?.[action] !== true || current.scope === 'none') return 'FALSE';
      let sql;
      if (current.scope === 'all') sql = 'TRUE';
      else if (current.scope === 'own') sql = `${table}.${column} = ${userId}`;
      else if (current.scope === 'group') {
        sql = groupId == null ? 'FALSE' : `${table}.${column} IN (SELECT gu.id FROM users gu WHERE gu.group_id = ${groupId})`;
      } else sql = 'FALSE';
      if (resource === 'deal' && current.stage_ids?.length) {
        sql = `(${sql} AND ${table}.stage_id IN (${current.stage_ids.join(',')}))`;
      }
      return sql;
    },
    // The same for a row already loaded: owner_id/owner_group_id/stage_id. Useful for short checks.
    canRow(action, resource, row = {}) {
      return this.can(action, resource, {
        ownerId: row.owner_id,
        ownerGroupId: row.owner_group_id,
        stageId: row.stage_id,
      });
    },
    // Whether a file attached to a row of the parent entity may be viewed/used.
    canFileRow(action, entity, row = {}) {
      return this.canFile(action, entity, {
        ownerId: row.owner_id,
        ownerGroupId: row.owner_group_id,
        stageId: row.stage_id,
      });
    },
  };
}

// Minimal SQL helper for modules that only receive a user and a bare policy, e.g. reports.
export function sqlFor(user, policy, resource, action, alias = 't') {
  return createAccess(user, policy).sql(resource, action, alias);
}

export function validatePolicy(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (input.version !== undefined && input.version !== policyVersion) return null;
  for (const resource of accessResources) {
    const current = input[resource];
    if (current == null || typeof current !== 'object' || Array.isArray(current)) return null;
    if (current.scope !== undefined && !accessScopes.includes(current.scope)) return null;
    if (current.actions !== undefined) {
      if (!current.actions || typeof current.actions !== 'object' || Array.isArray(current.actions)) return null;
      for (const [action, value] of Object.entries(current.actions)) {
        if (!accessActions.includes(action) || typeof value !== 'boolean') return null;
      }
    }
    for (const action of accessActions) {
      if (current[action] !== undefined && typeof current[action] !== 'boolean') return null;
    }
    if (current.stage_ids !== undefined) {
      if (!Array.isArray(current.stage_ids) || current.stage_ids.length > 1000) return null;
      if (current.stage_ids.some(id => !Number.isSafeInteger(Number(id)) || Number(id) <= 0)) return null;
    }
  }
  for (const group of ['mail', 'files']) {
    if (input[group] === undefined) continue;
    if (!input[group] || typeof input[group] !== 'object' || Array.isArray(input[group])) return null;
    for (const [key, value] of Object.entries(input[group])) {
      const allowed = group === 'mail' ? ['read', 'send', 'manage'] : ['read', 'download', 'upload', 'delete'];
      if (!allowed.includes(key) || typeof value !== 'boolean') return null;
    }
  }
  return normalizePolicy(input);
}
