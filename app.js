{
const $=i=>document.getElementById(i),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const LS={get(k,d){try{return JSON.parse(localStorage.getItem('biblia-'+k))??d}catch{return d}},set(k,v){try{localStorage.setItem('biblia-'+k,JSON.stringify(v))}catch{}}};
const toast=t=>{const e=$('toast');e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>e.hidden=true,3500)};
const copiar=t=>navigator.clipboard.writeText(t).then(()=>toast('Copiado'),()=>toast('El navegador no dejó copiar'));

// ---------- Datos ----------
const WEB=document.documentElement.dataset.web!==undefined;   // versión instalable, fuera de Claude
const mem={},json=u=>mem[u]??=fetch(u).then(r=>{if(!r.ok)throw Error(u);return r.json()}).catch(e=>{delete mem[u];throw e});
let ini1=true,L=[],ix={},ini={};                      // libros, por id, índice global del primer verso de cada capítulo
let est={b:'HEB',c:10,v:24,m:'v'},vista='leer',tab='ex',palabra=null,etapa=LS.get('etapa','eje');
let filas=[];                               // versos del capítulo abierto: [cap, verso, texto marcado, refs]
let ops=LS.get('ops',{fs:20,ver:false});
let GLO=[];const glosa=t=>GLO.filter(g=>g.r.test(t));
const ex={};                                // explicaciones por clave
const key=(b,c,v)=>b+'-'+c+'-'+v,cita=(b,c,v,e)=>(b==='PSA'?'Salmo':ix[b].n)+' '+c+(v?':'+v+(e&&e!==v?'-'+e:''):'');
// Actualiza solo la ortografía antigua; no cambia palabras.
const VIEJO={'á':'a','ó':'o','é':'e','ú':'u','fué':'fue','fuí':'fui','vió':'vio','dió':'dio'};
const mod=t=>t.replace(/(?<![\p{L}])(á|ó|é|ú|fué|fuí|vió|dió)(?![\p{L}])/giu,m=>{const r=VIEJO[m.toLowerCase()];return m[0]===m[0].toLowerCase()?r:r[0].toUpperCase()+r.slice(1)});
// Las primeras palabras de cada capítulo vienen en mayúsculas.
const limpia=t=>mod(t).replace(/(^|[.:!?] |[¡¿])(\p{Lu}{2,})( \p{Lu}{2,})*(?![\p{L}])/gu,m=>{let p=true;return m.replace(/\p{Lu}+/gu,w=>{const r=p||w==='JEHOVÁ'||w==='DIOS'?w[0]+w.slice(1).toLowerCase():w.toLowerCase();p=false;return r})});
const plano=t=>limpia(t.replace(/\{([^|]*)\|[^}]*\}/g,'$1'));
const segs=t=>[...t.matchAll(/\{([^|]*)\|([^}]*)\}/g)].map(m=>[mod(m[1].trim()),m[2].split(' ')]);
const deId=i=>{let lo=0,hi=ini.l.length-1;while(lo<hi){const m=(lo+hi+1)>>1;ini.l[m][2]<=i?lo=m:hi=m-1}const[b,c,g]=ini.l[lo];return{b,c,v:i-g+1}};
const norm=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]+/g,' ').replace(/ +/g,' ').trim();
let TX=null;
const texto=async()=>TX??=(await json('datos/texto.json')).map(limpia);
function parseRef(s){
  const m=s.trim().match(/^((?:[1-3]\s*)?[\p{L}. ]+?)\.?\s*(\d+)(?:\s*[:.]\s*(\d+)(?:\s*[-–]\s*(\d+))?)?$/u);if(!m)return null;
  const n=norm(m[1]).replace(/ /g,''),f=x=>norm(x).replace(/ /g,'');
  const l=L.find(x=>f(x.n)===n)||L.find(x=>f(x.ab)===n)||(n==='salmo'?ix.PSA:null)||(n.length>2?L.find(x=>f(x.n).startsWith(n)):null);
  const c=+m[2];if(!l||c<1||c>l.caps.length)return null;
  const v=m[3]?+m[3]:null;if(v!==null&&(v<1||v>l.caps[c-1]))return null;
  return{b:l.id,c,v,e:m[4]?Math.min(+m[4],l.caps[c-1]):v};
}
const pasaje=async r=>{const T=await texto(),g=ini[r.b+r.c],a=r.v||1,z=r.v?r.e:ix[r.b].caps[r.c-1];return T.slice(g+a-1,g+Math.max(a,z))};

// ---------- Funciones de Claude: guardar, IA, voz, descarga ----------
let db=null,uid=null,listo=false,IA,voz=null,baja=null,mios={},hablando=false;
const usar=n=>window.claude?.use?window.claude.use(n).catch(()=>null):Promise.resolve(null);
let edita;                                  // true: dueño o editor; undefined: aún no se sabe
const cola={},pend=LS.get('pend',{}),priv=k=>'data/users/'+uid+'/'+k,mia=p=>p.startsWith('explicaciones/')||p.startsWith('estudios/')||uid&&p.startsWith('data/users/'+uid+'/');
function pintaAviso(){const n=Object.keys(pend).filter(mia).length;$('aviso').hidden=!n;$('avT').textContent=n===1?'Hay 1 cambio sin guardar en tu cuenta. Quedó respaldado en este navegador.':`Hay ${n} cambios sin guardar en tu cuenta. Quedaron respaldados en este navegador.`}
function pon(p,d){                          // una escritura a la vez por documento; si falla, queda pendiente
  const q=cola[p]??={};q.d=d;if(q.p)return q.p;
  return q.p=(async()=>{let x;try{while(q.d){x=q.d;q.d=null;await db.doc(p).set(x)}if(pend[p]){delete pend[p];LS.set('pend',pend)}return true}catch(e){pend[p]=q.d||x;q.d=null;LS.set('pend',pend);return false}finally{q.p=null;pintaAviso()}})();
}
async function reintenta(){                 // no pisa algo más nuevo guardado desde otro equipo
  if(!db)return;let mal=0;
  for(const p of Object.keys(pend).filter(mia)){const d=pend[p];try{const s=await db.doc(p).get();if(s.exists&&(s.data()?.ts||0)>=d.ts){if(pend[p]===d)delete pend[p]}else if(!await pon(p,pend[p]))mal++}catch{mal++}}
  LS.set('pend',pend);pintaAviso();return mal;
}
async function guarda(k,d){
  d={...d,k,ts:Date.now()};mios[k]=d;
  if(!db){const o=LS.get('mios',{});o[k]=d;LS.set('mios',o);return true}
  return pon(priv(k),d);
}
async function borra(k){delete mios[k];if(uid&&pend[priv(k)]){delete pend[priv(k)];LS.set('pend',pend);pintaAviso()}if(!db){const o=LS.get('mios',{});delete o[k];LS.set('mios',o);return}try{await db.doc('data/users/'+uid+'/'+k).delete()}catch{toast('No se pudo borrar')}}
function vozWeb(){                          // voz del propio teléfono
  if(!window.speechSynthesis)return null;let fs,fl,n=0;const S=speechSynthesis;
  return{onState:f=>fs=f,onLine:f=>fl=f,stop:()=>{n++;S.cancel();fs?.({state:'idle'})},speak:async L=>{const yo=++n;S.cancel();fs?.({state:'speaking'});for(const l of L){if(yo!==n)return;await new Promise(r=>{const u=new SpeechSynthesisUtterance(l.text);u.lang='es-CL';const v=S.getVoices().find(v=>/^es/i.test(v.lang));if(v)u.voice=v;u.onstart=()=>fl?.({id:l.id});u.onend=u.onerror=r;S.speak(u)})}if(yo===n)fs?.({state:'idle'})}}}
async function conecta(){
  usar('sample').then(s=>{IA=s;pintaPanel();pintaFin();pintaEstudio()});
  usar('tts').then(t=>{voz=t||(WEB?vozWeb():null);t=voz;if(!t)return;$('oir').hidden=false;pintaPanel();
    t.onState?.(({state})=>{hablando=state!=='idle';$('oir').textContent=hablando?'Detener':'Escuchar';if(!hablando)marcaVoz(null)});
    t.onLine?.(({id})=>marcaVoz(id))});
  usar('downloads').then(d=>{baja=d||(WEB?{save:async({filename,data})=>{const u=URL.createObjectURL(new Blob([data])),e=document.createElement('a');e.href=u;e.download=filename;e.click();setTimeout(()=>URL.revokeObjectURL(u),9e3)}}:null);if(vista!=='leer')pintaVista();pintaEstudio()});
  const[d,u]=await Promise.all([usar('db'),usar('user')]);
  try{uid=u&&await u.id();edita=!!(d&&u&&await u.canEdit())}catch{edita=false}
  document.querySelector('[data-v=revision]').hidden=!edita;
  if(d&&uid){db=d;let primera=true;
    db.collection('data/users/'+uid).onSnapshot(s=>{const n={};s.docs.forEach(x=>{const o=x.data();if(o?.k)n[o.k]=o});for(const p in pend)if(p.startsWith(priv('')))n[pend[p].k]=pend[p];for(const k in mios)if(cola[priv(k)]?.p)n[k]=mios[k];mios=n;
      if(primera){primera=false;listo=true;pintaTodo()}else{pintaVersos();if(vista!=='leer')pintaVista()}},()=>{if(primera){listo=true;db=null;mios=LS.get('mios',{});pintaTodo()}});
    cargaEx();cargaSt();reintenta();pintaAviso();
  }else{mios=LS.get('mios',{});listo=true;pintaTodo()}
}
const exCap={};                             // por capítulo: 'ok' o 'mal'. Sin 'ok' no se escribe, para no pisar lo revisado.
const toma=o=>{if(o?.k&&!cola['explicaciones/'+o.k]?.p)ex[o.k]=pend['explicaciones/'+o.k]||o};
async function cargaEx(){                   // explicaciones ya guardadas de este capítulo
  if(!db)return;const cap=est.b+'-'+est.c;
  try{const s=await db.collection('explicaciones').where('cap','==',cap).get();s.docs.forEach(x=>toma(x.data()));for(const p in pend)if(p.startsWith('explicaciones/')&&pend[p].cap===cap)ex[pend[p].k]=pend[p];exCap[cap]='ok'}catch{exCap[cap]='mal'}
  if(est.b+'-'+est.c===cap){pintaVersos();pintaPanel();pintaFin()}
}
const rev=e=>e?.estado==='revisada',vis=k=>{const e=ex[k];return e&&(edita||rev(e))?e:null},puede=()=>IA&&edita&&exCap[est.b+'-'+est.c]==='ok';
// Control automático: citas mencionadas que no existen en la Biblia.
const frases=(o,k)=>typeof o==='string'?[o+' ']:Array.isArray(o)?o.flatMap(x=>frases(x)):o&&typeof o==='object'?Object.entries(o).filter(([k])=>!['ant','k','cap','estado','por','verificar'].includes(k)).flatMap(([,x])=>frases(x)):[];
const malas=e=>{const t=frases(e).join(' . '),r=new Set;for(const m of t.matchAll(/((?:[1-3] )?\p{Lu}\p{L}+\.?) (\d+)(?::(\d+)(?:-(\d+))?)?/gu)){if(parseRef(m[1]+' 1')&&!parseRef(m[0]))r.add(m[0]);else if(m[3]){const q=parseRef(m[0]);if(q&&m[4]&&+m[4]>ix[q.b].caps[q.c-1])r.add(m[0])}}return[...r]};
function ponEx(k,d){d={...d,k,cap:k.split('-').slice(0,2).join('-'),ts:Date.now()};ex[k]=d;return pon('explicaciones/'+k,d)}
const sinAnt=({ant,...o})=>o;
async function explica(b,c,vs,cambio=''){
  const T=await pasaje({b,c}),l=ix[b],a=Math.max(1,vs[0]-6),z=Math.min(T.length,vs.at(-1)+6);
  const F=(await json('datos/b/'+b+'.json')).filter(f=>f[0]===c);
  const p=`Eres un maestro bíblico evangélico, claro y pastoral, para lectores de una iglesia en Chile. Explica versículo por versículo.
Libro: ${l.n} (autor: ${l.autor}; fecha: ${l.fecha}; destinatarios: ${l.dest}).
Texto de ${l.n} ${c} (Reina-Valera 1909):
${T.slice(a-1,z).map((t,i)=>(a+i)+'. '+t).join('\n')}

Explica SOLO estos versículos: ${vs.join(', ')}.
Números de Strong por palabra: ${vs.map(v=>v+': '+segs(F[v-1][2]).map(([t,n])=>t+'='+n.join('+')).join(', ')).join(' | ')}
Reglas: español sencillo, frases cortas, sin lenguaje rebuscado. Parte de lo que el versículo dice en su contexto. No inventes datos históricos ni significados de palabras; si algo es discutido entre cristianos, dilo con respeto. No copies otras traducciones; cita otros pasajes solo por referencia. No uses markdown.
Responde solo con un arreglo JSON, un objeto por versículo:
[{"v":número,"idea":"una frase","texto":"explicación, 50 a 90 palabras","contexto":"dato histórico o literario útil, 1 o 2 frases, o vacío","palabra":{"t":"palabra en español (transliteración)","s":"qué significa aquí"},"aplicar":"una aplicación concreta","pregunta":"una pregunta para meditar","pasajes":["1 a 3 referencias bíblicas que apoyan la explicación, formato Hebreos 10:24"],"verificar":"qué debería comprobar un pastor o maestro antes de enseñarlo: datos inciertos o puntos discutidos; vacío si no hay"}]${cambio?`
Esta es la explicación actual: ${JSON.stringify({...sinAnt(ex[key(b,c,vs[0])]||{})})}
El revisor pide este cambio: ${cambio}`:''}`;
  let r=await IA.json(p,{modelTier:'default'});if(!Array.isArray(r))r=r?.versiculos||[r];
  for(const o of r){const v=vs.includes(+o?.v)?+o.v:vs.length===1?vs[0]:null;if(!v||!o?.texto)continue;
    const k=key(b,c,v),v0=ex[k];if(rev(v0))continue;
    ponEx(k,{estado:'borrador',idea:String(o.idea||''),texto:String(o.texto),contexto:String(o.contexto||''),palabra:{t:String(o.palabra?.t||''),s:String(o.palabra?.s||'')},aplicar:String(o.aplicar||''),pregunta:String(o.pregunta||''),pasajes:(Array.isArray(o.pasajes)?o.pasajes:[]).map(String).slice(0,3),verificar:String(o.verificar||''),...(v0?{ant:sinAnt(v0)}:{})})}
}
const errIA=e=>e?.code==='rate_limited'?'Llegaste al límite de uso por ahora. Inténtalo más tarde.':e?.code==='not_granted'?'Para explicar, esta página necesita tu permiso para usar Claude.':'No se pudo crear la explicación. Inténtalo de nuevo.';
let ocup=null,lote=null;
async function explicaUno(cambio){const{b,c,v}=est,k=key(b,c,v),v0=ex[k];if(ocup||!puede())return;ocup=k;modo=null;pintaPanel();try{await explica(b,c,[v],typeof cambio==='string'?cambio:'');if(!ex[k]||ex[k]===v0)throw 0}catch(e){toast(errIA(e))}ocup=null;pintaVersos();pintaPanel();pintaFin()}
async function explicaCap(){
  if(lote){lote.alto=true;pintaFin();return}
  if(!puede())return;const{b,c}=est,falta=filas.map(f=>f[1]).filter(v=>!ex[key(b,c,v)]);const yo=lote={b,c,n:0,t:falta.length};ops.ver=true;LS.set('ops',ops);pintaVersos();pintaFin();
  try{for(let i=0;i<falta.length&&!yo.alto;i+=4){await explica(b,c,falta.slice(i,i+4));yo.n=Math.min(falta.length,i+4);if(est.b===b&&est.c===c){pintaVersos();if(falta.slice(i,i+4).includes(est.v)&&tab==='ex')pintaPanel()}pintaFin()}}catch(e){toast(errIA(e))}
  lote=null;pintaFin();
}
function marcaVoz(id){document.querySelectorAll('.voz').forEach(e=>e.classList.remove('voz'));if(id)$('v'+id)?.classList.add('voz')}
async function di(lineas){if(hablando){voz.stop();return}try{await voz.speak(lineas)}catch(e){if(e?.code==='rate_limited')toast('La voz no está disponible por ahora. Inténtalo más tarde.')}}

// ---------- Leer ----------
async function abre(b,c,v,mover=true){
  const l=ix[b];c=Math.min(Math.max(1,c),l.caps.length);const otro=est.b!==b||est.c!==c||!filas.length;
  est={b,c,v:v||null,m:est.m==='s'?'s':'v'};if(otro)sm=null;palabra=null;LS.set('est',est);
  $('selL').value=b;if(otro||!$('selC').options.length)$('selC').innerHTML=l.caps.map((_,i)=>`<option value="${i+1}">Capítulo ${i+1}</option>`).join('');$('selC').value=c;
  for(const e of $('estante').children){const y=e.dataset.b===b;e.setAttribute('aria-current',y);if(y&&otro)$('estante').scrollLeft=e.offsetLeft-$('estante').offsetLeft-$('estante').clientWidth/2}
  $('r60').href='https://www.biblegateway.com/passage/?search='+encodeURIComponent(cita(b,c))+'&version=RVR1960';
  if(otro){
    let d;try{d=await json('datos/b/'+b+'.json')}catch{$('texto').innerHTML='<p>No se pudo abrir este libro. Revisa tu conexión y vuelve a elegirlo.</p>';filas=[];return}
    if(est.b!==b||est.c!==c)return;filas=d.filter(f=>f[0]===c);
    const[kc,kv]=l.clave.split(':');
    $('cab').innerHTML=`<h2>${esc(cita(b,c))}</h2><details${c===1?' open':''}><summary>Contexto de ${esc(l.n)}</summary><dl><dt>Autor</dt><dd>${esc(l.autor)}</dd><dt>Fecha</dt><dd>${esc(l.fecha)}</dd><dt>Para</dt><dd>${esc(l.dest)}</dd><dt>Tema</dt><dd>${esc(l.tema)}</dd><dt>Clave</dt><dd><a href="#${b.toLowerCase()}-${kc}-${kv}">${esc(cita(b,kc,kv))}</a></dd></dl></details>`;
    cargaEx();cargaSt();
  }
  pintaVersos();pintaPanel();pintaFin();pintaEstudio();
  if(est.m==='s'){if(mover&&otro&&scrollY>300)$('leer').scrollIntoView();return}
  if(mover){if(v)$('v'+v)?.scrollIntoView({block:v>1?'center':'nearest'});else if(otro&&scrollY>300)$('leer').scrollIntoView()}
}
function pintaVersos(){
  if(!filas.length)return;const p=$('panel'),foco=document.activeElement?.id;if(p&&est.m!=='s'&&!p.closest('#lado'))$('lado').append(p);
  document.documentElement.style.setProperty('--fs',ops.fs+'px');$('verEx').setAttribute('aria-pressed',ops.ver);
  const SV=new Map(secsVis(est.b,est.c).map(s=>[s.de,s]));
  $('texto').innerHTML=filas.map(([c,v,t])=>{const sc=SV.get(v);const k=key(est.b,c,v),m=mios['v-'+k],e=vis(k);
    return(sc?`<div class="tsec"><h3>${esc(sc.t)}</h3>${sc.d?`<button data-a="sabre" data-v="${v}">Ver estudio</button>`:''}</div>`:'')+`<p class="v ${m?.color?'c'+(m.color|0):''}" id="v${v}" data-a="verso" data-v="${v}" tabindex="0" role="button" aria-expanded="${est.v===v}"><b>${v}</b><span>${esc(plano(t))}</span>${m?.nota?'<i>nota</i>':''}${e&&!ops.ver?`<i>${rev(e)?'explicado':'borrador'}</i>`:''}</p>`+(ops.ver&&e?`<div class="en"><strong>${esc(e.idea)}</strong>${esc(e.texto)}${rev(e)?'':' <span class="s">(borrador sin revisar)</span>'}</div>`:'')}).join('')+(ix[est.b].col&&est.c===ix[est.b].caps.length?`<p class="s" style="margin-top:18px;max-width:66ch">Nota antigua de los copistas, no es parte del texto bíblico: ${esc(limpia(ix[est.b].col))}</p>`:'');
  coloca();if(foco)$(foco)?.focus({preventScroll:true});
}
const ancho=matchMedia('(min-width:960px)');
function coloca(){const p=$('panel');if(!p||est.m==='s')return;const act=document.activeElement,dentro=p.contains(act);if(ancho.matches||!est.v)$('lado').append(p);else $('v'+est.v)?.after(p);if(dentro)act.focus({preventScroll:true})}
ancho.addEventListener('change',coloca);
const sigPlan=k=>{const R=RUTA&&estadoPlan(RUTA);if(!R||!mios.plan?.hechos?.[k])return'';const n=R.pen[0];return n?`<button class="b p" data-a="ir" data-r="${n}">Sigue tu plan: ${esc(nomC(n))}</button>`:''};let RUTA=null;
function pintaFin(){
  if(!filas.length)return;const{b,c}=est,falta=filas.filter(f=>!ex[key(b,c,f[1])]).length,leido=mios.plan?.hechos?.[b+'-'+c];$('fin').hidden=false;
  $('fin').innerHTML=`<button class="b" data-a="leido" aria-pressed="${!!leido}" ${listo?'':'disabled'}>${leido?'✓ Capítulo leído':'Marcar capítulo como leído'}</button>`+
    (lote?`<button class="b" data-a="excap">${lote.alto?'Deteniendo…':`Detener (${lote.n} de ${lote.t} explicados)`}</button>`:puede()&&falta?`<button class="b p" data-a="excap">Explicar ${falta===filas.length?'todo el capítulo':'los '+falta+' versos que faltan'}</button>`:'')+`<button class="b" data-a="sig">Capítulo siguiente</button>`+sigPlan(b+'-'+c)+(edita&&falta<filas.length?`<span class="s" style="align-self:center">${filas.filter(f=>rev(ex[key(b,c,f[1])])).length} de ${filas.length-falta} explicaciones revisadas</span>`:'');
}
function pintaPanel(){
  let p=$('panel');if(!filas.length||est.m==='s')return;if(!p)$('lado').innerHTML='';
  if(!est.v){p?.remove();if(ancho.matches)$('lado').innerHTML='<div id="panel"><h3>Toca un versículo</h3><p style="margin:10px 0 0">Aquí verás su explicación, las palabras en el idioma original, los pasajes relacionados y tu nota.</p></div>';return}
  if(!p){$('lado').innerHTML='<div id="panel"></div>';p=$('panel')}
  const{b,c,v}=est,k=key(b,c,v);if(modo?.k!==k)modo=null;if(modo&&tab==='ex'&&$('fe')?.dataset.k===k&&$('fe').dataset.m===modo.m){coloca();return}
  const m=mios['v-'+k]||{},f=filas[v-1];if(!f)return;
  const cuerpo={ex:()=>pEx(k),pal:()=>pPal(f),ref:()=>f[3].length?'<div id="rf">Cargando pasajes…</div>':'<p>Este versículo no tiene pasajes relacionados en la base de datos.</p>',
    nota:()=>`<label for="nota">Mi nota</label><textarea id="nota" ${listo?'':'disabled'} placeholder="${listo?'Escribe lo que aprendiste…':'Conectando tus notas…'}">${esc(m.nota)}</textarea><p class="s" id="nMsg" style="margin-top:6px">${db?'Se guarda sola y solo tú la ves.':'Se guarda en este navegador.'}</p>`}[tab]();
  p.innerHTML=`<div class="cabp"><h3>${esc(cita(b,c,v))}</h3><button class="ic" data-a="vant" aria-label="Versículo anterior" ${v<2?'disabled':''}>‹</button><button class="ic" data-a="vsig" aria-label="Versículo siguiente" ${v>=filas.length?'disabled':''}>›</button><button class="ic" data-a="cierra" aria-label="Cerrar">×</button></div>
<div class="row">${['Amarillo','Verde','Celeste','Rosado'].map((n,i)=>`<button class="col c${i+1}" style="background:${['#ffe58a','#9fdcab','#a3d3f3','#f5a9c0'][i]}" data-a="color" data-c="${i+1}" aria-label="Marcar en ${n.toLowerCase()}" aria-pressed="${m.color===i+1}" ${listo?'':'disabled'}></button>`).join('')}<button class="b" data-a="vcopia">Copiar</button>${voz?'<button class="b" data-a="voir">Escuchar</button>':''}</div>
${(g=>g.length?`<div class="glo">${g.map(x=>`<p><strong>${esc(plano(f[2]).match(x.r)?.[0]||x[0])}:</strong> ${esc(x[1])}</p>`).join('')}</div>`:'')(glosa(plano(f[2])))}<div class="tabs" role="tablist">${[['ex','Explicación'],['pal','Palabras'],['ref','Relacionados'],['nota','Mi nota']].map(([i,n])=>`<button role="tab" data-a="tab" data-t="${i}" aria-selected="${tab===i}">${n}</button>`).join('')}</div><div class="ex">${cuerpo}</div>`;
  coloca();if(tab==='ref')cargaRef(f[3],k);if(tab==='pal'&&palabra)cargaPal(palabra);
}
let modo=null;                              // {k, m:'edit'|'rehacer'|'rev'}
const CAMPOS=[['idea','Idea central',2],['texto','Explicación',7],['contexto','Contexto',3],['pt','Palabra clave',1],['ps','Significado de la palabra',3],['aplicar','Para vivirlo',3],['pregunta','Para meditar',2],['pasajes','Pasajes de apoyo, separados por punto y coma',2]];
function pForm(k,e){const m=modo.m,bot=(t)=>`<div class="row"><button class="b p">${t}</button><button type="button" class="b" data-a="mcancela">Cancelar</button></div></form>`,ini=`<form id="fe" data-k="${k}" data-m="${m}">`;
  if(m==='rev')return ini+`<p>Al marcarla como revisada, podrán verla las personas con quienes compartas la página.</p><label>Revisada por (opcional)<input id="feR" value="${esc(LS.get('rev',''))}" placeholder="Nombre o cargo"></label>`+bot('Marcar como revisada');
  if(m==='rehacer')return ini+`<label>¿Qué debe cambiar? (opcional)<textarea id="feC" placeholder="Más simple, con otro ejemplo, sin mencionar…"></textarea></label><p class="s">Podrás volver a la versión actual.</p>`+bot('Rehacer explicación');
  const g=LS.get('ed',null),x=g?.k===k?g.v:{...e,pt:e.palabra?.t,ps:e.palabra?.s,pasajes:(e.pasajes||[]).join('; ')};
  return ini+CAMPOS.map(([i,t,r])=>`<label>${t}<textarea id="fe-${i}" rows="${r}" style="min-height:0">${esc(x[i])}</textarea></label>`).join('')+bot('Guardar cambios')}
function pEx(k){const e=vis(k),cap=est.b+'-'+est.c;
  if(ocup===k)return'<p role="status">Escribiendo la explicación… puede tardar unos segundos.</p>';
  if(edita===undefined)return'<p>Cargando la explicación…</p>';
  if(edita&&exCap[cap]==='mal')return'<p>No se pudo comprobar qué explicaciones hay guardadas en este capítulo.</p><button class="b" data-a="exre">Reintentar</button>';
  if(!e)return!edita?`<p>${ex[k]?'La explicación de este versículo está en revisión.':'Este versículo todavía no tiene explicación.'} Mientras tanto, mira sus palabras y pasajes relacionados.</p>`:puede()?`<p>Este versículo todavía no tiene explicación.</p><button class="b p" data-a="exuno" ${ocup?'disabled':''}>Explicar este versículo</button>`:`<p>${IA===undefined||!exCap[cap]?'Conectando con Claude…':'Este versículo todavía no tiene explicación, y Claude no está disponible en esta ventana.'}</p>`;
  if(modo)return pForm(k,e);
  const s=(t,x)=>x?`<h4>${t}</h4><p>${esc(x)}</p>`:'',mal=malas(e),ok=(e.pasajes||[]).map(parseRef).filter(Boolean);
  return`<p class="est ${rev(e)?'si':''}">${rev(e)?'Revisada'+(e.por?' por '+esc(e.por):'')+(e.fecha?', '+new Date(e.fecha).toLocaleDateString('es-CL'):''):'Borrador sin revisar'}</p><p class="idea">${esc(e.idea)}</p><p>${esc(e.texto)}</p>`+s('Contexto',e.contexto)+(e.palabra?.t?`<h4>Palabra clave</h4><p><strong>${esc(e.palabra.t)}.</strong> ${esc(e.palabra.s)}</p>`:'')+s('Para vivirlo',e.aplicar)+s('Para meditar',e.pregunta)
    +(ok.length?`<h4>Pasajes de apoyo</h4><div class="row" style="margin-bottom:14px">${ok.map(r=>`<button class="b" data-a="ir" data-r="${r.b}-${r.c}${r.v?'-'+r.v:''}">${esc(cita(r.b,r.c,r.v,r.e))}</button>`).join('')}</div>`:'')
    +(edita&&!rev(e)&&(e.verificar||mal.length)?`<div class="ojo"><strong>Antes de aprobar, comprueba</strong>${mal.length?`<p>Estas citas no existen: ${esc(mal.join(', '))}.</p>`:''}${e.verificar?`<p>${esc(e.verificar)}</p>`:''}</div>`:'')
    +`<div class="row">${edita?(rev(e)?'<button class="b" data-a="mabrir">Volver a borrador</button>':`<button class="b p" data-a="modo" data-m="rev">Aprobar…</button><button class="b" data-a="modo" data-m="edit">Editar</button>${puede()?`<button class="b" data-a="modo" data-m="rehacer" ${ocup?'disabled':''}>Rehacer</button>`:''}${e.ant?'<button class="b" data-a="exant">Versión anterior</button>':''}`):''}<button class="b" data-a="excopia">Copiar</button></div>`}
async function guardaForm(){const{k,m}=modo,e=ex[k];
  if(m==='rehacer')return explicaUno($('feC').value.trim());
  let d;if(m==='rev'){const por=$('feR').value.trim();LS.set('rev',por);d={...sinAnt(e),estado:'revisada',por,fecha:Date.now()}}
  else{const g=Object.fromEntries(CAMPOS.map(([i])=>[i,$('fe-'+i).value.trim()]));if(!g.texto){toast('La explicación no puede quedar vacía');return}
    d={...sinAnt(e),estado:'borrador',idea:g.idea,texto:g.texto,contexto:g.contexto,palabra:{t:g.pt,s:g.ps},aplicar:g.aplicar,pregunta:g.pregunta,pasajes:g.pasajes.split(/[;\n]/).map(x=>x.trim()).filter(Boolean),ant:sinAnt(e)};LS.set('ed',null)}
  modo=null;const p=ponEx(k,d);pintaVersos();pintaPanel();pintaFin();if(await p)toast(m==='rev'?'Explicación aprobada':'Cambios guardados')}

// ---------- Estudio por secciones ----------
// Dos tipos de documento en «estudios»: LIB-cap guarda la división [[verso inicial, título]…]; LIB-cap-verso, el desarrollo de una sección.
const st={},stCap={};let sm=null,sOcup=null,sLote=null,salta=null;   // sm: formulario abierto {k,m}
const capK=()=>est.b+'-'+est.c,tomaSt=o=>{if(o?.k&&!cola['estudios/'+o.k]?.p)st[o.k]=pend['estudios/'+o.k]||o};
async function cargaSt(){
  if(!db)return;const cap=capK();
  try{const s=await db.collection('estudios').where('cap','==',cap).get();s.docs.forEach(x=>tomaSt(x.data()));for(const p in pend)if(p.startsWith('estudios/')&&pend[p].cap===cap)st[pend[p].k]=pend[p];stCap[cap]='ok'}catch{stCap[cap]='mal'}
  if(capK()===cap){pintaVersos();pintaEstudio()}
}
const ponSt=(k,d)=>{d={...d,k,cap:k.split('-').slice(0,2).join('-'),ts:Date.now()};st[k]=d;return pon('estudios/'+k,d)};
// Las secciones siempre cubren el capítulo completo: cada una termina donde empieza la siguiente.
const ordena=(s,n)=>{const m=new Map;for(const[v,t]of s||[])if(Number.isInteger(+v)&&+v>=1&&+v<=n&&!m.has(+v))m.set(+v,String(t||'').trim()||'Sin título');const r=[...m].sort((a,b)=>a[0]-b[0]);if(r.length)r[0][0]=1;return r};
function secciones(b,c){const n=ix[b].caps[c-1],s=ordena(st[b+'-'+c]?.secs,n);return s.map(([de,t],i)=>{const a=(s[i+1]?.[0]||n+1)-1,k=b+'-'+c+'-'+de,d=st[k];return{k,de,a,t:d?.titulo||t,d:d?.desarrollo?d:null}})}
const secsVis=(b,c)=>secciones(b,c).filter(s=>edita||rev(s.d)),puedeSt=()=>IA&&edita&&stCap[capK()]==='ok';
const rango=s=>s.de===s.a?`versículo ${s.de}`:`versículos ${s.de} al ${s.a}`;
async function divide(b,c){
  const l=ix[b],T=await pasaje({b,c}),k=b+'-'+c;
  const r=await IA.json(`Divide ${cita(b,c)} en secciones de estudio según el sentido del texto (cambios de escena, tema o argumento). Un capítulo suele tener de 2 a 7 secciones, de 4 a 15 versículos cada una; uno muy corto puede tener una sola y uno muy largo, más. Títulos propios, claros, de 3 a 8 palabras, en español sencillo; no copies los títulos de ninguna Biblia publicada.
Libro: ${l.n}. ${l.tema}.
${T.map((t,i)=>(i+1)+'. '+t).join('\n')}
Responde solo con JSON: [{"de":versículo inicial,"titulo":"…"}]. La primera sección empieza en 1.`,{modelTier:'default'});
  const s=ordena((Array.isArray(r)?r:r?.secciones||[]).map(x=>[x?.de,x?.titulo]),T.length);if(!s.length)throw 0;
  if(secciones(b,c).some(x=>rev(x.d)))throw 0;ponSt(k,{secs:s});
}
async function desarrolla(b,c,s,cambio=''){
  const l=ix[b],T=await pasaje({b,c}),F=(await json('datos/b/'+b+'.json')).filter(f=>f[0]===c),cx=[];
  for(const f of F.slice(s.de-1,s.a))for(const r of f[3].slice(0,4)){const q=deId(r[0]),t=cita(q.b,q.c,q.v);if(!(q.b===b&&q.c===c)&&!cx.includes(t))cx.push(t)}
  const v0=st[s.k],o=await IA.json(`Eres un maestro bíblico evangélico, claro y pastoral. Prepara el estudio de una sección para una iglesia en Chile.
Libro: ${l.n} (autor: ${l.autor}; fecha: ${l.fecha}; destinatarios: ${l.dest}; tema: ${l.tema}).
Capítulo completo (Reina-Valera 1909):
${T.map((t,i)=>(i+1)+'. '+t).join('\n')}

Sección que debes estudiar: ${cita(b,c,s.de,s.a)}, «${s.t}».
Pasajes relacionados según una base de datos de referencias (prefiérelos para las conexiones si de verdad iluminan el texto): ${cx.slice(0,40).join('; ')||'ninguno'}.
Reglas: español sencillo, frases cortas. Parte del texto y de su lugar en el capítulo. Distingue lo que el texto dice de lo que se deduce. No inventes datos históricos, fechas ni costumbres: si algo no se sabe, dilo; si es discutido entre cristianos, dilo con respeto. Cita otros pasajes solo por referencia, sin copiar su texto. No uses markdown.
Responde solo con JSON:
{"titulo":"3 a 8 palabras","epoca":{"cuando":"1 o 2 frases","donde":"1 o 2 frases","porque":"por qué se escribió u ocurrió, 1 o 2 frases","costumbres":"costumbres de la época que ayudan a entender, o vacío"},"desarrollo":"180 a 260 palabras en 3 o 4 párrafos separados por \\n\\n","claves":[{"v":versículo de la sección,"s":"por qué es clave"}],"conexiones":[{"r":"Mateo 27:51","s":"qué aporta"}],"aplicar":"una aplicación concreta","preguntas":["2 o 3 preguntas para conversar"],"verificar":"qué debería comprobar un pastor antes de enseñarlo; vacío si nada"}
Entre 2 y 3 claves; entre 2 y 4 conexiones.${cambio?`\nEstudio actual: ${JSON.stringify(sinAnt(v0||{}))}\nEl revisor pide este cambio: ${cambio}`:''}`,{modelTier:'default'});
  if(!o?.desarrollo)throw 0;if(rev(st[s.k]))return;const S=x=>String(x??'').trim(),A=x=>Array.isArray(x)?x:[];
  ponSt(s.k,{estado:'borrador',de:s.de,a:s.a,titulo:S(o.titulo)||s.t,epoca:{cuando:S(o.epoca?.cuando),donde:S(o.epoca?.donde),porque:S(o.epoca?.porque),costumbres:S(o.epoca?.costumbres)},desarrollo:S(o.desarrollo),
    claves:A(o.claves).map(x=>({v:+x?.v,s:S(x?.s)})).filter(x=>x.v>=s.de&&x.v<=s.a).slice(0,4),conexiones:A(o.conexiones).map(x=>({r:S(x?.r),s:S(x?.s)})).filter(x=>x.r).slice(0,5),aplicar:S(o.aplicar),preguntas:A(o.preguntas).map(S).filter(Boolean).slice(0,4),verificar:S(o.verificar),...(v0?.desarrollo?{ant:sinAnt(v0)}:{})});
}
const errSt=e=>errIA(e).replace('crear la explicación','crear el estudio').replace('Para explicar','Para crear estudios');
async function haz(k,f){if(sOcup||sLote||!puedeSt())return;sOcup=k;sm=null;pintaEstudio();try{await f()}catch(e){toast(errSt(e))}sOcup=null;pintaVersos();pintaEstudio()}
async function desarrollaTodo(){
  if(sLote){sLote.alto=true;pintaEstudio();pintaLote();return}if(!puedeSt()||sOcup)return;
  const{b,c}=est,f=secciones(b,c).filter(s=>!s.d),yo=sLote={k:b+'-'+c,n:0,t:f.length};
  try{for(const s of f){if(yo.alto)break;yo.s=s.k;pintaEstudio();await desarrolla(b,c,s);yo.n++}}catch(e){toast(errSt(e))}
  sLote=null;pintaVersos();pintaEstudio();
}
const lineas=t=>t.split('\n').map(x=>x.trim()).filter(Boolean);
const SC=[['titulo','Título',1,e=>e.titulo],['cuando','Cuándo',2,e=>e.epoca?.cuando],['donde','Dónde',2,e=>e.epoca?.donde],['porque','Por qué',2,e=>e.epoca?.porque],['costumbres','Costumbres',3,e=>e.epoca?.costumbres],['desarrollo','Desarrollo',14,e=>e.desarrollo],
  ['claves','Versículos clave, uno por línea: 24 | por qué es clave',4,e=>(e.claves||[]).map(x=>x.v+' | '+x.s).join('\n')],['conexiones','Conexiones, una por línea: Mateo 27:51 | qué aporta',4,e=>(e.conexiones||[]).map(x=>x.r+' | '+x.s).join('\n')],['aplicar','Para vivirlo',3,e=>e.aplicar],['preguntas','Preguntas, una por línea',4,e=>(e.preguntas||[]).join('\n')]];
function sForm(k,d){
  const g=LS.get('sed',null),v=g?.k===k&&g.m===sm.m?g.v:{},val=(i,x)=>esc(v[i]??x??''),pie=t=>`<div class="row"><button class="b p">${t}</button><button type="button" class="b" data-a="scancela">Cancelar</button></div></form>`,ini=`<form id="fs" data-k="${k}" data-m="${sm.m}">`;
  if(sm.m==='div')return ini+`<label>Una sección por línea: versículo inicial y título<textarea id="fs-div" rows="8">${val('fs-div',(st[k]?.secs||[[1,'']]).map(x=>x.join(' ')).join('\n'))}</textarea></label><p class="s">Cada sección termina donde empieza la siguiente. Los estudios ya escritos siguen unidos a su versículo inicial.</p>`+pie('Guardar división');
  if(sm.m==='rev')return ini+`<p>Al aprobarlo, podrán verlo las personas con quienes compartas la página.</p><label>Revisado por (opcional)<input id="fs-por" value="${val('fs-por',LS.get('rev',''))}" placeholder="Nombre o cargo"></label>`+pie('Aprobar estudio');
  if(sm.m==='rehacer')return ini+`<label>¿Qué debe cambiar? (opcional)<textarea id="fs-cambio" placeholder="Más simple, más contexto histórico…">${val('fs-cambio','')}</textarea></label><p class="s">Podrás volver a la versión actual.</p>`+pie('Rehacer estudio');
  return ini+SC.map(([i,t,r,f])=>`<label>${t}<textarea id="fs-${i}" rows="${r}" style="min-height:0">${val('fs-'+i,f(d))}</textarea></label>`).join('')+pie('Guardar cambios');
}
async function guardaSt(){
  const{k,m}=sm,x=i=>$('fs-'+i).value.trim(),d=st[k],cierra=()=>{sm=null;LS.set('sed',null)};let p;
  if(m==='rehacer'){const c=x('cambio'),s=secciones(est.b,est.c).find(s=>s.k===k);cierra();return haz(k,()=>desarrolla(est.b,est.c,s,c||'Escríbelo de nuevo, con otro enfoque.'))}
  if(m==='div'){const n=filas.length,L=lineas($('fs-div').value).map(l=>l.match(/^(\d+)[.:\-\s]*(.*)$/)),mala=L.findIndex(q=>!q||+q[1]<1||+q[1]>n);
    if(!L.length||mala>=0)return toast(L.length?`Revisa la línea ${mala+1}: debe empezar con un versículo del 1 al ${n}`:'Escribe al menos una sección');
    const secs=ordena(L.map(q=>[+q[1],q[2]]),n),ini=new Set(secs.map(s=>s[0])),pierde=secciones(est.b,est.c).filter(s=>s.d&&!ini.has(s.de));
    if(pierde.length)return toast(`Conserva la sección que empieza en el versículo ${pierde[0].de}: ya tiene un estudio escrito`);
    const cambian=[];secs.forEach(([de,t])=>{const e=st[k+'-'+de];if(e?.desarrollo&&t!==e.titulo&&!rev(e))cambian.push([k+'-'+de,{...e,titulo:t}])});cierra();const ps=[ponSt(k,{secs}),...cambian.map(([q,e])=>ponSt(q,e))];p=Promise.all(ps).then(r=>r.every(Boolean))}
  else if(m==='rev'){const por=x('por');LS.set('rev',por);cierra();const s=secciones(est.b,est.c).find(s=>s.k===k);p=ponSt(k,{...sinAnt(d),a:s?.a??d.a,estado:'revisada',por,fecha:Date.now()})}
  else{if(!x('desarrollo'))return toast('El desarrollo no puede quedar vacío');const par=(t)=>lineas(t).map(l=>{const i=l.indexOf('|');return i<0?[l,'']:[l.slice(0,i).trim(),l.slice(i+1).trim()]});
    const cl=par(x('claves')),cn=par(x('conexiones')),s=secciones(est.b,est.c).find(s=>s.k===k),mc=cl.find(q=>!(+q[0]>=s.de&&+q[0]<=s.a)),mr=cn.find(q=>!parseRef(q[0]));
    if(mc)return toast(`«${mc[0]}» no es un versículo de esta sección`);if(mr)return toast(`No existe la cita «${mr[0]}»`);
    const nd={...sinAnt(d),estado:'borrador',titulo:x('titulo')||d.titulo,epoca:{cuando:x('cuando'),donde:x('donde'),porque:x('porque'),costumbres:x('costumbres')},desarrollo:x('desarrollo'),claves:cl.map(q=>({v:+q[0],s:q[1]})),conexiones:cn.map(q=>({r:q[0],s:q[1]})),aplicar:x('aplicar'),preguntas:lineas($('fs-preguntas').value),ant:sinAnt(d)};cierra();p=ponSt(k,nd)}
  pintaVersos();pintaEstudio();if(await p)toast(m==='rev'?'Estudio aprobado':'Cambios guardados');
}
function sHtml(s){
  const d=s.d,tx=filas.slice(s.de-1,s.a),cab=`<section class="sec" id="s${s.de}"><h3>${esc(s.t)}</h3><p class="s">${esc(cita(est.b,est.c,s.de,s.a))}</p>`,leer=`<details class="pasa"${d?'':' open'}><summary>Leer el pasaje</summary>${tx.map(f=>`<p class="v" data-a="irv" data-v="${f[1]}" tabindex="0" role="button"><b>${f[1]}</b><span>${esc(plano(f[2]))}</span></p>`).join('')}</details>`;
  if(sOcup===s.k||sLote?.s===s.k)return cab+leer+'<p role="status">Escribiendo el estudio… puede tardar cerca de un minuto.</p></section>';
  if(!d)return cab+leer+(puedeSt()?`<button class="b p" data-a="sdes" data-k="${s.k}" ${sOcup||sLote?'disabled':''}>Crear estudio de esta sección</button>`:'')+'</section>';
  if(sm?.k===s.k)return cab+leer+sForm(s.k,d)+'</section>';
  const H=(t,x)=>x?`<h4>${t}</h4><p>${esc(x)}</p>`:'',mal=malas(d),ep=[['Cuándo',d.epoca?.cuando],['Dónde',d.epoca?.donde],['Por qué',d.epoca?.porque],['Costumbres',d.epoca?.costumbres]].filter(x=>x[1]),otro=d.a!==s.a;
  const con=(d.conexiones||[]).map(x=>({x,r:parseRef(x.r)})).filter(q=>q.r).map(({x,r})=>{const i=ini[r.b+r.c]+(r.v||1)-1,t=TX&&r.v?TX.slice(i,i+Math.min(3,(r.e||r.v)-r.v+1)).join(' '):'';return`<button class="item" data-a="ir" data-r="${r.b}-${r.c}${r.v?'-'+r.v:''}"><strong>${esc(cita(r.b,r.c,r.v,r.e))}</strong>${esc(x.s)}${t?`<span class="cit">«${esc(t)}»</span>`:''}</button>`}).join('');
  return cab+(edita?`<p class="est ${rev(d)?'si':''}">${rev(d)?'Revisado'+(d.por?' por '+esc(d.por):'')+(d.fecha?', '+new Date(d.fecha).toLocaleDateString('es-CL'):''):'Borrador sin revisar'}</p>`:'')+leer
    +(ep.length?`<h4>Contexto de época</h4><dl class="ep">${ep.map(([t,x])=>`<dt>${t}</dt><dd>${esc(x)}</dd>`).join('')}</dl>`:'')
    +`<h4>Desarrollo</h4>${d.desarrollo.split(/\n\s*\n|\n/).filter(x=>x.trim()).map(x=>`<p>${esc(x)}</p>`).join('')}`
    +(d.claves?.length?`<h4>Versículos clave</h4>${d.claves.filter(x=>filas[x.v-1]).map(x=>`<blockquote><p>«${esc(plano(filas[x.v-1][2]))}» <span class="s">v. ${x.v}</span></p><p class="pq">${esc(x.s)}</p></blockquote>`).join('')}`:'')
    +(con?`<h4>Conexiones</h4>${con}`:'')+H('Para vivirlo',d.aplicar)+(d.preguntas?.length?`<h4>Para conversar</h4><ol>${d.preguntas.map(x=>`<li>${esc(x)}</li>`).join('')}</ol>`:'')
    +(edita&&(otro||!rev(d)&&(d.verificar||mal.length))?`<div class="ojo"><strong>${rev(d)?'Atención':'Antes de aprobar, comprueba'}</strong>${otro?`<p>Este estudio se escribió para los versículos ${d.de} al ${d.a}, y la sección ahora llega al ${s.a}.</p>`:''}${!rev(d)&&mal.length?`<p>Estas citas no existen: ${esc(mal.join(', '))}.</p>`:''}${!rev(d)&&d.verificar?`<p>${esc(d.verificar)}</p>`:''}</div>`:'')
    +`<div class="row" style="margin-top:14px">${edita?(rev(d)?`<button class="b" data-a="sabrir" data-k="${s.k}">Volver a borrador</button>`:[['rev','Aprobar…','p'],['edit','Editar',''],...(puedeSt()?[['rehacer','Rehacer','']]:[])].map(([m,t,c])=>`<button class="b ${c}" data-a="smodo" data-m="${m}" data-k="${s.k}" ${m==='rehacer'&&(sOcup||sLote)?'disabled':''}>${t}</button>`).join('')+(d.ant?`<button class="b" data-a="sant" data-k="${s.k}">Versión anterior</button>`:'')):''}<button class="b" data-a="scopia" data-k="${s.k}">Copiar</button><button class="b" data-a="smsj" data-k="${s.k}">Preparar mensaje</button></div></section>`;
}
function pintaEstudio(){
  const s=est.m==='s';$('texto').hidden=s;$('fin').hidden=s||!filas.length;$('verEx').hidden=s;$('est').hidden=!s;$('lado').classList.toggle('ind',s);
  $('mV').setAttribute('aria-pressed',!s);$('mS').setAttribute('aria-pressed',s);if(!s||!filas.length)return;
  if(!TX)texto().then(()=>{if(est.m==='s')pintaEstudio()},()=>{});
  const cap=capK(),L=secsVis(est.b,est.c),todas=secciones(est.b,est.c),falta=todas.filter(x=>!x.d).length,act=document.activeElement,fid=act?.closest?.('#fs')?act.id:null,sel=fid&&[act.selectionStart,act.selectionEnd],ab=[...document.querySelectorAll('.pasa')].map(d=>[d.parentElement.id,d.open]);
  let h='';
  if(edita===undefined)h='<p>Cargando el estudio…</p>';
  else if(edita&&stCap[cap]==='mal')h='<p>No se pudo comprobar qué estudios hay guardados en este capítulo.</p><button class="b" data-a="stre">Reintentar</button>';
  else if(sOcup===cap)h='<p role="status">Buscando las secciones del capítulo…</p>';
  else if(!L.length&&!(sm?.k===cap))h=edita?`<p style="max-width:60ch">Este capítulo todavía no está dividido en secciones. Primero se divide según el sentido del texto y después se estudia cada parte.</p><div class="row">${puedeSt()?'<button class="b p" data-a="sdiv">Dividir en secciones</button>':''}<button class="b" data-a="smodo" data-m="div" data-k="${cap}">Dividir a mano</button></div>`:'<p>El estudio de este capítulo está en preparación. Mientras tanto, puedes leerlo por versículos.</p><button class="b" data-a="mver">Leer versículos</button>';
  else h=`<div class="row" style="margin-bottom:8px">${edita?`${sLote?.k===cap?`<button class="b" data-a="stodo">${sLote.alto?'Terminando la sección actual…':sLote.t?`Detener (${sLote.n} de ${sLote.t} listas)`:'Detener'}</button>`:falta&&puedeSt()?`<button class="b p" data-a="stodo" ${sOcup||sLote?'disabled':''}>Crear ${falta===1?'el estudio que falta':'los '+falta+' estudios que faltan'}</button>`:''}<button class="b" data-a="smodo" data-m="div" data-k="${cap}">Editar división</button>`:''}${L.some(x=>x.d)?`<button class="b" data-a="scap">Copiar capítulo</button>${baja?'<button class="b" data-a="sword">Descargar en Word</button>':''}`:''}</div>`+(sm?.k===cap?sForm(cap):'')+L.map(sHtml).join('');
  $('est').innerHTML=h;for(const[i,o]of ab){const d=$(i)?.querySelector('.pasa');if(d)d.open=o}
  if(fid&&$(fid)){$(fid).focus({preventScroll:true});try{$(fid).setSelectionRange(...sel)}catch{}}
  $('lado').innerHTML=L.length?`<nav id="indice" aria-label="Secciones del capítulo"><h3>Secciones de ${esc(cita(est.b,est.c))}</h3>${L.map(x=>`<button class="item" data-a="sir" data-v="${x.de}"><strong>${esc(x.t)}</strong><span class="s">${rango(x)}${edita?', '+(!x.d?'sin estudio':rev(x.d)?'revisado':'borrador'):''}</span></button>`).join('')}</nav>`:'';
  if(salta){$('s'+salta)?.scrollIntoView();salta=null}
}
// Mismo contenido para copiar y para Word: [estilo, texto].
function sBloques(b,c,s,h='h1'){const d=s.d,o=[[h,s.t],['n',cita(b,c,s.de,s.a)+(rev(d)?'':' (borrador sin revisar)')]],T=v=>TX[ini[b+c]+v-1],p=(t,...x)=>{if(x.length)o.push(['r',t],...x)};
  p('Contexto de época',...[['Cuándo',d.epoca?.cuando],['Dónde',d.epoca?.donde],['Por qué',d.epoca?.porque],['Costumbres',d.epoca?.costumbres]].filter(x=>x[1]).map(x=>['p',x.join(': ')]));p('Desarrollo',...d.desarrollo.split(/\n+/).filter(x=>x.trim()).map(x=>['p',x]));
  p('Versículos clave',...(d.claves||[]).filter(x=>T(x.v)).flatMap(x=>[['q',`«${T(x.v)}» (${cita(b,c,x.v)}, RV1909)`],['p',x.s]]));p('Conexiones',...(d.conexiones||[]).filter(x=>parseRef(x.r)).map(x=>['p',x.r+': '+x.s]));if(d.aplicar)p('Para vivirlo',['p',d.aplicar]);p('Para conversar',...(d.preguntas||[]).map((x,i)=>['p',(i+1)+'. '+x]));return o}
const sTexto=async s=>{await texto();return sBloques(est.b,est.c,s).map(x=>x[1]).join('\n\n')};
const secDe=k=>secciones(est.b,est.c).find(s=>s.k===k);

// ---------- Crear estudios en lote (columna vertebral) ----------
let loteMsg='';
async function comprueba(b,c){const cap=b+'-'+c,s=await db.collection('estudios').where('cap','==',cap).get();s.docs.forEach(x=>tomaSt(x.data()));stCap[cap]='ok'}
const capsEje=e=>[...new Set(e.eje.flatMap(x=>Array.from({length:x[2]-x[1]+1},(_,i)=>x[0]+'-'+(x[1]+i))))];
const faltaEje=e=>capsEje(e).reduce((a,k)=>{const[b,c]=k.split('-'),s=secciones(b,+c);return a+(s.length?s.filter(x=>!x.d).length:3)},0);
function pintaLote(){const e=$('lote');if(!e)return;const y=sLote?.eje?sLote:null;e.innerHTML=y?`<p role="status">Escribiendo ${esc(y.que||'…')}: ${y.n} ${y.n===1?'estudio listo':'estudios listos'}. Deja esta página abierta.</p><button class="b" data-a="lalto" ${y.alto?'disabled':''}>${y.alto?'Terminando el actual…':'Detener'}</button>`:(loteMsg?`<p>${esc(loteMsg)}</p>`:'')}
async function loteEje(i){
  if(sLote||sOcup)return toast('Ya hay un estudio en marcha');if(!IA)return toast('Claude no está disponible en esta ventana');
  const R=await json('datos/ruta.json'),yo=sLote={eje:true,n:0};loteMsg='';pintaLote();
  try{for(const k of capsEje(R[i])){if(yo.alto)break;const[b,c0]=k.split('-'),c=+c0;yo.k=k;await comprueba(b,c);if(!secciones(b,c).length){yo.que=nomC(k);pintaLote();await divide(b,c)}
      for(const s of secciones(b,c).filter(x=>!x.d)){if(yo.alto)break;yo.s=s.k;yo.que=cita(b,c,s.de,s.a);pintaLote();await desarrolla(b,c,s);yo.n++}}
    loteMsg=(yo.alto?'Detenido. ':'Etapa completa. ')+`Se escribieron ${yo.n} ${yo.n===1?'estudio':'estudios'}, en borrador.`}
  catch(e){loteMsg=`Se escribieron ${yo.n}. `+errSt(e)+' Al volver a empezar, continúa donde quedó.'}
  sLote=null;if(vista==='revision')pintaRevision();else toast(loteMsg);
}
const limpio=({ant,ts,...o})=>o;
async function exporta(){                   // archivo para la versión de la congregación
  const E=Object.values(st).filter(rev),X=Object.values(ex).filter(rev),caps=new Set(E.map(e=>e.k.split('-').slice(0,2).join('-')));if(!E.length&&!X.length)return toast('Todavía no hay nada aprobado para exportar');
  const f=[...X.map(d=>({tipo:'x',d:limpio(d)})),...[...caps].filter(k=>st[k]).map(k=>({tipo:'s',d:limpio(st[k])})),...E.map(d=>({tipo:'s',d:limpio(d)}))];await baixa('aprobados.json','[\n'+f.map(x=>JSON.stringify(x)).join(',\n')+'\n]')}
async function libro(todos){                // Word con todos los estudios, en orden bíblico
  try{await texto()}catch{return toast('No se pudo cargar el texto')}
  const O=[['t','Estudio de la Biblia por secciones'],['n',todos?'Incluye borradores sin revisar.':'Solo estudios aprobados.']];let n=0,ul='';
  for(const l of L)for(let c=1;c<=l.caps.length;c++)for(const s of secciones(l.id,c)){if(!s.d||!todos&&!rev(s.d))continue;if(ul!==l.id+c){O.push(['h1',cita(l.id,c)]);ul=l.id+c}O.push(...sBloques(l.id,c,s,'h2'));n++}
  if(!n)return toast('Todavía no hay estudios aprobados');await baixa(todos?'Estudio biblico - borradores.docx':'Estudio biblico.docx',docx(O))}

// ---------- Revisión (solo dueño y editores) ----------
let filtro='borrador',RVN=60;
async function pintaRevision(){
  if(!edita){$('rvL').innerHTML=edita===undefined?'<p>Comprobando tus permisos…</p>':'<p>Esta sección es para quienes editan la página.</p>';return}
  let R;try{const[s,r,z]=await Promise.all([db.collection('explicaciones').get(),json('datos/ruta.json'),db.collection('estudios').get()]);z.docs.forEach(x=>tomaSt(x.data()));s.docs.forEach(x=>toma(x.data()));R=r}catch{$('rvL').innerHTML='<p>No se pudieron cargar las explicaciones.</p><button class="b" data-a="rvre">Reintentar</button>';return}
  if(vista!=='revision')return;
  const T=Object.values(ex).map(e=>{const[b,c,v]=e.k.split('-');return{e,b,c:+c,v:+v,i:ini[b+c]+ +v}}).filter(x=>x.i).sort((a,b)=>a.i-b.i),nr=T.filter(x=>rev(x.e)).length,L2=T.filter(x=>filtro==='revisada'?rev(x.e):filtro==='mal'?malas(x.e).length:!rev(x.e));
  const E=Object.values(st).filter(e=>e.desarrollo).map(e=>{const[b,c,v]=e.k.split('-');return{e,b,c:+c,v:+v,i:ini[b+c]+ +v}}).filter(x=>x.i).sort((a,b)=>a.i-b.i),er=E.filter(x=>rev(x.e)).length;
  const eje=R.map(r=>{const caps=new Set(r.eje.flatMap(x=>Array.from({length:x[2]-x[1]+1},(_,i)=>x[0]+(x[1]+i)))),t=[...caps].reduce((a,k)=>a+ix[k.slice(0,3)].caps[k.slice(3)-1],0),h=T.filter(x=>caps.has(x.b+x.c));return{t:r.t,tot:t,h:h.length,r:h.filter(x=>rev(x.e)).length}});
  $('rvL').innerHTML=`<p style="font-size:20px"><strong>${nr}</strong> ${nr===1?'revisada':'revisadas'} y <strong>${T.length-nr}</strong> borradores, de 31.102 versículos.</p>
<h3 style="margin:24px 0 6px">Estudios por secciones</h3><p>${er} ${er===1?'revisado':'revisados'} y ${E.length-er} en borrador.</p>${E.map(x=>`<button class="item" data-a="irst" data-r="${x.e.k}"><strong>${esc(cita(x.b,x.c,x.v,x.e.a))}</strong>${esc(x.e.titulo)} <span class="s">${rev(x.e)?'revisado':malas(x.e).length?'borrador con citas que no existen':'borrador'}</span></button>`).slice(0,200).join('')}
<h3 style="margin:28px 0 6px">Completar la columna vertebral</h3><p>Los 110 capítulos ya están divididos en secciones. Aquí Claude escribe, una tras otra, las que faltan de cada etapa. Cada estudio usa tu plan de Claude y queda como borrador.</p><div id="lote"></div>${R.map((e,i)=>{const n=faltaEje(e);return`<div class="row" style="border-bottom:1px solid var(--line);padding:6px 0"><span style="flex:1 1 200px"><strong>${esc(e.t)}</strong> <span class="s">${n?`faltan ${n} ${n===1?'estudio':'estudios'}`:'completa'}</span></span>${n?`<button class="b" data-a="lote" data-i="${i}" ${sLote||!IA?'disabled':''}>Escribir</button>`:''}</div>`}).join('')}
<h3 style="margin:28px 0 6px">Llevar a otros lugares</h3><p>El libro en Word sigue el orden de la Biblia. El archivo de aprobados actualiza la versión de la congregación.</p><div class="row"><button class="b p" data-a="libro">Libro en Word, aprobados</button><button class="b" data-a="libro" data-todos="1">Libro con borradores</button><button class="b" data-a="exporta">Descargar aprobados.json</button></div>
<h3 style="margin:28px 0 10px">Versículos: avance de la columna vertebral</h3><div class="av">${eje.map(x=>`<div><div class="pal"><strong>${esc(x.t)}</strong><span class="s">${x.r} revisados, ${x.h} explicados, de ${x.tot}</span></div><div class="barra" style="margin:4px 0 14px;position:relative"><div style="position:absolute;width:${x.h/x.tot*100}%;opacity:.4"></div><div style="position:absolute;width:${x.r/x.tot*100}%"></div></div></div>`).join('')}</div>
<div class="row" style="margin:16px 0 8px">${[['borrador','Por revisar'],['mal','Con citas que no existen'],['revisada','Revisadas']].map(([i,t])=>`<button class="b" data-a="filtro" data-f="${i}" aria-pressed="${filtro===i}">${t}</button>`).join('')}</div>`
  +(L2.length?L2.slice(0,RVN).map(x=>`<button class="item" data-a="irex" data-r="${x.e.k}"><strong>${esc(cita(x.b,x.c,x.v))}</strong>${esc(x.e.idea)}</button>`).join('')+(L2.length>RVN?'<button class="b" data-a="rvmas" style="margin-top:14px">Ver más</button>':''):'<p>No hay explicaciones en esta lista.</p>');pintaLote()}
const AT=b=>L.indexOf(ix[b])<39;
function pPal(){return palabra?'<div id="pd">Buscando la palabra…</div>':'<div id="pl">Cargando palabras…</div>'+(setTimeout(listaPal),'')}
async function listaPal(){
  const f=filas[est.v-1],a=AT(est.b);let S;try{S=await json('datos/strong-'+(a?'h':'g')+'.json')}catch{if($('pl'))$('pl').textContent='No se pudieron cargar las palabras.';return}
  const e=$('pl');if(!e||filas[est.v-1]!==f)return;const mp=mapa(S),vis=new Set;
  const it=segs(f[2]).flatMap(([t,n])=>n.map(q=>[t,mp.get(+q)])).filter(([,s])=>s&&(s[3]<2600||[430,3068,2316,2962].includes(s[0]))&&!vis.has(s[0])&&vis.add(s[0]));
  e.innerHTML='<p class="s">Toca una palabra para ver cómo se traduce y dónde más aparece.</p>'+it.map(([t,s])=>`<button class="item pal" data-a="pal" data-n="${s[0]}"><span><strong>${esc(t)}</strong><span class="s">${esc(s[2])}, en ${s[3]} ${s[3]===1?'versículo':'versículos'}</span></span><em lang="${a?'he':'el'}">${esc(s[1])}</em></button>`).join('');
}
const mapa=S=>S.m??=new Map(S.map(s=>[s[0],s]));
async function cargaPal(n){
  const a=AT(est.b),k=est.b+est.c+est.v;let S,T;try{[S,T]=await Promise.all([json('datos/strong-'+(a?'h':'g')+'.json'),texto()])}catch{if($('pd'))$('pd').textContent='No se pudo cargar esta palabra.';return}
  const e=$('pd'),s=mapa(S).get(n);if(!e||!s||k!==est.b+est.c+est.v)return;const mx=s[4][0]?.[1]||1;
  e.innerHTML=`<button class="b" data-a="palv">‹ Todas las palabras</button><p style="font-size:34px;margin:12px 0 0;line-height:1.3" lang="${a?'he':'el'}">${esc(s[1])}</p><p>${esc(s[2])} <span class="s">Strong ${a?'H':'G'}${s[0]}</span></p><h4>Cómo la traduce esta Biblia</h4>${s[4].map(([t,c])=>`<div>${esc(t)} <span class="s">${c}</span><div class="barra" style="height:6px;margin:2px 0 8px"><div style="width:${c/mx*100}%"></div></div></div>`).join('')}<h4>${s[3]>s[5].length?`Muestra de ${s[5].length} de ${s[3]} versículos`:`Aparece en ${s[3]} ${s[3]===1?'versículo':'versículos'}`}</h4>`+s[5].map(i=>itemV(i,T)).join('');
}
const itemV=(i,T,h=x=>esc(x),fin=i)=>{const r=deId(i),z=deId(fin);return`<button class="item" data-a="ir" data-r="${key(r.b,r.c,r.v)}"><strong>${esc(cita(r.b,r.c,r.v,z.b===r.b&&z.c===r.c?z.v:null))}</strong>${h(T.slice(i,Math.min(fin,i+3)+1).join(' '))}${fin>i+3?'…':''}</button>`};
async function cargaRef(rs,k){let T;try{T=await texto()}catch{if($('rf'))$('rf').textContent='No se pudieron cargar los pasajes.';return}if($('rf')&&key(est.b,est.c,est.v)===k)$('rf').innerHTML=rs.map(r=>itemV(r[0],T,undefined,r[1]??r[0])).join('')}
const mueve=d=>{let i=L.indexOf(ix[est.b]),c=est.c+d;if(c<1){if(!i)return;i--;c=L[i].caps.length}else if(c>L[i].caps.length){if(i===65)return;i++;c=1}ve(L[i].id,c,est.m==='s'?'estudio':0)};
const ve=(b,c,v)=>{const h='#'+(b+'-'+c+(v?'-'+v:'')).toLowerCase();if(location.hash===h)ruteo();else location.hash=h};

// ---------- Buscar ----------
// El texto de 1909 escribe distinto muchos nombres. Se indexa también su forma actual.
const NOM={bathsebah:'betsabe',bathsheba:'betsabe',bethlehem:'belen',bethlehemita:'belenita',bethel:'betel',ammon:'amon',ammonita:'amonita',ammonitas:'amonitas',assur:'asur',amorrheo:'amorreo',amorrheos:'amorreos',issachar:'isacar',megiddo:'meguido',zalmunna:'zalmuna',rabba:'raba',rabbi:'rabi',haggeo:'hageo',joppe:'jope',uzzias:'uzias',sennacherib:'senaquerib',achitophel:'ahitofel',samson:'sanson',palestinos:'filisteos',palestina:'filistea',potiphar:'potifar',potipherah:'potifera',beelzebub:'beelzebu',smirna:'esmirna',emmanuel:'emanuel',gessur:'gesur',adullam:'adulan',zaccur:'zacur',tammuz:'tamuz',gaio:'gayo',selah:'selah',anna:'ana',cham:'cam',sem:'sem',ram:'ram',rhode:'rode',rhodas:'rodas',michael:'miguel',achan:'acan',artajerjes:'artajerjes',hetheo:'heteo',hetheos:'heteos'};
const canon=w=>NOM[w]||w.replace(/ph/g,'f').replace(/th/g,'t').replace(/ch(?=[ei])/g,'qu').replace(/ch/g,'c').replace(/m$/,'n').replace(/h$/,'');
// Palabras de hoy y las que usa la versión de 1909 (se buscan por su comienzo).
const SIN=[['amor','caridad'],['creo','crio'],['crear','criar'],['creador','criador'],['creado','criado'],['congregar','congregacion'],['estimul','provoca','provoco'],['ansiedad','congoj','solicit','afan'],['depresion','abatid','quebrantad'],['desanim','abatid','desmay'],['pacto','concierto'],['sumo sacerdote','pontifice'],['embarazada','encinta','prenada'],['prostituta','ramera'],['angustia','congoja'],['paciencia','longanimidad'],['soberbi','altiv']];
let RS=[],RN=0,NT=null,N2=null,exacto=false;
async function busca(){
  const q=$('q').value.trim(),d=$('qd').value;LS.set('q',q);if(!q)return;
  const r=parseRef(q);if(r)return ve(r.b,r.c,r.v);
  $('res').textContent='Buscando…';let T;try{T=await texto()}catch{$('res').textContent='No se pudo cargar el texto. Revisa tu conexión.';return}
  if(!NT){NT=T.map(t=>' '+norm(t)+' ');N2=T.map(t=>' '+norm(t.replace(/\p{L}+(?:-\p{L}+)*/gu,w=>/^\p{Lu}/u.test(w)?canon(norm(w).replace(/ /g,'')):w))+' ')}
  const fin=x=>x.split(' ').map(canonQ).join(' ');
  let resto=norm(q.replace(/["«“][^"»”]+["»”]/g,' ')),mas=[];const grupos=[...q.matchAll(/["«“]([^"»”]+)["»”]/g)].map(m=>{const x=' '+norm(m[1])+' ';return[x,' '+fin(norm(m[1]))+' ']});
  if(!exacto)for(const g of SIN)if(g[0].includes(' ')&&(' '+resto+' ').includes(' '+g[0]+' ')){resto=resto.replace(g[0],'').trim();grupos.push(g.map(x=>' '+x));mas.push(...g.slice(1))}
  for(const w of resto.split(' ').filter(Boolean)){const g=[' '+w,' '+canonQ(w)];if(!exacto)for(const s of SIN)if(w===s[0]||(s[0].length>4&&w.startsWith(s[0]))||(w.length>4&&s[0].startsWith(w))){s.slice(1).forEach(x=>{g.push(' '+x);mas.push(x)})}grupos.push([...new Set(g)])}
  const corte=ini.MAT1;RS=[];if(grupos.length)NT.forEach((t,i)=>{if((d==='A'&&i>=corte)||(d==='N'&&i<corte))return;if(grupos.every(g=>g.some(x=>t.includes(x)||N2[i].includes(x))))RS.push(i)});
  RN=60;RS.p=grupos.flat().flatMap(x=>x.trim().split(' '));RS.mas=[...new Set(mas)];
  RS.nom=new Set;const pg=grupos.flat().map(x=>x.trim()).filter(x=>!x.includes(' '));                 // cómo aparece escrito el nombre
  for(const i of RS.slice(0,400))for(const m of T[i].matchAll(/\p{Lu}\p{L}+(?:-\p{L}+)*/gu)){const n=norm(m[0]).replace(/ /g,''),c=canon(n);if(c!==n&&pg.some(p=>p.length>3&&c.startsWith(p)&&!n.startsWith(p))&&!norm(q).split(' ').some(w=>n.startsWith(w)))RS.nom.add(m[0]===m[0].toUpperCase()?m[0][0]+m[0].slice(1).toLowerCase():m[0])}
  pintaRes();
}
const canonQ=w=>w.replace(/ph/g,'f').replace(/th/g,'t').replace(/m$/,'n');
function pintaRes(){const T=TX,es=w=>{const n=norm(w).replace(/ /g,'');return n&&RS.p.some(p=>n.startsWith(p)||/^\p{Lu}/u.test(w)&&canon(n).startsWith(p))},h=t=>t.split(/(\p{L}+(?:-\p{L}+)*)/u).map(w=>es(w)?`<mark>${esc(w)}</mark>`:esc(w)).join('');
  const nota=(RS.nom.size?`<p class="s">En esta versión se escribe: ${esc([...RS.nom].slice(0,4).join(', '))}.</p>`:'')+(RS.mas.length?`<p class="s">También busqué palabras de 1909: ${esc(RS.mas.join(', '))}. <button class="b" data-a="exacto">Buscar solo lo que escribí</button></p>`:'')+(exacto?'<p class="s"><button class="b" data-a="exacto">Incluir palabras de 1909</button></p>':'');
  $('res').innerHTML=RS.length?`<p style="margin-bottom:4px"><strong>${RS.length.toLocaleString('es-CL')} ${RS.length===1?'versículo':'versículos'}</strong></p>`+nota+RS.slice(0,RN).map(i=>itemV(i,T,h)).join('')+(RS.length>RN?'<button class="b" data-a="masres" style="margin-top:14px">Ver más</button>':''):nota+'<p>No hay versículos con esas palabras. Prueba con menos palabras o con el comienzo de una, como <em>congreg</em>.</p>'}

// ---------- Plan diario ----------
const hoyS=(d=new Date)=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const diaN=s=>{const[a,m,d]=s.split('-').map(Number);return Math.round(Date.UTC(a,m-1,d)/864e5)},masDias=(s,n)=>{const[a,m,d]=s.split('-').map(Number);return hoyS(new Date(a,m-1,d+n))};
function estadoPlan(R){                     // reparte lo pendiente entre los días que quedan
  const m=mios.plan?.meta;if(!m)return null;const H=mios.plan.hechos||{},seq=[...new Set(R.flatMap(e=>e[m.etapa]).flatMap(x=>Array.from({length:x[2]-x[1]+1},(_,i)=>x[0]+'-'+(x[1]+i))))];
  const pen=seq.filter(k=>!H[k]),hoy=hoyS(),le=seq.filter(k=>H[k]>1&&hoyS(new Date(H[k]))===hoy).length,quedan=Math.max(1,diaN(m.fin)-diaN(hoy)+1),cuota=Math.ceil((pen.length+le)/quedan);
  const tot=diaN(m.fin)-diaN(m.ini)+1,antes=Math.max(0,diaN(hoy)-diaN(m.ini)),base=m.base||0,meta=base+Math.floor((seq.length-base)*Math.min(1,antes/tot));
  return{m,seq,pen,le,cuota,falta:pen.slice(0,Math.max(0,cuota-le)),dif:seq.length-pen.length-le-meta,quedan,pasado:diaN(hoy)>diaN(m.fin)}}
const nomC=k=>{const[b,c]=k.split('-');return cita(b,+c)};
function planHtml(R){
  const p=estadoPlan(R);if(!listo)return'<p class="s">Conectando tu avance…</p>';
  if(!p||LS.planEd)return`<form id="fp" class="plan"><h3>Arma tu plan diario</h3><p>Elige la etapa y en cuántos días quieres terminarla. Si un día no lees, el plan se reparte de nuevo.</p><div class="row"><select id="fpE" aria-label="Etapa"><option value="eje">Columna vertebral, 110 capítulos</option><option value="todo">Biblia completa, 1.189 capítulos</option></select><select id="fpD" aria-label="Duración"><option value="30">30 días</option><option value="60">60 días</option><option value="90">90 días</option><option value="180">6 meses</option><option value="365" selected>1 año</option><option value="730">2 años</option></select><button class="b p">Empezar hoy</button>${p?'<button type="button" class="b" data-a="pcancela">Cancelar</button>':''}</div><p class="s" id="fpR" style="margin:10px 0 0"></p></form>`;
  if(!p.pen.length)return`<div class="plan"><h3>¡Terminaste tu plan!</h3><p>Leíste los ${p.seq.length.toLocaleString('es-CL')} capítulos.</p><button class="b" data-a="pcambia">Empezar otro plan</button></div>`;
  const f=p.falta,a=Math.abs(p.dif),fin=new Date(p.m.fin+'T12:00').toLocaleDateString('es-CL',{day:'numeric',month:'long',year:'numeric'});
  return`<div class="plan"><h3>${f.length?(f.length===1?'Hoy te toca 1 capítulo':`Hoy te tocan ${f.length} capítulos`):'Listo por hoy'}</h3><p>${p.pasado?'La fecha de término ya pasó. Cambia el plan para darte más tiempo.':`${p.dif>0?`Vas ${a} ${a===1?'capítulo':'capítulos'} por delante`:p.dif<0?`Llevas ${a} ${a===1?'capítulo':'capítulos'} de atraso; ya están repartidos en los días que quedan`:'Vas al día'}. Meta: ${fin}.`}</p>
${(f.length?f.slice(0,12):p.pen.slice(0,1)).map(k=>`<div class="row pl"><button class="item" style="flex:1;border:0" data-a="ir" data-r="${k}"><strong>${esc(nomC(k))}</strong>${f.length?'Abrir':'Si quieres seguir, este es el próximo'}</button><button class="b" data-a="hecho" data-k="${k}">Marcar leído</button></div>`).join('')}${f.length>12?`<p class="s">Y ${f.length-12} más. Quizá te convenga un plan más largo.</p>`:''}
<div class="row" style="margin-top:12px"><button class="b p" data-a="ir" data-r="${p.pen[0]}">Continuar en ${esc(nomC(p.pen[0]))}</button><button class="b" data-a="pcambia">Cambiar plan</button></div></div>`}
function avisoPlan(){if(!$('fpE'))return;const n=$('fpE').value==='eje'?110:1189,c=n/+$('fpD').value;$('fpR').textContent=c>=1?`Serían unos ${Math.ceil(c)} ${Math.ceil(c)===1?'capítulo':'capítulos'} por día.`:`Sería 1 capítulo cada ${Math.round(1/c)} días.`}
async function creaPlan(){const et=$('fpE').value,n=+$('fpD').value,R=await json('datos/ruta.json'),ini=hoyS(),h=mios.plan?.hechos||{},s=new Set(R.flatMap(e=>e[et]).flatMap(x=>Array.from({length:x[2]-x[1]+1},(_,i)=>x[0]+'-'+(x[1]+i))));
  LS.planEd=false;etapa=et;LS.set('etapa',et);const p=guarda('plan',{t:'plan',hechos:h,meta:{etapa:et,ini,fin:masDias(ini,n-1),base:[...s].filter(k=>h[k]).length}});pintaRuta();if(await p)toast('Plan creado')}
const marcaLeido=(k,si)=>{const h={...mios.plan?.hechos};si?h[k]=Date.now():delete h[k];return guarda('plan',{...mios.plan,t:'plan',hechos:h})};

// ---------- Ruta ----------
async function pintaRuta(){
  let R;try{R=await json('datos/ruta.json')}catch{$('rutaL').textContent='No se pudo cargar la ruta.';return}
  const H=mios.plan?.hechos||{},caps=x=>Array.from({length:x[2]-x[1]+1},(_,i)=>x[0]+'-'+(x[1]+i)),n=x=>caps(x).filter(k=>H[k]).length;
  document.querySelectorAll('[data-e]').forEach(e=>e.setAttribute('aria-pressed',e.dataset.e===etapa));
  const tot=R.flatMap(e=>e[etapa]),A=tot.reduce((a,x)=>a+x[2]-x[1]+1,0),D=tot.reduce((a,x)=>a+n(x),0);
  if(!($('fp')&&(document.activeElement?.closest('#fp')))){$('planL').innerHTML=planHtml(R);avisoPlan()}
  $('rutaL').innerHTML=`<strong>${D} de ${A.toLocaleString('es-CL')} capítulos leídos</strong><div class="barra"><div style="width:${D/A*100}%"></div></div>`+R.map(e=>`<div class="era"><div><h3>${esc(e.t)}</h3><p style="margin:4px 0;color:var(--red);font-weight:600">${esc(e.fecha)}</p><p>${esc(e.ctx)}</p></div><div>${e[etapa].map(x=>{const c=x[2]-x[1]+1,h=n(x),sig=caps(x).find(k=>!H[k])||x[0]+'-'+x[1];return`<button class="item ${h===c?'ok':''}" data-a="ir" data-r="${sig}"><strong>${esc(x[3]||ix[x[0]].n+' '+x[1]+(x[2]>x[1]?'-'+x[2]:''))}</strong>${x[3]?esc(ix[x[0]].n+' '+x[1]+(x[2]>x[1]?'-'+x[2]:''))+', ':''}<span class="s">${h} de ${c} ${c===1?'capítulo':'capítulos'}</span></button>`}).join('')}</div></div>`).join('')}

// ---------- Word ----------
// Arma un .docx mínimo (ZIP sin compresión). bloques: [estilo, texto], estilo: t, h1, h2, p, q (cita), n (nota).
const CRC=(()=>{const t=new Uint32Array(256);for(let i=0;i<256;i++){let c=i;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;t[i]=c>>>0}return t})();
function zip(fs){
  const E=new TextEncoder,L=[],C=[];let off=0;const n16=x=>[x&255,x>>8&255],n32=x=>[x&255,x>>>8&255,x>>>16&255,x>>>24&255];
  for(const[n,s]of fs){const N=E.encode(n),D=E.encode(s);let c=~0;for(const b of D)c=CRC[(c^b)&255]^(c>>>8);c=~c>>>0;
    const h=[...n16(20),...n16(0x800),0,0,0,0,...n16(0x5B9F),...n32(c),...n32(D.length),...n32(D.length),...n16(N.length),0,0];
    L.push(new Uint8Array([80,75,3,4,...h]),N,D);C.push(new Uint8Array([80,75,1,2,20,0,...h,0,0,0,0,0,0,0,0,0,0,...n32(off)]),N);off+=30+N.length+D.length}
  const cl=C.reduce((a,x)=>a+x.length,0);return new Blob([...L,...C,new Uint8Array([80,75,5,6,0,0,0,0,...n16(fs.length),...n16(fs.length),...n32(cl),...n32(off),0,0])])}
function docx(bl){
  const x=s=>esc(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,''),S={t:'Titulo',h1:'Ttulo1',h2:'Ttulo2',p:'Normal',q:'Cita',n:'Nota',r:'Rubro'},W='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',R='http://schemas.openxmlformats.org/',X='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const est=(id,n,p,r,b='Normal')=>`<w:style w:type="paragraph" ${id==='Normal'?'w:default="1" ':''}w:styleId="${id}"><w:name w:val="${n}"/>${id==='Normal'?'':`<w:basedOn w:val="${b}"/><w:next w:val="Normal"/>`}<w:qFormat/><w:pPr>${p}</w:pPr><w:rPr>${r}</w:rPr></w:style>`;
  return zip([['[Content_Types].xml',X+`<Types xmlns="${R}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`],
  ['_rels/.rels',X+`<Relationships xmlns="${R}package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
  ['word/_rels/document.xml.rels',X+`<Relationships xmlns="${R}package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
  ['word/styles.xml',X+`<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="24"/><w:lang w:val="es-CL"/></w:rPr></w:rPrDefault></w:docDefaults>`
    +est('Normal','Normal','<w:spacing w:after="140" w:line="288" w:lineRule="auto"/>','')+est('Titulo','Title','<w:keepNext/><w:spacing w:after="240"/>','<w:b/><w:sz w:val="44"/>')+est('Ttulo1','heading 1','<w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="0"/>','<w:b/><w:color w:val="A80F2A"/><w:sz w:val="32"/>')+est('Ttulo2','heading 2','<w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="1"/>','<w:b/><w:sz w:val="26"/>')+est('Cita','Quote','<w:spacing w:before="80" w:after="160"/><w:ind w:left="567" w:right="567"/>','<w:i/>')+est('Rubro','Rubro','<w:keepNext/><w:spacing w:before="200" w:after="60"/>','<w:b/><w:color w:val="A80F2A"/>')+est('Nota','Nota','<w:spacing w:after="120"/>','<w:color w:val="666666"/><w:sz w:val="20"/>')+'</w:styles>'],
  ['word/document.xml',X+`<w:document ${W}><w:body>${bl.filter(b=>b[1]).map(([s,t])=>`<w:p><w:pPr><w:pStyle w:val="${S[s]}"/></w:pPr>${String(t).split('\n').map((l,i)=>`<w:r>${i?'<w:br/>':''}<w:t xml:space="preserve">${x(l)}</w:t></w:r>`).join('')}</w:p>`).join('')}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`]])}
const nomArch=t=>(String(t).replace(/[^\p{L}\d _.-]+/gu,' ').replace(/ +/g,' ').trim()||'documento').slice(0,70);
async function baixa(nombre,data){if(!baja)return toast('La descarga no está disponible en esta ventana');try{await baja.save({filename:nombre,data})}catch(e){if(e?.code==='host_unavailable')toast('Tu aplicación no puede guardar archivos. Abre la página en un navegador.');else if(e?.code!=='declined')toast('No se pudo descargar. Inténtalo de nuevo.')}}

// ---------- Mensajes ----------
let msj=null,mk=null,mOcup=false,tm=null;const FM=['mP','mT','mA','mM','mX'];
const dur=t=>{const w=t.split(/\s+/).filter(Boolean).length;return`${w.toLocaleString('es-CL')} palabras, unos ${Math.max(1,Math.round(w/130))} min.`};
// Un borrador en texto simple: primera línea, título; línea corta sin punto final, encabezado; línea entre «», cita.
const bloques=t=>t.split('\n').map(l=>l.trim()).filter(Boolean).map((l,i)=>[i===0?'t':/^«.*»/.test(l)&&/\)\.?$/.test(l)?'q':l.length<75&&!/[.!?…:;,»)]$/.test(l)?'h1':/^\d+[.)] .{3,70}$/.test(l)&&!/[.!…]$/.test(l)?'h1':'p',l]);
const citasDe=t=>{const o=new Map;for(const m of t.matchAll(/((?:[1-3] )?\p{Lu}\p{L}+) (\d+):(\d+)(?:-(\d+))?/gu)){const r=parseRef(m[0]);if(r)o.set(cita(r.b,r.c,r.v,r.e),r)}return[...o.keys()]};
function pieMsj(){if(!msj)return;const t=$('mE').value;$('mDur').textContent=dur(t);const c=citasDe(t);$('mCit').innerHTML=c.length?'<p class="s" style="margin:14px 0 4px">Compara o cambia las citas por la RVR60:</p><div class="row">'+c.map(x=>`<a class="b" target="_blank" rel="noopener" href="https://www.biblegateway.com/passage/?search=${encodeURIComponent(x)}&version=RVR1960">${esc(x)} ↗</a>`).join('')+'</div>':''}
function abreMsj(k,d){mk=k;msj=d;$('mEd').hidden=!d;$('mV0').hidden=true;$('mUn').hidden=!d?.ant;if(d){$('mE').value=d.texto;pieMsj()}$('mMsg2').textContent='';listaMsj()}
function listaMsj(){const g=Object.values(mios).filter(x=>x.t==='m').sort((a,b)=>b.ts-a.ts);
  $('mL').innerHTML=g.length?g.map(x=>`<div class="row" style="border-bottom:1px solid var(--line)"><button class="item" style="flex:1;border:0" data-a="mabre" data-k="${esc(x.k)}" ${x.k===mk?'aria-current="true"':''}><strong>${esc(x.titulo||'Sin título')}</strong><span class="s">${esc(x.pasaje?x.pasaje+', ':'')}${new Date(x.ts).toLocaleDateString('es-CL')}${x.k===mk?', abierto':''}</span></button><button class="b" data-a="mborra" data-k="${esc(x.k)}">Borrar</button></div>`).join(''):'<p class="s">Tus mensajes aparecerán aquí.</p>'}
function verMsj(){listaMsj();$('mGo').hidden=IA===null;$('mAj').hidden=!IA;$('mNoIA').hidden=IA!==null;$('mDx').hidden=$('mTx').hidden=!baja}
async function guardaMsj(){clearTimeout(tm);tm=null;if(!msj||!listo)return;const t=$('mE').value;msj={...msj,t:'m',texto:t,titulo:t.trim().split('\n')[0].slice(0,120)};const k=mk,ok=await guarda(k,msj);if(k===mk)$('mMsg2').textContent=ok?'Guardado.':'Sin guardar en tu cuenta; quedó respaldado aquí.';listaMsj()}
const nuevoMsj=async(pasaje,texto)=>{if(tm)await guardaMsj();abreMsj('m-'+Date.now(),{t:'m',pasaje,texto});await guardaMsj()};
async function ponCitas(x){for(const c of new Set([...x.matchAll(/\[\[([^\]]+)\]\]/g)].map(m=>m[1]))){const q=parseRef(c);x=x.replaceAll('[['+c+']]',q?`«${(await pasaje(q)).join(' ')}» (${cita(q.b,q.c,q.v,q.e)})`:`(REVISAR: no existe la cita ${c})`)}return x.trim()}
const REGLA='Citas: para citar un versículo textualmente NO escribas su texto; pon la referencia entre dobles corchetes en una línea aparte, por ejemplo [[Mateo 11:28]], y la página insertará el texto exacto.';
async function pideMsj(p){$('mV0').hidden=false;$('mEd').hidden=true;$('mV0').textContent='Escribiendo…';const o=await IA(p,{onText:({text})=>{$('mV0').textContent=text}});if(!o.text?.trim())throw 0;return{x:(await ponCitas(o.text)).replace(/^t[ií]tulo:\s*/i,''),corto:o.truncated}}
const errM=e=>errIA(e).replace('crear la explicación','escribir el mensaje').replace('Para explicar','Para escribir');
async function escribe(){
  if(mOcup||!IA)return;const r=parseRef($('mP').value||'');if(!r){$('mMsg').textContent='Escribe un pasaje como Hebreos 10:24-25.';$('mP').focus();return}
  if(tm)await guardaMsj();mOcup=true;$('mGo').disabled=true;$('mMsg').textContent='Escribiendo…';const min=+$('mM').value,ref=cita(r.b,r.c,r.v,r.e);
  try{const T=await pasaje(r),l=ix[r.b],es=r.v&&st[r.b+'-'+r.c+'-'+r.v];
    const{x,corto}=await pideMsj(`Escribe un mensaje bíblico en español de Chile, con tuteo o «ustedes», para leer en voz alta. Tono cálido, honesto y pastoral, con gracia y verdad. Teología evangélica, sin polemizar.
Pasaje base: ${ref}. Texto: ${T.join(' ').slice(0,6000)}
Contexto del libro: ${l.autor}; ${l.fecha}; ${l.dest}; ${l.tema}.${es?.desarrollo?`\nEstudio previo del pasaje, úsalo como base: ${es.desarrollo}\nAplicación sugerida: ${es.aplicar}`:''}
Tema: ${$('mT').value.trim()||'el que surja del pasaje'}. Para: ${$('mA').value}. Incluir: ${$('mX').value.trim()||'nada en especial'}.
Largo: unas ${min*125} palabras.
Estructura: primera línea, solo el título. Luego saludo e introducción, 2 o 3 puntos con encabezado corto en su propia línea y sin punto final, y un cierre con pensamientos concretos para la semana.
${REGLA} Incluye [[${ref}]] en la introducción${r.v?'':' solo si es breve; si no, elige sus versículos centrales'}. Máximo 3 citas más. No inventes datos ni anécdotas reales. No uses markdown.`);
    await nuevoMsj(ref,x);$('mMsg').textContent=corto?'El borrador quedó cortado. Prueba con menos minutos.':'Listo. Puedes editarlo.';
  }catch(e){$('mMsg').textContent=errM(e);abreMsj(mk,msj)}
  mOcup=false;$('mGo').disabled=false;
}
async function ajusta(){
  const q=$('mQ').value.trim();if(mOcup||!IA||!msj)return;if(!q){$('mQ').focus();return toast('Escribe qué quieres cambiar')}
  await guardaMsj();mOcup=true;$('mGo').disabled=true;const k=mk,v=msj;
  try{const{x,corto}=await pideMsj(`Este es un mensaje bíblico para leer en voz alta:\n\n${v.texto}\n\nHaz este cambio y devuelve el mensaje completo: ${q}\nConserva lo demás, la primera línea como título y las citas ya escritas, sin alterar su texto. ${REGLA} No inventes datos ni anécdotas reales. No uses markdown ni comentes el cambio.`);
    abreMsj(k,{...v,texto:x,ant:v.texto});$('mQ').value='';await guardaMsj();if(corto)toast('El resultado quedó cortado. Puedes volver a la versión anterior.')}
  catch(e){abreMsj(k,v);toast(errM(e))}
  mOcup=false;$('mGo').disabled=false;
}
async function insertaCita(){const r=parseRef($('mI').value);if(!r?.v)return toast('Escribe una cita como Juan 3:16');let T;try{T=await pasaje(r)}catch{return toast('No se pudo cargar el texto')}
  const e=$('mE'),t=`«${T.join(' ')}» (${cita(r.b,r.c,r.v,r.e)})`,a=e.selectionStart,p=e.value;e.value=p.slice(0,a)+(a&&p[a-1]!=='\n'?'\n':'')+t+'\n'+p.slice(e.selectionEnd);$('mI').value='';e.focus();e.selectionStart=e.selectionEnd=a+t.length+2;pieMsj();await guardaMsj()}
let reloj=null;
function pulpito(){const d=$('pul');$('pulT').innerHTML=bloques($('mE').value).map(([s,t])=>s==='t'?`<h2>${esc(t)}</h2>`:s==='h1'?`<h3>${esc(t)}</h3>`:`<p class="${s}">${esc(t)}</p>`).join('');d.showModal();$('pulT').scrollTop=0;const i=Date.now(),f=()=>{const s=Math.floor((Date.now()-i)/1000);$('pulR').textContent=Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};f();clearInterval(reloj);reloj=setInterval(f,1000)}

// ---------- Notas ----------
const misV=()=>Object.values(mios).filter(x=>x.t==='v'&&(x.nota||x.color)).map(x=>({...x,...(([b,c,v])=>({b,c:+c,v:+v}))(x.k.slice(2).split('-'))})).filter(x=>ini[x.b+x.c]!==undefined).sort((a,b)=>ini[a.b+a.c]+a.v-ini[b.b+b.c]-b.v);
async function pintaNotas(){const g=misV();$('nEst').textContent=!listo?'Conectando tus notas…':db?'Se guardan en tu cuenta y solo tú las ves.':'Se guardan en este navegador. Ábrela en Claude con tu cuenta para tenerlas en todos tus equipos.';
  if(!g.length){$('nL').innerHTML=listo?'<p>Aún no hay nada aquí. Al leer, toca un versículo para marcarlo con un color o escribir una nota.</p>':'';return}
  let T;try{T=await texto()}catch{$('nL').textContent='No se pudo cargar el texto.';return}
  $('nL').innerHTML=g.map(x=>`<button class="item c${x.color|0}" data-a="ir" data-r="${key(x.b,x.c,x.v)}"><strong>${esc(cita(x.b,x.c,x.v))}</strong><span>${esc(T[ini[x.b+x.c]+x.v-1])}</span>${x.nota?`<p style="margin:6px 0 0;white-space:pre-wrap">${esc(x.nota)}</p>`:''}</button>`).join('')}

// ---------- Navegación y eventos ----------
function pintaVista(){({buscar(){},ruta:pintaRuta,mensajes:verMsj,notas:pintaNotas,revision:pintaRevision}[vista]||(()=>{}))()}
function pintaTodo(){pintaVersos();pintaPanel();pintaFin();pintaEstudio();pintaVista()}
function ruteo(){
  const h=location.hash.slice(1).toLowerCase(),m=h.match(/^([1-3a-z]{3})-(\d+)(?:-(\d+|estudio))?$/),v0=vista;
  vista=['buscar','ruta','mensajes','notas','revision'].includes(h)?h:'leer';
  for(const s of['leer','buscar','ruta','mensajes','notas','revision'])$(s).hidden=s!==vista;
  document.querySelectorAll('nav a').forEach(a=>a.dataset.v===vista?a.setAttribute('aria-current','page'):a.removeAttribute('aria-current'));
  if(vista==='leer'){const b=m&&ix[m[1].toUpperCase()];if(b)est.m=m[3]==='estudio'?'s':'v';if(b)abre(b.id,+m[2],+m[3]?Math.min(+m[3],b.caps[Math.min(+m[2],b.caps.length)-1]):null);else abre(est.b,est.c,est.v,v0!=='leer'||ini1&&!ancho.matches);ini1=false}else{pintaVista();if(v0!==vista)scrollTo(0,0)}
}
const elige=v=>{const y=est.v===v?null:v;est.v=y;palabra=null;LS.set('est',est);try{history.replaceState(null,'','#'+(est.b+'-'+est.c+(y?'-'+y:'')).toLowerCase())}catch{}
  document.querySelectorAll('.v').forEach(e=>e.setAttribute('aria-expanded',+e.dataset.v===y));pintaPanel()};
const verDoc=()=>{const k='v-'+key(est.b,est.c,est.v);return[k,{t:'v',nota:'',color:0,...mios[k]}]};
const A={
  verso:e=>{if(!getSelection().toString())elige(+e.dataset.v)},cierra:()=>elige(est.v),
  vant:()=>{elige(est.v-1);$('v'+est.v)?.scrollIntoView({block:'center'})},vsig:()=>{elige(est.v+1);$('v'+est.v)?.scrollIntoView({block:'center'})},
  ant:()=>mueve(-1),sig:()=>mueve(1),libro:e=>ve(e.dataset.b,1,est.m==='s'&&vista==='leer'?'estudio':0),ir:e=>{const[b,c,v]=e.dataset.r.split('-');ve(b,+c,v&&+v)},
  verex:()=>{ops.ver=!ops.ver;LS.set('ops',ops);pintaVersos();if(ops.ver&&!filas.some(f=>vis(key(est.b,est.c,f[1]))))toast(edita?'Este capítulo aún no está explicado. El botón para hacerlo está al final.':'Este capítulo aún no tiene explicaciones revisadas.')},
  menos:()=>{ops.fs=Math.max(16,ops.fs-2);LS.set('ops',ops);pintaVersos()},mas:()=>{ops.fs=Math.min(34,ops.fs+2);LS.set('ops',ops);pintaVersos()},
  tab:e=>{tab=e.dataset.t;palabra=null;pintaPanel()},pal:e=>{palabra=+e.dataset.n;pintaPanel()},palv:()=>{palabra=null;pintaPanel()},
  mver:()=>ve(est.b,est.c,est.v||0),msec:()=>ve(est.b,est.c,'estudio'),sabre:e=>{salta=+e.dataset.v;ve(est.b,est.c,'estudio')},sir:e=>$('s'+e.dataset.v)?.scrollIntoView(),irv:e=>ve(est.b,est.c,+e.dataset.v),irst:e=>{const[b,c,v]=e.dataset.r.split('-');salta=+v;ve(b,+c,'estudio')},
  sdiv:()=>{const{b,c}=est;haz(capK(),()=>divide(b,c))},stodo:desarrollaTodo,sdes:e=>{const s=secDe(e.dataset.k),{b,c}=est;haz(s.k,()=>desarrolla(b,c,s))},stre:cargaSt,
  smodo:e=>{sm={k:e.dataset.k,m:e.dataset.m};if(LS.get('sed',null)?.k!==sm.k)LS.set('sed',null);pintaEstudio();$('fs')?.querySelector('input,textarea')?.focus()},scancela:()=>{sm=null;LS.set('sed',null);pintaEstudio()},
  sabrir:async e=>{const{por,fecha,...d}=st[e.dataset.k],p=ponSt(e.dataset.k,{...d,estado:'borrador'});pintaVersos();pintaEstudio();await p},sant:async e=>{const d=st[e.dataset.k],p=ponSt(e.dataset.k,{...d.ant,estado:'borrador',ant:sinAnt(d)});pintaVersos();pintaEstudio();await p},
  scopia:async e=>copiar(await sTexto(secDe(e.dataset.k))),scap:async()=>copiar(cita(est.b,est.c).toUpperCase()+'\n\n'+(await Promise.all(secsVis(est.b,est.c).filter(s=>s.d).map(sTexto))).join('\n\n\n')),
  sword:async()=>{await texto();const n=cita(est.b,est.c);baixa(nomArch('Estudio de '+n)+'.docx',docx([['t','Estudio de '+n],...secsVis(est.b,est.c).filter(s=>s.d).flatMap(s=>sBloques(est.b,est.c,s))]))},
  smsj:e=>{const s=secDe(e.dataset.k);$('mP').value=cita(est.b,est.c,s.de,s.a);$('mT').value=s.t;LS.set('fm',Object.fromEntries(FM.map(i=>[i,$(i).value])));location.hash='#mensajes'},
  lote:e=>loteEje(+e.dataset.i),lalto:()=>{if(sLote)sLote.alto=true;pintaLote()},exporta,libro:e=>libro(e.dataset.todos==='1'),
  exuno:()=>explicaUno(),modo:e=>{modo={k:key(est.b,est.c,est.v),m:e.dataset.m};pintaPanel();$('fe')?.querySelector('input,textarea')?.focus()},mcancela:()=>{LS.set('ed',null);modo=null;$('fe')?.remove();pintaPanel()},exre:cargaEx,
  mabrir:async()=>{const k=key(est.b,est.c,est.v),{por,fecha,...d}=ex[k],p=ponEx(k,{...d,estado:'borrador'});pintaVersos();pintaPanel();pintaFin();await p},
  exant:async()=>{const k=key(est.b,est.c,est.v),e=ex[k],p=ponEx(k,{...e.ant,estado:'borrador',ant:sinAnt(e)});pintaVersos();pintaPanel();pintaFin();await p},
  rvre:pintaRevision,rvmas:()=>{RVN+=60;pintaRevision()},filtro:e=>{filtro=e.dataset.f;RVN=60;pintaRevision()},irex:e=>{tab='ex';A.ir(e)},exacto:()=>{exacto=!exacto;busca()},
  reint:async()=>{const m=await reintenta();toast(m?'Todavía no se pudo guardar. Revisa tu conexión.':m===0?'Todo quedó guardado':'Sin conexión con tu cuenta')},
  excap:explicaCap,
  excopia:()=>{const e=ex[key(est.b,est.c,est.v)];copiar([cita(est.b,est.c,est.v),e.idea,e.texto,e.contexto&&'Contexto: '+e.contexto,e.palabra?.t&&'Palabra clave: '+e.palabra.t+'. '+e.palabra.s,e.aplicar&&'Para vivirlo: '+e.aplicar,e.pregunta&&'Para meditar: '+e.pregunta].filter(Boolean).join('\n\n'))},
  vcopia:()=>copiar(`«${plano(filas[est.v-1][2])}» (${cita(est.b,est.c,est.v)}, RV1909)`),
  color:async e=>{const[k,d]=verDoc(),c=+e.dataset.c;d.color=d.color===c?0:c;const p=d.color||d.nota?guarda(k,d):borra(k);pintaVersos();pintaPanel();await p},
  leido:async()=>{const k=est.b+'-'+est.c,p=marcaLeido(k,!mios.plan?.hechos?.[k]);pintaFin();await p},hecho:async e=>{const p=marcaLeido(e.dataset.k,true);pintaRuta();await p},pcambia:()=>{LS.planEd=true;pintaRuta()},pcancela:()=>{LS.planEd=false;pintaRuta()},
  oir:()=>di(filas.slice((est.v||1)-1).map(f=>({text:plano(f[2]),id:String(f[1])}))),
  voir:()=>{const e=vis(key(est.b,est.c,est.v));di([{text:plano(filas[est.v-1][2]),id:String(est.v)},...(tab==='ex'&&e?[{text:e.idea+' '+e.texto}]:[])])},
  etapa:e=>{etapa=e.dataset.e;LS.set('etapa',etapa);pintaRuta()},masres:()=>{RN+=60;pintaRes()},
  mcopia:()=>copiar($('mE').value),mword:()=>baixa(nomArch($('mE').value.trim().split('\n')[0])+'.docx',docx(bloques($('mE').value))),mtxt:()=>baixa(nomArch($('mE').value.trim().split('\n')[0])+'.txt',$('mE').value),
  mabre:async e=>{if(mOcup)return;if(tm)await guardaMsj();abreMsj(e.dataset.k,mios[e.dataset.k]);$('mEd').scrollIntoView()},mnuevo:()=>{if(!mOcup)nuevoMsj($('mP').value.trim(),($('mT').value.trim()||'Título del mensaje')+'\n\nIntroducción\n\n\nPrimer punto\n\n\nSegundo punto\n\n\nPara llevar esta semana\n')},
  mins:insertaCita,majusta:ajusta,mante:async()=>{const v=msj;abreMsj(mk,{...v,texto:v.ant,ant:$('mE').value});await guardaMsj()},mpul:pulpito,pulx:()=>$('pul').close(),pulm:()=>{ops.pf=Math.min(48,(ops.pf||26)+3);LS.set('ops',ops);$('pul').style.setProperty('--pf',ops.pf+'px')},pulme:()=>{ops.pf=Math.max(18,(ops.pf||26)-3);LS.set('ops',ops);$('pul').style.setProperty('--pf',ops.pf+'px')},
  resp:()=>baixa('Respaldo biblia '+hoyS()+'.json',JSON.stringify({biblia:1,mios},null,1)),
  mborra:async e=>{if(e.dataset.si){if(e.dataset.k===mk){clearTimeout(tm);tm=null;abreMsj(null,null)}await borra(e.dataset.k);listaMsj()}else{e.dataset.si=1;e.textContent='¿Borrar?'}},
  ncopia:async()=>{const T=await texto(),g=misV();g.length?copiar(g.map(x=>`${cita(x.b,x.c,x.v)}\n«${T[ini[x.b+x.c]+x.v-1]}»${x.nota?'\n'+x.nota:''}`).join('\n\n')):toast('Aún no hay notas')}
};
document.addEventListener('click',e=>{const t=e.target.closest('[data-a]');if(t&&!t.disabled)A[t.dataset.a]?.(t)});
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.classList?.contains('v')){e.preventDefault();A[e.target.dataset.a](e.target)}});
let tn;document.addEventListener('input',e=>{
  if(e.target.id==='nota'){const[k,d]=verDoc();d.nota=e.target.value;mios[k]={...d,k,ts:Date.now()};$('nMsg').textContent='Guardando…';const lanza=async()=>{tn=null;const x=mios[k]||d,ok=await(x.nota||x.color?guarda(k,x):borra(k).then(()=>true));if($('nMsg'))$('nMsg').textContent=ok?'Guardada.':'No se guardó.'};if(tn&&tn.k!==k)tn.f();clearTimeout(tn?.id);tn={k,f:lanza,id:setTimeout(lanza,600)}}
  if(e.target.id?.startsWith('fe-')&&modo)LS.set('ed',{k:modo.k,v:Object.fromEntries(CAMPOS.map(([i])=>[i,$('fe-'+i).value]))});
  if(e.target.id?.startsWith('fs-')&&sm)LS.set('sed',{...sm,v:Object.fromEntries([...document.querySelectorAll('#fs [id]')].map(x=>[x.id,x.value]))});
  if(e.target.id==='mE'&&msj){$('mMsg2').textContent='Guardando…';pieMsj();clearTimeout(tm);tm=setTimeout(guardaMsj,800)}
  if(e.target.closest?.('#fp'))avisoPlan();
  if(FM.includes(e.target.id))LS.set('fm',Object.fromEntries(FM.map(i=>[i,$(i).value])))});
$('fb').addEventListener('submit',e=>{e.preventDefault();exacto=false;busca()});$('fm').addEventListener('submit',e=>{e.preventDefault();escribe()});
$('selL').addEventListener('change',e=>ve(e.target.value,1,est.m==='s'?'estudio':0));$('selC').addEventListener('change',e=>ve(est.b,+e.target.value,est.m==='s'?'estudio':0));
document.addEventListener('submit',e=>{if(e.target.id==='fe'){e.preventDefault();guardaForm()}if(e.target.id==='fs'){e.preventDefault();guardaSt()}});addEventListener('online',()=>reintenta());$('mI').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();insertaCita()}});$('pul').addEventListener('close',()=>clearInterval(reloj));$('pul').style.setProperty('--pf',(ops.pf||26)+'px');
document.addEventListener('submit',e=>{if(e.target.id==='fp'){e.preventDefault();document.activeElement?.blur();creaPlan()}});
$('carga').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;try{const j=JSON.parse(await f.text());if(j?.biblia!==1||typeof j.mios!=='object')throw 0;let n=0;for(const[k,d]of Object.entries(j.mios))if(d&&/^(plan|v-[1-3A-Z]{3}-\d+-\d+|m-\d+)$/.test(k)&&(!mios[k]||mios[k].ts<d.ts)){const ts=d.ts;await guarda(k,d);mios[k].ts=ts;n++}toast(n?`Se recuperaron ${n} elementos`:'Ya tenías todo lo del respaldo');pintaTodo()}catch{toast('Ese archivo no es un respaldo de esta página')}e.target.value=''});
addEventListener('hashchange',ruteo);
if(WEB&&'serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
(async()=>{
  let sem,sst,apr;try{[L,sem,sst,GLO,apr]=await Promise.all([json('datos/libros.json'),json('datos/explicaciones.json'),json('datos/estudios.json'),json('datos/glosario.json').catch(()=>[]),json('datos/aprobados.json').catch(()=>[])])}catch{$('texto').innerHTML='<p>No se pudo abrir la Biblia. Revisa tu conexión y recarga la página.</p>';return}
  ini.l=[];let g=0;for(const l of L){ix[l.id]=l;l.caps.forEach((n,i)=>{ini[l.id+(i+1)]=g;ini.l.push([l.id,i+1,g]);g+=n})}
  for(const g of GLO)g.r=new RegExp('(?<!\\p{L})(?:'+g[2]+')(?!\\p{L})','iu');
  sst.forEach(o=>st[o.k]={estado:'borrador',...o});sem.forEach(o=>ex[o.k]={estado:'borrador',...o});apr.forEach(({tipo,d})=>(tipo==='x'?ex:st)[d.k]=d);
  $('gloN').textContent=GLO.length;$('glo').innerHTML=GLO.map(g=>`<dt>${esc(g[0])}</dt><dd>${esc(g[1])}</dd>`).join('');
  $('estante').innerHTML=L.map(l=>`<button class="${l.sec}" data-a="libro" data-b="${l.id}" title="${esc(l.n)}" aria-label="${esc(l.n)}" style="height:${Math.round(52+Math.sqrt(l.caps.length)*4)}px">${esc(l.ab)}</button>`).join('');
  $('selL').innerHTML=`<optgroup label="Antiguo Testamento">${L.slice(0,39).map(l=>`<option value="${l.id}">${esc(l.n)}</option>`).join('')}</optgroup><optgroup label="Nuevo Testamento">${L.slice(39).map(l=>`<option value="${l.id}">${esc(l.n)}</option>`).join('')}</optgroup>`;
  const e=LS.get('est',null);if(e&&ix[e.b])est=e;const f=LS.get('fm',null);if(f)FM.forEach(i=>{if(f[i])$(i).value=f[i]});$('q').value=LS.get('q','');
  json('datos/ruta.json').then(r=>{RUTA=r;pintaFin()},()=>{});ruteo();conecta();
})();
}
