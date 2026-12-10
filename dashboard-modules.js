'use strict';
(() => {
  const $ = id => document.getElementById(id);
  let active = null, group = 'Core Security', search = '', loadingShift = false;
  const sections = ['Core Security','Raid & Join Protection','AutoMod','Logging','Welcome & Roles','Tickets','Backups & Recovery','Network Intelligence','Emergency & Advanced Protection','Scam Images & Tripwire','CAPTCHA Verification','ER:LC Shifts','Specialist commands'];
  const unsupported = [
    ['Tickets','Create/edit ticket types, questions, routing and panel publishing','/tickets create-type, /tickets edit-type, /tickets refresh-panel'],
    ['CAPTCHA Verification','Post/disable verification and customise Plus branding','/captcha, /setup → CAPTCHA'],
    ['Automations','Scheduled announcements and automatic responses','/setup → Automations'],
    ['Native AutoMod','Discord native rule management','/nativeautomod'],
    ['Ping Protection','Ping alert/Block configuration and exemptions','/pingprotection'],
    ['Backups & Recovery','Create, replace, delete or restore backup snapshots','/backup'],
    ['Emergency & Advanced Protection','Start, contain and resolve emergency incidents','/incident'],
    ['Scam Images & Tripwire','Publish or refresh the tripwire warning','/setup → Tripwire']
  ];
  const addOption=(el,name,value)=>el.add(new Option(name,value));
  const formats = {bool:'toggle',select:'select',number:'number',text:'text',role:'role',channel:'channel',category:'category',roles:'multi',ids:'multi'};
  function editor(f,raw) {
    const value=String(raw??f.default??'');
    let el;
    if(['bool','select','role','channel','category','roles'].includes(f.kind)||(f.kind==='ids'&&f.idType!=='users')){
      el=document.createElement('select');
      const multi=f.kind==='roles'||f.kind==='ids';
      if(multi){el.multiple=true;el.size=4;}
      let opts=[];
      if(f.kind==='bool')opts=[['1','Enabled'],['0','Disabled']];
      else if(f.kind==='select')opts=(f.options||[]).map(v=>[v,v]);
      else if(f.kind==='role')opts=[['','None'],...(active.roleOptions||[]).map(o=>[o.id,'@'+o.name])];
      else if(f.kind==='channel')opts=[['','Not set'],...(active.channelOptions||[]).filter(o=>o.type!==4).map(o=>[o.id,'#'+o.name])];
      else if(f.kind==='category')opts=[['','Automatic'],...(active.channelOptions||[]).filter(o=>o.type===4).map(o=>[o.id,'#'+o.name])];
      else if(f.kind==='roles'||f.idType==='roles')opts=(active.roleOptions||[]).map(o=>[o.id,'@'+o.name]);
      else opts=(active.channelOptions||[]).map(o=>[o.id,'#'+o.name]);
      const selected=value.split(',').filter(Boolean);
      for(const [v,name] of opts){const o=new Option(name,v);if(multi)o.selected=selected.includes(v);el.add(o);}
      if(!multi){if(value&&!opts.some(o=>o[0]===value))addOption(el,'Saved: '+value,value);el.value=value;}
      if(multi)el.title='Hold Ctrl or Command to select multiple entries';
    } else if(f.kind==='text'&&(f.maxLength||1000)>100){
      el=document.createElement('textarea');el.rows=3;el.maxLength=f.maxLength||1000;el.value=value;
    } else {el=document.createElement('input');el.type=f.kind==='number'?'number':'text';el.value=value;
      if(f.kind==='number'){el.min=f.min;el.max=f.max;el.step=1;}if(f.maxLength)el.maxLength=f.maxLength;
    }
    el.className='control';el.id='f_'+f.key;return el;
  }
  function badge(text,klass){const n=document.createElement('span');n.className='module-badge '+klass;n.textContent=text;return n;}
  function display(){
    if(!active)return;
    const host=$('rows');if(!host)return;host.replaceChildren();
    const isNew=Array.isArray(active.editableFields)&&active.editableFields.length>=30;
    const fields=isNew?active.editableFields:[];
    $('configCount').textContent=isNew?fields.length+' settings':'Worker update needed';
    $('configNotice').textContent=isNew
      ?'Settings are read from the bot. Only saved configuration is changed; actions such as posting panels remain Discord commands.'
      :'Install web-dashboard.js and web-dashboard-config.json from the new Cybrancee update to enable all module settings. The current bot worker only supports the original 11 settings.';
    if(group==='Specialist commands'){for(const [g,n,cmd] of unsupported){const div=document.createElement('div');div.className='module-command';const title=document.createElement('b');title.textContent=g+' — '+n;const help=document.createElement('small');help.textContent=cmd;div.append(title,help);host.append(div);}return;}
    if(group==='ER:LC Shifts'){shiftUI(isNew);return;}
    if(!isNew){const note=document.createElement('div');note.className='module-empty';note.textContent='Expanded controls for '+group+' will become available after the bot worker is updated on Cybrancee.';host.append(note);return;}
    const matches=fields.filter(f=>f.group===group&&(!search||(f.label+' '+f.key+' '+f.group).toLowerCase().includes(search)));
    if(!matches.length){const note=document.createElement('div');note.className='module-empty';note.textContent='No matching settings.';host.append(note);return;}
    const user=window.primeguardViewerId;
    for(const f of matches){
      const line=document.createElement('div');line.className='module-setting';
      const heading=document.createElement('label');heading.htmlFor='f_'+f.key;heading.append(document.createTextNode(f.label));
      if(f.premium)heading.append(badge('PLUS','plus'));
      if(f.owner)heading.append(badge('OWNER','owner'));
      if(f.readonly)heading.append(badge('DISCORD','readonly'));
      if(f.hint){const hint=document.createElement('small');hint.textContent=f.hint;heading.append(hint);}
      const input=editor(f,active.settings?.[f.key]);
      const locked=!!f.readonly||(!!f.premium&&!active.plus)||(!!f.owner&&user!==active.owner);
      input.disabled=locked;input.dataset.locked=locked?'1':'0';
      const save=document.createElement('button');save.className='btn btn-small';save.textContent=locked?'Locked':'Save';save.disabled=locked;save.dataset.locked=locked?'1':'0';
      save.onclick=()=>task(async()=>{const value=input.multiple?[...input.selectedOptions].map(o=>o.value).join(','):String(input.value);
        const out=await job({action:'save',guild:active.id,key:f.key,value});
        if(!out||!out.settings)throw Error('Bot did not confirm the change');render(out);});
      line.append(heading,input,save);host.append(line);
    }
  }
  function shiftUI(enabled){
    const host=$('rows');const note=document.createElement('div');note.className='module-empty';
    if(!enabled){note.textContent='Install the updated Cybrancee bot shift.js and web-dashboard.js to configure ER:LC shifts.';host.append(note);return;}
    if(loadingShift)return;loadingShift=true;note.textContent='Loading shift settings from PrimeGuard…';host.append(note);
    job({action:'shift',guild:active.id}).then(cfg=>{
      if(!cfg||!Array.isArray(cfg.types))throw Error('Shift worker unavailable');host.replaceChildren();
      const spec=[['enabled','Shift tracking','bool',cfg.enabled?'1':'0'],['channel','Shift logs','channel',cfg.channel||''],['role','Required staff role','role',cfg.role||''],['types','Shift types (one per line)','textarea',cfg.types.join('\n')]];
      const title=document.createElement('div');title.className='module-empty';title.textContent=cfg.activeCount+' active shifts · changes apply to the same data as /shift manager.';host.append(title);
      for(const [k,label,kind,value] of spec){const row=document.createElement('div');row.className='module-setting';
        const heading=document.createElement('label');heading.textContent=label;
        let input;if(kind==='textarea'){input=document.createElement('textarea');input.value=value;input.maxLength=1500;input.rows=5;}
        else{input=editor({kind,key:'shift_'+k,default:value},value);}
        input.className='control';const btn=document.createElement('button');btn.className='btn btn-small';btn.textContent='Save';
        btn.onclick=()=>task(async()=>{const result=await job({action:'shiftSave',guild:active.id,key:k,value:k==='enabled'?input.value==='1':k==='types'?input.value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean):String(input.value)});if(!result||!Array.isArray(result.types))throw Error('Shift configuration not confirmed');});
        row.append(heading,input,btn);host.append(row);}
    }).catch(e=>{note.textContent='Shift module unavailable: '+e.message;}).finally(()=>{loadingShift=false;});
  }
  function choose(v){group=v;$('moduleChoice').value=v;display();}
  window.pgRenderModules=function(d){active=d;display();};
  window.pgSetViewer=function(id){window.primeguardViewerId=id;};
  const choice=$('moduleChoice');const searchBox=$('moduleSearch');
  if(choice){for(const name of sections)addOption(choice,name,name);choice.value=group;choice.onchange=()=>choose(choice.value);}
  if(searchBox)searchBox.oninput=()=>{search=searchBox.value.trim().toLowerCase();display();};
})();