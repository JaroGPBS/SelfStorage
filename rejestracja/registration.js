(() => {
 'use strict';
 const key='gpbs-pl-registration-token-v1', get=id=>document.getElementById(id);
 const form=get('register'), status=get('status'), message=get('message'), pinArea=get('pinArea');
 let token='', busy=false;
 function setBusy(v){busy=v;document.querySelectorAll('button').forEach(b=>b.disabled=v);}
 function report(t){message.textContent=t;}
 function saveToken(){
  if(token)return;
  const next=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  localStorage.setItem(key,next);
  if(localStorage.getItem(key)!==next)throw Error('Nie można zapisać identyfikatora w telefonie.');
  token=next;
 }
 async function call(action,extra={}){
  const res=await fetch('/api/pl/crew-registration',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token,...extra})});
  const data=await res.json().catch(()=>null);
  if(!res.ok||!data?.ok){const err=Error(data?.error||'Brak połączenia z serwerem. Spróbuj ponownie.');err.status=res.status;throw err;}
  return data;
 }
 function show(s){
  form.hidden=true;status.hidden=false;pinArea.hidden=true;get('pin').textContent='';
  get('restart').hidden=s!=='REJECTED';
  get('check').hidden=s==='COLLECTED'||s==='REJECTED';get('claim').hidden=s!=='APPROVED';
  report({PENDING:'Zgłoszenie zostało przekazane administratorowi. Poczekaj na akceptację.',APPROVED:'Twoje konto zostało zaakceptowane. Możesz odebrać indywidualny PIN.',REJECTED:'Zgłoszenie zostało odrzucone. Skontaktuj się z administratorem.',COLLECTED:'PIN został odebrany. Możesz się zalogować.'}[s]||'Sprawdź status zgłoszenia.');
 }
 async function check(){
  if(busy||!token)return;
  setBusy(true);
  try{show((await call('status')).status);}
  catch(e){if(e.status===404){form.hidden=false;status.hidden=true;report('Uzupełnij formularz i wyślij zgłoszenie.');}else report(e.message);}
  finally{setBusy(false);}
 }
 form.addEventListener('submit',async e=>{
  e.preventDefault();if(busy)return;setBusy(true);
  try{saveToken();show((await call('register',Object.fromEntries(new FormData(form)))).status);}
  catch(e){report(e.message);}
  finally{setBusy(false);}
 });
 get('restart').addEventListener('click',()=>{
  try{localStorage.removeItem(key);token='';form.reset();form.hidden=false;status.hidden=true;report('Uzupełnij nowe zgłoszenie.');}
  catch{report('Nie można przygotować nowego zgłoszenia.');}
 });
 get('check').addEventListener('click',check);
 get('claim').addEventListener('click',async()=>{
  if(busy)return;setBusy(true);
  try{const data=await call('claim');get('pin').textContent=data.pin;pinArea.hidden=false;get('claim').hidden=true;}
  catch(e){report(e.message);}finally{setBusy(false);}
 });
 get('ack').addEventListener('click',async()=>{
  if(busy)return;setBusy(true);
  try{await call('ack');localStorage.removeItem(key);get('pin').textContent='';location.assign('/');}
  catch(e){report(e.message);}finally{setBusy(false);}
 });
 try{token=localStorage.getItem(key)||'';if(token){form.hidden=true;status.hidden=false;check();}}
 catch{report('Włącz zapisywanie danych w przeglądarce, aby móc odebrać PIN.');}
})();