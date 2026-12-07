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
        words.push({ text: word.text || '', ...pointBounds(word.boundingBox), confidence: word.confidence });
      }
    }
  }
  return words;
}

function canvasCrop(source, bounds, scale = 1, padding = 0) {
  const x = Math.max(0, Math.floor(bounds.x));
  const y = Math.max(0, Math.floor(bounds.y));
  const width = Math.max(1, Math.min(source.width - x, Math.ceil(bounds.width)));
  const height = Math.max(1, Math.min(source.height - y, Math.ceil(bounds.height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale) + padding * 2);
  canvas.height = Math.max(1, Math.round(height * scale) + padding * 2);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, x, y, width, height, padding, padding, width * scale, height * scale);
  return { canvas, x, y, width, height, scale, padding };
}

function normalizeGray(canvas) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const histogram = new Uint32Array(256);
  for (let offset = 0; offset < image.data.length; offset += 4) {
    const gray = Math.round(image.data[offset] * 0.299 + image.data[offset + 1] * 0.587 + image.data[offset + 2] * 0.114);
    image.data[offset] = gray;
    image.data[offset + 1] = gray;
    image.data[offset + 2] = gray;
    histogram[gray]++;
  }
  const total = image.data.length / 4;
  function percentile(target) {
    let sum = 0;
    for (let value = 0; value < 256; value++) {
      sum += histogram[value];
      if (sum >= total * target) return value;
    }
    return 255;
  }
  const low = percentile(0.02);
  const high = Math.max(low + 1, percentile(0.98));
  for (let offset = 0; offset < image.data.length; offset += 4) {
    const value = Math.max(0, Math.min(255, Math.round((image.data[offset] - low) * 255 / (high - low))));
    image.data[offset] = value;
    image.data[offset + 1] = value;
    image.data[offset + 2] = value;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function normalizedName(value) {
  return String(value).toUpperCase().replace(/[^A-Z0-9]/g, '')
    .replace(/[04518]/g, char => ({ 0: 'O', 4: 'A', 5: 'S', 1: 'I', 8: 'B' })[char]);
}

function levenshtein(left, right) {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    let diagonal = previous[0];
    previous[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const old = previous[j];
      previous[j] = Math.min(previous[j] + 1, previous[j - 1] + 1, diagonal + (left[i - 1] === right[j - 1] ? 0 : 1));
      diagonal = old;
    }
  }
  return previous[right.length];
}

function rowsFromWords(words) {
  const heights = words.map(word => Math.max(1, word.y2 - word.y1)).sort((a, b) => a - b);
  const tolerance = Math.max(4, (heights[Math.floor(heights.length / 2)] || 10) * 0.7);
  const rows = [];
  for (const word of [...words].sort((a, b) => (a.y1 + a.y2) / 2 - (b.y1 + b.y2) / 2 || a.x1 - b.x1)) {
    const center = (word.y1 + word.y2) / 2;
    let row = rows.at(-1);
    if (!row || Math.abs(center - row.center) > tolerance) {
      row = { center, words: [] };
      rows.push(row);
    }
    row.words.push(word);
    row.center = row.words.reduce((sum, item) => sum + (item.y1 + item.y2) / 2, 0) / row.words.length;
  }
  return rows;
}

function findNameRow(words) {
  const rows = rowsFromWords(words);
  const candidates = [];
  for (const row of rows) {
    const line = [...row.words].sort((a, b) => a.x1 - b.x1);
    for (let start = 0; start < line.length; start++) {
      let joined = '';
      for (let end = start; end < Math.min(line.length, start + 5); end++) {
        if (end > start && line[end].x1 - line[end - 1].x2 > 18) break;
        joined += normalizedName(line[end].text);
        if (levenshtein(joined, 'ANDAR') <= 1) {
          const parts = line.slice(start, end + 1);
          candidates.push({
            row,
            text: joined,
            x1: Math.min(...parts.map(word => word.x1)),
            x2: Math.max(...parts.map(word => word.x2)),
            y1: Math.min(...parts.map(word => word.y1)),
            y2: Math.max(...parts.map(word => word.y2)),
            confidence: parts.reduce((sum, word) => sum + (word.confidence ?? 0), 0) / parts.length
          });
        }
      }
    }
  }
  candidates.sort((a, b) => b.confidence - a.confidence);
  return candidates[0] || null;
}

function dateNumber(value) {
  const token = String(value).trim().replace(/[.,:;|]/g, '');
  if (!/^\d{1,2}$/.test(token)) return null;
  const day = Number(token);
  return day >= 1 && day <= 31 ? day : null;
}

function findDateHeader(words) {
  const rows = rowsFromWords(words);
  return rows.map(row => {
    const dates = row.words.map(word => ({ word, date: dateNumber(word.text) })).filter(item => item.date);
    const byDate = new Map();
    for (const item of dates) {
      const existing = byDate.get(item.date);
      if (!existing || (item.word.confidence ?? 0) > (existing.word.confidence ?? 0)) byDate.set(item.date, item);
    }
    return { row, dateWords: [...byDate.values()], count: byDate.size };
  }).sort((a, b) => b.count - a.count)[0] || { dateWords: [], count: 0 };
}

function cellEdges(dateWords, width) {
  const ordered = [...dateWords].sort((a, b) => a.date - b.date);
  const centers = ordered.map(item => ({ date: item.date, x: (item.word.x1 + item.word.x2) / 2 }));
  const gaps = centers.slice(1).map((item, index) => item.x - centers[index].x).filter(gap => gap > 0);
  const medianGap = gaps.length ? [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : width / 31;
  const edges = new Map();
  for (let index = 0; index < centers.length; index++) {
    const item = centers[index];
    const left = index ? (centers[index - 1].x + item.x) / 2 : item.x - (centers[index + 1] ? centers[index + 1].x - item.x : medianGap) / 2;
    const right = centers[index + 1] ? (item.x + centers[index + 1].x) / 2 : item.x + (index ? item.x - centers[index - 1].x : medianGap) / 2;
    edges.set(item.date, { left: Math.max(0, left), right: Math.min(width, right), center: item.x });
  }
  return edges;
}

export function detectVerticalGrid(canvas, top, bottom, approxStartX, approxEndX, expectedDays) {
  const left = Math.max(0, Math.floor(approxStartX));
  const right = Math.min(canvas.width, Math.ceil(approxEndX));
  const y = Math.max(0, Math.floor(top));
  const yEnd = Math.min(canvas.height, Math.ceil(bottom));
  if (right <= left || yEnd <= y || expectedDays < 1) return null;

  const context = canvas.getContext('2d', { willReadFrequently: true });
  const pixels = context.getImageData(left, y, right - left, yEnd - y).data;
  const darkness = new Float32Array(right - left);
  const bandHeight = yEnd - y;
  for (let x = 0; x < darkness.length; x++) {
    let dark = 0;
    for (let row = 0; row < bandHeight; row++) {
      const offset = (row * darkness.length + x) * 4;
      const luminance = pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114;
      if (luminance < 110) dark++;
    }
    darkness[x] = dark / bandHeight;
  }

  const expectedPitch = (right - left) / expectedDays;
  const candidates = [];
  for (let x = 0; x < darkness.length; x++) {
    const value = darkness[x];
    if (value >= 0.4 && value >= (darkness[x - 1] ?? -Infinity) && value >= (darkness[x + 1] ?? -Infinity)) {
      candidates.push({ x: left + x, strength: value });
    }
  }
  if (candidates.length < 2) return null;

  const selected = [];
  for (const candidate of candidates.sort((a, b) => b.strength - a.strength)) {
    if (selected.every(item => Math.abs(item.x - candidate.x) >= expectedPitch * 0.45)) selected.push(candidate);
  }
  if (selected.length < 2) return null;
  selected.sort((a, b) => a.x - b.x);
  const gridLeft = selected[0].x;
  const gridRight = selected.at(-1).x;
  if (gridRight - gridLeft < expectedPitch * expectedDays * 0.65) return null;

  const edges = new Map();
  const pitch = (gridRight - gridLeft) / expectedDays;
  for (let date = 1; date <= expectedDays; date++) {
    const cellLeft = gridLeft + (date - 1) * pitch;
    const cellRight = gridLeft + date * pitch;
    edges.set(date, { left: cellLeft, right: cellRight, center: (cellLeft + cellRight) / 2 });
  }
  return edges;
}

function targetRowBounds(target, nameRows, height) {
  const center = (target.y1 + target.y2) / 2;
  const otherCenters = nameRows.map(row => row.center).filter(value => Math.abs(value - center) > Math.max(4, target.y2 - target.y1));
  const above = Math.max(...otherCenters.filter(value => value < center), -Infinity);
  const below = Math.min(...otherCenters.filter(value => value > center), Infinity);
  const ownHalfHeight = Math.max(8, (target.y2 - target.y1) * 1.8);
  const top = Number.isFinite(above) ? (above + center) / 2 : center - ownHalfHeight;
  const bottom = Number.isFinite(below) ? (below + center) / 2 : center + ownHalfHeight;
  return { top: Math.max(0, top), bottom: Math.min(height, bottom) };
}

export function redPixelRatio(canvas, bounds) {
  const left = Math.max(0, Math.ceil(bounds.left + (bounds.right - bounds.left) * 0.15));
  const right = Math.min(canvas.width, Math.floor(bounds.right - (bounds.right - bounds.left) * 0.15));
  const top = Math.max(0, Math.ceil(bounds.top + (bounds.bottom - bounds.top) * 0.15));
  const bottom = Math.min(canvas.height, Math.floor(bounds.bottom - (bounds.bottom - bounds.top) * 0.15));
  if (right <= left || bottom <= top) return 0;
  const pixels = canvas.getContext('2d', { willReadFrequently: true }).getImageData(left, top, right - left, bottom - top).data;
  let red = 0;
  const count = pixels.length / 4;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const [r, g, b] = pixels.subarray(offset, offset + 3);
    if (r > 110 && r > g * 1.35 && r > b * 1.35) red++;
  }
  return count ? red / count : 0;
}

async function azureRecognize(canvas, config, onProgress) {
  const endpoint = config.endpoint.replace(/\/+$/, '');
  const imageBlob = await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Gambar tidak dapat diproses untuk Azure.')), 'image/png'));
  const response = await fetch(`${endpoint}/vision/v4.0/read/analyze`, {
    method: 'POST',
    headers: { 'Ocp-Apim-Subscription-Key': config.key, 'Content-Type': 'application/octet-stream' },
    body: imageBlob
  });
  if (!response.ok) throw new Error(`Azure OCR gagal (${response.status}). Periksa endpoint, key, dan izin CORS.`);
  const operationUrl = response.headers.get('Operation-Location');
  if (!operationUrl) throw new Error('Azure tidak mengembalikan Operation-Location.');
  const started = Date.now();
  let polls = 0;
  while (Date.now() - started < 120000) {
    await new Promise(resolve => setTimeout(resolve, 1200));
    polls++;
    const result = await fetch(operationUrl, { headers: { 'Ocp-Apim-Subscription-Key': config.key } });
    if (!result.ok) throw new Error(`Pemeriksaan hasil Azure gagal (${result.status}).`);
    const payload = await result.json();
    onProgress(`Azure OCR: ${payload.status || 'membaca'}...`, Math.min(0.92, 0.16 + polls * 0.035));
    if (payload.status === 'succeeded') {
      const pages = payload.analyzeResult?.readResults || payload.analyzeResult?.pages || [];
      return { text: pages.flatMap(page => (page.lines || []).map(line => line.text)).join('\n'), words: toWords(pages), engine: 'Azure AI Vision' };
    }
    if (payload.status === 'failed') throw new Error('Azure OCR tidak dapat membaca gambar ini.');
  }
  throw new Error('Azure OCR melewati batas waktu 2 menit.');
}

async function createTesseractReader(onProgress) {
  if (!globalThis.Tesseract) throw new Error('Tesseract.js tidak tersedia. Periksa koneksi internet lalu muat ulang halaman.');
  let reportProgress = onProgress;
  const worker = await Tesseract.createWorker('eng', 1, {
    logger: message => {
      if (message.status) reportProgress(`Tesseract: ${message.status}...`, message.progress || 0);
    }
  });
  try {
    await worker.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: Tesseract.PSM?.AUTO || '3' });
  } catch (error) {
    await worker.terminate();
    throw error;
  }
  return {
    recognize: async canvas => {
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
    },
    recognizeSingleWord: async (canvas, onCellProgress) => {
      const previousProgress = reportProgress;
      reportProgress = onCellProgress;
      try {
        await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM?.SINGLE_WORD || '8' });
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
        await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM?.AUTO || '3' });
        reportProgress = previousProgress;
      }
    },
    terminate: () => worker.terminate()
  };
}

function mapCropWords(result, crop) {
  return result.words.map(word => ({
    ...word,
    x1: (word.x1 - crop.padding) / crop.scale + crop.x,
    x2: (word.x2 - crop.padding) / crop.scale + crop.x,
    y1: (word.y1 - crop.padding) / crop.scale + crop.y,
    y2: (word.y2 - crop.padding) / crop.scale + crop.y
  }));
}

function makeCleanCell(canvas, bounds) {
  const insetX = (bounds.right - bounds.left) * 0.18;
  const insetY = (bounds.bottom - bounds.top) * 0.18;
  const cell = canvasCrop(canvas, {
    x: bounds.left + insetX,
    y: bounds.top + insetY,
    width: (bounds.right - bounds.left) - insetX * 2,
    height: (bounds.bottom - bounds.top) - insetY * 2
  }, 4, 18);
  const normalized = normalizeGray(cell.canvas);
  return normalized;
}

function buildCellSheet(cells) {
  const sheet = document.createElement('canvas');
  const width = 300;
  const top = 18;
  const pitch = 144;
  const slotHeight = 120;
  sheet.width = width;
  sheet.height = Math.max(1, top * 2 + cells.length * pitch);
  const context = sheet.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, sheet.width, sheet.height);
  cells.forEach((cell, index) => {
    const y = top + index * pitch;
    context.drawImage(cell.canvas, Math.max(0, (width - cell.canvas.width) / 2), y + (slotHeight - cell.canvas.height) / 2, Math.min(width, cell.canvas.width), Math.min(slotHeight, cell.canvas.height));
  });
  return { canvas: sheet, top, pitch, slotHeight };
}

function rowTargetWords(cropResult, crop, nameRows) {
  const words = mapCropWords(cropResult, crop);
  const target = findNameRow(cropResult.words);
  if (!target) return { target: null, words, nameRows: [] };
  const transformed = {
    text: 'ANDAR',
    x1: (target.x1 - crop.padding) / crop.scale + crop.x,
    x2: (target.x2 - crop.padding) / crop.scale + crop.x,
    y1: (target.y1 - crop.padding) / crop.scale + crop.y,
    y2: (target.y2 - crop.padding) / crop.scale + crop.y,
    confidence: target.confidence
  };
  const originalRows = nameRows.map(row => ({
    center: (row.center - crop.padding) / crop.scale + crop.y
  }));
  return { target: transformed, words: [transformed], nameRows: originalRows };
}

async function recognizePreferred(canvas, config, getLocalReader, onProgress, warnings, stage) {
  if (config.enabled) {
    try {
      const ranges = {
        'Membaca kolom nama': [0.34, 0.11],
        'Membaca tabel': [0.44, 0.12],
        'Memperbesar header tanggal': [0.48, 0.12],
        'Membaca sel shift': [0.56, 0.34]
      };
      const [start, span] = ranges[stage] || [0.35, 0.3];
      onProgress(`${stage}: mengirim gambar ke Azure...`, start);
      return await azureRecognize(canvas, config, (message, progress) => onProgress(`${stage}: ${message}`, start + span * progress));
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'koneksi tidak tersedia';
      warnings.push(`Azure OCR ${stage.toLowerCase()} gagal (${reason}); digunakan Tesseract.js.`);
    }
  }
  const reader = await getLocalReader();
  const result = await reader.recognize(canvas);
  return { ...result, engine: config.enabled ? 'Tesseract.js (fallback Azure)' : 'Tesseract.js' };
}

export async function recognizeSchedule(input, config = {}, onProgress = () => {}) {
  const canvas = input?.canvas || input;
  const colorCanvas = input?.colorCanvas || canvas;
  if (!canvas || !colorCanvas) throw new Error('Canvas gambar jadwal tidak tersedia.');
  if (config.enabled && (!config.endpoint || !config.key)) {
    throw new Error('Endpoint dan subscription key Azure wajib diisi sebelum Azure OCR diaktifkan.');
  }
  const warnings = [];
  let localReaderPromise;
  let localReader;
  const getLocalReader = async () => {
    localReaderPromise ||= createTesseractReader((message, progress) => onProgress(message, 0.2 + progress * 0.72));
    localReader = await localReaderPromise;
    return localReader;
  };
  try {
    const nameCrop = canvasCrop(canvas, { x: 0, y: 0, width: canvas.width * 0.2, height: canvas.height }, 3, 12);
    normalizeGray(nameCrop.canvas);
    const nameResult = await recognizePreferred(nameCrop.canvas, config, getLocalReader, onProgress, warnings, 'Membaca kolom nama');
    const identified = rowTargetWords(nameResult, nameCrop, rowsFromWords(nameResult.words));
    const target = identified.target;
    if (!target) warnings.push('Baris nama ANDAR tidak ditemukan pada crop kolom nama; periksa semua tanggal secara manual.');
    const rowBounds = target ? targetRowBounds(target, identified.nameRows, canvas.height) : null;
    onProgress('Mencari tanggal dan struktur tabel...', 0.28);
    const fullResult = await recognizePreferred(canvas, config, getLocalReader, onProgress, warnings, 'Membaca tabel');
    let headerResult = findDateHeader(fullResult.words);
    let headerWords = fullResult.words;
    if (headerResult.count < 31) {
      const x = target ? Math.max(0, target.x2) : canvas.width * 0.1;
      const y = target ? Math.max(0, target.y1 - canvas.height * 0.14) : 0;
      const cropWidth = canvas.width - x;
      const cropHeight = target ? Math.max(1, target.y1 - y) : canvas.height * 0.34;
      const scale = Math.min(2.5, 4000 / cropWidth, 2000 / cropHeight);
      const headerCrop = canvasCrop(canvas, { x, y, width: cropWidth, height: cropHeight }, scale, 8);
      normalizeGray(headerCrop.canvas);
      const zoomedHeader = await recognizePreferred(headerCrop.canvas, config, getLocalReader, onProgress, warnings, 'Memperbesar header tanggal');
      const mappedHeader = mapCropWords(zoomedHeader, headerCrop);
      const zoomedResult = findDateHeader(mappedHeader);
      if (zoomedResult.count > headerResult.count) {
        headerResult = zoomedResult;
        headerWords = mappedHeader;
      }
    }
    onProgress('Mendeteksi baris ANDAR...', 0.4);
    let dateEdges = cellEdges(headerResult.dateWords, canvas.width);
    let gridDateWords = headerResult.dateWords.map(item => item.word);
    if (headerResult.count < 31) {
      const gridEdges = rowBounds && detectVerticalGrid(
        colorCanvas, rowBounds.top, rowBounds.bottom,
        target ? Math.max(0, target.x2 + 2) : canvas.width * 0.1, canvas.width, 31
      );
      if (gridEdges) {
        dateEdges = gridEdges;
        gridDateWords = Array.from({ length: 31 }, (_, index) => {
          const date = index + 1;
          const edge = gridEdges.get(date);
          const targetHeight = target.y2 - target.y1;
          const headerCenter = target.y1 - Math.max(10, targetHeight * 2.5);
          return {
            text: String(date), x1: edge.center - 1, x2: edge.center + 1,
            y1: headerCenter - targetHeight / 2, y2: headerCenter + targetHeight / 2, confidence: 100
          };
        });
      } else {
        warnings.push('Garis grid tanggal tidak terdeteksi; pemetaan kolom menggunakan pembagian rata area tabel.');
        const start = target ? Math.max(0, target.x2 + 2) : canvas.width * 0.1;
        const pitch = (canvas.width - start) / 31;
        dateEdges = new Map(Array.from({ length: 31 }, (_, index) => {
          const left = start + index * pitch;
          const right = left + pitch;
          return [index + 1, { left, right, center: (left + right) / 2 }];
        }));
        gridDateWords = Array.from({ length: 31 }, (_, index) => {
          const date = index + 1;
          const edge = dateEdges.get(date);
          const targetHeight = target ? target.y2 - target.y1 : 1;
          const headerCenter = target ? target.y1 - Math.max(10, targetHeight * 2.5) : 0;
          return {
            text: String(date), x1: edge.center - 1, x2: edge.center + 1,
            y1: headerCenter - targetHeight / 2, y2: headerCenter + targetHeight / 2, confidence: 0
          };
        });
      }
    }
    const days = [];
    const cellCrops = [];
    for (let date = 1; date <= 31; date++) {
      const edge = dateEdges.get(date);
      if (!edge || !rowBounds || edge.right <= edge.left) {
        days.push({ date, shift: 'UNKNOWN', ratio: 0 });
        continue;
      }
      const bounds = { left: edge.left, right: edge.right, top: rowBounds.top, bottom: rowBounds.bottom };
      const ratio = redPixelRatio(colorCanvas, bounds);
      if (ratio > 0.2) {
        days.push({ date, shift: 'OFF', ratio });
      } else {
        const crop = makeCleanCell(canvas, bounds);
        days.push({ date, shift: null, ratio });
        cellCrops.push({ date, canvas: crop });
      }
    }

    let cellResult = { words: [], text: '' };
    const cellWordsByIndex = new Map();
    if (cellCrops.length) {
      if (config.enabled) {
        const sheet = buildCellSheet(cellCrops);
        onProgress(`Membaca ${cellCrops.length} sel shift...`, 0.5);
        try {
          cellResult = await azureRecognize(sheet.canvas, config, (message, progress) =>
            onProgress(`Membaca sel shift: ${message}`, 0.56 + progress * 0.34));
          const shiftsByDate = new Map(cellCrops.map((cell, index) => [cell.date, index]));
          for (const word of cellResult.words) {
            const rowIndex = Math.floor((word.y1 + word.y2) / 2 / 144);
            if (!shiftsByDate.has(cellCrops[rowIndex]?.date)) continue;
            const words = cellWordsByIndex.get(rowIndex) || [];
            words.push(word);
            cellWordsByIndex.set(rowIndex, words);
          }
        } catch (error) {
          const reason = error instanceof Error ? error.message : 'koneksi tidak tersedia';
          warnings.push(`Azure OCR membaca sel shift gagal (${reason}); digunakan Tesseract.js.`);
          const reader = await getLocalReader();
          for (let index = 0; index < cellCrops.length; index++) {
            const cell = cellCrops[index];
            const start = 0.5 + index / cellCrops.length * 0.4;
            onProgress(`Membaca sel tanggal ${cell.date} (${index + 1}/${cellCrops.length})...`, start);
            const result = await reader.recognizeSingleWord(cell.canvas, (message, progress) =>
              onProgress(`Tanggal ${cell.date}: ${message}`, Math.min(0.9, start + (progress || 0) * 0.4 / cellCrops.length)));
            cellResult.text += `${cellResult.text ? '\n' : ''}${result.text}`;
            cellWordsByIndex.set(index, result.words || []);
          }
        }
      } else {
        const reader = await getLocalReader();
        for (let index = 0; index < cellCrops.length; index++) {
          const cell = cellCrops[index];
          const start = 0.5 + index / cellCrops.length * 0.4;
          onProgress(`Membaca sel tanggal ${cell.date} (${index + 1}/${cellCrops.length})...`, start);
          const result = await reader.recognizeSingleWord(cell.canvas, (message, progress) =>
            onProgress(`Tanggal ${cell.date}: ${message}`, Math.min(0.9, start + (progress || 0) * 0.4 / cellCrops.length)));
          cellResult.text += `${cellResult.text ? '\n' : ''}${result.text}`;
          cellWordsByIndex.set(index, result.words || []);
        }
      }
    }
    const shiftsByDate = new Map(cellCrops.map((cell, index) => [cell.date, index]));
    const shiftWords = [];
    for (const day of days) {
      if (day.shift === 'OFF') {
        const edge = dateEdges.get(day.date);
        if (edge && rowBounds) shiftWords.push({
          text: 'OFF', x1: edge.center - 2, x2: edge.center + 2,
          y1: (rowBounds.top + rowBounds.bottom) / 2 - 5,
          y2: (rowBounds.top + rowBounds.bottom) / 2 + 5, confidence: 100,
          source: 'red-ratio', redRatio: day.ratio
        });
        continue;
      }
      const cellIndex = shiftsByDate.get(day.date);
      if (cellIndex === undefined) continue;
      const tokens = (cellWordsByIndex.get(cellIndex) || []).sort((a, b) => a.x1 - b.x1);
      const token = tokens.map(word => word.text).join('').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!token) continue;
      const edge = dateEdges.get(day.date);
      if (!edge || !rowBounds) continue;
      shiftWords.push({
        text: token,
        x1: edge.center - Math.max(2, (edge.right - edge.left) * 0.1),
        x2: edge.center + Math.max(2, (edge.right - edge.left) * 0.1),
        y1: (rowBounds.top + rowBounds.bottom) / 2 - 5,
        y2: (rowBounds.top + rowBounds.bottom) / 2 + 5,
        confidence: tokens.reduce((sum, word) => sum + (word.confidence ?? 0), 0) / tokens.length,
        source: 'cell-ocr'
      });
    }
    const dateWords = headerResult.count < 31 ? gridDateWords : findDateHeader(headerWords).dateWords.map(item => item.word);
    const text = [fullResult.text, nameResult.text, cellResult.text].filter(Boolean).join('\n');
    return {
      text,
      words: [...dateWords, ...(target ? [target] : []), ...shiftWords],
      engine: config.enabled && warnings.length ? 'Tesseract.js (fallback Azure)' : (config.enabled ? 'Azure AI Vision' : 'Tesseract.js'),
      warnings,
      detectedName: Boolean(target),
      dateHeaderCount: dateWords.length,
      offByRedRatio: days.filter(day => day.shift === 'OFF').map(day => ({ date: day.date, ratio: day.ratio }))
    };
  } finally {
    if (localReader) await localReader.terminate();
  }
}
