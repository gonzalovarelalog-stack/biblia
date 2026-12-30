// Guarda la Biblia en el teléfono para usarla sin internet.
// Si cambias archivos de datos/b, texto o strong, sube este número.
const V='biblia-1';
const BASE=['./','index.html','app.js','manifest.webmanifest','icono-192.png'];
const DATOS=["datos/aprobados.json", "datos/b/1CH.json", "datos/b/1CO.json", "datos/b/1JN.json", "datos/b/1KI.json", "datos/b/1PE.json", "datos/b/1SA.json", "datos/b/1TH.json", "datos/b/1TI.json", "datos/b/2CH.json", "datos/b/2CO.json", "datos/b/2JN.json", "datos/b/2KI.json", "datos/b/2PE.json", "datos/b/2SA.json", "datos/b/2TH.json", "datos/b/2TI.json", "datos/b/3JN.json", "datos/b/ACT.json", "datos/b/AMO.json", "datos/b/COL.json", "datos/b/DAN.json", "datos/b/DEU.json", "datos/b/ECC.json", "datos/b/EPH.json", "datos/b/EST.json", "datos/b/EXO.json", "datos/b/EZK.json", "datos/b/EZR.json", "datos/b/GAL.json", "datos/b/GEN.json", "datos/b/HAB.json", "datos/b/HAG.json", "datos/b/HEB.json", "datos/b/HOS.json", "datos/b/ISA.json", "datos/b/JAS.json", "datos/b/JDG.json", "datos/b/JER.json", "datos/b/JHN.json", "datos/b/JOB.json", "datos/b/JOL.json", "datos/b/JON.json", "datos/b/JOS.json", "datos/b/JUD.json", "datos/b/LAM.json", "datos/b/LEV.json", "datos/b/LUK.json", "datos/b/MAL.json", "datos/b/MAT.json", "datos/b/MIC.json", "datos/b/MRK.json", "datos/b/NAM.json", "datos/b/NEH.json", "datos/b/NUM.json", "datos/b/OBA.json", "datos/b/PHM.json", "datos/b/PHP.json", "datos/b/PRO.json", "datos/b/PSA.json", "datos/b/REV.json", "datos/b/ROM.json", "datos/b/RUT.json", "datos/b/SNG.json", "datos/b/TIT.json", "datos/b/ZEC.json", "datos/b/ZEP.json", "datos/estudios.json", "datos/explicaciones.json", "datos/glosario.json", "datos/libros.json", "datos/ruta.json", "datos/strong-g.json", "datos/strong-h.json", "datos/texto.json"];
// Estos se buscan primero en internet, para recibir lo nuevo al abrir.
const FRESCO=/(\/|index\.html|app\.js|aprobados\.json|explicaciones\.json|estudios\.json|glosario\.json|libros\.json|ruta\.json)$/;
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(BASE.concat(DATOS))).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('biblia-')&&x!==V).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET')return;
  const propio=u.origin===location.origin,letra=/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname);if(!propio&&!letra)return;
  e.respondWith((async()=>{const c=await caches.open(V),g=await c.match(e.request,{ignoreSearch:propio});
    const red=()=>fetch(e.request).then(r=>{if(r.ok||r.type==='opaque')c.put(e.request,r.clone());return r});
    if(g&&!(propio&&FRESCO.test(u.pathname)))return g;
    if(!g)return red();
    return Promise.race([red().then(r=>r.ok?r:g),new Promise(r=>setTimeout(()=>r(g),3000))]).catch(()=>g)})());
});
