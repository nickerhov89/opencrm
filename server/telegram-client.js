// Личный аккаунт Telegram менеджера через MTProto (пакет telegram, GramJS). Остальной код CRM знает
// только методы объекта ниже, поэтому тесты подставляют вместо него свой клиент.

let libraries;
const load = () => libraries ??= (async () => {
  const [core, sessions, events, password, logger] = await Promise.all([
    import('telegram'), import('telegram/sessions/index.js'), import('telegram/events/index.js'),
    import('telegram/Password.js'), import('telegram/extensions/Logger.js'),
  ]);
  const pick = module => module.default || module;
  return {...pick(core), StringSession: pick(sessions).StringSession, NewMessage: pick(events).NewMessage, computeCheck: pick(password).computeCheck, Logger: pick(logger).Logger};
})();

export function parseProxy(text) {
  if (!text) return undefined;
  let url;
  try { url = new URL(text); } catch { throw new Error('Прокси: нужен адрес вида socks5://логин:пароль@сервер:порт'); }
  if (!['socks5:', 'socks4:'].includes(url.protocol) || !url.hostname || !Number(url.port)) throw new Error('Прокси: нужен адрес вида socks5://логин:пароль@сервер:порт');
  return {ip: url.hostname, port: Number(url.port), socksType: url.protocol === 'socks4:' ? 4 : 5, username: decodeURIComponent(url.username) || undefined, password: decodeURIComponent(url.password) || undefined, timeout: 15};
}

export function withTimeout(promise, ms, message) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), ms); })]).finally(() => clearTimeout(timer));
}

const mediaNames = {MessageMediaPhoto: 'Фото', MessageMediaGeo: 'Геопозиция', MessageMediaGeoLive: 'Геопозиция', MessageMediaVenue: 'Место', MessageMediaContact: 'Контакт', MessageMediaPoll: 'Опрос', MessageMediaStory: 'История'};
// Файлы в CRM не копируются: в ленте остаётся пометка, что было отправлено.
export function mediaLabel(media) {
  if (!media || media.className === 'MessageMediaWebPage' || media.className === 'MessageMediaEmpty') return '';
  if (media.className !== 'MessageMediaDocument') return `[${mediaNames[media.className] || 'Вложение'}]`;
  const attributes = media.document?.attributes || [], find = name => attributes.find(item => item.className === name);
  const audio = find('DocumentAttributeAudio'), video = find('DocumentAttributeVideo'), sticker = find('DocumentAttributeSticker');
  if (sticker) return `[Стикер${sticker.alt ? ' ' + sticker.alt : ''}]`;
  if (audio?.voice) return `[Голосовое сообщение, ${Math.round(audio.duration || 0)} с]`;
  if (video?.roundMessage) return '[Видеосообщение]';
  if (find('DocumentAttributeAnimated')) return '[GIF]';
  const name = find('DocumentAttributeFilename')?.fileName;
  return name ? `[Файл: ${name}]` : video ? '[Видео]' : '[Файл]';
}

const peerOf = user => user?.className === 'User' && !user.bot && !user.self && !user.deleted && !user.support && String(user.id) !== '777000' ? {
  id: String(user.id), access_hash: user.accessHash == null ? '' : String(user.accessHash),
  name: [user.firstName, user.lastName].filter(Boolean).join(' ') || user.username || user.phone || String(user.id),
  username: user.username || user.usernames?.find(item => item.active)?.username || '', phone: user.phone || '',
} : null;

const messageOf = message => message?.className === 'Message' ? {
  id: Number(message.id), outgoing: !!message.out, at: new Date(message.date * 1000).toISOString(),
  text: [mediaLabel(message.media), message.message].filter(Boolean).join('\n') || '[Сообщение без текста]',
} : null;

export async function createTelegramClient({apiId, apiHash, session = '', proxy = ''}) {
  const {TelegramClient, Api, StringSession, NewMessage, computeCheck, Logger} = await load();
  const client = new TelegramClient(new StringSession(session), apiId, apiHash, {
    connectionRetries: 5, floodSleepThreshold: 5, deviceModel: 'OpenCRM', systemVersion: 'Server', appVersion: '1.0',
    baseLogger: new Logger('none'), proxy: parseProxy(proxy),
  });
  client.onError = async () => {}; // обрыв связи — обычное дело: клиент переподключается сам
  const {returnBigInt} = await import('telegram/Helpers.js').then(module => module.default || module);
  const input = peer => new Api.InputPeerUser({userId: returnBigInt(peer.id), accessHash: returnBigInt(peer.access_hash || '0')});
  const call = (request, ms = 20000) => withTimeout(client.invoke(request), ms, 'Telegram не ответил вовремя');
  return {
    connect: () => withTimeout(client.connect(), 45000, 'Нет связи с Telegram'),
    connected: () => client.connected === true,
    session: () => client.session.save(),
    // destroy, а не disconnect: иначе в памяти остаётся цикл обновлений.
    close: () => withTimeout(client.destroy(), 5000, 'timeout').catch(() => {}),
    logout: () => call(new Api.auth.LogOut(), 10000),
    async me() {
      const user = await withTimeout(client.getMe(), 20000, 'Telegram не ответил вовремя');
      return {id: String(user.id), name: [user.firstName, user.lastName].filter(Boolean).join(' '), username: user.username || '', phone: user.phone || ''};
    },
    // null — вход выполнен; иначе ссылка для QR-кода. Облачный пароль: ошибка SESSION_PASSWORD_NEEDED.
    async requestQr() {
      const result = await call(new Api.auth.ExportLoginToken({apiId, apiHash, exceptIds: []}));
      if (result.className === 'auth.LoginTokenSuccess') return null;
      if (result.className === 'auth.LoginTokenMigrateTo') {
        // Аккаунт в другом дата-центре. Без сброса _key сессия вернёт ключ прежнего центра и вход зависнет.
        client.session._key = undefined;
        await client._switchDC(result.dcId);
        await call(new Api.auth.ImportLoginToken({token: result.token}));
        return null;
      }
      return {url: 'tg://login?token=' + Buffer.from(result.token).toString('base64url'), expires: result.expires * 1000};
    },
    async signInPassword(password) {
      const params = await call(new Api.account.GetPassword());
      await call(new Api.auth.CheckPassword({password: await computeCheck(params, password)}));
    },
    // Личные диалоги: без групп, каналов и ботов.
    async dialogs(limit = 100) {
      const list = await withTimeout(client.getDialogs({limit}), 60000, 'Telegram не ответил вовремя');
      return list.map(dialog => ({peer: peerOf(dialog.entity), lastId: Number(dialog.message?.id || 0)})).filter(item => item.peer);
    },
    async history(peer, {minId = 0, limit = 100} = {}) {
      const list = await withTimeout(client.getMessages(input(peer), {limit, ...(minId ? {minId} : {})}), 60000, 'Telegram не ответил вовремя');
      return list.map(messageOf).filter(Boolean);
    },
    async resolve(username) {
      const result = await call(new Api.contacts.ResolveUsername({username}));
      return peerOf(result.users?.[0]);
    },
    async send(peer, text) {
      return messageOf(await withTimeout(client.sendMessage(input(peer), {message: text, parseMode: false}), 25000, 'Telegram не ответил вовремя'));
    },
    onMessage(handler) {
      client.addEventHandler(async event => {
        const message = messageOf(event.message);
        if (!message || !event.isPrivate) return;
        const entity = await event.message.getChat().catch(() => null);
        const peer = entity ? peerOf(entity) : {id: String(event.message.peerId?.userId || ''), access_hash: '', name: '', username: '', phone: ''};
        if (peer?.id) await handler(peer, message);
      }, new NewMessage({}));
    },
  };
}

