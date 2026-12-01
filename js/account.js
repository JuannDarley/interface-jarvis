/* Authenticated profile, note images and retryable conversation persistence. */
window.JarvisAccount = (() => {
  const $ = id => document.getElementById(id);
  let owner, profile, busy=false, opening=false;
  let flushing=false;
  let imageBusy=false, selectedUrl, imageGeneration=0;
  const base=()=>window.JARVIS_API_BASE_URL;
  const text=message=>{ $('account-status').textContent=message; };
  async function request(path,options={}) {
    const response=await fetch(base()+path,{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000),...options});
    if(!response.ok){const body=await response.json().catch(()=>({}));throw Object.assign(new Error(body.message||body.error||'Servidor indisponível. Seus dados locais foram mantidos.'),{status:response.status});}
    return response.status===204?null:response.json();
  }
  const draftKey=()=>`jarvis_profile_draft:${owner}`;
  const queueKey=()=>`jarvis_history_outbox:${owner}`;
  function applyMotion(value){document.documentElement.classList.toggle('jarvis-reduced-motion',value==='true');}
  function formValue(){return {revision:profile.revision,displayName:$('account-name').value,bio:$('account-bio').value,preferences:{reduceMotion:String($('account-motion').checked)},avatarId:profile.avatarId};}
  function backupDraft(){if(owner&&profile)localStorage.setItem(draftKey(),JSON.stringify(formValue()));}
  function renderProfile(p){
    $('account-name').value=p.displayName||'';$('account-bio').value=p.bio||'';$('account-motion').checked=p.preferences?.reduceMotion==='true';
    $('account-avatar').hidden=!p.avatarId;if(p.avatarId)$('account-avatar').src=base()+`/api/images/${p.avatarId}/content`;
    applyMotion(p.preferences?.reduceMotion);
  }
  async function loadProfile(useDraft=true){
    const account=await request('/api/profile');
    if(owner&&owner!==account.owner)throw new Error('Sua sessão mudou. Reabra o Jarvis para preservar a separação dos usuários.');
    owner=account.owner;profile=account.profile;
    const draft=useDraft?JSON.parse(localStorage.getItem(draftKey())||'null'):null;
    if(draft){profile=draft;renderProfile(draft);text('Rascunho local preservado. Salve para sincronizar; versões divergentes serão sinalizadas.');}
    else{renderProfile(profile);text('Perfil pronto para sincronizar.');}
    for(const id of ['account-photo','account-name','account-bio','account-motion','account-save'])$(id).disabled=false;
  }
  async function upload(file,noteId){
    if(!file||file.size>5242880||!['image/png','image/jpeg'].includes(file.type))throw new Error('Escolha PNG/JPEG de até 5 MB.');
    // The browser applies phone EXIF orientation before drawing; originals stay on the device.
    const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});
    let body=file;
    try {
      let scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
      const canvas=document.createElement('canvas');
      for(let i=0;i<8;i++) {
        canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
        canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
        body=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(body&&body.size<=3145728)break;
        scale*=0.8;
      }
      if(!body||body.size>3145728)throw new Error('Reduza a imagem e tente novamente.');
    }finally{bitmap.close();}
    return request('/api/images'+(noteId?'?noteId='+encodeURIComponent(noteId):''),{method:'POST',headers:{'Content-Type':'image/png'},body});
  }
  function viewImage(src){
    let dialog=$('note-image-viewer');
    if(!dialog){
      dialog=document.createElement('dialog');dialog.id='note-image-viewer';dialog.className='account-dialog image-viewer';dialog.setAttribute('aria-label','Imagem ampliada');
      const close=document.createElement('button');close.type='button';close.textContent='FECHAR IMAGEM';close.addEventListener('click',()=>dialog.close());
      const img=document.createElement('img');img.alt='Imagem ampliada da nota';dialog.append(close,img);document.body.append(dialog);
      dialog.addEventListener('close',()=>img.removeAttribute('src'));
    }
    dialog.querySelector('img').src=src;if(!dialog.open)dialog.showModal();
  }
  function clearSelectedImage(){
    if(selectedUrl)URL.revokeObjectURL(selectedUrl);selectedUrl=null;
    $('note-image-file').value='';$('note-image-selected')?.remove();
  }
  function selectedImage(){
    if(selectedUrl)URL.revokeObjectURL(selectedUrl);selectedUrl=null;$('note-image-selected')?.remove();
    const file=$('note-image-file').files[0];if(!file)return;
    if(!['image/png','image/jpeg'].includes(file.type)||file.size>5242880){$('note-images-status').textContent='Escolha PNG/JPEG de até 5 MB.';return;}
    selectedUrl=URL.createObjectURL(file);
    const card=document.createElement('div');card.id='note-image-selected';card.className='account-image-card';
    const preview=document.createElement('button');preview.type='button';preview.className='image-open';preview.setAttribute('aria-label','Ampliar imagem selecionada');
    const img=document.createElement('img');img.src=selectedUrl;img.alt='Prévia da imagem selecionada';preview.append(img);preview.addEventListener('click',()=>viewImage(selectedUrl));
    const caption=document.createElement('small');caption.textContent='Prévia local · aguardando salvar';
    const remove=document.createElement('button');remove.type='button';remove.textContent='REMOVER SELEÇÃO';remove.addEventListener('click',()=>{clearSelectedImage();$('note-images-status').textContent='Seleção removida. As imagens já salvas foram mantidas.';});
    card.append(preview,caption,remove);$('note-image-field').insertBefore(card,$('note-images'));
    $('note-images-status').textContent='Imagem selecionada. SALVAR ALTERAÇÕES também salva a imagem; toque na prévia para ampliar.';
  }
  async function saveNoteImage(){
    const file=$('note-image-file').files[0];if(!file)return true;if(imageBusy)return false;
    imageBusy=true;let id;const controls=[...$('modal-note').querySelectorAll('button,input,textarea,select')];const previous=controls.map(node=>node.disabled);
    try{
      id=window.saveNoteEditorDraft?.();if(!id)throw new Error('Preencha o título e o conteúdo da nota antes de salvar a imagem.');
      controls.forEach(node=>node.disabled=true);
      $('note-images-status').textContent='Salvando nota e imagem…';
      await window.JarvisNotes?.synchronize();
      if($('modal-note-id').value!==id||!$('modal-note').classList.contains('open'))throw new Error('A nota aberta mudou. Reabra a nota e tente novamente.');
      const saved=await upload(file,id);
      $('note-images').append(imageCard(saved));clearSelectedImage();await noteImages();
      $('note-images-status').textContent='Imagem salva na nota. Toque na miniatura para ampliar.';return true;
    }catch(error){$('note-images-status').textContent=error.message+' A seleção foi mantida para tentar novamente.';return false;}
    finally{controls.forEach((node,index)=>node.disabled=previous[index]);imageBusy=false;}
  }
  function imageCard(info,afterDelete){
    const card=document.createElement('div');card.className='account-image-card';
    const img=document.createElement('img');img.src=base()+`/api/images/${info.id}/content`;img.alt=info.noteId?'Imagem anexada à nota':'Imagem do perfil';img.loading='lazy';
    const open=document.createElement('button');open.type='button';open.className='image-open';open.setAttribute('aria-label','Ampliar imagem salva');open.append(img);open.addEventListener('click',()=>viewImage(img.src));
    img.addEventListener('error',()=>{label.textContent='Não foi possível carregar a imagem. Reabra a nota para tentar novamente.';});
    const label=document.createElement('small');label.textContent=info.noteId?'Nota: '+(currentNotes.find(n=>n.id===info.noteId)?.title||'nota removida'):'Imagem de perfil';
    const remove=document.createElement('button');remove.type='button';remove.textContent='EXCLUIR IMAGEM';
    remove.addEventListener('click',async()=>{
      if(!confirm('Excluir esta imagem do banco? Esta ação não pode ser desfeita.'))return;
      remove.disabled=true;
      try{await request('/api/images/'+info.id,{method:'DELETE'});card.remove();await afterDelete?.(info.id);}catch(error){if($('modal-note').classList.contains('open'))$('note-images-status').textContent=error.message;else text(error.message);remove.disabled=false;}
    });
    card.append(open,label,remove);return card;
  }
  async function gallery(){
    const images=await request('/api/images');$('account-images').replaceChildren(...images.map(info=>imageCard(info,async id=>{
      if(profile?.avatarId===id){profile.avatarId=null;$('account-avatar').hidden=true;backupDraft();text('Imagem excluída. Recarregue o perfil se ele foi alterado em outro dispositivo.');}
    })));
    if(!images.length)$('account-images').textContent='Nenhuma imagem salva.';
  }
  async function history(){
    const turns=await request('/api/history');
    const nodes=turns.map(turn=>{
      const item=document.createElement('article');const time=document.createElement('time');time.textContent='Salvo em '+new Date(turn.createdAt).toLocaleString('pt-BR');
      const user=document.createElement('p');user.textContent='VOCÊ: '+turn.message;const reply=document.createElement('p');reply.textContent='JARVIS: '+turn.reply;
      item.append(time,user,reply);return item;
    });
    $('account-history').replaceChildren(...nodes);if(!nodes.length)$('account-history').textContent='Nenhuma conversa salva ainda.';
    // Viewing saved conversations does not automatically send old conversations to the AI.
  }
  async function flush(){
    if(!owner||flushing)return;flushing=true;
    try{
      let queue=JSON.parse(localStorage.getItem(queueKey())||'[]');
      while(queue.length){const item=queue[0];await request('/api/history/'+item.id,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(item)});queue=JSON.parse(localStorage.getItem(queueKey())||'[]').filter(t=>t.id!==item.id);localStorage.setItem(queueKey(),JSON.stringify(queue));}
    }catch(_){text('Conversas pendentes preservadas neste dispositivo; tente novamente ao reconectar.');}
    finally{flushing=false;}
  }
  const ready = new Promise(resolve=>window.addEventListener('DOMContentLoaded',async()=>{
    try{owner=(await request('/api/account/identity')).owner;await loadProfile();await flush();await history();}
    catch(_){text('Banco indisponível; dados locais preservados.');}
    finally{resolve();}
  }));
  async function recordTurn(message,reply){
    await ready;if(!reply?.trim())return;
    if(!owner){text('Não foi possível identificar a sessão; a conversa continua no histórico desta sessão.');return;}
    try{
      const queue=JSON.parse(localStorage.getItem(queueKey())||'[]');
      queue.push({id:crypto.randomUUID(),message,reply,createdAt:null});localStorage.setItem(queueKey(),JSON.stringify(queue));await flush();
    }catch(_){text('Não foi possível guardar o histórico local. Libere espaço no dispositivo.');}
  }
  async function noteImages(){
    const id=$('modal-note-id').value,generation=++imageGeneration;
    $('note-image-file').disabled=false;$('note-image-upload').disabled=false;
    $('note-images-status').textContent='Escolha uma imagem para ver a prévia; SALVAR ALTERAÇÕES salva o texto e a imagem.';
    if(!id)return;
    try{const images=await request('/api/images?noteId='+encodeURIComponent(id));if(generation===imageGeneration&&$('modal-note-id').value===id){$('note-images').replaceChildren(...images.map(info=>imageCard(info)));if(images.length)$('note-images-status').textContent=images.length+' imagem(ns) salva(s) nesta nota. Toque para ampliar.';}}
    catch(error){if(generation===imageGeneration&&$('modal-note-id').value===id)$('note-images-status').textContent='Não foi possível carregar as imagens: '+error.message;}
  }
  window.addEventListener('DOMContentLoaded',()=>{
    $('open-account').addEventListener('click',async()=>{
      if(opening)return;opening=true;$('account-dialog').showModal();
      try{await ready;await loadProfile();await gallery();await flush();await history();}catch(error){text(error.message);}finally{opening=false;}
    });
    $('account-close').addEventListener('click',()=>{$('account-dialog').close();});
    $('account-form').addEventListener('input',()=>{try{backupDraft();}catch(_){text('Não foi possível preservar o rascunho local.');}});
    $('account-form').addEventListener('submit',async event=>{
      event.preventDefault();if(busy||!profile)return;busy=true;$('account-save').disabled=true;
      try{backupDraft();const submitted=formValue();const saved=await request('/api/profile',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(submitted)});
        // Never discard edits made while the request was in flight.
        if(JSON.stringify(formValue())===JSON.stringify(submitted)){profile=saved;localStorage.removeItem(draftKey());renderProfile(saved);text('Perfil salvo.');}
        else{profile={...formValue(),revision:saved.revision};backupDraft();text('Perfil salvo; há novas alterações no rascunho.');}
      }catch(error){text(error.status===409?'O perfil mudou em outro dispositivo. Seu rascunho foi mantido; recarregue para revisar.':error.message);}
      finally{busy=false;$('account-save').disabled=!profile;}
    });
    $('account-reload').addEventListener('click',async()=>{
      if(owner&&localStorage.getItem(draftKey())&&!confirm('Recarregar o perfil do servidor? Uma cópia do seu rascunho será preservada.'))return;
      try{if(owner&&localStorage.getItem(draftKey())){localStorage.setItem(draftKey()+':backup',localStorage.getItem(draftKey()));localStorage.removeItem(draftKey());}await loadProfile(false);}catch(error){text(error.message);}
    });
    $('account-photo').addEventListener('change',async()=>{
      try{if(!profile)throw new Error('Aguarde o perfil conectar.');const image=await upload($('account-photo').files[0]);profile.avatarId=image.id;backupDraft();$('account-avatar').src=base()+`/api/images/${image.id}/content`;$('account-avatar').hidden=false;text('Foto enviada. Clique em SALVAR PERFIL para usá-la.');await gallery();}
      catch(error){text(error.message);}finally{$('account-photo').value='';}
    });
    $('account-motion').addEventListener('change',()=>applyMotion(String($('account-motion').checked)));
    $('account-history-refresh').addEventListener('click',async()=>{try{await flush();await history();}catch(error){text(error.message);}});
    $('note-image-file').addEventListener('change',selectedImage);
    $('note-image-upload').addEventListener('click',async()=>{
      if(!$('note-image-file').files[0]){$('note-images-status').textContent='Escolha uma imagem antes de anexar.';return;}
      await saveNoteImage();
    });
    new MutationObserver(()=>{if($('modal-note').classList.contains('open')){clearSelectedImage();$('note-images').replaceChildren();void noteImages();}else{imageGeneration++;clearSelectedImage();}}).observe($('modal-note'),{attributes:true,attributeFilter:['class']});
  });
  window.addEventListener('online',flush);window.addEventListener('focus',flush);
  return {recordTurn,saveNoteImage,get imageBusy(){return imageBusy;}};
})();
