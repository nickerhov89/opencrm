import {emailView} from './mail.js';

// Only include linked deals the caller can open. Entity access alone does not grant access
// to another manager's deals, notes, messages or files.
export async function relatedTimeline(db, req, kind, id) {
  const access = req.access;
  const dealRead = access.sql('deal', 'read', 'd');
  const link = kind === 'company' ? 'd.company_id=?' : '(d.contact_id=? OR EXISTS(SELECT 1 FROM deal_contacts dc WHERE dc.deal_id=d.id AND dc.contact_id=?))';
  const params = [...(kind === 'company' ? [id] : [id,id]), ...dealRead.params];
  const deals = `SELECT d.id FROM deals d WHERE d.deleted_at IS NULL AND ${link} AND (${dealRead.sql})`;
  const query = async (table, columns = 'x.*') => db.prepare(`SELECT ${columns},d.name deal_name,u.name author FROM ${table} x JOIN deals d ON d.id=x.deal_id LEFT JOIN users u ON u.id=x.user_id WHERE x.deal_id IN (${deals}) ORDER BY x.created_at DESC,x.id DESC LIMIT 500`).all(...params);
  const mailReadable = access.canMail('read');
  const [activity,notes,communications,emails] = await Promise.all([
    query('activity'), query('notes'), query('deal_communications'),
    mailReadable ? db.prepare(`SELECT e.*,m.email mailbox_email,d.name deal_name,u.name author FROM emails e LEFT JOIN mailboxes m ON m.id=e.mailbox_id JOIN deals d ON d.id=e.deal_id LEFT JOIN users u ON u.id=e.user_id WHERE e.deal_id IN (${deals}) AND e.deleted_at IS NULL ORDER BY e.sent_at DESC,e.id DESC LIMIT 500`).all(...params) : Promise.resolve([]),
  ]);
  return {related_activity:activity, related_notes:notes, communications, emails:emails.map(row => ({...emailView(row,{preview:true}),deal_id:row.deal_id,deal_name:row.deal_name}))};
}
