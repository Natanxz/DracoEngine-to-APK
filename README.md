# DracoEngine ke APK dan EXE

Mengubah game yang diekspor dari editor DracoEngine (tombol **Download .zip**) menjadi aplikasi Android (`.apk`) dan Windows (`.exe`).

File .zip dari editor hanya berisi teks game (`_assets.json` dan `_scenes.json`); gambar dan suaranya masih berupa link ke internet. Converter ini **mengunduh semua link itu, memasukkannya ke dalam aplikasi, dan menulis ulang link-nya jadi file lokal**, sehingga game berjalan tanpa internet.

## Cara pakai

**Lewat halaman web** (`docs/index.html`)

1. Buka halaman converter, klik **Pengaturan GitHub**, isi repo dan token (lihat Persiapan).
2. Seret file .zip game ke halaman. Halaman membaca isinya dan menampilkan jumlah link aset yang akan dikemas.
3. Pilih hasil (APK, EXE, atau keduanya) dan arah layar Android, lalu klik **Buat aplikasi**.
4. Halaman mengunggah zip ke `games/`, menjalankan workflow, menampilkan progresnya, lalu memberi tombol unduh. Hasilnya juga ada di tab **Releases** repo.

**Manual (tanpa halaman web)**

1. Taruh zip di folder `games/` (nama: huruf, angka, `.`, `_`, `-`).
2. Tab **Actions**, pilih **Build game (APK / EXE)**, klik **Run workflow**, isi `zip_path` (misalnya `games/my-game.zip`).

## Persiapan satu kali

1. **Push repo ini ke GitHub** (branch `main`).
2. **Token** untuk halaman web: GitHub, Settings, Developer settings, Fine-grained tokens. Akses hanya ke repo ini, izin **Contents** dan **Actions** masing-masing *Read and write*.
3. **Halaman web di GitHub Pages** (opsional): Settings, Pages, Source: **GitHub Actions**. Catatan: GitHub Pages dari repo privat hanya tersedia di paket berbayar. Tanpa itu, halaman tetap bisa dipakai dengan membuka `docs/index.html` langsung di browser, karena semuanya berjalan di sisi browser.
4. **Tanda tangan APK** (disarankan): tambahkan secret `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (opsional `ANDROID_KEY_PASSWORD`). Dengan kunci yang sama di setiap build, pemain bisa memperbarui game tanpa menghapus versi lama. Tanpa secret ini, dipakai kunci sementara dan APK tetap bisa dipasang.

## Yang terjadi saat build

| Tahap | Apa yang dilakukan |
| --- | --- |
| Import assets | `tools/prepare-game.mjs` membaca zip, mengunduh setiap gambar/suara/video (termasuk `url(...)` di dalam style code), mengenali tipe file dari isinya, menghapus duplikat, dan menulis `game.json` dengan link lokal. Gagal unduh dicoba ulang 3 kali. Jika masih ada yang gagal, build berhenti dan mencantumkan link yang mati (kecuali dicentang *allow_missing*). |
| Android (APK) | Membungkus hasilnya dengan Capacitor, memakai ikon game, mode layar penuh, lalu membangun dan menandatangani APK. |
| Windows (EXE) | Membungkus dengan Electron menjadi satu file `.exe` portabel (tanpa installer). |
| Publish release | Mengunggah APK/EXE ke Release `build-<nomor>`. |

Pemutar game di dalam aplikasi adalah kode player DracoEngine asli (`runtime/`), bukan tiruan, jadi perilaku game sama dengan di editor.

## Batasan yang perlu diketahui

- Link yang bukan gambar/suara/video (misalnya halaman web) dibiarkan sebagai link. Itu hanya aktif kalau pemain online.
- Aplikasi Windows belum ditandatangani, jadi SmartScreen bisa memberi peringatan di kali pertama.
- Ikon aplikasi memakai ikon game bila berupa PNG berukuran minimal 256 px; kalau tidak, dipakai ikon bawaan.
- Build Android dan Windows hanya berjalan di GitHub Actions (butuh Android SDK dan Windows). Keduanya sudah dibuktikan membangun game nyata ("Bad Days"): APK berisi semua aset, tanpa link remote, ikon game, dan ditandatangani; EXE terbangun dengan ikon game.
- Yang belum diuji otomatis: menjalankan APK di perangkat/emulator Android dan menjalankan EXE di Windows sungguhan. Shell Electron diuji di Linux (dari folder dan dari `app.asar`, tata letak yang sama dengan EXE): pemutar tampil, aset dan audio tersaji, tombol Exit menutup aplikasi. Jika ada yang aneh di perangkat, lihat log build di tab Actions.

## Struktur

```
docs/                halaman converter (GitHub Pages)
tools/               importer aset + tes (tanpa dependensi npm)
runtime/             player DracoEngine yang dikemas ke dalam aplikasi
shells/android/      pembungkus Capacitor (APK)
shells/electron/     pembungkus Electron (EXE)
games/               zip game yang akan dibangun
.github/workflows/   build.yml, test.yml, pages.yml
```

## Menguji di komputer sendiri

Butuh Node 22 dan Chrome/Chromium.

```
npm test                                         # importer, pemutar offline, halaman web
node tools/prepare-game.mjs game.zip --out out   # hanya tahap impor aset
```

Hasil `out/` bisa dibuka lewat server statis apa saja untuk mencoba game offline.
