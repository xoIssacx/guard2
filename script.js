const menu=document.querySelector('.menu'),links=document.querySelector('#links');menu.addEventListener('click',()=>{const open=links.classList.toggle('open');menu.setAttribute('aria-expanded',String(open));});links.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{links.classList.remove('open');menu.setAttribute('aria-expanded','false');}));

(async()=>{const account=document.querySelector('#account'),notice=document.querySelector('#auth-notice');if(new URLSearchParams(location.search).get('auth')==='failed'){notice.hidden=false;notice.textContent='Discord sign-in was cancelled or failed. Please try again.';history.replaceState(null,'',location.pathname+location.hash);}try{const r=await fetch('/api/auth?action=me',{cache:'no-store'});if(!r.ok)throw Error();const {user}=await r.json();if(!user)return;account.replaceChildren();const profile=document.createElement('span');profile.className='account-profile';if(user.avatar){const img=document.createElement('img');img.src=user.avatar;img.alt='';profile.append(img);}const name=document.createElement('span');name.textContent=user.name;profile.append(name);const form=document.createElement('form');form.method='POST';form.action='/api/auth?action=logout';const button=document.createElement('button');button.className='btn small outline';button.textContent='Sign out';form.append(button);account.append(profile,form);}catch{notice.hidden=false;notice.textContent='Discord sign-in is currently unavailable.';}})();

const more=document.querySelector('header .nav-more');
if(more){
  more.querySelectorAll('a').forEach(a=>a.addEventListener('click',()=>{more.open=false;links.classList.remove('open');menu.setAttribute('aria-expanded','false');}));
  document.addEventListener('click',event=>{if(!more.contains(event.target))more.open=false;});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'){more.open=false;links.classList.remove('open');menu.setAttribute('aria-expanded','false');}});
}
