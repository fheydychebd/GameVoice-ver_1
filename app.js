const video=document.querySelector("#video"), canvas=document.querySelector("#canvas"), ctx=canvas.getContext("2d");
const startBtn=document.querySelector("#start"), readBtn=document.querySelector("#read"), stopBtn=document.querySelector("#stop");
const statusEl=document.querySelector("#status"), recognized=document.querySelector("#recognized");
const speed=document.querySelector("#speed"), volume=document.querySelector("#volume");
let stream=null, running=false, worker=null, timer=null, lastText="", busy=false;
const clean=s=>s.replace(/[|¦]/g,"I").replace(/\s+/g," ").trim();
function speak(text){
  if(!("speechSynthesis" in window)){statusEl.textContent="Озвучка недоступна";return;}
  speechSynthesis.cancel();
  const u=new SpeechSynthesisUtterance(text);u.lang="ru-RU";
  u.rate=Number(speed.value);u.volume=Number(volume.value);
  const voices=speechSynthesis.getVoices();const ru=voices.find(v=>v.lang.toLowerCase().startsWith("ru"));
  if(ru)u.voice=ru;
  speechSynthesis.speak(u);
}
async function startCamera(){
  try{
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:"environment",width:{ideal:1920},height:{ideal:1080}},audio:false});
    video.srcObject=stream;await video.play();
    startBtn.disabled=true;readBtn.disabled=false;stopBtn.disabled=false;
    statusEl.textContent="Камера включена";
  }catch(e){statusEl.textContent="Нет доступа к камере";alert("Разреши Safari доступ к камере и попробуй снова.");}
}
async function initOCR(){
  if(worker)return worker;
  statusEl.textContent="Загрузка распознавания…";
  worker=await Tesseract.createWorker("rus+eng",1,{logger:m=>{if(m.status==="recognizing text")statusEl.textContent="Распознаю…";}});
  return worker;
}
async function scanFrame(){
  if(!running||busy||video.readyState<2)return;
  busy=true;
  try{
    const w=video.videoWidth,h=video.videoHeight,top=Math.floor(h*Number(document.querySelector("#zone").value));
    canvas.width=w;canvas.height=h-top;
    ctx.drawImage(video,0,top,w,h-top,0,0,w,h-top);
    const result=await (await initOCR()).recognize(canvas);
    const text=clean(result.data.text);
    if(text.length>=3){
      recognized.textContent=text;
      const normalized=text.toLowerCase().replace(/[.,!?…:;—–-]/g,"").trim();
      const previous=lastText.toLowerCase().replace(/[.,!?…:;—–-]/g,"").trim();
      if(normalized && (!document.querySelector("#repeat").checked || normalized!==previous)){
        lastText=text;speak(text);
      }
      statusEl.textContent="Слушаю субтитры";
    }
  }catch(e){statusEl.textContent="Ошибка распознавания";}
  finally{busy=false;}
}
startBtn.addEventListener("click",startCamera);
readBtn.addEventListener("click",async()=>{
  try{await initOCR();running=true;readBtn.disabled=true;stopBtn.disabled=false;statusEl.textContent="Слушаю субтитры";timer=setInterval(scanFrame,1400);}
  catch(e){statusEl.textContent="Не удалось загрузить OCR";alert("Проверь подключение к интернету и перезагрузи страницу.");}
});
stopBtn.addEventListener("click",()=>{
  running=false;clearInterval(timer);speechSynthesis.cancel();
  if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null;}
  startBtn.disabled=false;readBtn.disabled=true;stopBtn.disabled=true;statusEl.textContent="Остановлено";
});
speed.addEventListener("input",()=>document.querySelector("#speedOut").textContent=Number(speed.value).toFixed(2).replace(".",",")+"×");
volume.addEventListener("input",()=>document.querySelector("#volumeOut").textContent=Math.round(Number(volume.value)*100)+"%");
if("serviceWorker" in navigator && location.protocol.startsWith("http"))navigator.serviceWorker.register("./sw.js").catch(()=>{});
