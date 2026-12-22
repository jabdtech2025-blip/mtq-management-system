# Pemasangan v1.5.0 (paket bisnis)

Urutan di bawah aman untuk situs yang sedang berjalan. Langkah 1–3 wajib; langkah 4 hanya bila ingin mengaktifkan Asisten AI.

## 1. Timpa file
Ekstrak zip ke folder repo (struktur folder sama), lalu commit dan push. Vercel memasang otomatis.

## 2. Jalankan migrasi database
Supabase → **SQL Editor** → tempel seluruh isi `supabase/migrations/20261223_bisnis_v150.sql` → **Run**.

Migrasi ini:
- membuat tabel Tautan Demo dan kuota Asisten AI;
- membersihkan teks landing lama yang tersimpan di Konten Situs (Pengelola Platform, tahapan Pendaftaran, kartu bergambar, tombol lama), supaya teks baru tampil. Tagline "E-Scoring Musabaqah", gambar latar hero, dan kontak yang Anda pilih **tetap**.

Aman dijalankan ulang.

## 3. Periksa
- `https://www.mtqsystem.web.id/` — landing baru, tombol **Minta Akses Demo**.
- `https://www.mtqsystem.web.id/harga` — halaman Harga.
- Halaman **Masuk** — tidak ada lagi tombol Coba Mode Demo.
- Superadmin → **Tautan Demo** → **Buat Tautan** → isi nama penerima → tautan otomatis tersalin. Kirim tautan itu lewat WhatsApp.
- Superadmin → **Konten Situs** → Landing Page → **Harga**: harga paket bisa diubah di sini.

## 4. (Opsional) Aktifkan Asisten AI (Gemini)
Tombol asisten hanya muncul setelah langkah ini selesai.

1. Buat kunci di **Google AI Studio** (aistudio.google.com) → *Get API key* → *Create API key*.
2. Pasang fungsi `ai-assistant` (pilih salah satu):
   - **Supabase CLI** (di folder repo):
     ```
     npx supabase login
     npx supabase functions deploy ai-assistant --project-ref ybqejffsyoshdwqycwkh
     ```
   - **Dashboard**: Supabase → Edge Functions → *Deploy a new function* → *Via Editor* → nama `ai-assistant` → buat dua file, `index.ts` dan `knowledge.ts`, isinya disalin dari `supabase/functions/ai-assistant/` → *Deploy*.
3. Supabase → Edge Functions → **Secrets** → tambahkan:
   - `GEMINI_API_KEY` = kunci dari langkah 1
   - `ALLOWED_ORIGINS` = `https://www.mtqsystem.web.id,https://mtqsystem.web.id` (bila sudah ada untuk admin-provision-user, tidak perlu diubah)
   - Opsional: `GEMINI_MODEL` (bawaan `gemini-3.5-flash-lite`), `AI_DAILY_LIMIT_PER_USER` (bawaan 30), `AI_DAILY_LIMIT_TOTAL` (bawaan 400)
4. Masuk sebagai admin, muat ulang halaman: tombol bulat asisten muncul di kanan bawah.

**Catatan privasi (kunci gratis):** di tingkat gratis Gemini API, Google dapat memakai isi permintaan untuk meningkatkan produknya. Karena itu asisten hanya mengirim isi Panduan dan pertanyaan pengguna, tidak mengirim data acara, dan ada peringatan "Jangan mengetik data pribadi peserta" di bawah kotak tanya. Sebaiknya tambahkan satu paragraf di Kebijakan Privasi (Konten Situs → Halaman), misalnya:

> Asisten bantuan di aplikasi memakai layanan Google Gemini. Pertanyaan yang Anda ketik dikirim ke Google untuk dijawab dan tidak disimpan oleh kami. Jangan mengetik data pribadi peserta di kotak asisten.

Bila Panduan di Konten Situs diubah, asisten langsung memakai isi terbaru. Bila file `src/content/helpContent.ts` diubah, jalankan `npm run ai:knowledge` lalu pasang ulang fungsi.

## 5. Video tutorial
1. Rekam suara mengikuti `NASKAH-VIDEO-TUTORIAL.md`, gabungkan dengan video tanpa suara yang disertakan.
2. Unggah ke YouTube (boleh *Tidak publik*).
3. Superadmin → Konten Situs → Landing Page → **Video Tutorial** → tempel tautan pada topiknya → Simpan konten. Kartu video muncul di panel bantuan **?** halaman yang sesuai.
