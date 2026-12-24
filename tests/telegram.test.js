import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mediaLabel, parseProxy} from '../server/telegram-client.js';

const rpc = (code, extra = {}) => Object.assign(new Error(code), {errorMessage: code, ...extra});
const until = async check => { for (let i = 0; i < 200; i++) { const value = await check(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 20)); } throw new Error('Не дождались'); };

// Telegram в памяти: диалоги и сообщения общие для всех подключений одного аккаунта.
function fakeTelegram() {
  const world = {accounts: {}, clients: [], scanned: '', needPassword: false, sendError: null, sent: [], loggedOut: []};
  const person = (id, name, username = '', phone = '') => ({id: String(id), access_hash: '7' + id, name, username, phone});
  world.account = (id, name, username, dialogs) => { world.accounts[id] = {me: {id: String(id), name, username, phone: ''}, dialogs}; };
  world.person = person;
  world.push = async (accountId, peer, message) => {
    const dialogs = world.accounts[accountId].dialogs;
    let dialog = dialogs.find(item => item.peer.id === peer.id);
    if (!dialog) dialogs.push(dialog = {peer, messages: []});
    dialog.messages.push(message);
    for (const client of world.clients.filter(item => item.account === String(accountId) && item.open)) await client.handler(peer, message);
  };
  world.create = async ({session, apiId}) => {
    const client = {account: session ? session.split(':')[1] : '', open: false, handler: null, passwordOk: false};
    world.clients.push(client);
    const mine = () => world.accounts[client.account];
    const dialogOf = peer => mine().dialogs.find(item => item.peer.id === peer.id);
    return {
      connect: async () => { if (apiId === 13) throw rpc('API_ID_INVALID'); client.open = true; }, connected: () => client.open,
      session: () => 'session:' + client.account, close: async () => { client.open = false; }, logout: async () => { world.loggedOut.push(client.account); },
      me: async () => { if (!mine() || mine().revoked) throw rpc('AUTH_KEY_UNREGISTERED'); return mine().me; },
      requestQr: async () => { if (!world.scanned) return {url: 'tg://login?token=demo', expires: Date.now() + 30000}; client.account = world.scanned; if (world.needPassword) throw rpc('SESSION_PASSWORD_NEEDED'); return null; },
      signInPassword: async password => { if (password !== 'cloud') throw rpc('PASSWORD_HASH_INVALID'); },
      dialogs: async () => mine().dialogs.map(item => ({peer: item.peer, lastId: item.messages.at(-1)?.id || 0})),
      history: async (peer, {minId = 0, limit = 100} = {}) => (dialogOf(peer)?.messages || []).filter(item => item.id > minId).slice(-limit).reverse(),
      resolve: async username => { const found = [...Object.values(world.accounts).flatMap(item => item.dialogs.map(dialog => dialog.peer)), ...(world.strangers || [])].find(item => item.username.toLowerCase() === username); if (!found) throw rpc('USERNAME_NOT_OCCUPIED'); return found; },
      send: async (peer, text) => {
        if (world.sendError) throw world.sendError;
        const message = {id: 1000 + world.sent.length, outgoing: true, text, at: new Date().toISOString()};
        world.sent.push({account: client.account, peer: peer.id, text});
        const dialog = dialogOf(peer) || (mine().dialogs.push({peer: person(peer.id, 'x'), messages: []}), dialogOf(peer));
        dialog.messages.push(message);
        void client.handler(peer, message); // эхо приходит раньше ответа
        return message;
      },
      onMessage: handler => { client.handler = handler; },
    };
  };
  return world;
}

test('Telegram: прокси и подписи вложений', () => {
  assert.equal(parseProxy(''), undefined);
  assert.deepEqual(parseProxy('socks5://user:p%40ss@proxy.test:1080'), {ip: 'proxy.test', port: 1080, socksType: 5, username: 'user', password: 'p@ss', timeout: 15});
  assert.throws(() => parseProxy('http://proxy.test:80'), /socks5/);
  assert.equal(mediaLabel(undefined), '');
  assert.equal(mediaLabel({className: 'MessageMediaWebPage'}), '');
  assert.equal(mediaLabel({className: 'MessageMediaPhoto'}), '[Фото]');
  const file = (...attributes) => ({className: 'MessageMediaDocument', document: {attributes}});
  assert.equal(mediaLabel(file({className: 'DocumentAttributeFilename', fileName: 'КП.pdf'})), '[Файл: КП.pdf]');
  assert.equal(mediaLabel(file({className: 'DocumentAttributeAudio', voice: true, duration: 12})), '[Голосовое сообщение, 12 с]');
});

test('Telegram: вход по QR, переписка в сделке, ответ из карточки, права и приватность', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'opencrm-telegram-'));
  process.env.PGLITE_DIR = join(dir, 'pg');
  process.env.UPLOAD_DIR = join(dir, 'uploads');
  process.env.NODE_ENV = 'test';
  const {telegramHooks} = await import('../server/telegram.js');
  const world = fakeTelegram();
  Object.assign(telegramHooks, {createClient: world.create, qrPause: 5});
  const {app, db, telegram} = await import('../server/index.js');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`, jar = {};
  const as = who => async (path, {method = 'GET', body, status = 200} = {}) => {
    const response = await fetch(base + path, {method, headers: {'Content-Type': 'application/json', Cookie: jar[who] || ''}, body: body ? JSON.stringify(body) : undefined});
    const text = await response.text();
    assert.equal(response.status, status, `${who} ${method} ${path}: ${text}`);
    if (response.headers.get('set-cookie')) jar[who] = response.headers.get('set-cookie').split(';')[0];
    return JSON.parse(text);
  };
  const admin = as('admin'), alex = as('alex'), julia = as('julia');
  const state = async (who, login, expected) => until(async () => { const view = await who('/api/telegram/login/' + login.id); return view.state === expected && view; });
  const letters = async deal => (await admin('/api/deals/' + deal)).communications.filter(item => item.kind === 'message').reverse();
  const own = async deal => (await letters(deal)).filter(item => Number(item.deal_id) === Number(deal));
  try {
    await admin('/api/setup', {method: 'POST', body: {name: 'РОП', email: 'admin@agency.test', password: 'passphrase-for-tests'}});
    const user = async (name, access) => Number((await admin('/api/users', {method: 'POST', body: {name, email: name + '@agency.test', password: 'member-password', role: 'member', deal_access: access}, status: 201})).id);
    const alexId = await user('alex', 'all'), juliaId = await user('julia', 'own');
    for (const [who, name] of [[alex, 'alex'], [julia, 'julia']]) await who('/api/login', {method: 'POST', body: {email: name + '@agency.test', password: 'member-password'}});
    const stages = await db.prepare('SELECT id,kind FROM stages ORDER BY id').all(), active = stages.find(item => item.kind === 'active').id, won = stages.find(item => item.kind === 'won').id;
    const contact = async values => (await admin('/api/contacts', {method: 'POST', body: values, status: 201})).id;
    const deal = async (name, contactId, owner, stage = active) => (await admin('/api/deals', {method: 'POST', body: {name, stage_id: stage, contact_id: contactId, owner_id: owner}, status: 201})).id;
    const ivan = await contact({name: 'Иван', telegram: 'https://t.me/Ivan_Client'}), olga = await contact({name: 'Ольга', phone: '8 (900) 111-22-33'}), pavel = await contact({name: 'Павел', telegram: '@pavel_new'});
    const ivanDeal = await deal('Сделка Ивана', ivan, alexId), olgaDeal = await deal('Сделка Ольги', olga, alexId), pavelDeal = await deal('Сделка Павла', pavel, alexId);

    // Настройки: только администратор, секрет наружу не отдаётся и в базе зашифрован.
    await alex('/api/telegram/login', {method: 'POST', status: 409});
    await alex('/api/telegram/settings', {status: 403});
    await admin('/api/telegram/settings', {method: 'PUT', body: {api_id: 5, api_hash: 'short'}, status: 400});
    await admin('/api/telegram/settings', {method: 'PUT', body: {api_id: 5, api_hash: 'ab'.repeat(16), proxy: 'http://x:1'}, status: 400});
    await admin('/api/telegram/settings', {method: 'PUT', body: {api_id: 5, api_hash: 'ab'.repeat(16)}});
    assert.ok(!JSON.stringify(await admin('/api/telegram/settings')).includes('abab'));
    assert.ok(!(await db.prepare('SELECT secret FROM telegram_settings').get()).secret.includes('abab'));

    // Вход: QR, облачный пароль, неверный пароль, чужой вход недоступен.
    const peerIvan = world.person(501, 'Иван К.', 'ivan_client'), peerOlga = world.person(502, 'Ольга', '', '79001112233'), friend = world.person(503, 'Друг', 'old_friend'), msg = (id, text, outgoing = false) => ({id, text, outgoing, at: `2026-12-20T10:00:${String(id % 60).padStart(2, '0')}.000Z`});
    world.account(1, 'Алексей', 'alex_sales', [
      {peer: peerIvan, messages: [msg(11, 'Добрый день'), msg(12, 'Здравствуйте, Иван', true)]},
      {peer: peerOlga, messages: [msg(13, 'Пришлите КП')]}, {peer: friend, messages: [msg(14, 'Личное сообщение')]}]);
    const login = await alex('/api/telegram/login', {method: 'POST', status: 201});
    assert.match((await until(async () => { const view = await alex('/api/telegram/login/' + login.id); return view.qr && view; })).qr, /^data:image\/png;base64,/);
    await julia('/api/telegram/login/' + login.id, {status: 404});
    world.needPassword = true; world.scanned = '1';
    await state(alex, login, 'password');
    await alex(`/api/telegram/login/${login.id}/password`, {method: 'POST', body: {password: 'wrong'}, status: 400});
    assert.equal((await alex(`/api/telegram/login/${login.id}/password`, {method: 'POST', body: {password: 'cloud'}})).state, 'done');
    const account = (await alex('/api/telegram')).accounts[0];
    assert.equal(account.username, 'alex_sales');
    assert.ok(!(await db.prepare('SELECT session FROM telegram_accounts').get()).session.includes('session:'), 'сессия зашифрована');

    // История клиентов по имени и телефону попадает в сделки, личный диалог — нет.
    await until(async () => (await letters(olgaDeal)).length === 1);
    assert.deepEqual((await letters(ivanDeal)).map(item => [item.direction, item.body, item.author, item.telegram_name]), [['incoming', 'Добрый день', null, 'Иван К.'], ['outgoing', 'Здравствуйте, Иван', 'alex', 'Иван К.']]);
    assert.equal((await db.prepare('SELECT count(*) n FROM telegram_chats').get()).n, 2);
    assert.equal((await db.prepare("SELECT count(*) n FROM deal_communications WHERE body LIKE '%Личное%'").get()).n, 0);

    // Новое входящее, повтор того же события, сообщение не из CRM.
    await world.push(1, peerIvan, msg(15, 'Когда созвон?'));
    await world.push(1, peerIvan, msg(15, 'Когда созвон?'));
    await world.push(1, friend, msg(16, 'Снова личное'));
    await until(async () => (await letters(ivanDeal)).length === 3);
    assert.equal((await db.prepare('SELECT count(*) n FROM telegram_chats').get()).n, 2);

    // Ответ из карточки: один раз, без дубля от эха; повтор ключа отклоняется.
    const panel = await alex(`/api/deals/${ivanDeal}/telegram`);
    assert.deepEqual([panel.chats.length, panel.people.length, panel.accounts.length], [1, 0, 1]);
    const send = (who, id, body, status = 201) => who(`/api/deals/${id}/telegram/messages`, {method: 'POST', body: {request_key: crypto.randomUUID(), ...body}, status});
    const key = crypto.randomUUID();
    await send(alex, ivanDeal, {chat_id: panel.chats[0].chat_id, text: 'Завтра в *11:00*', request_key: key});
    await send(alex, ivanDeal, {chat_id: panel.chats[0].chat_id, text: 'Завтра в *11:00*', request_key: key}, 409);
    assert.deepEqual(world.sent, [{account: '1', peer: '501', text: 'Завтра в *11:00*'}]);
    assert.equal((await letters(ivanDeal)).filter(item => item.body === 'Завтра в *11:00*').length, 1);
    await send(alex, ivanDeal, {chat_id: panel.chats[0].chat_id, text: ' '}, 400);
    await send(alex, ivanDeal, {chat_id: panel.chats[0].chat_id, text: 'x'.repeat(4097)}, 400);
    await send(alex, olgaDeal, {chat_id: panel.chats[0].chat_id, text: 'не та сделка'}, 409);

    // Отказ Telegram и обрыв связи: текст в ленту не попадает.
    world.sendError = rpc('USER_IS_BLOCKED');
    assert.match((await send(alex, ivanDeal, {chat_id: panel.chats[0].chat_id, text: 'отказ'}, 502)).error, /заблокировал/);
    world.sendError = new Error('timeout');
    assert.match((await send(alex, ivanDeal, {chat_id: panel.chats[0].chat_id, text: 'обрыв'}, 504)).error, /появится в ленте/);
    world.sendError = null;
    assert.equal((await letters(ivanDeal)).length, 4);

    // Первое сообщение контакту по имени пользователя.
    world.strangers = [world.person(504, 'Павел Н.', 'pavel_new')];
    const start = await alex(`/api/deals/${pavelDeal}/telegram`);
    assert.deepEqual(start.people, [{contact_id: pavel, name: 'Павел', username: 'pavel_new'}]);
    await send(alex, pavelDeal, {account_id: account.id, contact_id: pavel, text: 'Павел, добрый день'});
    assert.deepEqual((await letters(pavelDeal)).map(item => item.body), ['Павел, добрый день']);

    // У контакта две открытые сделки: диалог виден в обеих, запись одна, а чужая сделка его не раскрывает.
    const second = await deal('Вторая сделка Ольги', olga, juliaId);
    assert.deepEqual((await letters(second)).map(item => item.body), ['Пришлите КП']);
    const shared = await alex(`/api/deals/${second}/telegram`);
    assert.equal(shared.chats.length, 1);
    await send(alex, second, {chat_id: shared.chats[0].chat_id, text: 'КП отправлено'});
    for (const id of [olgaDeal, second]) assert.deepEqual((await letters(id)).map(item => item.body), ['Пришлите КП', 'КП отправлено']);
    assert.equal((await db.prepare("SELECT count(*) n FROM deal_communications WHERE body='КП отправлено'").get()).n, 1);
    assert.equal(shared.revision < (await alex(`/api/deals/${olgaDeal}/telegram`)).revision, true);
    assert.deepEqual((await julia('/api/deals/' + second)).communications.map(item => item.body), ['КП отправлено'], 'сообщение чужой сделки скрыто');

    // Права: чужой аккаунт и недоступная сделка закрыты, руководитель читает, но не пишет от имени менеджера.
    await julia(`/api/deals/${ivanDeal}/telegram`, {status: 403});
    await send(julia, ivanDeal, {chat_id: panel.chats[0].chat_id, text: 'чужое'}, 403);
    await admin(`/api/telegram/accounts/${account.id}/dialogs`, {status: 409});
    await send(admin, ivanDeal, {chat_id: panel.chats[0].chat_id, text: 'от чужого имени'}, 409);
    assert.deepEqual((await admin(`/api/deals/${ivanDeal}/telegram`)).others, ['alex']);

    // Ручная привязка диалога и отвязка.
    const dialogs = await alex(`/api/telegram/accounts/${account.id}/dialogs`);
    assert.ok(dialogs.some(item => item.peer_id === '503') && !JSON.stringify(dialogs).includes('access_hash'));
    const linked = await alex(`/api/deals/${olgaDeal}/telegram/link`, {method: 'POST', body: {account_id: account.id, peer_id: '503'}, status: 201});
    assert.equal(linked.imported, 2);
    await alex(`/api/deals/${olgaDeal}/telegram/link`, {method: 'POST', body: {account_id: account.id, username: '@nobody_here'}, status: 502});
    await alex(`/api/deals/${olgaDeal}/telegram/chats/${linked.chat_id}`, {method: 'DELETE'});
    await world.push(1, friend, msg(2017, 'После отвязки'));
    await telegram.watch();
    assert.ok(!(await letters(olgaDeal)).some(item => item.body === 'После отвязки'));

    // Сделка закрыта, у контакта открылась новая: переписка продолжается в новой.
    await db.prepare('UPDATE deals SET stage_id=? WHERE id=?').run(won, ivanDeal);
    const renewal = await deal('Продление Ивана', ivan, alexId);
    await world.push(1, peerIvan, msg(2018, 'Хотим продлить'));
    await until(async () => (await own(renewal)).length === 1);

    // Пропущенное без связи догружается при следующей сверке.
    world.accounts[1].dialogs[0].messages.push(msg(2019, 'Пока вас не было'));
    await telegram.watch();
    assert.deepEqual((await own(renewal)).map(item => item.body), ['Хотим продлить', 'Пока вас не было']);

    // Один Telegram нельзя подключить двум сотрудникам одновременно.
    world.needPassword = false;
    const rival = await julia('/api/telegram/login', {method: 'POST', status: 201});
    assert.match((await state(julia, rival, 'error')).error, /alex/);

    // Вход завершён из Telegram: аккаунт помечен, сессия стёрта, переписка сохранилась.
    await telegram.close();
    world.accounts[1].revoked = true;
    await telegram.watch();
    const lost = (await alex('/api/telegram')).accounts[0];
    assert.equal(lost.status, 'error');
    assert.match(lost.error, /Подключите/);
    assert.equal((await db.prepare('SELECT session FROM telegram_accounts').get()).session, '');
    assert.equal((await own(ivanDeal)).length, 4);

    // Повторный вход того же аккаунта не дублирует историю; отключение завершает сессию в Telegram.
    world.accounts[1].revoked = false;
    const again = await alex('/api/telegram/login', {method: 'POST', status: 201});
    await state(alex, again, 'done');
    await telegram.watch();
    assert.equal((await own(ivanDeal)).length, 4);
    await julia('/api/telegram/accounts/' + account.id, {method: 'DELETE', status: 404});
    await db.prepare('UPDATE users SET disabled_at=now_text() WHERE id=?').run(alexId);
    await telegram.watch();
    assert.ok(!world.clients.some(client => client.open && client.account === '1'), 'аккаунт отключённого сотрудника не читается');
    await admin('/api/telegram/accounts/' + account.id, {method: 'DELETE'});
    assert.equal((await admin('/api/telegram/settings')).accounts.length, 0);
    assert.ok(juliaId);
  } finally {
    await telegram.close();
    server.closeAllConnections(); server.close(); await db.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
