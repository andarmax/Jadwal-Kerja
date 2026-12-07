const MONTHS = {
  januari: 1, january: 1, jan: 1,
  februari: 2, february: 2, februarii: 2, feb: 2,
  maret: 3, march: 3, mar: 3,
  april: 4, apr: 4,
  mei: 5, may: 5,
  juni: 6, june: 6, jun: 6,
  juli: 7, july: 7, jul: 7,
  agustus: 8, august: 8, agu: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  oktober: 10, october: 10, okt: 10, oct: 10,
  november: 11, nov: 11,
  desember: 12, december: 12, des: 12, dec: 12
};
const VALID_SHIFTS = new Set(['P', 'S', 'SP', 'OFF']);
const CONFUSABLES = { '0': 'O', '4': 'A', '1': 'I', '5': 'S', '8': 'B' };

function normalizedName(value) {
  return String(value).toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[04518]/g, char => CONFUSABLES[char]);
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

function parsePeriod(text) {
  let month = null;
  let year = null;
  const content = String(text || '').toLowerCase();
  for (const [name, number] of Object.entries(MONTHS)) {
    if (new RegExp(`(^|[^a-z])${name}([^a-z]|$)`, 'i').test(content)) {
      month = number;
      break;
    }
  }
  const yearMatch = content.match(/(?:^|[^0-9])(20\d{2})(?:[^0-9]|$)/);
  if (yearMatch) year = Number(yearMatch[1]);
  return { month, year };
}

function detectPeriod(text, filename) {
  const detected = parsePeriod(text);
  const fromFilename = parsePeriod(filename);
  return { month: detected.month || fromFilename.month, year: detected.year || fromFilename.year };
}

function groupRows(words) {
  const measuredHeights = words.map(word => Math.max(1, word.y2 - word.y1)).sort((a, b) => a - b);
  const medianHeight = measuredHeights.length ? measuredHeights[Math.floor(measuredHeights.length / 2)] : 12;
  const tolerance = Math.max(5, medianHeight * 0.65);
  const sorted = [...words].sort((a, b) => (a.y1 + a.y2) / 2 - (b.y1 + b.y2) / 2);
  const rows = [];
  for (const word of sorted) {
    const center = (word.y1 + word.y2) / 2;
    let row = rows.at(-1);
    if (!row || Math.abs(center - row.center) > tolerance) {
      row = { center, words: [] };
      rows.push(row);
    }
    row.words.push(word);
    row.center = row.words.reduce((sum, item) => sum + (item.y1 + item.y2) / 2, 0) / row.words.length;
  }
  return { rows, medianHeight };
}

function dayNumber(text) {
  const token = String(text).trim().replace(/[.,:;|]/g, '');
  if (!/^\d{1,2}$/.test(token)) return null;
  const value = Number(token);
  return value >= 1 && value <= 31 ? value : null;
}

function canonicalShift(text) {
  const token = String(text).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const normalized = token.replace(/0/g, 'O').replace(/5/g, 'S').replace(/1/g, 'I').replace(/8/g, 'B');
  if (normalized === 'P' || normalized === 'S' || normalized === 'SP' || normalized === 'OFF') return normalized;
  if (normalized === '0FF') return 'OFF';
  return null;
}

export function calculateStats(days) {
  const stats = { workDays: 0, daysOff: 0, morning: 0, evening: 0, split: 0, hours: 0 };
  for (const day of days) {
    if (day.shift === 'OFF') stats.daysOff++;
    if (day.shift === 'P') { stats.workDays++; stats.morning++; stats.hours += 8; }
    if (day.shift === 'S') { stats.workDays++; stats.evening++; stats.hours += 8; }
    if (day.shift === 'SP') { stats.workDays++; stats.split++; stats.hours += 9; }
  }
  return stats;
}

export function parseAndValidate(ocr, filename = '') {
  const text = ocr?.text || '';
  const words = (ocr?.words || []).filter(word => word.text && [word.x1, word.y1, word.x2, word.y2].every(Number.isFinite));
  const period = detectPeriod(text, filename);
  const now = new Date();
  const month = period.month || now.getMonth() + 1;
  const year = period.year || now.getFullYear();
  const expectedDays = new Date(year, month, 0).getDate();
  const { rows, medianHeight } = groupRows(words);
  const header = rows.map(row => {
    const dateWords = row.words.map(word => ({ word, date: dayNumber(word.text) })).filter(item => item.date);
    const unique = new Set(dateWords.map(item => item.date));
    return { row, dateWords, count: unique.size };
  }).filter(item => item.count >= 3).sort((a, b) => b.count - a.count)[0];
  const errors = [];
  const warnings = [];
  const manualEdits = [];
  if (!period.month || !period.year) warnings.push('Bulan/tahun tidak terbaca lengkap; periode sementara menggunakan tanggal saat ini.');
  if (!header) errors.push('Baris header tanggal (1–31) tidak terdeteksi dengan cukup jelas.');
  const dateColumns = new Map();
  if (header) {
    for (const item of header.dateWords) {
      const center = (item.word.x1 + item.word.x2) / 2;
      if (!dateColumns.has(item.date)) dateColumns.set(item.date, center);
    }
  }
  const targetCandidates = words.filter(word => levenshtein(normalizedName(word.text), 'ANDAR') <= 1);
  const target = targetCandidates.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0))[0];
  if (!target) errors.push('Nama ANDAR tidak ditemukan pada hasil OCR.');
  const days = [];
  for (let date = 1; date <= expectedDays; date++) {
    const columnX = dateColumns.get(date);
    if (columnX === undefined || !target) {
      days.push({ date, shift: 'UNKNOWN', source: 'ocr', raw: '' });
      continue;
    }
    const centers = [...dateColumns.values()].sort((a, b) => a - b);
    const columnIndex = centers.findIndex(x => x === columnX);
    const leftGap = columnIndex > 0 ? columnX - centers[columnIndex - 1] : Infinity;
    const rightGap = columnIndex < centers.length - 1 ? centers[columnIndex + 1] - columnX : Infinity;
    const columnTolerance = Math.max(12, Math.min(leftGap, rightGap) * 0.49);
    const targetY = (target.y1 + target.y2) / 2;
    const rawCandidates = words.filter(word => {
      const wordY = (word.y1 + word.y2) / 2;
      return word !== target && Math.abs((word.x1 + word.x2) / 2 - columnX) <= columnTolerance &&
        Math.abs(wordY - targetY) <= Math.max(34, medianHeight * 4.5) &&
        Math.abs(wordY - (header?.row.center ?? -10000)) > medianHeight * 1.4;
    }).map(word => ({ word, token: word.text.toUpperCase().replace(/[^A-Z0-9]/g, '') }))
      .filter(item => /^[A-Z]{1,4}$/.test(item.token) || /^(?=.*[A-Z])[A-Z0-9]{2,4}$/.test(item.token))
      .sort((a, b) => (a.word.y1 + a.word.y2) / 2 - (b.word.y1 + b.word.y2) / 2 || a.word.x1 - b.word.x1);
    const candidates = [];
    for (const item of rawCandidates) {
      const centerY = (item.word.y1 + item.word.y2) / 2;
      const previous = candidates.at(-1);
      if (previous && Math.abs(centerY - previous.centerY) <= Math.max(5, medianHeight * 0.6) &&
          item.word.x1 - previous.word.x2 <= Math.max(6, medianHeight * 0.55)) {
        previous.token += item.token;
        previous.word = {
          ...previous.word,
          x1: Math.min(previous.word.x1, item.word.x1),
          x2: Math.max(previous.word.x2, item.word.x2),
          y1: Math.min(previous.word.y1, item.word.y1),
          y2: Math.max(previous.word.y2, item.word.y2)
        };
        previous.centerY = (previous.word.y1 + previous.word.y2) / 2;
      } else {
        candidates.push({ ...item, centerY });
      }
    }
    for (const candidate of candidates) {
      candidate.shift = canonicalShift(candidate.token) ||
        (/^[A-Z0-9]{1,4}$/.test(candidate.token) && !/^\d+$/.test(candidate.token) ? 'UNKNOWN' : null);
    }
    const validCandidates = candidates.filter(item => item.shift);
    validCandidates.sort((a, b) => Math.abs(a.centerY - targetY) - Math.abs(b.centerY - targetY));
    const selected = validCandidates[0];
    days.push({
      date,
      shift: selected?.shift || 'UNKNOWN',
      source: selected?.word.source || 'ocr',
      raw: selected?.token || '',
      confidence: selected?.word.confidence ?? null,
      ...(Number.isFinite(selected?.word.redRatio) ? { redRatio: selected.word.redRatio } : {})
    });
  }
  const invalidDays = days.filter(day => day.shift === 'UNKNOWN');
  for (const day of invalidDays) {
    if (day.raw) warnings.push(`Tanggal ${day.date}: kode "${day.raw}" tidak dikenali. Peringatan OCR. Mohon verifikasi.`);
    else warnings.push(`Tanggal ${day.date}: shift tidak terbaca. Peringatan OCR. Mohon verifikasi.`);
  }
  if (dateColumns.size < expectedDays) errors.push(`Header tanggal tidak lengkap: ditemukan ${dateColumns.size} dari ${expectedDays} tanggal kalender.`);
  if (invalidDays.length) errors.push(`${invalidDays.length} tanggal kosong atau berkode tidak valid; lakukan koreksi manual.`);
  const uniqueDates = new Set([...dateColumns.keys()]);
  if (uniqueDates.size !== expectedDays || Array.from({ length: expectedDays }, (_, index) => index + 1).some(date => !uniqueDates.has(date))) {
    errors.push(`Validasi kalender gagal: ${month}/${year} memerlukan ${expectedDays} tanggal lengkap.`);
  }
  const uniqueErrors = [...new Set(errors)];
  const uniqueWarnings = [...new Set(warnings)];
  return {
    month, year, expectedDays, days, stats: calculateStats(days), rawText: text,
    engine: ocr?.engine || 'OCR',
    validation: {
      status: uniqueErrors.length ? 'ERROR' : uniqueWarnings.length ? 'REVIEW' : 'VALID',
      errors: uniqueErrors, warnings: uniqueWarnings, dateHeaderCount: dateColumns.size,
      detectedName: Boolean(target), manualEdits
    }
  };
}

export const SHIFT_DEFINITIONS = {
  P: { name: 'Pagi', hours: 8, time: '08:00 - 16:00' },
  S: { name: 'Siang', hours: 8, time: '14:00 - 22:00' },
  SP: { name: 'Split', hours: 9, time: '10:00 - 14:00 & 17:00 - 22:00' },
  OFF: { name: 'Libur', hours: 0, time: 'Libur' }
};
