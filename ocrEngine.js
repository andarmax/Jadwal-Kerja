function pointBounds(boundingBox) {
  if (Array.isArray(boundingBox)) {
    const xs = boundingBox.filter((_, index) => index % 2 === 0);
    const ys = boundingBox.filter((_, index) => index % 2 === 1);
    return { x1: Math.min(...xs), y1: Math.min(...ys), x2: Math.max(...xs), y2: Math.max(...ys) };
  }
  return {
    x1: boundingBox?.x ?? boundingBox?.left ?? 0,
    y1: boundingBox?.y ?? boundingBox?.top ?? 0,
    x2: (boundingBox?.x ?? boundingBox?.left ?? 0) + (boundingBox?.width ?? 0),
    y2: (boundingBox?.y ?? boundingBox?.top ?? 0) + (boundingBox?.height ?? 0)
  };
}

function toWords(lines) {
  const words = [];
  for (const page of lines || []) {
    for (const line of page.lines || []) {
      for (const word of line.words || []) {
        const box = pointBounds(word.boundingBox);
        words.push({ text: word.text || '', ...box, confidence: word.confidence });
      }
    }
  }
  return words;
}

async function azureRecognize(canvas, config, onProgress) {
  const endpoint = config.endpoint.replace(/\/+$/, '');
  const url = `${endpoint}/vision/v4.0/read/analyze`;
  const imageBlob = await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Gambar tidak dapat diproses untuk Azure.')), 'image/png'));
  const response = await fetch(url, { method: 'POST', headers: { 'Ocp-Apim-Subscription-Key': config.key, 'Content-Type': 'application/octet-stream' }, body: imageBlob });
  if (!response.ok) throw new Error(`Azure OCR gagal (${response.status}). Periksa endpoint, key, dan izin CORS.`);
  const operationUrl = response.headers.get('Operation-Location');
  if (!operationUrl) throw new Error('Azure tidak mengembalikan Operation-Location.');
  const started = Date.now();
  while (Date.now() - started < 120000) {
    await new Promise(resolve => setTimeout(resolve, 1200));
    const result = await fetch(operationUrl, { headers: { 'Ocp-Apim-Subscription-Key': config.key } });
    if (!result.ok) throw new Error(`Pemeriksaan hasil Azure gagal (${result.status}).`);
    const payload = await result.json();
    onProgress(`Azure OCR: ${payload.status || 'membaca'}...`, 0.35);
    if (payload.status === 'succeeded') {
      const pages = payload.analyzeResult?.readResults || payload.analyzeResult?.pages || [];
      return { text: pages.flatMap(page => (page.lines || []).map(line => line.text)).join('\n'), words: toWords(pages), engine: 'Azure AI Vision' };
    }
    if (payload.status === 'failed') throw new Error('Azure OCR tidak dapat membaca gambar ini.');
  }
  throw new Error('Azure OCR melewati batas waktu 2 menit.');
}

async function tesseractRecognize(canvas, onProgress) {
  if (!globalThis.Tesseract) throw new Error('Tesseract.js tidak tersedia. Periksa koneksi internet lalu muat ulang halaman.');
  const worker = await Tesseract.createWorker('eng', 1, {
    logger: message => {
      if (message.status) onProgress(`Tesseract: ${message.status}...`, 0.35 + (message.progress || 0) * 0.6);
    }
  });
  try {
    await worker.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: Tesseract.PSM?.AUTO || '3' });
    const result = await worker.recognize(canvas);
    return {
      text: result.data.text || '',
      words: (result.data.words || []).map(word => ({
        text: word.text,
        x1: word.bbox.x0,
        y1: word.bbox.y0,
        x2: word.bbox.x1,
        y2: word.bbox.y1,
        confidence: word.confidence
      })),
      engine: 'Tesseract.js'
    };
  } finally {
    await worker.terminate();
  }
}

export async function recognizeSchedule(canvas, config = {}, onProgress = () => {}) {
  if (config.enabled) {
    if (!config.endpoint || !config.key) throw new Error('Endpoint dan subscription key Azure wajib diisi sebelum Azure OCR diaktifkan.');
    try {
      return await azureRecognize(canvas, config, onProgress);
    } catch (azureError) {
      const reason = azureError instanceof Error ? azureError.message : 'koneksi tidak tersedia';
      onProgress('Azure tidak tersedia; beralih ke Tesseract.js...', 0.35);
      try {
        const fallback = await tesseractRecognize(canvas, onProgress);
        return {
          ...fallback,
          warnings: [`Azure OCR gagal (${reason}). Hasil menggunakan Tesseract.js; mohon verifikasi seluruh shift.`]
        };
      } catch (fallbackError) {
        const fallbackReason = fallbackError instanceof Error ? fallbackError.message : 'OCR lokal gagal';
        throw new Error(`Azure OCR gagal: ${reason} Tesseract.js juga gagal: ${fallbackReason}`);
      }
    }
  }
  return tesseractRecognize(canvas, onProgress);
}
