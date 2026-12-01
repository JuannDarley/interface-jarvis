/* Backend restarts invalidate HTTP sessions. Keep drafts and offer explicit facial re-entry. */
(() => {
  const nativeFetch = window.fetch.bind(window);
  let expired = false;
  function lock() {
    if (expired) return; expired = true;
    function show() {
      const cover = document.createElement('section');
      cover.id = 'jarvis-session-expired'; cover.setAttribute('role','alertdialog');
      cover.setAttribute('aria-modal','true'); cover.setAttribute('aria-labelledby','jarvis-session-title');
      Object.assign(cover.style,{position:'fixed',inset:'0',zIndex:'2147483647',background:'#080511',color:'#f3e8ff',display:'grid',alignContent:'center',justifyItems:'center',gap:'18px',padding:'28px',textAlign:'center',boxSizing:'border-box',fontFamily:'system-ui'});
      const title=document.createElement('h1');title.id='jarvis-session-title';title.textContent='Entre novamente no JARVIS';title.style.color='#c084fc';
      const text=document.createElement('p');text.textContent='Sua sessão expirou ou o servidor do Mac foi reiniciado. As notas locais foram preservadas. Reconheça seu rosto para retomar a sincronização.';
      const button=document.createElement('button');button.type='button';button.textContent='RECONHECER MEU ROSTO';
      Object.assign(button.style,{padding:'16px',background:'#271337',border:'1px solid #a855f7',borderRadius:'12px',color:'white'});
      button.addEventListener('click',()=>{const mobile=Boolean(window.JarvisAndroidSpeech)||/Android|JARVISAndroid|iPhone|iPad|JARVISiOS/i.test(navigator.userAgent);location.assign('/'+(mobile?'?camera=device':''));});
      cover.append(title,text,button);document.body.append(cover);button.focus();
      if(typeof stopListening==='function')stopListening();
      window.JarvisEnrollment?.stop();
    }
    if(document.body)show();else window.addEventListener('DOMContentLoaded',show,{once:true});
    window.dispatchEvent(new Event('jarvis:session-expired'));
  }
  window.fetch = async function(input,options) {
    const response=await nativeFetch(input,options);
    if(response.status===401){
      try{
        const address=new URL(typeof input==='string'||input instanceof URL?input:input.url,location.href);
        if(address.origin===location.origin&&address.pathname.startsWith('/api/')&&!address.pathname.startsWith('/api/face/'))lock();
      }catch(_){}
    }
    return response;
  };
})();
