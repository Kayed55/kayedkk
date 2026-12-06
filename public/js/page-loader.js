'use strict';
window.PageModules = (() => {
  const pending=new Map(), manifest=window.MIYAR_PAGE_MANIFEST || {};
  const version=document.querySelector('script[data-pages-source]')?.dataset.pagesSource.split('?v=')[1] || '141';
  function ready(page,seen=new Set()) {
    if(!manifest[page]||seen.has(page))return true;seen.add(page);
    return typeof window[manifest[page].name]==='function' && manifest[page].dependencies.every(p=>ready(p,seen));
  }
  function loadOne(page) {
    if(typeof window[manifest[page].name]==='function')return Promise.resolve();
    if(pending.has(page))return pending.get(page);
    const promise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='/js/page-modules/'+page+'.js?v='+encodeURIComponent(version);
      const fail=()=>{script.remove();reject(Error('Page module unavailable'));};
      const timer=setTimeout(fail,15000);
      script.onerror=()=>{clearTimeout(timer);fail();};
      script.onload=()=>{clearTimeout(timer);typeof window[manifest[page].name]==='function'?resolve():fail();};
      document.head.appendChild(script);
    });
    pending.set(page,promise);promise.catch(()=>pending.delete(page));return promise;
  }
  async function load(page,seen=new Set()) {
    if(!manifest[page]||seen.has(page))return;seen.add(page);
    await Promise.all([loadOne(page),...manifest[page].dependencies.map(p=>load(p,seen))]);
  }
  return {ready,load};
})();
