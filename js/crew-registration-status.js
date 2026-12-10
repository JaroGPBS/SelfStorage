(() => {
 'use strict';
 const button=document.getElementById('crewRegistrationStatus');
 if(!button)return;
 let token;
 try{token=localStorage.getItem('gpbs-pl-registration-token-v1');}catch{return;}
 if(!token)return;
 button.hidden=false;
 button.addEventListener('click',()=>location.assign('/rejestracja/'));
 fetch('/api/pl/crew-registration',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'status',token})})
 .then(async res=>{if(!res.ok)return;const data=await res.json();if(data.status==='APPROVED')button.textContent='Konto zaakceptowane – odbierz PIN';else if(data.status==='PENDING')button.textContent='Rejestracja – oczekuje na akceptację';else if(data.status==='COLLECTED')button.hidden=true;else if(data.status==='REJECTED')button.textContent='Rejestracja – sprawdź zgłoszenie';}).catch(()=>{});
})();