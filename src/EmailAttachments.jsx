import React from 'react';
import {Paperclip} from 'lucide-react';
import {appPath} from './app-base.js';
export default function EmailAttachments({emailId,files}){
 if(!files?.length)return null;
 return <div className="deal-email-files">{files.map((file,index)=><span key={file.id||index}><Paperclip size={12}/>{file.id?<a href={appPath('/api/mail/emails/'+emailId+'/attachments/'+file.id)} download>{file.filename}</a>:file.filename} · {Math.ceil(file.size/1024)} КБ</span>)}</div>;
}
