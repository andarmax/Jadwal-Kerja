function canvasFromImage(image) {
  const canvas = document.createElement('canvas');
  const width = image.width || image.naturalWidth;
  const height = image.height || image.naturalHeight;
  const pixels = width * height;
  const desiredScale = Math.max(1, 1600 / width);
  const scale = Math.min(desiredScale, 5000 / Math.max(width, height), Math.sqrt(8000000 / pixels), 3000 / width);
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function findDeskewAngle(canvas) {
  const sampleWidth = Math.min(900, canvas.width);
  const scale = sampleWidth / canvas.width;
  const sampleHeight = Math.max(1, Math.round(canvas.height * scale));
  const sample = document.createElement('canvas');
  sample.width = sampleWidth;
  sample.height = sampleHeight;
  const ctx = sample.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(canvas, 0, 0, sampleWidth, sampleHeight);
  const { data } = ctx.getImageData(0, 0, sampleWidth, sampleHeight);
  const radians = [];
  for (let i = 0; i <= 24; i++) radians.push((-6 + i * 0.5) * Math.PI / 180);
  let bestAngle = 0;
  let bestScore = -Infinity;
  let baselineScore = 0;
  const centerX = (sampleWidth - 1) / 2;
  const centerY = (sampleHeight - 1) / 2;
  for (const angle of radians) {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const projection = new Float64Array(sampleHeight);
    for (let y = 0; y < sampleHeight; y += 2) {
      for (let x = 0; x < sampleWidth; x += 2) {
        const index = (y * sampleWidth + x) * 4;
        const luminance = (data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114) / 255;
        if (luminance > 0.88) continue;
        const rotatedY = Math.round((y - centerY) * cos + (x - centerX) * sin + centerY);
        if (rotatedY >= 0 && rotatedY < sampleHeight) projection[rotatedY] += 1 - luminance;
      }
    }
    let mean = 0;
    for (const value of projection) mean += value;
    mean /= projection.length;
    let score = 0;
    for (const value of projection) score += (value - mean) ** 2;
    if (Math.abs(angle) < 1e-8) baselineScore = score;
    if (score > bestScore) {
      bestScore = score;
      bestAngle = angle;
    }
  }
  return bestScore > 0 && bestScore > baselineScore * 1.001 ? bestAngle : 0;
}

function rotateCanvas(source, angle) {
  const result = document.createElement('canvas');
  result.width = source.width;
  result.height = source.height;
  const context = result.getContext('2d', { willReadFrequently: true });
  context.fillStyle = '#fff';
  context.fillRect(0, 0, result.width, result.height);
  context.translate(result.width / 2, result.height / 2);
  context.rotate(angle);
  context.drawImage(source, -source.width / 2, -source.height / 2);
  return result;
}

function normalizeContrast(canvas) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const gray = new Uint8Array(canvas.width * canvas.height);
  const histogram = new Uint32Array(256);
  for (let pixel = 0, offset = 0; offset < image.data.length; offset += 4, pixel++) {
    const value = Math.round(image.data[offset] * 0.299 + image.data[offset + 1] * 0.587 + image.data[offset + 2] * 0.114);
    gray[pixel] = value;
    histogram[value]++;
  }
  const total = gray.length;
  function percentile(target) {
    let count = 0;
    for (let i = 0; i < histogram.length; i++) {
      count += histogram[i];
      if (count >= total * target) return i;
    }
    return 255;
  }
  const low = percentile(0.02);
  const high = percentile(0.98);
  const range = Math.max(1, high - low);
  for (let pixel = 0, offset = 0; offset < image.data.length; offset += 4, pixel++) {
    const value = Math.max(0, Math.min(255, Math.round((gray[pixel] - low) * 255 / range)));
    image.data[offset] = value;
    image.data[offset + 1] = value;
    image.data[offset + 2] = value;
    image.data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

function reduceIsolatedNoise(canvas) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const source = image.data;
  const filtered = new Uint8ClampedArray(source);
  const width = canvas.width;
  const height = canvas.height;
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const offset = (y * width + x) * 4;
      const center = source[offset];
      const left = source[offset - 4];
      const right = source[offset + 4];
      const above = source[offset - width * 4];
      const below = source[offset + width * 4];
      const minNeighbor = Math.min(left, right, above, below);
      const maxNeighbor = Math.max(left, right, above, below);
      if (maxNeighbor - minNeighbor <= 42 && Math.abs(center - (left + right + above + below) / 4) >= 56) {
        const average = Math.round((left + right + above + below) / 4);
        filtered[offset] = average;
        filtered[offset + 1] = average;
        filtered[offset + 2] = average;
      }
    }
  }
  image.data.set(filtered);
  context.putImageData(image, 0, 0);
  return canvas;
}

export async function preprocessImage(file, onProgress = () => {}) {
  let image;
  let bitmap;
  let objectUrl;
  try {
    if ('createImageBitmap' in globalThis) {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        image = bitmap;
      } catch {
        image = null;
      }
    }
    if (!image) {
      objectUrl = URL.createObjectURL(file);
      image = new Image();
      image.src = objectUrl;
      await image.decode();
    }
    const width = image.width || image.naturalWidth;
    const height = image.height || image.naturalHeight;
    if (!width || !height || width * height > 120000000) {
      throw new Error('Dimensi foto terlalu besar atau tidak valid untuk diproses dengan aman.');
    }
    onProgress('Mengorientasikan gambar dan meningkatkan resolusi...', 0.08);
    const scaled = canvasFromImage(image);
    onProgress('Menganalisis kemiringan dokumen...', 0.2);
    const angle = findDeskewAngle(scaled);
    onProgress('Meluruskan, menormalkan kontras, dan mengurangi noise...', 0.3);
    const colorCanvas = rotateCanvas(scaled, angle);
    const ocrCanvas = reduceIsolatedNoise(normalizeContrast(rotateCanvas(scaled, angle)));
    return { canvas: ocrCanvas, colorCanvas, width: ocrCanvas.width, height: ocrCanvas.height };
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    bitmap?.close();
  }
}
