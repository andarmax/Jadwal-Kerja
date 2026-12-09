import { storage } from './storage.js';
import { preprocessImage } from './preprocessor.js';
import { recognizeSchedule } from './ocrEngine.js';
import { calculateStats, parseAndValidate } from './parserAndValidator.js';
import { renderWallpaper, downloadWallpaper } from './wallpaperCanvas.js';
import { exportSchedulePdf } from './pdfExporter.js';

const $ = selector => document.querySelector(selector);
const elements = {
  scheduleInput: $('#scheduleInput'), dropzone: $('#dropzone'), scanButton: $('#scanButton'),
  progressWrap: $('#progressWrap'), progressBar: $('#progressBar'), progressMessage: $('#progressMessage'),
  progressPercent: $('#progressPercent'), appError: $('#appError'), sourcePreview: $('#sourcePreview'),
  sourceName: $('#sourceName'), sourceSize: $('#sourceSize'), uploadPreview: $('#uploadPreview'),
  results: $('#results'), resultPeriod: $('#resultPeriod'), resultStatus: $('#resultStatus'),
  validationNotice: $('#validationNotice'), statsGrid: $('#statsGrid'), calendarGrid: $('#calendarGrid'),
  historyList: $('#historyList'), historyCount: $('#historyCount'), profileAvatar: $('#profileAvatar'),
  companyLogoThumb: $('#companyLogoThumb'), employeeRole: $('#employeeRole'), profileInput: $('#profileInput'),
  logoInput: $('#logoInput'), restoreInput: $('#restoreInput'), shiftDialog: $('#shiftDialog'),
  shiftForm: $('#shiftForm'), shiftDialogTitle: $('#shiftDialogTitle'), settingsDialog: $('#settingsDialog'),
  wallpaperDialog: $('#wallpaperDialog'), wallpaperCanvas: $('#wallpaperCanvas'),
  liveClock: $('#liveClock'), liveDate: $('#liveDate'), todayShift: $('#todayShift')
};
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const WEEKDAYS = ['SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB', 'MIN'];
let selectedFile = null;
let currentRecord = null;
let editDate = null;
let identity = { profile: null, companyLogo: null, role: 'WAITER/S' };
let azureConfig = { enabled: false, endpoint: '', key: '' };
let savingPromise = Promise.resolve();
let lastWibDateKey = '';
let latestProgress = 0;

function getWibDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  return Object.fromEntries(parts.map(part => [part.type, part.value]));
}

function updateLiveClock() {
  const now = new Date();
  const timeParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(now);
  const values = Object.fromEntries(timeParts.map(part => [part.type, part.value]));
  elements.liveClock.textContent = `${values.hour}:${values.minute}:${values.second} WIB`;
  const localizedDate = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  }).format(now);
  elements.liveDate.textContent = localizedDate.replace(/^\p{L}/u, letter => letter.toLocaleUpperCase('id-ID'));
  const dateParts = getWibDateParts(now);
  const dateKey = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
  if (dateKey !== lastWibDateKey) {
    lastWibDateKey = dateKey;
    if (currentRecord) renderResults();
  }
  updateTodayShift();
}

function updateTodayShift() {
  if (!elements.todayShift) return;
  const setStatus = (text, className) => {
    if (elements.todayShift.textContent !== text) elements.todayShift.textContent = text;
    if (elements.todayShift.className !== className) elements.todayShift.className = className;
  };
  if (!currentRecord) {
    setStatus('Jadwal hari ini belum dibuka', 'today-shift');
    return;
  }
  const today = getWibDateParts();
  if (Number(today.year) !== currentRecord.year || Number(today.month) !== currentRecord.month) {
    setStatus('Jadwal hari ini tidak ada di bulan aktif', 'today-shift');
    return;
  }
  const day = currentRecord.days.find(item => item.date === Number(today.day));
  if (!day || day.shift === 'UNKNOWN') {
    setStatus('Shift hari ini: perlu verifikasi', 'today-shift today-shift-review');
    return;
  }
  const shifts = {
    P: 'P (08:00–16:00)',
    S: 'S (14:00–22:00)',
    SP: 'SP (10:00–14:00, 17:00–22:00)'
  };
  if (day.shift === 'OFF') {
    setStatus('Hari Ini: Libur (OFF)', 'today-shift today-shift-off');
  } else {
    setStatus(`Shift Hari Ini: ${shifts[day.shift]}`, 'today-shift today-shift-work');
  }
}

function showError(message) {
  elements.appError.textContent = message;
  elements.appError.hidden = false;
}

function clearError() {
  elements.appError.textContent = '';
  elements.appError.hidden = true;
}

function setProgress(message, fraction) {
  if (Number.isFinite(fraction)) latestProgress = Math.max(latestProgress, Math.min(1, fraction));
  const percent = Math.round(latestProgress * 100);
  elements.progressWrap.hidden = false;
  elements.progressMessage.textContent = message;
  elements.progressPercent.textContent = `${percent}%`;
  elements.progressBar.style.width = `${percent}%`;
}

function validateImage(file, { maxBytes = 10 * 1024 * 1024 } = {}) {
  const accepted = new Set(['image/jpeg', 'image/png', 'image/webp']);
  if (!file || !accepted.has(file.type)) throw new Error('Gunakan gambar JPG, PNG, atau WEBP saja.');
  if (file.size > maxBytes) throw new Error('Ukuran gambar melebihi batas 10 MB.');
}

function imageToPngDataUrl(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      const ratio = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/png'));
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('File gambar tidak dapat dibuka.'));
    };
    image.src = url;
  });
}

function updatePrivacyLabel() {
  const copy = document.querySelector('.micro-copy');
  copy.textContent = azureConfig.enabled ? 'Gambar dikirim langsung ke endpoint Azure pilihan Anda' : 'Pemrosesan lokal dengan Tesseract OCR';
  document.querySelector('.privacy-chip').textContent = azureConfig.enabled ? 'Azure OCR · gambar dikirim ke Azure' : '100% diproses di perangkat';
}

function setSelectedFile(file) {
  validateImage(file);
  selectedFile = file;
  const url = URL.createObjectURL(file);
  elements.sourcePreview.src = url;
  elements.sourcePreview.onload = () => URL.revokeObjectURL(url);
  elements.sourceName.textContent = file.name;
  elements.sourceSize.textContent = `${(file.size / 1024 / 1024).toFixed(2)} MB`;
  elements.uploadPreview.hidden = false;
  elements.dropzone.hidden = true;
  elements.scanButton.disabled = false;
  clearError();
}

function updateValidationAfterEdit() {
  const invalidDays = currentRecord.days.filter(day => !['P', 'S', 'SP', 'OFF'].includes(day.shift));
  const structuralErrors = currentRecord.validation.errors.filter(error => !error.includes('tanggal kosong atau berkode tidak valid'));
  currentRecord.validation.errors = [...structuralErrors];
  if (invalidDays.length) currentRecord.validation.errors.push(`${invalidDays.length} tanggal kosong atau berkode tidak valid; lakukan koreksi manual.`);
  currentRecord.validation.warnings = currentRecord.validation.warnings.filter(warning => !/^Tanggal \d+:/.test(warning));
  for (const day of invalidDays) currentRecord.validation.warnings.push(`Tanggal ${day.date}: shift belum diverifikasi. Peringatan OCR. Mohon verifikasi.`);
  currentRecord.validation.status = currentRecord.validation.errors.length ? 'ERROR' :
    currentRecord.validation.warnings.length ? 'REVIEW' : 'VALID';
  currentRecord.stats = calculateStats(currentRecord.days);
}

function statusLabel(status) {
  if (status === 'VALID') return ['status-valid', '✓ JADWAL VALID'];
  if (status === 'ERROR') return ['status-error', '! ERROR · VERIFIKASI'];
  return ['status-review', '! PERLU DITINJAU'];
}

function renderResults() {
  if (!currentRecord) {
    elements.results.hidden = true;
    updateTodayShift();
    return;
  }
  elements.results.hidden = false;
  elements.resultPeriod.textContent = `${MONTHS[currentRecord.month - 1]} ${currentRecord.year} · ${currentRecord.engine || 'OCR'}`;
  const [statusClass, label] = statusLabel(currentRecord.validation.status);
  elements.resultStatus.className = `result-status ${statusClass}`;
  elements.resultStatus.textContent = label;
  const messages = [...currentRecord.validation.errors, ...currentRecord.validation.warnings];
  elements.validationNotice.hidden = messages.length === 0;
  elements.validationNotice.textContent = messages.length ? messages.join(' ') : 'Semua tanggal dan kode shift telah lolos validasi.';
  updateTodayShift();

  const stats = [
    ['Hari kerja', currentRecord.stats.workDays, 'hari'],
    ['Hari libur', currentRecord.stats.daysOff, 'hari'],
    ['Shift pagi', currentRecord.stats.morning, 'kali'],
    ['Shift siang', currentRecord.stats.evening, 'kali'],
    ['Shift split', currentRecord.stats.split, 'kali'],
    ['Estimasi jam kerja', currentRecord.stats.hours, 'jam']
  ];
  elements.statsGrid.replaceChildren(...stats.map(([labelText, value, unit]) => {
    const card = document.createElement('div');
    card.className = 'stat-card';
    const labelElement = document.createElement('small');
    labelElement.textContent = labelText;
    const valueElement = document.createElement('strong');
    valueElement.textContent = value;
    const unitElement = document.createElement('em');
    unitElement.textContent = unit;
    card.append(labelElement, valueElement, unitElement);
    return card;
  }));
  const offset = (new Date(currentRecord.year, currentRecord.month - 1, 1).getDay() + 6) % 7;
  const dayCards = WEEKDAYS.map(labelText => {
    const labelElement = document.createElement('div');
    labelElement.className = 'calendar-day-label';
    labelElement.textContent = labelText;
    return labelElement;
  });
  for (let blank = 0; blank < offset; blank++) {
    const empty = document.createElement('div');
    empty.className = 'day-card empty';
    dayCards.push(empty);
  }
  const today = getWibDateParts();
  for (const [index, day] of currentRecord.days.entries()) {
    const card = document.createElement('button');
    card.type = 'button';
    const isToday = Number(today.year) === currentRecord.year && Number(today.month) === currentRecord.month && Number(today.day) === day.date;
    card.className = `day-card shift-${day.shift.toLowerCase()}${day.source === 'manual' ? ' is-manual' : ''}${isToday ? ' is-today' : ''}`;
    card.style.animationDelay = `${index * 20}ms`;
    card.setAttribute('aria-label', `Tanggal ${day.date}${isToday ? ', hari ini' : ''}, shift ${day.shift}, klik untuk mengubah`);
    const number = document.createElement('span');
    number.className = 'day-num';
    number.textContent = String(day.date).padStart(2, '0');
    const code = document.createElement('span');
    code.className = 'day-code';
    code.textContent = day.shift === 'UNKNOWN' ? '?' : day.shift;
    card.append(number, code);
    card.addEventListener('click', () => openShiftEditor(day));
    dayCards.push(card);
  }
  elements.calendarGrid.replaceChildren(...dayCards);
  updateTodayShift();
}

async function persistCurrentRecord() {
  if (!currentRecord) return;
  const id = currentRecord.id || `${currentRecord.year}-${String(currentRecord.month).padStart(2, '0')}`;
  currentRecord.id = id;
  savingPromise = savingPromise.then(() => storage.saveScan(currentRecord));
  await savingPromise;
  await renderHistory();
}

async function renderHistory() {
  const scans = await storage.listScans();
  elements.historyCount.textContent = `${scans.length} tersimpan`;
  if (!scans.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Hasil scan yang Anda simpan akan muncul di sini.';
    elements.historyList.replaceChildren(empty);
    return;
  }
  const fragment = document.createDocumentFragment();
  for (const scan of scans) {
    const item = document.createElement('div');
    item.className = 'history-item';
    const date = document.createElement('div');
    date.className = 'history-date';
    const title = document.createElement('strong');
    title.textContent = `${MONTHS[scan.month - 1]} ${scan.year}`;
    const detail = document.createElement('small');
    detail.textContent = `${scan.stats.workDays} hari kerja · ${scan.stats.hours} jam · ${scan.validation.status}`;
    date.append(title, detail);
    const open = document.createElement('button');
    open.className = 'button button-outline';
    open.type = 'button';
    open.textContent = 'Buka';
    open.addEventListener('click', () => loadRecord(scan.id).catch(error => showError(error.message)));
    const remove = document.createElement('button');
    remove.className = 'icon-button';
    remove.type = 'button';
    remove.setAttribute('aria-label', `Hapus ${title.textContent}`);
    remove.textContent = '×';
    remove.addEventListener('click', async () => {
      if (!confirm(`Hapus jadwal ${title.textContent} dari riwayat perangkat ini?`)) return;
      try {
        await storage.deleteScan(scan.id);
        if (currentRecord?.id === scan.id) {
          currentRecord = null;
          renderResults();
        }
        await renderHistory();
      } catch (error) {
        showError(error.message || 'Jadwal tidak dapat dihapus dari penyimpanan lokal.');
      }
    });
    item.append(date, open, remove);
    fragment.append(item);
  }
  elements.historyList.replaceChildren(fragment);
}

async function loadRecord(id) {
  const record = await storage.getScan(id);
  if (!record) throw new Error('Jadwal tidak ditemukan di IndexedDB.');
  currentRecord = record;
  renderResults();
  elements.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function openShiftEditor(day) {
  editDate = day.date;
  elements.shiftDialogTitle.textContent = `Tanggal ${day.date}`;
  const choice = elements.shiftForm.querySelector(`input[name="shift"][value="${day.shift}"]`);
  const defaultChoice = elements.shiftForm.querySelector('input[name="shift"][value="UNKNOWN"]');
  (choice || defaultChoice).checked = true;
  elements.shiftDialog.showModal();
}

async function handleScan() {
  if (!selectedFile) return;
  clearError();
  latestProgress = 0;
  elements.scanButton.disabled = true;
  try {
    setProgress('Memuat gambar...', 0.02);
    const processed = await preprocessImage(selectedFile, (message, fraction) => setProgress(message, fraction));
    setProgress('Memulai pembacaan OCR...', 0.33);
    const ocrResult = await recognizeSchedule(processed, azureConfig, (message, fraction) => setProgress(message, fraction));
    currentRecord = parseAndValidate(ocrResult, selectedFile.name);
    currentRecord.engine = ocrResult.engine;
    currentRecord.validation.warnings.push(...(ocrResult.warnings || []));
    currentRecord.filename = selectedFile.name;
    currentRecord.createdAt = new Date().toISOString();
    updateValidationAfterEdit();
    renderResults();
    await persistCurrentRecord();
    setProgress('Pemindaian selesai.', 1);
    elements.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    showError(error instanceof Error ? error.message : 'Terjadi kesalahan saat memindai jadwal.');
    elements.progressWrap.hidden = true;
  } finally {
    elements.scanButton.disabled = false;
  }
}

async function loadIdentity() {
  identity.profile = await storage.getSetting('profile') || null;
  identity.companyLogo = await storage.getSetting('companyLogo') || null;
  identity.role = await storage.getSetting('employeeRole') || 'WAITER/S';
  elements.employeeRole.value = identity.role;
  if (identity.profile) {
    const image = document.createElement('img');
    image.src = identity.profile;
    image.alt = 'Foto profil';
    elements.profileAvatar.replaceChildren(image);
  }
  if (identity.companyLogo) {
    const image = document.createElement('img');
    image.src = identity.companyLogo;
    image.alt = 'Logo perusahaan';
    elements.companyLogoThumb.replaceChildren(image);
  }
}

async function saveIdentityImage(file, settingKey, preview) {
  try {
    validateImage(file);
    const dataUrl = await imageToPngDataUrl(file);
    await storage.setSetting(settingKey, dataUrl);
    identity[settingKey === 'profile' ? 'profile' : 'companyLogo'] = dataUrl;
    const image = document.createElement('img');
    image.src = dataUrl;
    image.alt = settingKey === 'profile' ? 'Foto profil' : 'Logo perusahaan';
    preview.replaceChildren(image);
    clearError();
  } catch (error) {
    showError(error.message);
  }
}

async function loadSettings() {
  const saved = await storage.getSetting('azure');
  if (saved) azureConfig = { ...azureConfig, ...saved };
  $('#azureEnabled').checked = azureConfig.enabled;
  $('#azureEndpoint').value = azureConfig.endpoint;
  $('#azureKey').value = azureConfig.key;
  updatePrivacyLabel();
}

async function exportBackup() {
  const backup = await storage.exportBackup();
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = `andar-schedule-backup-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
}

async function restoreBackup(file) {
  if (!file || file.size > 50 * 1024 * 1024) throw new Error('Berkas backup tidak boleh lebih dari 50 MB.');
  const data = JSON.parse(await file.text());
  await storage.restoreBackup(data);
  await loadIdentity();
  await renderHistory();
  clearError();
}

elements.scheduleInput.addEventListener('change', event => {
  const [file] = event.target.files;
  if (!file) return;
  try { setSelectedFile(file); } catch (error) { showError(error.message); event.target.value = ''; }
});
elements.dropzone.addEventListener('dragover', event => { event.preventDefault(); elements.dropzone.classList.add('drag-over'); });
elements.dropzone.addEventListener('dragleave', () => elements.dropzone.classList.remove('drag-over'));
elements.dropzone.addEventListener('drop', event => {
  event.preventDefault();
  elements.dropzone.classList.remove('drag-over');
  const [file] = event.dataTransfer.files;
  if (!file) return;
  try { setSelectedFile(file); } catch (error) { showError(error.message); }
});
elements.scanButton.addEventListener('click', handleScan);
$('#removeImage').addEventListener('click', () => {
  selectedFile = null;
  elements.scheduleInput.value = '';
  elements.sourcePreview.removeAttribute('src');
  elements.uploadPreview.hidden = true;
  elements.dropzone.hidden = false;
  elements.scanButton.disabled = true;
  elements.progressWrap.hidden = true;
});
elements.profileInput.addEventListener('change', event => {
  if (event.target.files[0]) saveIdentityImage(event.target.files[0], 'profile', elements.profileAvatar);
  event.target.value = '';
});
elements.logoInput.addEventListener('change', event => {
  if (event.target.files[0]) saveIdentityImage(event.target.files[0], 'companyLogo', elements.companyLogoThumb);
  event.target.value = '';
});
elements.employeeRole.addEventListener('change', async () => {
  identity.role = elements.employeeRole.value.trim() || 'WAITER/S';
  elements.employeeRole.value = identity.role;
  try { await storage.setSetting('employeeRole', identity.role); }
  catch (error) { showError(error.message || 'Jabatan tidak dapat disimpan di penyimpanan lokal.'); }
});
elements.shiftForm.addEventListener('submit', async event => {
  if (event.submitter?.value !== 'save') return;
  event.preventDefault();
  const selected = elements.shiftForm.querySelector('input[name="shift"]:checked');
  if (!selected || !currentRecord || !editDate) return;
  const day = currentRecord.days.find(item => item.date === editDate);
  day.shift = selected.value;
  day.source = 'manual';
  day.raw = '';
  delete day.redRatio;
  currentRecord.validation.manualEdits = [...new Set([...(currentRecord.validation.manualEdits || []), editDate])];
  updateValidationAfterEdit();
  renderResults();
  elements.shiftDialog.close();
  try { await persistCurrentRecord(); }
  catch (error) { showError(error.message || 'Koreksi tidak dapat disimpan ke riwayat lokal.'); }
});
$('#settingsOpen').addEventListener('click', () => elements.settingsDialog.showModal());
$('#settingsForm').addEventListener('submit', async event => {
  if (event.submitter?.value !== 'save') return;
  event.preventDefault();
  azureConfig = {
    enabled: $('#azureEnabled').checked,
    endpoint: $('#azureEndpoint').value.trim().replace(/\/+$/, ''),
    key: $('#azureKey').value.trim()
  };
  if (azureConfig.enabled && (!azureConfig.endpoint || !azureConfig.key)) {
    showError('Isi endpoint dan key Azure sebelum mengaktifkan Azure OCR.');
    return;
  }
  try {
    await storage.setSetting('azure', azureConfig);
    updatePrivacyLabel();
    elements.settingsDialog.close();
    clearError();
  } catch (error) {
    showError(error.message || 'Pengaturan Azure tidak dapat disimpan.');
  }
});
$('#backupButton').addEventListener('click', () => exportBackup().catch(error => showError(error.message)));
elements.restoreInput.addEventListener('change', async event => {
  try {
    await restoreBackup(event.target.files[0]);
    alert('Backup berhasil dipulihkan ke IndexedDB perangkat ini.');
  } catch (error) {
    showError(error instanceof Error ? error.message : 'Berkas backup tidak dapat dipulihkan.');
  } finally {
    event.target.value = '';
  }
});
$('#pdfButton').addEventListener('click', () => {
  try { exportSchedulePdf(currentRecord, identity); } catch (error) { showError(error.message); }
});
$('#wallpaperButton').addEventListener('click', async () => {
  try {
    await renderWallpaper(elements.wallpaperCanvas, currentRecord, identity);
    elements.wallpaperDialog.showModal();
  } catch (error) { showError(error.message); }
});
$('#downloadWallpaper').addEventListener('click', async event => {
  event.preventDefault();
  if (!currentRecord) return;
  try {
    await downloadWallpaper(elements.wallpaperCanvas, `Jadwal_ANDAR_${currentRecord.year}-${String(currentRecord.month).padStart(2, '0')}.png`);
  } catch (error) {
    showError(error.message || 'Gagal mengunduh wallpaper PNG.');
  }
});

async function initialize() {
  try {
    await loadIdentity();
    await loadSettings();
    await renderHistory();
  } catch (error) {
    showError(error.message || 'Penyimpanan lokal tidak tersedia. Periksa pengaturan browser.');
  }
}

updateLiveClock();
setInterval(updateLiveClock, 1000);
initialize();
