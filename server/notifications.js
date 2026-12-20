// The «Сообщения» panel at the bottom of the menu: what needs the employee's attention, built from the
// data on request (nothing is stored except when the panel was last opened).
//   - overdue tasks and tasks due within the personal reminder window (own tasks, linked entities still readable);
//   - unread incoming letters of visible deals and explicitly allowed mailboxes;
//   - new requests in «Неразобранное» (who may create deals);
//   - unread «Чат» messages from colleagues (30 days), until the deal is opened.
import {unreadChat} from './team-chat.js';

const iso = date => date.toISOString();

export function registerNotifications(app, db, {auth}) {
  async function collect(req) {
    let preferences={};
    try { preferences=JSON.parse(req.user.notification_preferences||'{}')||{} } catch {}
    const reminderMs=(preferences.reminder_minutes||60)*60000;
    const now = new Date(), soon = new Date(now.getTime() + reminderMs), week = new Date(now.getTime() - 7 * 864e5);
    const user = req.user, admin = req.access?.isAdmin === true, items = [];
    const dealRead = req.access.sqlText('deal', 'read', 'd');
    const taskVisible = `(${req.access.sqlText('task','read','t')}) AND (t.deal_id IS NULL OR (d.id IS NOT NULL AND d.deleted_at IS NULL AND (${dealRead}))) AND (t.contact_id IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL AND (${req.access.sqlText('contact','read','c')}))) AND (t.company_id IS NULL OR (co.id IS NOT NULL AND co.deleted_at IS NULL AND (${req.access.sqlText('company','read','co')})))`;
    // Отдельные лимиты, чтобы длинный интервал не скрывал просроченные задачи.
    const tasks = await db.prepare(`WITH visible AS (
      SELECT t.id,t.title,t.task_type,t.due_at,t.all_day,t.deal_id,t.contact_id,t.company_id,d.name deal_name FROM tasks t LEFT JOIN deals d ON d.id=t.deal_id LEFT JOIN contacts c ON c.id=t.contact_id LEFT JOIN companies co ON co.id=t.company_id
      WHERE t.owner_id=? AND t.completed_at IS NULL AND t.deleted_at IS NULL AND ${taskVisible} AND t.due_at IS NOT NULL AND sqlite_ts(t.due_at)<sqlite_ts(?)
    )
    (SELECT * FROM visible WHERE sqlite_ts(due_at)<sqlite_ts(?) ORDER BY sqlite_ts(due_at) DESC,id LIMIT 100)
    UNION ALL
    (SELECT * FROM visible WHERE sqlite_ts(due_at)>=sqlite_ts(?) ORDER BY sqlite_ts(due_at),id LIMIT 100)`).all(user.id, iso(soon), iso(now), iso(now));
    for (const task of tasks) {
      const dueAt = Date.parse(task.due_at.includes('T')?task.due_at:task.due_at.replace(' ', 'T')+'Z');
      const overdue = dueAt < now.getTime();
      items.push({id: `task:${task.id}:${overdue ? 'overdue' : 'due'}`, kind: overdue ? 'task_overdue' : 'task_due', title: overdue ? 'Просроченная задача' : 'Пора выполнить задачу', text: `${task.task_type || 'Задача'}: ${task.title}`, subtitle: task.deal_name || '', at: task.due_at, shown: overdue ? task.due_at : iso(new Date(dueAt - reminderMs)), deal_id: task.deal_id, task_id: task.id, contact_id: task.contact_id, company_id: task.company_id});
    }
    if (req.access.canMail('read')) {
      const dealPart = `(e.deal_id IS NOT NULL AND EXISTS(SELECT 1 FROM deals d WHERE d.id=e.deal_id AND d.deleted_at IS NULL AND (${dealRead})))`;
      const unlinked = admin ? 'e.deal_id IS NULL' : req.access.policy?.legacy ? 'FALSE' : `(e.deal_id IS NULL AND EXISTS(SELECT 1 FROM mailboxes m WHERE m.id=e.mailbox_id AND (lower(m.email)=lower(?) OR EXISTS(SELECT 1 FROM mailbox_users mu WHERE mu.mailbox_id=m.id AND mu.user_id=?))))`;
      const letters = await db.prepare(`SELECT e.id,e.subject,e.from_address,e.from_name,e.body,e.sent_at,e.deal_id,d.name deal_name FROM emails e LEFT JOIN deals d ON d.id=e.deal_id
        WHERE e.deleted_at IS NULL AND e.direction='incoming' AND e.read_at IS NULL AND e.sent_at>=? AND (${dealPart} OR ${unlinked}) ORDER BY e.sent_at DESC LIMIT 100`).all(iso(week).slice(0, 19).replace('T', ' '), ...(admin || req.access.policy?.legacy ? [] : [user.email, user.id]));
      for (const letter of letters) items.push({id: `email:${letter.id}`, kind: 'email', title: letter.subject || 'Без темы', text: `От: ${letter.from_name ? `${letter.from_name} <${letter.from_address}>` : letter.from_address}`, subtitle: [letter.deal_name, letter.body.replace(/\s+/g, ' ').slice(0, 120)].filter(Boolean).join(' · '), at: letter.sent_at, deal_id: letter.deal_id, email_id: letter.id});
    }
    if (req.access.scope('deal', 'read') !== 'none') {
      for (const message of await unreadChat(db, req, iso(new Date(now.getTime() - 30 * 864e5)).slice(0, 19).replace('T', ' ')))
        items.push({id: `chat:${message.id}`, kind: 'chat', title: `Чат: ${message.deal_name}`, text: `${message.author || 'Сотрудник'}: ${message.body.replace(/\s+/g, ' ').slice(0, 160)}`, subtitle: '', at: message.created_at, deal_id: message.deal_id});
    }
    if (req.access.policy?.deal?.actions?.create === true) {
      // «Only own deals» and group-restricted employees see only requests they or their group raised/handled.
      const leadScope = req.access.scope('deal', 'read');
      let leadFilter = '', leadParams = [];
      if (leadScope === 'own') { leadFilter = ' AND (created_by=? OR resolved_by=?)'; leadParams = [user.id, user.id]; }
      else if (leadScope === 'group' && user.group_id != null) {
        const groupId = Number(user.group_id);
        leadFilter = ` AND (created_by IN (SELECT id FROM users WHERE group_id=${groupId}) OR resolved_by IN (SELECT id FROM users WHERE group_id=${groupId}))`;
      } else if (leadScope !== 'all') leadFilter = ' AND FALSE';
      const leads = await db.prepare(`SELECT id,title,contact_name,company_name,phone,email,created_at FROM inbox_leads WHERE status='pending' AND created_at>=?${leadFilter} ORDER BY id DESC LIMIT 50`).all(iso(week).slice(0, 19).replace('T', ' '), ...leadParams);
      for (const lead of leads) items.push({id: `lead:${lead.id}`, kind: 'lead', title: 'Новая заявка', text: lead.title, subtitle: [lead.contact_name, lead.company_name, lead.phone, lead.email].filter(Boolean).join(', '), at: lead.created_at, lead_id: lead.id});
    }
    const stamp = value => { const text = String(value || ''); return Date.parse(text.includes('T') ? text : text.replace(' ', 'T') + 'Z') || 0; };
    items.sort((a, b) => stamp(b.at) - stamp(a.at));

    const filtered=items.filter(item=>preferences[item.kind]!==false);items.splice(0,items.length,...filtered);
    const zone=(await db.prepare("SELECT value FROM app_settings WHERE key='time_zone'").get())?.value||'Europe/Moscow';
    const clock=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now),from=preferences.quiet_from||'00:00',to=preferences.quiet_to||'00:00';
    const quiet=from!==to&&(from<to?clock>=from&&clock<to:clock>=from||clock<to);
    const seen = (await db.prepare('SELECT notifications_seen_at FROM users WHERE id=?').get(user.id))?.notifications_seen_at;
    const seenAt = seen ? stamp(seen) : 0;
    // An item is new when it appeared after the panel was last opened: a task «пора выполнить» at the configured reminder time, an overdue task at its time, a letter or a request when it arrived.
    const isNew = item => !quiet&&stamp(item.shown || item.at) > seenAt;
    return {items: items.map(({shown, ...item}) => ({...item, new: isNew({shown, ...item})})), unseen: items.filter(isNew).length};
  }
  app.get('/api/notifications', auth, async (req, res) => res.json(await collect(req)));
  app.get('/api/notifications/count', auth, async (req, res) => res.json({unseen: (await collect(req)).unseen}));
  app.post('/api/notifications/seen', auth, async (req, res) => {
    await db.prepare('UPDATE users SET notifications_seen_at=? WHERE id=?').run(new Date().toISOString(), req.user.id);
    res.json({ok: true});
  });
}
