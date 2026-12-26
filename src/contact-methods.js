export const methodNames={phone:'Телефон',email:'Email',telegram:'Telegram',max:'MAX'};
export function contactMethods(contact){
  const primary=['phone','email','telegram'].flatMap(kind=>String(contact[kind]||'').split(kind==='email'?/[,;\s]+/:/[,;\n]+/).map(value=>value.trim()).filter(Boolean).map(value=>({kind,value,primary:kind})));
  return [...primary,...(contact.contact_methods||[]).map((method,index)=>({...method,index}))];
}
export function methodLinks({kind,value}){
  const digits=value.replace(/\D/g,''),safe=value.replace(/[\r\n?#]/g,'');
  if(kind==='email')return [['Написать письмо','mailto:'+safe]];
  if(kind==='phone')return [['Позвонить','tel:'+value.replace(/[^+\d]/g,'')],['Написать в WhatsApp','https://wa.me/'+digits],['WhatsApp Desktop','whatsapp://send?phone='+digits],['WhatsApp Web','https://web.whatsapp.com/send?phone='+digits],['Написать в Telegram','https://t.me/+'+digits]];
  if(kind==='telegram'){
    const name=value.trim().replace(/^https?:\/\/t\.me\//i,'').replace(/^@/,'').replace(/\/$/,'');
    return /^[a-zA-Z0-9_]{5,32}$/.test(name)?[['Написать в Telegram','https://t.me/'+name]]:[];
  }
  return kind==='max'&&/^https:\/\/max\.ru\/u\/[a-zA-Z0-9_-]+\/?$/.test(value)?[['Написать в MAX',value]]:[];
}
