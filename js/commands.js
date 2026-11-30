window.JarvisCommands=(()=>{
 const $=id=>document.getElementById(id);let current,busy=false;
 const kinds={'create-task':'NOVA TAREFA','complete-task':'CONCLUIR TAREFA','delete-task':'EXCLUIR TAREFA','create-event':'NOVO COMPROMISSO','update-event':'EDITAR COMPROMISSO','reschedule-event':'REMARCAR COMPROMISSO','cancel-event':'CANCELAR COMPROMISSO','delete-event':'EXCLUIR COMPROMISSO','create-note':'NOVA NOTA','update-note':'ATUALIZAR NOTA','delete-note':'EXCLUIR NOTA'};
 function render(){const action=current;const box=$('command-preview');box.hidden=!action;if(!action)return;$('command-title').textContent=action.title;$('command-kind').textContent=kinds[action.kind]||'AÇÃO';$('command-details').replaceChildren(...action.details.map(text=>{const li=document.createElement('li');li.textContent=text;return li;}));$('command-status').textContent='Nada foi alterado. Confira o título, o prazo e os horários antes de confirmar.';$('command-confirm').disabled=$('command-cancel').disabled=false;}
 async function request(path){const r=await fetch(window.JARVIS_API_BASE_URL+path,{method:'POST',credentials:'same-origin',cache:'no-store',headers:window.JarvisMemory?.headers()||{},signal:AbortSignal.timeout(20000)});if(!r.ok){const b=await r.json().catch(()=>({}));throw Object.assign(new Error(b.message||b.error||'Não foi possível confirmar a ação. Confira o painel antes de repetir.'),{status:r.status});}return r.status===204?null:r.json();}
 async function finish(confirm){if(!current||busy)return;busy=true;const action=current;$('command-confirm').disabled=$('command-cancel').disabled=true;$('command-status').textContent=confirm?'Confirmando…':'Descartando a prévia…';try{const result=await request(`/api/commands/${action.token}/${confirm?'confirm':'cancel'}`);if(current?.token!==action.token)return;current=null;$('command-preview').hidden=true;if(confirm){setDialogueText(null,result.response);speakText(result.response);window.JarvisAccount?.recordTurn('Confirmação da ação: '+action.title,result.response);if(result.kind==='note')await window.JarvisNotes?.synchronize();document.dispatchEvent(new CustomEvent('jarvis:data-changed',{detail:{kind:result.kind}}));}else setDialogueText(null,'Prévia descartada. Nenhuma alteração foi realizada.');}
 catch(e){if(!confirm&&[404,410].includes(e.status)){current=null;$('command-preview').hidden=true;setDialogueText(null,'Prévia fechada. Confira o painel caso uma confirmação anterior tenha sido interrompida.');return;}if(current?.token===action.token){$('command-status').textContent=e.message;if([404,410].includes(e.status)){$('command-confirm').disabled=true;$('command-cancel').disabled=false;}else{$('command-confirm').disabled=false;$('command-cancel').disabled=false;}}}
 finally{busy=false;}}
 async function respond(text){
  const value=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[.!?,]+$/,'');
  const yes=/^(?:sim[, ]+)?(?:sim|confirmo|confirmar|confirme|pode confirmar|pode salvar|pode prosseguir|prossiga|prossiga com a confirmacao)(?:[, ]+por favor)?$/;
  const no=/^(?:nao|desisto|cancelar|descarte|descartar|nao confirme|nao pode confirmar)$/;
  if(!yes.test(value)&&!no.test(value))return false;
  setDialogueText(text,null);
  if(!current&&no.test(value))return false;
  if(!current){const message='Não há uma ação pendente nesta conversa. Diga qual compromisso deseja criar ou editar.';setDialogueText(null,message);speakText(message);return true;}
  await finish(yes.test(value));return true;
 }
 $('command-confirm').addEventListener('click',()=>finish(true));$('command-cancel').addEventListener('click',()=>finish(false));
 function begin(){if(busy)return false;if(current){const old=current;current=null;$('command-preview').hidden=true;void request(`/api/commands/${old.token}/cancel`).catch(()=>{});}return true;}
 return {begin,respond,get busy(){return busy;},receive(result){if(!result?.handled)return false;const previous=current;if(result.action){current=result.action;render();if(previous&&previous.token!==current.token)void request(`/api/commands/${previous.token}/cancel`).catch(()=>{});$('command-preview').scrollIntoView({block:'nearest'});}document.getElementById('context-sources').textContent='Comando local: não enviado à Groq.';return true;},get pending(){return current;}};
})();
