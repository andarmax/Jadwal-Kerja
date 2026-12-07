const DB_NAME = 'andar-schedule-scanner';
const DB_VERSION = 1;
let dbPromise;

function openDatabase() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('scans')) {
        const scans = db.createObjectStore('scans', { keyPath: 'id' });
        scans.createIndex('period', ['year', 'month'], { unique: false });
        scans.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error(`IndexedDB tidak dapat dibuka: ${request.error?.message || 'akses ditolak'}`));
    request.onblocked = () => reject(new Error('Database lokal sedang diblokir oleh tab lain. Tutup tab aplikasi lainnya lalu coba lagi.'));
  });
  return dbPromise;
}

async function requestResult(storeName, mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let result;
    let request;
    try { request = action(tx.objectStore(storeName)); }
    catch (error) { reject(error); return; }
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(new Error(request.error?.message || 'Operasi database gagal.'));
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(new Error(tx.error?.message || 'Operasi database gagal.'));
    tx.onabort = () => reject(new Error(tx.error?.message || 'Transaksi database dibatalkan.'));
  });
}

export const storage = {
  async saveScan(scan) {
    const record = { ...scan, id: scan.id || `${scan.year}-${String(scan.month).padStart(2, '0')}-${Date.now()}`, updatedAt: new Date().toISOString() };
    await requestResult('scans', 'readwrite', store => store.put(record));
    return record;
  },
  async getScan(id) {
    return requestResult('scans', 'readonly', store => store.get(id));
  },
  async listScans() {
    const records = await requestResult('scans', 'readonly', store => store.getAll());
    return records.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  },
  async deleteScan(id) {
    await requestResult('scans', 'readwrite', store => store.delete(id));
  },
  async getSetting(key) {
    const item = await requestResult('settings', 'readonly', store => store.get(key));
    return item?.value;
  },
  async setSetting(key, value) {
    await requestResult('settings', 'readwrite', store => store.put({ key, value }));
  },
  async exportBackup() {
    const [scans, settings] = await Promise.all([
      this.listScans(),
      requestResult('settings', 'readonly', store => store.getAll())
    ]);
    return {
      format: 'andar-schedule-scanner',
      version: 1,
      exportedAt: new Date().toISOString(),
      scans,
      settings: settings.filter(item => item.key !== 'azure').map(({ key, value }) => ({ key, value }))
    };
  },
  async restoreBackup(data) {
    if (!data || data.format !== 'andar-schedule-scanner' || data.version !== 1 || !Array.isArray(data.scans) ||
        (data.settings !== undefined && !Array.isArray(data.settings))) {
      throw new Error('Berkas backup tidak valid atau versinya tidak didukung.');
    }
    if (data.scans.length > 500) throw new Error('Backup berisi terlalu banyak catatan (maksimal 500).');
    const validShifts = new Set(['P', 'S', 'SP', 'OFF', 'UNKNOWN']);
    const scanIds = new Set();
    const scanPeriods = new Set();
    for (const scan of data.scans) {
      const expectedDays = scan && Number.isInteger(scan.year) && Number.isInteger(scan.month)
        ? new Date(scan.year, scan.month, 0).getDate() : 0;
      const periodKey = scan ? `${scan.year}-${scan.month}` : '';
      if (!scan || typeof scan.id !== 'string' || !scan.id || scan.id.length > 80 || scanIds.has(scan.id) ||
          scanPeriods.has(periodKey) ||
          !Number.isInteger(scan.year) || !Number.isInteger(scan.month) ||
          scan.year < 1900 || scan.year > 9999 || scan.month < 1 || scan.month > 12 || !Array.isArray(scan.days) ||
          scan.days.length !== expectedDays ||
          scan.days.some(day => !day || !Number.isInteger(day.date) || day.date < 1 || day.date > expectedDays || !validShifts.has(day.shift)) ||
          new Set(scan.days.map(day => day.date)).size !== scan.days.length ||
          Array.from({ length: scan.days.length }, (_, index) => index + 1).some(date => !scan.days.some(day => day.date === date)) ||
          !scan.validation || !['VALID', 'REVIEW', 'ERROR'].includes(scan.validation.status) ||
          !Array.isArray(scan.validation.errors) || !scan.validation.errors.every(message => typeof message === 'string') ||
          !Array.isArray(scan.validation.warnings) || !scan.validation.warnings.every(message => typeof message === 'string')) {
        throw new Error('Backup berisi data jadwal yang tidak valid. Tidak ada data yang diubah.');
      }
      scanIds.add(scan.id);
      scanPeriods.add(periodKey);
      scan.expectedDays = expectedDays;
      scan.days.sort((a, b) => a.date - b.date);
      scan.stats = { workDays: 0, daysOff: 0, morning: 0, evening: 0, split: 0, hours: 0 };
      for (const day of scan.days) {
        if (day.shift === 'OFF') scan.stats.daysOff++;
        if (day.shift === 'P') { scan.stats.workDays++; scan.stats.morning++; scan.stats.hours += 8; }
        if (day.shift === 'S') { scan.stats.workDays++; scan.stats.evening++; scan.stats.hours += 8; }
        if (day.shift === 'SP') { scan.stats.workDays++; scan.stats.split++; scan.stats.hours += 9; }
      }
    }
    for (const item of data.settings || []) {
      if (!item || !['profile', 'companyLogo', 'employeeRole'].includes(item.key)) continue;
      if (['profile', 'companyLogo'].includes(item.key) &&
          (typeof item.value !== 'string' || item.value.length > 16000000 || !/^data:image\/png;base64,/i.test(item.value))) {
        throw new Error('Backup berisi gambar profil atau logo yang tidak valid. Tidak ada data yang diubah.');
      }
      if (item.key === 'employeeRole' && (typeof item.value !== 'string' || item.value.length > 32)) {
        throw new Error('Backup berisi jabatan yang tidak valid. Tidak ada data yang diubah.');
      }
    }
    const db = await openDatabase();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(['scans', 'settings'], 'readwrite');
      const scans = tx.objectStore('scans');
      for (const scan of data.scans) scans.put(scan);
      const settings = tx.objectStore('settings');
      for (const item of data.settings || []) {
        if (item && ['profile', 'companyLogo', 'employeeRole'].includes(item.key)) settings.put(item);
      }
      tx.oncomplete = resolve;
      tx.onerror = () => reject(new Error(tx.error?.message || 'Pemulihan backup gagal.'));
      tx.onabort = () => reject(new Error(tx.error?.message || 'Pemulihan backup dibatalkan.'));
    });
  }
};
