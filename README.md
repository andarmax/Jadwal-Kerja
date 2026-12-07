# ANDAR Schedule Scanner

Aplikasi statis client-side untuk membaca jadwal kerja, memeriksa hasil OCR, mengoreksi shift, dan mengekspor kalender ke wallpaper PNG atau PDF. Tidak membutuhkan backend; file aplikasi berada langsung di root agar dapat dipublikasikan sebagai GitHub Pages.

## Menjalankan

Buka `index.html` atau aktifkan GitHub Pages untuk branch `main`, folder `/ (root)`. TailwindCSS, Tesseract.js, jsPDF, dan font dimuat dari CDN sehingga fitur tersebut memerlukan koneksi internet.

## Fitur

- Upload JPG, PNG, atau WEBP maksimal 10 MB.
- Pemrosesan gambar Canvas: orientasi EXIF, upscale, grayscale, normalisasi kontras, pengurangan noise, dan deskew.
- OCR lokal Tesseract.js v5 secara default; Azure AI Vision Read v4.0 opsional melalui pengaturan browser. Jika Azure gagal, aplikasi mencoba Tesseract.js dan menandai hasil agar diverifikasi.
- Untuk tabel Lombok Idjo, kolom nama kiri diperbesar 3× untuk menemukan baris ANDAR, header tanggal diperiksa hingga 31 kolom, dan tiap sel shift dibaca dari crop 4×. Kotak merah polos dikenali sebagai OFF lewat rasio piksel warna asli.
- Pengecekan kalender bulanan menandai tanggal kosong/kode asing agar diverifikasi; setiap tanggal dapat dikoreksi manual. Jam WIB, tanggal hari ini, status shift aktif, serta penanda hari ini pada kalender diperbarui otomatis.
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
