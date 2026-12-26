export function storedContactMethods(value){if(Array.isArray(value))return value;try{const parsed=JSON.parse(value||'[]');return Array.isArray(parsed)?parsed:[]}catch{return []}}
export const contactView=row=>({...row,contact_methods:storedContactMethods(row.contact_methods)});

// Extra contact channels complement the legacy primary phone, email and Telegram fields.
export function contactDetails(input) {
  const methods=input.contact_methods??[];
  if(!Array.isArray(methods)||methods.length>30)throw Error('Можно указать до 30 дополнительных способов связи');
  const contact_methods=methods.map(method=>{
    if(!method||!['phone','email','telegram','max'].includes(method.kind)||typeof method.value!=='string'||!method.value.trim()||method.value.length>500||typeof (method.label??'')!=='string'||(method.label??'').length>60)throw Error('Проверьте контактные данные');
    const value=method.value.trim();
    if(method.kind==='email'&&!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(value))throw Error('Проверьте email');
    if(method.kind==='phone'&&!/^\+?[\d\s().-]{3,80}$/.test(value))throw Error('Проверьте телефон');
    if(method.kind==='telegram'&&!/^@?[a-zA-Z0-9_]{5,32}$/.test(value)&&!/^https:\/\/t\.me\/[a-zA-Z0-9_]{5,32}\/?$/.test(value))throw Error('Укажите username Telegram или ссылку t.me');
    if(method.kind==='max'&&!/^https:\/\/max\.ru\/u\/[a-zA-Z0-9_-]+\/?$/.test(value))throw Error('Вставьте ссылку на профиль из MAX: https://max.ru/u/…');
    return {kind:method.kind,value,label:(method.label||'').trim()};
  });
  const time_zone=input.time_zone??'';
  if(typeof time_zone!=='string'||time_zone.length>100)throw Error('Проверьте часовой пояс');
  if(time_zone){try{new Intl.DateTimeFormat('ru-RU',{timeZone:time_zone}).format()}catch{throw Error('Неизвестный часовой пояс')}}
  return {contact_methods,time_zone};
}
