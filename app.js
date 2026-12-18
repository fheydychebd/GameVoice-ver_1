const video=document.querySelector("#video"), canvas=document.querySelector("#canvas"), ctx=canvas.getContext("2d");
const startBtn=document.querySelector("#start"), readBtn=document.querySelector("#read"), stopBtn=document.querySelector("#stop");
const statusEl=document.querySelector("#status"), recognized=document.querySelector("#recognized");
const speed=document.querySelector("#speed"), volume=document.querySelector("#volume");
let stream=null,running=false,worker=null,timer=null,lastSpoken="",candidate="",candidateCount=0,busy=false;

function norm(s){return s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();}
function clean(s){return s.replace(/[|¦]/g," ").replace(/[^\p{L}\p{N}\s.,!?…:;—–'«»()-]/gu," ").replace(/\s+/g," ").trim();}
function plausible(s,c){const t=clean(s),ru=(t.match(/[А-Яа-яЁё]/g)||[]).length,lat=(t.match(/[A-Za-z]/g)||[]).length;return c>=48&&t.length>=5&&ru>=4&&lat<=ru*.35;}
function speak(t){if(!("speechSynthesis" in window)){statusEl.textContent="Озвучка недоступна";return;}speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(t);u.lang="ru-RU";u.rate=+speed.value;u.volume=+volume.value;const v=speechSynthesis.getVoices().find(x=>x.lang.toLowerCase().startsWith("ru"));if(v)u.voice=v;speechSynthesis.speak(u);}
async function startCamera(){try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment",width:{ideal:1920},height:{ideal:1080}},audio:false});video.srcObject=stream;await video.play();startBtn.disabled=true;readBtn.disabled=false;stopBtn.disabled=false;statusEl.textContent="Камера включена";}catch(e){statusEl.textContent="Нет доступа к камере";alert("Разреши Safari доступ к камере.");}}
async function initOCR(){if(worker)return worker;statusEl.textContent="Загрузка распознавания…";worker=await Tesseract.createWorker("rus",1,{logger:m=>{if(m.status==="recognizing text")statusEl.textContent="Распознаю субтитры…";}});return worker;}
async function scanFrame(){if(!running||busy||video.readyState<2)return;busy=true;try{
 const w=video.videoWidth,h=video.videoHeight,top=Math.floor(h*.69),bottom=Math.floor(h*.89),left=Math.floor(w*.04),right=Math.floor(w*.96);
 canvas.width=right-left;canvas.height=bottom-top;ctx.drawImage(video,left,top,canvas.width,canvas.height,0,0,canvas.width,canvas.height);
 const r=await(await initOCR()).recognize(canvas);
 const lines=(r.data.lines||[]).filter(x=>plausible(x.text,x.confidence||0)).sort((a,b)=>a.bbox.y0-b.bbox.y0).slice(-2);
 const t=lines.map(x=>clean(x.text)).filter(Boolean).join(" ").replace(/\s+/g," ").trim();
 if(t.length>=5){recognized.textContent=t;const k=norm(t);if(k===candidate)candidateCount++;else{candidate=k;candidateCount=1;}if(candidateCount>=2&&k!==lastSpoken){lastSpoken=k;speak(t);}statusEl.textContent="Слушаю субтитры";}
 else{candidate="";candidateCount=0;statusEl.textContent="Ищу субтитры…";}
 }catch(e){statusEl.textContent="Ошибка распознавания";}finally{busy=false;}}
startBtn.addEventListener("click",startCamera);
readBtn.addEventListener("click",async()=>{try{await initOCR();running=true;readBtn.disabled=true;stopBtn.disabled=false;statusEl.textContent="Ищу субтитры…";timer=setInterval(scanFrame,1100);}catch(e){statusEl.textContent="Не удалось загрузить OCR";alert("Проверь интернет и перезагрузи страницу.");}});
stopBtn.addEventListener("click",()=>{running=false;clearInterval(timer);speechSynthesis.cancel();if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;}startBtn.disabled=false;readBtn.disabled=true;stopBtn.disabled=true;statusEl.textContent="Остановлено";});
speed.addEventListener("input",()=>document.querySelector("#speedOut").textContent=Number(speed.value).toFixed(2).replace(".",",")+"×");
volume.addEventListener("input",()=>document.querySelector("#volumeOut").textContent=Math.round(+volume.value*100)+"%");
if("serviceWorker" in navigator&&location.protocol.startsWith("http"))navigator.serviceWorker.register("./sw.js").catch(()=>{});
