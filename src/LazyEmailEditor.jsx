import React,{lazy,Suspense} from 'react';
const Editor=lazy(()=>import('./EmailEditor.jsx'));
export default function LazyEmailEditor(props){return <Suspense fallback={<p role="status">Загружаем редактор…</p>}><Editor {...props}/></Suspense>}
