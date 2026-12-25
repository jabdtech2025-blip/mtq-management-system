# Panduan Pasang v1.5.2

1. **Salin berkas** dari zip ke folder proyek (timpa berkas lama). Zip ini kumulatif dari v1.4.0, jadi sudah mencakup v1.5.0 dan v1.5.1.
2. **Database** (Supabase → SQL Editor), jalankan berurutan:
   - `supabase/migrations/20261223_bisnis_v150.sql` (lewati bila v1.5.0 sudah dipasang),
   - `supabase/migrations/20261224_v152.sql`.
   Keduanya aman dijalankan ulang.
3. **Commit & push** ke GitHub; Vercel membangun ulang otomatis.
4. **Asisten AI** (bila dipakai): deploy ulang Edge Function `ai-assistant` agar pengetahuan bantuannya ikut diperbarui.

## Setelah dipasang

- **Master Data → Rubrik**: pastikan satu rubrik bertanda *Rubrik bawaan*. Bila belum ada, tekan **Jadikan rubrik bawaan** pada rubrik yang dipakai sebagian besar cabang.
- **Aturan Cabang** yang sudah ada tetap berlaku dan tidak perlu diubah. Bila sebelumnya Anda membuat aturan cabang hanya untuk memilih rubrik (urutan penentu "Nilai total" saja), aturan itu boleh dihapus setelah rubrik bawaan dipilih.
- Cabang tanpa aturan cabang tidak lagi memakai urutan Tajwid > Lagu > Fashahah > Suara. Nilai yang sama di batas kuota atau posisi juara diputuskan dalam sidang pleno.
- **Superadmin → Konten Situs → Halaman Live**: atur latar dan layar pembuka, lalu tekan **Simpan Pengaturan**.
- Halaman **Panduan** di database (mis. /panduan/admin) ditulis dari Konten Situs dan tidak berubah otomatis. Bila ada kalimat yang menyebut Aturan Cabang wajib, sunting di Superadmin → Konten Situs → Halaman.
