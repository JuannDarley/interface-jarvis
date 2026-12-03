(() => {
  const $=id=>document.getElementById(id);
  const panel=$('space-command'),button=$('space-command-toggle');
  const satellites=$('space-satellites'),orbits=$('space-orbits'),ground=$('space-groundtrack');
  let map,layer,generation=0,request,timer,selection=25544,catalog=[],position,trajectory,following=false,inFlight=false,background=[],sceneAt=0,searchTimer;
  const mobile=/JARVISAndroid|Android|iPhone|iPad|JARVISiOS/i.test(navigator.userAgent);
  if(mobile)$('space-density').querySelector('[value=all]').disabled=true;
  const empty=()=>({type:'FeatureCollection',features:[]});
  const enabled=()=>!panel.hidden&&(satellites.checked||orbits.checked||ground.checked);
  function message(text){$('space-status').textContent=text;}
  function cancel(){generation++;request?.abort();request=null;clearTimeout(timer);timer=null;inFlight=false;}
  async function api(path,signal){
    const response=await fetch((window.JARVIS_API_BASE_URL||'')+'/api/map/satellites'+path,{signal,credentials:'same-origin',cache:'no-store'});
    if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.error||data.detail||`Dados orbitais indisponíveis (${response.status}).`);}return response.json();
  }
  function filter(initial=false){
    const q=$('space-search').value.toLowerCase().trim();const selected=String(selection);
    const category=$('space-category').value,owner=$('space-country').value;
    const items=catalog.filter(e=>owner==='all'||(e.ownerCode||'unknown')===owner).filter(e=>category==='all'||(category==='primary'?[25544,48274].includes(e.noradId):category==='starlink'?e.name.toUpperCase().startsWith('STARLINK'):![25544,48274].includes(e.noradId)&&!e.name.toUpperCase().startsWith('STARLINK'))).filter(e=>e.name.toLowerCase().includes(q)||String(e.noradId).includes(q)||(q==='iss'&&e.noradId===25544));
    const shown=items.slice(0,200);const chosen=items.find(e=>String(e.noradId)===selected);if(chosen&&!shown.includes(chosen))shown.push(chosen);
    $('space-selection').replaceChildren(...shown.map(e=>{const o=document.createElement('option');o.value=e.noradId;o.textContent=`${e.name} · ${e.noradId}`;return o;}));
    if(items.some(e=>String(e.noradId)===selected)){$('space-selection').value=selected;if(enabled()&&!initial)restart();}
    else if(items.length){selection=items[0].noradId;restart();}
    else {cancel();background=[];sceneAt=0;position=null;trajectory=null;$('space-information').replaceChildren();draw();$('space-catalog-count').textContent='0 posições correspondem aos filtros.';message('Nenhum satélite corresponde ao filtro.');}
  }
  function renderOwners(data){
    const select=$('space-country'),previous=select.value;
    const all=document.createElement('option');all.value='all';all.textContent='Todos os países / organizações';
    select.replaceChildren(all,...(data.owners||[]).map(owner=>{const option=document.createElement('option');option.value=owner.code;option.textContent=`${owner.name} (${owner.count})`;return option;}));
    if([...select.options].some(option=>option.value===previous))select.value=previous;
    const state=data.ownership;
    $('space-country-status').textContent=state?.available?
      'Responsável conforme SATCAT. Não é posição nem país de lançamento. Coleta: '+new Date(state.fetchedAt).toLocaleDateString('pt-BR')+(state.cacheExpired?' · cache vencido.':'.')+(state.warning?' '+state.warning:''):
      'Países indisponíveis; objetos sem vínculo aparecem como Não informado. '+(state?.warning||'');
  }
  function information(data){
    const p=data.position;const dl=document.createElement('dl');
    for(const [key,value] of [['Satélite',`${data.name} · ${data.noradId}`],['Catálogo','Ativos com elementos públicos'],['País / organização',data.ownerName||'Não informado'],['Latitude',p.latitude.toFixed(4)+'°'],['Longitude',p.longitude.toFixed(4)+'°'],['Altitude',p.altitudeKm.toFixed(1)+' km'],['Velocidade TEME',p.speedKmS.toFixed(3)+' km/s'],['Inclinação',data.inclinationDegrees.toFixed(3)+'°'],['Período',data.periodMinutes.toFixed(2)+' min'],['Instante UTC',p.at],['Época orbital UTC',data.epoch],['Idade dos elementos',data.ageHours.toFixed(1)+' h'],['Coleta UTC',data.fetchedAt],['País: fonte','CelesTrak SATCAT · OWNER'],['País: coleta UTC',data.ownership?.available?data.ownership.fetchedAt:'Indisponível']]) {
      const dt=document.createElement('dt'),dd=document.createElement('dd');dt.textContent=key;dd.textContent=value;dl.append(dt,dd);
    }
    const source=document.createElement('a');source.href='https://celestrak.org/NORAD/elements/';source.target='_blank';source.rel='noopener';source.textContent='Fonte: CelesTrak · OMM CSV';
    const note=document.createElement('p');note.textContent='Estimativa WGS84 com UT1≈UTC e sem movimento polar. Não serve para navegação. Passagens e frequências: próximas fases.';
    $('space-information').replaceChildren(dl,source,note);
  }
  function splitTrack(points){
    const segments=[];let current=[];
    for(const p of points){if(current.length&&Math.abs(p[0]-current.at(-1)[0])>180){if(current.length>1)segments.push(current);current=[];}current.push(p);}
    if(current.length>1)segments.push(current);
    return {type:'FeatureCollection',features:segments.map(coordinates=>({type:'Feature',properties:{},geometry:{type:'LineString',coordinates}}))};
  }
  function draw(){
    if(!map)return;
    const p=position?.position;
    map.getSource('space-catalog')?.setData(enabled()&&satellites.checked?{type:'FeatureCollection',features:background.filter(p=>p.noradId!==selection).map(p=>({type:'Feature',properties:{noradId:p.noradId,name:p.name},geometry:{type:'Point',coordinates:[p.longitude,p.latitude]}}))}:empty());
    map.getSource('space-subpoint')?.setData(enabled()&&satellites.checked&&p?{type:'FeatureCollection',features:[{type:'Feature',properties:{name:position.name},geometry:{type:'Point',coordinates:[p.longitude,p.latitude]}}]}:empty());
    map.getSource('space-ground-track')?.setData(enabled()&&ground.checked&&trajectory?splitTrack(trajectory.groundTrack):empty());
    layer?.update(trajectory?.orbit,p?[p.longitude,p.latitude,p.altitudeKm*1000]:null,enabled()&&orbits.checked,enabled()&&satellites.checked,background.filter(p=>p.noradId!==selection).map(p=>[p.longitude,p.latitude,p.altitudeKm*1000]));
    $('space-focus').disabled=!p||!enabled();$('space-follow').disabled=!p||!enabled();
  }
  async function tick(run,needOrbit){
    if(run!==generation||!enabled()||!map||document.hidden||inFlight)return;
    inFlight=true;const controller=new AbortController();request=controller;
    const timeout=setTimeout(()=>controller.abort(),30000);
    try{
      if(!catalog.length){const data=await api('',controller.signal);if(run!==generation)return;catalog=data.satellites;renderOwners(data);filter(true);if(run!==generation)return;}
      const data=await api(`/${selection}/position`,controller.signal);if(run!==generation)return;
      position=data;
      if((orbits.checked||ground.checked)&&(needOrbit||!trajectory)) {
        const nextTrajectory=await api(`/${selection}/orbit`,controller.signal);if(run!==generation)return;trajectory=nextTrajectory;
      }
      if(satellites.checked&&Date.now()-sceneAt>=30000) {
        const bounds=map.getBounds(),west=bounds.getWest(),east=bounds.getEast();
        const wrap=value=>((value+180)%360+360)%360-180;
        const query=new URLSearchParams({west:east-west>=359?-180:wrap(west),east:east-west>=359?180:wrap(east),
          south:Math.max(-90,bounds.getSouth()),north:Math.min(90,bounds.getNorth()),
          limit:mobile?600:$('space-density').value==='all'?20000:2000,
          q:$('space-search').value.trim(),category:$('space-category').value,owner:$('space-country').value});
        const scene=await api('/positions?'+query,controller.signal);if(run!==generation)return;
        background=scene.satellites;sceneAt=Date.now();
        $('space-catalog-count').textContent=`${scene.displayed} de ${scene.matching} posições nesta região · ${scene.totalCatalog} no catálogo`+
          (scene.limited?' · exibição limitada: aproxime ou filtre para ver os demais.':'')+
          (scene.skipped?` · ${scene.skipped} elementos antigos ou sem propagação válida.`:'')+
          ' · Ícones calculados em '+new Date(scene.at).toLocaleTimeString('pt-BR')+'. Busca lista até 200 resultados.';
      }
      information(data);draw();
      message([data.outdated?'ORBITAL DATA OUTDATED':'ORBITAL TRACKING ACTIVE','Posição calculada',data.cacheExpired?'Cache orbital vencido':'',data.warning||'',data.ownership?.warning||'',data.ownership?.available&&data.ownership?.cacheExpired?'Classificação de países com cache vencido':'',layer?.failed?'Órbita 3D indisponível nesta GPU':''].filter(Boolean).join(' · '));
      if(following)map.jumpTo({center:[data.position.longitude,data.position.latitude]});
    }catch(error){if(run!==generation)return;position=null;trajectory=null;background=[];sceneAt=0;draw();$('space-information').replaceChildren();$('space-catalog-count').textContent='Posições indisponíveis nesta consulta.';message(error.name==='AbortError'?'Consulta interrompida. Nova tentativa controlada.':error.message);}
    finally{clearTimeout(timeout);if(run===generation){inFlight=false;request=null;if(enabled()&&!document.hidden)timer=setTimeout(()=>tick(run,Date.now()-(trajectory?Date.parse(trajectory.at):0)>60000),5000);}}
  }
  function restart(){cancel();background=[];sceneAt=0;position=null;trajectory=null;$('space-information').replaceChildren();following=false;$('space-follow').setAttribute('aria-pressed','false');$('space-follow').textContent='ACOMPANHAR';draw();if(enabled()&&!document.hidden)void tick(generation,true);else message('Camadas desligadas · sem consultas orbitais.');}
  function open(show){panel.hidden=!show;button.setAttribute('aria-expanded',String(show));if(!show){satellites.checked=orbits.checked=ground.checked=false;restart();}else message('SPACE COMMAND ACTIVE · escolha as camadas.');}
  button.addEventListener('click',()=>open(panel.hidden));$('space-close').addEventListener('click',()=>open(false));
  for(const input of [satellites,orbits,ground])input.addEventListener('change',restart);
  $('space-selection').addEventListener('change',()=>{selection=Number($('space-selection').value);restart();});
  $('space-search').addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>filter(),250);});$('space-category').addEventListener('change',()=>filter());$('space-country').addEventListener('change',()=>filter());$('space-density').addEventListener('change',restart);
  $('space-focus').addEventListener('click',()=>{if(position)map?.jumpTo({center:[position.position.longitude,position.position.latitude],zoom:2});});
  $('space-follow').addEventListener('click',()=>{following=!following;$('space-follow').setAttribute('aria-pressed',String(following));$('space-follow').textContent=following?'PARAR ACOMPANHAMENTO':'ACOMPANHAR';});
  document.addEventListener('jarvis:map-ready',event=>{
    map=event.detail;button.disabled=false;
    for(const id of ['space-subpoint','space-ground-track','space-catalog'])map.addSource(id,{type:'geojson',data:empty()});
    map.addLayer({id:'space-catalog',type:'circle',source:'space-catalog',paint:{'circle-color':'#b180e5','circle-radius':['interpolate',['linear'],['zoom'],0,.65,3,1.25,8,3],'circle-opacity':['interpolate',['linear'],['zoom'],0,.18,4,.45]}});
    map.addLayer({id:'space-ground-track',type:'line',source:'space-ground-track',paint:{'line-color':'#a875e0','line-width':1.5,'line-dasharray':[2,2]}});
    map.addLayer({id:'space-subpoint',type:'symbol',source:'space-subpoint',layout:{'text-field':['concat','🛰 ',['get','name']],'text-size':12,'text-font':['Noto Sans Regular'],'text-allow-overlap':true},paint:{'text-color':'#e0c1ff','text-halo-color':'#0d0715','text-halo-width':2}});
    layer=new window.JarvisSpaceOrbitLayer(()=>message('Órbita 3D indisponível nesta GPU. Projeção no solo e dados continuam disponíveis.'));map.addLayer(layer);
    map.on('dragstart',()=>{following=false;$('space-follow').setAttribute('aria-pressed','false');$('space-follow').textContent='ACOMPANHAR';});
    map.on('click','space-catalog',event=>{const id=Number(event.features?.[0]?.properties?.noradId);if(!catalog.some(e=>e.noradId===id))return;selection=id;filter(true);$('space-selection').value=String(id);restart();});
    map.on('moveend',()=>{if(enabled()&&satellites.checked&&!following){sceneAt=0;clearTimeout(timer);timer=setTimeout(()=>tick(generation,false),500);}});
    map.on('click','space-subpoint',()=>{if(position)information(position);});
  });
  document.addEventListener('jarvis:map-close',()=>{cancel();panel.hidden=true;button.disabled=true;button.setAttribute('aria-expanded','false');satellites.checked=orbits.checked=ground.checked=false;position=trajectory=map=layer=null;catalog=[];background=[];sceneAt=0;clearTimeout(searchTimer);});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();else if(enabled())void tick(generation,true);});
  window.addEventListener('pagehide',cancel);
})();
