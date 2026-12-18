const video = document.querySelector("#video");
const canvas = document.querySelector("#canvas");
const ctx = canvas.getContext("2d");
const startBtn = document.querySelector("#start");
const readBtn = document.querySelector("#read");
const stopBtn = document.querySelector("#stop");
const statusEl = document.querySelector("#status");
const recognized = document.querySelector("#recognized");
const speed = document.querySelector("#speed");
const volume = document.querySelector("#volume");

let stream = null;
let running = false;
let worker = null;
let timer = null;
let lastSpoken = "";
let candidate = "";
let candidateCount = 0;
let busy = false;

function normalize(text) {
  return text.toLowerCase()
    .replace(/[.,!?…:;—–-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanLine(text) {
  return text
    .replace(/[|¦]/g, " ")
    .replace(/[^А-Яа-яЁёA-Za-z0-9\s.,!?…:;—–'«»()-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isLikelySubtitle(line) {
  const text = cleanLine(line);
  const russianLetters = (text.match(/[А-Яа-яЁё]/g) || []).length;
  const allLetters = (text.match(/[А-Яа-яЁёA-Za-z]/g) || []).length;
  if (text.length < 5 || russianLetters < 4 || allLetters === 0) return false;
  return russianLetters / allLetters >= 0.45;
}

function speak(text) {
  if (!("speechSynthesis" in window)) {
    statusEl.textContent = "Озвучка недоступна в этом браузере";
    return;
  }

  speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "ru-RU";
  utterance.rate = Number(speed.value);
  utterance.volume = Number(volume.value);

  const russianVoice = speechSynthesis.getVoices()
    .find(voice => voice.lang && voice.lang.toLowerCase().startsWith("ru"));
  if (russianVoice) utterance.voice = russianVoice;

  utterance.onerror = () => {
    statusEl.textContent = "Ошибка голосовой озвучки";
  };
  speechSynthesis.speak(utterance);
}

async function startCamera() {
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "environment",
        width: { ideal: 1920 },
        height: { ideal: 1080 }
      },
      audio: false
    });

    video.srcObject = stream;
    await video.play();

    startBtn.disabled = true;
    readBtn.disabled = false;
    stopBtn.disabled = false;
    statusEl.textContent = "Камера включена";
  } catch (error) {
    statusEl.textContent = "Нет доступа к камере";
    alert("Разреши Safari доступ к камере и попробуй снова.");
  }
}

async function initOCR() {
  if (worker) return worker;

  if (!window.Tesseract) {
    throw new Error("OCR library did not load");
  }

  statusEl.textContent = "Загрузка русского распознавания…";
  worker = await Tesseract.createWorker("rus");
  return worker;
}

async function scanFrame() {
  if (!running || busy || video.readyState < 2) return;

  busy = true;
  try {
    const width = video.videoWidth;
    const height = video.videoHeight;

    // Берём широкую полосу в нижней части телевизора.
    // Область немного шире, чем в предыдущей версии, чтобы не обрезать субтитры.
    const top = Math.floor(height * 0.58);
    const bottom = Math.floor(height * 0.90);
    const left = Math.floor(width * 0.03);
    const right = Math.floor(width * 0.97);

    canvas.width = right - left;
    canvas.height = bottom - top;
    ctx.drawImage(
      video,
      left, top, canvas.width, canvas.height,
      0, 0, canvas.width, canvas.height
    );

    const result = await (await initOCR()).recognize(canvas);

    // Используем обычный текстовый результат OCR, а не жёсткий фильтр confidence/lines.
    const rawLines = (result.data.text || "")
      .split(/\r?\n/)
      .map(cleanLine)
      .filter(isLikelySubtitle);

    // Обычно игровая реплика занимает одну или две строки.
    const selectedLines = rawLines.slice(-2);
    const text = selectedLines.join(" ").replace(/\s+/g, " ").trim();

    if (text.length >= 5) {
      recognized.textContent = text;

      const key = normalize(text);
      if (key === candidate) {
        candidateCount += 1;
      } else {
        candidate = key;
        candidateCount = 1;
      }

      // Два последовательных совпадения уменьшают вероятность чтения OCR-шума.
      if (candidateCount >= 2 && key !== lastSpoken) {
        lastSpoken = key;
        speak(text);
      }

      statusEl.textContent = "Слушаю субтитры";
    } else {
      candidate = "";
      candidateCount = 0;
      statusEl.textContent = "Ищу русские субтитры…";
    }
  } catch (error) {
    console.error(error);
    statusEl.textContent = "Ошибка распознавания";
  } finally {
    busy = false;
  }
}

startBtn.addEventListener("click", startCamera);

readBtn.addEventListener("click", async () => {
  try {
    await initOCR();
    running = true;
    readBtn.disabled = true;
    stopBtn.disabled = false;
    statusEl.textContent = "Ищу русские субтитры…";
    await scanFrame();
    timer = setInterval(scanFrame, 1300);
  } catch (error) {
    console.error(error);
    statusEl.textContent = "Не удалось загрузить OCR";
    alert("Проверь подключение к интернету и перезагрузи страницу.");
  }
});

stopBtn.addEventListener("click", () => {
  running = false;
  clearInterval(timer);
  if ("speechSynthesis" in window) speechSynthesis.cancel();

  if (stream) {
    stream.getTracks().forEach(track => track.stop());
    stream = null;
    video.srcObject = null;
  }

  startBtn.disabled = false;
  readBtn.disabled = true;
  stopBtn.disabled = true;
  statusEl.textContent = "Остановлено";
});

speed.addEventListener("input", () => {
  document.querySelector("#speedOut").textContent =
    Number(speed.value).toFixed(2).replace(".", ",") + "×";
});

volume.addEventListener("input", () => {
  document.querySelector("#volumeOut").textContent =
    Math.round(Number(volume.value) * 100) + "%";
});

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  navigator.serviceWorker.register("./sw.js").catch(error => console.warn(error));
}
