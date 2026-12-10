'use strict';
(() => {
 const grid=document.getElementById('roleGrid');
 const select=document.getElementById('role');
 const count=document.getElementById('vacancyCount');
 const apply=document.getElementById('apply');
 const submit=document.getElementById('submitBtn');
 const status=document.getElementById('vacancyLoadStatus');
 const $=id=>document.getElementById(id);
 const el=(name,className,value)=>{const n=document.createElement(name);if(className)n.className=className;if(value!==undefined)n.textContent=value;return n;};
 let positions=[];
 async function reload(){
  grid.replaceChildren();select.replaceChildren(new Option('Select a vacancy',''));
  try{
   const r=await fetch('/api/recruitment?action=positions',{cache:'no-store'});
   const data=await r.json().catch(()=>({}));if(!r.ok||!Array.isArray(data.positions))throw Error(data.error||'Could not retrieve vacancies');
   positions=data.positions;
   count.textContent=positions.length+' open '+(positions.length===1?'position':'positions');
   status.textContent=positions.length?'Select a role and submit your application below.':'There are currently no open vacancies. Please check again later.';
   apply.hidden=!positions.length;
   if(!positions.length){grid.append(el('p','recruit-muted','Applications are currently closed. New positions will appear here when they open.'));return;}
   for(const p of positions){
    select.add(new Option(p.title+' — '+p.department,p.id));
    const card=el('article','recruit-card');
    card.append(el('span','dept',p.department),el('h2','',p.title));
    const tags=el('div','recruit-job-tags');
    tags.append(el('span','recruit-band',p.work_mode),el('span','recruit-band',p.employment_type));
    if(p.location)tags.append(el('span','recruit-band',p.location));
    card.append(tags,el('p','',p.summary));
    if(p.description){const block=el('div','recruit-job-detail');block.append(el('strong','','Role information'),el('p','',p.description));card.append(block);}
    if(p.requirements){const block=el('div','recruit-job-detail');block.append(el('strong','','Requirements'),el('p','',p.requirements));card.append(block);}
    const button=el('button','','Apply for this role');
    button.type='button';button.onclick=()=>{
     select.value=p.id;
     apply.scrollIntoView({behavior:'smooth',block:'start'});
     select.focus({preventScroll:true});
    };
    card.append(button);grid.append(card);
   }
  }catch(e){
   status.textContent='We cannot load current vacancies right now: '+(e.message||'Please try again later');
   count.textContent='Availability unconfirmed';
   apply.hidden=true;
   grid.append(el('p','recruit-muted','Job listings are temporarily unavailable. Refresh to retry.'));
  }
 }
 reload();
})();