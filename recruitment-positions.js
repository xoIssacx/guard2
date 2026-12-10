'use strict';
(() => {
 const $=id=>document.getElementById(id);
 const el=(tag,cls,value)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(value!==undefined)n.textContent=value;return n;};
 let positions=[],current=null,working=false;
 async function request(action,details={}){
  const r=await fetch('/api/recruitment',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',body:JSON.stringify({action,...details})});
  const json=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(json.error||'Unable to update the vacancy');
  return json;
 }
 function notify(message){$('positionsMessage').textContent=message;}
 function readForm(){
  const form={
   title:$('jobTitle').value.trim(),
   department:$('jobDepartment').value.trim(),
   work_mode:$('jobMode').value,
   employment_type:$('jobType').value,
   location:$('jobLocation').value.trim(),
   summary:$('jobSummary').value.trim(),
   description:$('jobDescription').value.trim(),
   requirements:$('jobRequirements').value.trim(),
   is_open:$('jobOpen').checked
  };
  if(form.title.length<3||form.department.length<2||form.summary.length<10)throw Error('Enter a title, department and summary.');
  return form;
 }
 function reset(){
  current=null;
  $('positionForm').reset();
  $('jobOpen').checked=true;
  $('jobMode').value='Remote';
  $('jobType').value='Volunteer';
  $('editorTitle').textContent='Create a new vacancy';
  $('positionSave').textContent='Create vacancy';
  notify('Ready to create a new position.');
 }
 function edit(p){
  current=p.id;
  $('jobTitle').value=p.title;
  $('jobDepartment').value=p.department;
  $('jobMode').value=p.work_mode;
  $('jobType').value=p.employment_type;
  $('jobLocation').value=p.location||'';
  $('jobSummary').value=p.summary;
  $('jobDescription').value=p.description||'';
  $('jobRequirements').value=p.requirements||'';
  $('jobOpen').checked=p.is_open;
  $('editorTitle').textContent='Edit vacancy';
  $('positionSave').textContent='Save changes';
  notify('Editing '+p.title);
  $('positionForm').scrollIntoView({behavior:'smooth',block:'start'});
 }
 function build(){
  const host=$('positionsList');host.replaceChildren();
  $('positionCount').textContent=positions.filter(p=>p.is_open).length+' open · '+positions.filter(p=>!p.is_open).length+' closed';
  if(!positions.length){host.append(el('p','recruit-muted','No vacancies yet. Use the form to create your first listing.'));return;}
  for(const p of positions){
   const row=el('article','position-manage-card');
   const top=el('div','position-manage-head');
   const copy=el('div','');
   copy.append(el('strong','',p.title),el('small','',p.department+' · '+p.work_mode+' · '+p.employment_type+(p.location?' · '+p.location:'')));
   const tag=el('span','recruit-tag '+(p.is_open?'approved':'denied'),p.is_open?'Open':'Closed');
   top.append(copy,tag);
   const description=el('p','',p.summary);
   const actions=el('div','recruit-actions position-actions');
   const editBtn=el('button','recruit-secondary','Edit');
   editBtn.type='button';editBtn.onclick=()=>edit(p);
   const toggle=el('button','recruit-secondary',p.is_open?'Close applications':'Reopen');
   toggle.type='button';toggle.onclick=()=>changeStatus(p);
   const del=el('button','recruit-danger','Delete');
   del.type='button';del.onclick=()=>remove(p);
   actions.append(editBtn,toggle,del);row.append(top,description,actions);host.append(row);
  }
 }
 async function refresh(){
  const data=await request('positionList');positions=data.positions||[];build();
 }
 async function changeStatus(p){
  if(working)return;
  const closing=p.is_open;
  if(!confirm((closing?'Close':'Reopen')+' applications for "'+p.title+'"?'))return;
  working=true;
  try{await request('positionToggle',{id:p.id,is_open:!closing});await refresh();notify(closing?'Applications closed. The listing is hidden from the public page.':'Vacancy reopened for new applications.');}
  catch(e){notify(e.message);}finally{working=false;}
 }
 async function remove(p){
  if(working)return;
  if(!confirm('Permanently delete the listing "'+p.title+'"? Existing application records will be preserved.'))return;
  working=true;
  try{
   await request('positionDelete',{id:p.id});
   if(current===p.id)reset();
   await refresh();notify('Listing deleted. Existing applications were kept.');
  }catch(e){notify(e.message);}finally{working=false;}
 }
 $('positionForm').addEventListener('submit',async e=>{
  e.preventDefault();if(working)return;working=true;
  $('positionSave').disabled=true;notify('Saving vacancy…');
  try{
   const position=readForm();
   await request(current?'positionUpdate':'positionCreate',current?{id:current,position}:{position});
   reset();await refresh();notify('Vacancy saved. The public page updates automatically.');
  }catch(e){notify(e.message);}finally{working=false;$('positionSave').disabled=false;}
 });
 $('positionNew').onclick=()=>{reset();$('positionForm').scrollIntoView({behavior:'smooth',block:'start'});};
 $('positionsRefresh').onclick=()=>refresh().then(()=>notify('Vacancies refreshed.')).catch(e=>notify(e.message));
 (async()=>{
  try{
   const access=await request('access');
   if(!access.admin)return;
   $('positionManager').hidden=false;
   await refresh();
  }catch(e){notify(e.message);}
 })();
})();