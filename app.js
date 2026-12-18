const video = document.querySelector("#video");
const preview = document.querySelector("#preview");
const selection = document.querySelector("#selection");
const canvas = document.querySelector("#canvas");
const ctx = canvas.getContext("2d", { willReadFrequently: true });
const startBtn = document.querySelector("#start");
const readBtn = document.querySelector("#read");
const stopBtn = document.querySelector("#stop");
const statusEl = document.querySelector("#status");
const ocrState = document.querySelector("#ocrState");
const recognized = document.querySelector("#recognized");
const zoom = document.querySelector("#zoom");
const speed = document.querySelector("#speed");
const volume = document.querySelector("#volume");
const repeat = document.querySelector("#repeat");
const filterMode = document.querySelector("#filterMode");
const hint = document.querySelector("#previewHint");

let stream = null, worker = null, running = false, timer = null, busy = false;
let lastSpoken = "", candidate = "", candidateCount = 0, lastSpeechAt = 0, voiceUnlocked = false;
let roi = { x: 0.05, y: 0.72, w: 0.90, h: 0.20 };
let drag = null, wakeLock = null;

function setStatus(s) { statusEl.textContent = s; ocrState.textContent = s; }
function updateRoi() {
  selection.style.left = (roi.x * 100) + "%";
  selection.style.top = (roi.y * 100) + "%";
  selection.style.width = (roi.w * 100) + "%";
  selection.style.height = (roi.h * 100) + "%";
}
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

function setZoom() {
  const z = Number(zoom.value);
  video.style.transform = `scale(${z})`;
  document.querySelector("#zoomOut").textContent = z.toFixed(1).replace(".", ",") + "×";
}
zoom.addEventListener("input", setZoom);
setZoom();

function pointFromEvent(e) {
  const r = preview.getBoundingClientRect();
  return { x: clamp((e.clientX-r.left)/r.width,0,1), y: clamp((e.clientY-r.top)/r.height,0,1) };
}
selection.addEventListener("pointerdown", e => {
  if (!stream) return;
  e.preventDefault();
  const p = pointFromEvent(e);
  const rect = selection.getBoundingClientRect();
  const nearRight = e.clientX > rect.right - 22;
  const nearBottom = e.clientY > rect.bottom - 22;
  const nearLeft = e.clientX < rect.left + 22;
  const nearTop = e.clientY < rect.top + 22;
  let mode = (nearRight || nearLeft || nearBottom || nearTop) ? "resize" : "move";
  drag = { mode, start:p, initial:{...roi}, cornerX:nearLeft? "left":"right", cornerY:nearTop?"top":"bottom" };
  selection.setPointerCapture(e.pointerId);
});
selection.addEventListener("pointermove", e => {
  if (!drag) return;
  e.preventDefault();
  const p = pointFromEvent(e), dx=p.x-drag.start.x, dy=p.y-drag.start.y, a=drag.initial;
  if (drag.mode==="move") {
    roi.x=clamp(a.x+dx,0,1-a.w); roi.y=clamp(a.y+dy,0,1-a.h);
  } else {
    let x1=a.x, x2=a.x+a.w, y1=a.y, y2=a.y+a.h;
    if(drag.cornerX==="left") x1=clamp(a.x+dx,0,x2-.12); else x2=clamp(a.x+a.w+dx,x1+.12,1);
    if(drag.cornerY==="top") y1=clamp(a.y+dy,0,y2-.08); else y2=clamp(a.y+a.h+dy,y1+.08,1);
    roi={x:x1,y:y1,w:x2-x1,h:y2-y1};
  }
  updateRoi();
});
function endDrag(){drag=null;}
selection.addEventListener("pointerup",endDrag);
selection.addEventListener("pointercancel",endDrag);

document.querySelector("#resetRegion").addEventListener("click",()=>{roi={x:.05,y:.72,w:.90,h:.20};updateRoi();});
document.querySelector("#fullView").addEventListener("click",()=>{roi={x:.03,y:.03,w:.94,h:.94};updateRoi();});

async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video:{facingMode:{ideal:"environment"},width:{ideal:1920},height:{ideal:1080}},
      audio:false
    });
    video.srcObject=stream;
    await video.play();
    hint.style.display="none";
    if (video.videoWidth && video.videoHeight && video.videoWidth < video.videoHeight) {
      setStatus("Поверни iPhone горизонтально");
    }
    startBtn.disabled=true;readBtn.disabled=false;stopBtn.disabled=false;
    setStatus("Камера включена");
  } catch(err) {
    setStatus("Нет доступа к камере");
    alert("Разреши Safari доступ к камере в настройках сайта.");
  }
}

async function initOCR() {
  if(worker) return worker;
  if(!window.Tesseract) throw new Error("OCR library unavailable");
  setStatus("Загрузка OCR…");
  worker=await Tesseract.createWorker("rus+eng");
  return worker;
}

function cleanText(s) {
  return s.replace(/[|¦]/g,"I").replace(/[^\p{L}\p{N}\s.,!?…:;—–'«»()-]/gu," ")
    .replace(/\s+/g," ").trim();
}
function filterLines(raw) {
  const lines=raw.split(/\r?\n/).map(cleanText).filter(s=>s.length>=3);
  if(filterMode.value==="all") return lines.slice(-3);
  return lines.filter(s=>{
    const ru=(s.match(/[А-Яа-яЁё]/g)||[]).length;
    const letters=(s.match(/[А-Яа-яЁёA-Za-z]/g)||[]).length;
    return ru>=3 && letters>0 && ru/letters>=0.35;
  }).slice(-2);
}

function unlockVoice() {
  if (!("speechSynthesis" in window)) return false;
  const synth = window.speechSynthesis;
  // iOS Safari may require speech to be initiated directly from a user gesture.
  const u = new SpeechSynthesisUtterance(" ");
  u.lang = "ru-RU";
  u.volume = 0;
  synth.speak(u);
  voiceUnlocked = true;
  return true;
}

function speak(text) {
  if (!("speechSynthesis" in window)) { setStatus("Озвучка не поддерживается"); return; }
  if (!voiceUnlocked) { setStatus("Нажми «Проверить русский голос» для разрешения озвучки"); return; }
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ru-RU"; u.rate = Number(speed.value); u.volume = Number(volume.value);
  const voices = synth.getVoices();
  const voice = voices.find(v => v.lang && v.lang.toLowerCase() === "ru-ru") ||
                voices.find(v => v.lang && v.lang.toLowerCase().startsWith("ru"));
  if (voice) u.voice = voice;
  u.onstart = () => setStatus("Читаю реплику");
  u.onend = () => setStatus("Субтитры обнаружены");
  u.onerror = () => setStatus("Ошибка озвучки — проверь звук iPhone");
  synth.speak(u);
}

function similarText(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  return shorter.length >= 8 && longer.includes(shorter);
}

function getSourceCrop() {
  // Preview is 16:9 and video uses the same full-frame aspect in the preview.
  // Undo CSS zoom so the selected visible rectangle maps back to source pixels.
  const z=Number(zoom.value);
  const x=(roi.x-(1-z)/2)/z, y=(roi.y-(1-z)/2)/z;
  const w=roi.w/z, h=roi.h/z;
  const sx=clamp(x,0,1), sy=clamp(y,0,1);
  const ex=clamp(x+w,0,1), ey=clamp(y+h,0,1);
  return {
    sx:Math.floor(sx*video.videoWidth),
    sy:Math.floor(sy*video.videoHeight),
    sw:Math.max(1,Math.floor((ex-sx)*video.videoWidth)),
    sh:Math.max(1,Math.floor((ey-sy)*video.videoHeight))
  };
}

async function scanFrame() {
  if(!running||busy||video.readyState<2||!video.videoWidth) return;
  if (video.videoWidth < video.videoHeight) { setStatus("Поверни iPhone горизонтально для съёмки телевизора"); return; }
  busy=true;
  try {
    const c=getSourceCrop();
    canvas.width=Math.min(c.sw,1800); canvas.height=Math.min(c.sh,700);
    ctx.drawImage(video,c.sx,c.sy,c.sw,c.sh,0,0,canvas.width,canvas.height);

    // Mild contrast boost, without aggressive thresholding that can destroy thin subtitle strokes.
    const img=ctx.getImageData(0,0,canvas.width,canvas.height);
    const d=img.data;
    for(let i=0;i<d.length;i+=4){
      d[i]=clamp((d[i]-128)*1.12+128,0,255);
      d[i+1]=clamp((d[i+1]-128)*1.12+128,0,255);
      d[i+2]=clamp((d[i+2]-128)*1.12+128,0,255);
    }
    ctx.putImageData(img,0,0);

    const result=await (await initOCR()).recognize(canvas);
    const lines=filterLines(result.data.text||"");
    const text=lines.join(" ").trim();
    if(text.length>=3){
      recognized.textContent=text;
      const key=text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu," ").replace(/\s+/g," ").trim();
      candidateCount=similarText(key,candidate)?candidateCount+1:1;
      // Keep the longer, more complete OCR reading when two consecutive frames are similar.
      if (!similarText(key,candidate) || key.length >= candidate.length) candidate=key;
      if(candidateCount>=2 && (!repeat.checked || !similarText(key,lastSpoken)) && Date.now()-lastSpeechAt>1800){
        lastSpoken=key; lastSpeechAt=Date.now(); speak(text);
      }
      setStatus("Субтитры обнаружены");
    } else {
      candidate="";candidateCount=0;
      setStatus("Ищу текст в рамке…");
    }
  } catch(err) {
    console.error(err);setStatus("Ошибка распознавания");
  } finally {busy=false;}
}

startBtn.addEventListener("click",startCamera);
readBtn.addEventListener("click",async()=>{
  try{
    unlockVoice();
    if (video.videoWidth && video.videoWidth < video.videoHeight) {
      alert("Поверни iPhone горизонтально, чтобы камера снимала телевизор без искажений.");
      return;
    }
    await initOCR();
    running=true;readBtn.disabled=true;stopBtn.disabled=false;
    setStatus("Ищу субтитры…");
    await scanFrame();
    timer=setInterval(scanFrame,1200);
    try { if("wakeLock" in navigator) wakeLock=await navigator.wakeLock.request("screen"); } catch(e) {}
  }catch(err){console.error(err);setStatus("Не удалось загрузить OCR");alert("Не удалось загрузить распознавание. Проверь интернет.");}
});
stopBtn.addEventListener("click",()=>{
  running=false;clearInterval(timer);
  if(window.speechSynthesis) speechSynthesis.cancel();
  if(wakeLock){wakeLock.release().catch(()=>{});wakeLock=null;}
  if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;}
  hint.style.display="grid";
  startBtn.disabled=false;readBtn.disabled=true;stopBtn.disabled=true;
  setStatus("Остановлено");
});
document.querySelector("#testVoice").addEventListener("click",()=>{
  voiceUnlocked = true;
  if (!("speechSynthesis" in window)) { setStatus("Озвучка не поддерживается"); return; }
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance("Проверка русского голоса. GameVoice готов к работе.");
  u.lang = "ru-RU"; u.rate = Number(speed.value); u.volume = Number(volume.value);
  const v = synth.getVoices().find(x => x.lang && x.lang.toLowerCase().startsWith("ru"));
  if (v) u.voice = v;
  u.onstart = () => setStatus("Русский голос работает");
  u.onerror = () => setStatus("Не удалось запустить голос");
  synth.speak(u);
});
speed.addEventListener("input",()=>document.querySelector("#speedOut").textContent=Number(speed.value).toFixed(2).replace(".",",")+"×");
volume.addEventListener("input",()=>document.querySelector("#volumeOut").textContent=Math.round(Number(volume.value)*100)+"%");
if("serviceWorker" in navigator && location.protocol.startsWith("http")){
  navigator.serviceWorker.register("./sw.js").catch(e=>console.warn(e));
}
updateRoi();
