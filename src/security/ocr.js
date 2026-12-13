// OCR opcional para leer el texto de las capturas (tesseract.js).
// Si no está instalado o falla, el resto de las protecciones sigue funcionando.
let worker = null;
let fallo = false;
let cola = Promise.resolve();

async function iniciar() {
  if (fallo) return null;
  if (worker) return worker;
  try {
    const { createWorker } = await import("tesseract.js");
    worker = await createWorker("eng");
    console.log("🔎 OCR listo.");
    return worker;
  } catch (e) {
    fallo = true;
    console.warn("⚠️  OCR no disponible:", e.message);
    return null;
  }
}

export function leer(buffer) {
  const p = cola.then(async () => {
    const w = await iniciar();
    if (!w) return "";
    try {
      const { data } = await w.recognize(buffer);
      return data.text || "";
    } catch {
      return "";
    }
  });
  cola = p.catch(() => {});
  return p;
}
