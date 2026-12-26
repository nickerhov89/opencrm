import sanitize from 'sanitize-html';
import sharp from 'sharp';
import {randomUUID} from 'node:crypto';
import {convert} from 'html-to-text';
const color=/^(?:#[a-fA-F0-9]{3,8}|rgba?\([\d\s,.%]+\))$/;
const options={allowedStyles:{'*':{color:[color],'background-color':[color],'font-size':[/^(?:[89]|[1-6]\d|7[0-2])(?:px|pt)$/],'text-align':[/^(?:left|center|right|justify)$/]}},allowedTags:['span','mark','p','br','strong','b','em','i','u','s','ul','ol','li','blockquote','h1','h2','h3','table','thead','tbody','tr','th','td','a','img'],allowedAttributes:{span:['style'],mark:['style'],p:['style'],h1:['style'],h2:['style'],h3:['style'],a:['href','title'],img:['src','alt'],td:['colspan','rowspan'],th:['colspan','rowspan']},allowedSchemes:['https','http','mailto'],allowedSchemesByTag:{img:['data','cid']},allowProtocolRelative:false,transformTags:{a:(_tag,attrs)=>({tagName:'a',attribs:/^(https?:|mailto:)/i.test(attrs.href||'')?{href:attrs.href,title:attrs.title||''}:{}})}};
export async function prepareRichMail(html){
 if(html===undefined||html===null||html==='')return null;
 if(typeof html!=='string'||html.length>8*1024*1024)throw Object.assign(Error('Слишком большой текст письма'),{status:400});
 const files=[];let clean=sanitize(html,options);const images=[...clean.matchAll(/src="(data:[^"]+)"/g)];
 for(const image of images){
  const match=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image[1]);
  if(!match||match[2].length>7*1024*1024||files.length>=5)throw Object.assign(Error('Изображение: PNG, JPEG или WebP до 5 МБ, до 5 изображений'),{status:400});
  const bytes=Buffer.from(match[2],'base64');if(bytes.length>5*1024*1024)throw Object.assign(Error('Изображение слишком большое'),{status:400});
  const input=sharp(bytes,{limitInputPixels:10000000}),metadata=await input.metadata().catch(()=>{throw Object.assign(Error('Не удалось прочитать изображение'),{status:400})});if(!['png','jpeg','webp'].includes(metadata.format))throw Object.assign(Error('Неверный формат изображения'),{status:400});
  const output=await input.rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).png().toBuffer(),cid=randomUUID()+'@opencrm';
  files.push({filename:'image-'+(files.length+1)+'.png',bytes:output,content_type:'image/png',cid});clean=clean.replace(image[0],`src="cid:${cid}"`);
 }
 // A caller cannot refer to another message's private CID image.
 clean=sanitize(clean,{...options,exclusiveFilter:frame=>frame.tag==='img'&&!files.some(file=>frame.attribs.src==='cid:'+file.cid)});
 return {html:clean,text:convert(clean,{wordwrap:false,selectors:[{selector:'img',format:'skip'}]}),files};
}
