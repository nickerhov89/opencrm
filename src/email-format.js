// Only generate our own markup. User HTML and URLs never enter the generated document.
export function emailHtml(text){
  const escaped=String(text).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  return '<div style="font:14px Arial,sans-serif;white-space:pre-wrap">'+escaped.replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/_([^_\n]+)_/g,'<em>$1</em>')+'</div>';
}
