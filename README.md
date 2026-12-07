# ANDAR Schedule Scanner

Aplikasi statis client-side untuk membaca jadwal kerja, memeriksa hasil OCR, mengoreksi shift, dan mengekspor kalender ke wallpaper PNG atau PDF. Tidak membutuhkan backend; file aplikasi berada langsung di root agar dapat dipublikasikan sebagai GitHub Pages.

## Menjalankan

Buka `index.html` atau aktifkan GitHub Pages untuk branch `main`, folder `/ (root)`. TailwindCSS, Tesseract.js, jsPDF, dan font dimuat dari CDN sehingga fitur tersebut memerlukan koneksi internet.

## Fitur

- Upload JPG, PNG, atau WEBP maksimal 10 MB.
- Pemrosesan gambar Canvas: orientasi EXIF, upscale, grayscale, normalisasi kontras, pengurangan noise, dan deskew.
- OCR lokal Tesseract.js v5 secara default; Azure AI Vision Read v4.0 opsional melalui pengaturan browser. Jika Azure gagal, aplikasi mencoba Tesseract.js dan menandai hasil agar diverifikasi.
- Parser tanggal dan nama ANDAR menggunakan bounding box OCR, pengecekan kalender bulanan, peringatan untuk kode shift yang tidak dikenal, dan koreksi manual setiap tanggal.
- Statistik kerja otomatis, arsip bulanan IndexedDB, Backup/Restore JSON, wallpaper Android 1080×1920 PNG, dan PDF A4.
- Foto profil, logo, dan preferensi disimpan lokal di IndexedDB.

## Privasi

Dengan pengaturan default, gambar diproses oleh OCR lokal di browser dan hasil scan tersimpan di IndexedDB pada perangkat tersebut. Bila Azure OCR diaktifkan, gambar jadwal dikirim langsung ke endpoint Azure yang dimasukkan pengguna. Endpoint dan key disimpan lokal di browser, tidak disertakan dalam Backup JSON, dan tidak dienkripsi oleh aplikasi; hindari menyimpan key pada perangkat bersama. Endpoint Azure harus mengizinkan permintaan browser (CORS).

## Kode Shift

| Kode | Shift | Jam |
| --- | --- | --- |
| `P` | Pagi | 08:00–16:00 |
| `S` | Siang | 14:00–22:00 |
| `SP` | Split | 10:00–14:00 dan 17:00–22:00 |
| `OFF` | Libur | 0 jam |

Hasil OCR tetap perlu diverifikasi; tanggal kosong dan kode tidak dikenal akan ditandai sebagai error/peringatan, bukan diasumsikan benar.
