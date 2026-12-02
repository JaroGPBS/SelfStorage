// Admin PWA installer; independent of Office and the mobile application.
(()=>{
  'use strict';
  let deferred=null,installed=false,busy=false;
  const mode=window.matchMedia('(display-mode: standalone)');
  const standalone=()=>mode.matches||navigator.standalone===true;
  function refresh(){
    document.querySelectorAll('[data-admin-install]').forEach(node=>{node.hidden=installed||standalone();});
    document.querySelectorAll('[data-admin-install-button]').forEach(node=>{node.disabled=busy;});
  }
  function help(message){
    document.querySelectorAll('[data-admin-install-help]').forEach(node=>{node.textContent=message;node.hidden=!message;});
  }
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();deferred=event;refresh();
  });
  window.addEventListener('appinstalled',()=>{installed=true;deferred=null;help('');refresh();});
  mode.addEventListener?.('change',refresh);
  function init(){
    refresh();
    document.querySelectorAll('[data-admin-install-button]').forEach(button=>button.addEventListener('click',async()=>{
      if(busy||installed||standalone())return;
      if(!deferred){
        help('W Chrome lub Edge otwórz menu przeglądarki i wybierz opcję instalacji strony jako aplikacji.');
        return;
      }
      const prompt=deferred;deferred=null;busy=true;refresh();
      try{
        await prompt.prompt();
        const choice=await prompt.userChoice;
        if(choice?.outcome==='accepted'){installed=true;help('');}
        else help('Instalacja anulowana. Możesz użyć menu przeglądarki.');
      }catch{help('Użyj opcji instalacji w menu przeglądarki.');}
      finally{busy=false;refresh();}
    }));
    if('serviceWorker' in navigator){
      navigator.serviceWorker.register('/panel/service-worker.js',{scope:'/panel/',updateViaCache:'none'}).catch(error=>console.warn('Admin PWA:',error?.message));
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
})();
