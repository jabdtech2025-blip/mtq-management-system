// Langkah setelah `vite build`:
// 1) Buang folder lampiran AI Studio (public/assets/aistudio/) dari hasil build.
//    AI Studio menyimpan catatan, tangkapan layar, dan arsip kode di folder itu; isi public/ selalu ikut
//    ter-deploy dan bisa diunduh siapa saja, jadi folder ini tidak boleh sampai ke server.
// 2) Salin dist/index.html menjadi dist/404.html. Vercel menyajikan 404.html (status 404) untuk alamat
//    yang tidak cocok dengan rute aplikasi di vercel.json, sehingga mesin pencari tidak mengindeks
//    alamat salah sebagai halaman valid (soft 404), sementara pengguna tetap melihat aplikasi.
import { copyFileSync, existsSync, rmSync } from 'node:fs';

if (!existsSync('dist/index.html')) {
  console.error('dist/index.html tidak ditemukan. Jalankan vite build terlebih dahulu.');
  process.exit(1);
}

const internalDir = 'dist/assets/aistudio';
if (existsSync(internalDir)) {
  rmSync(internalDir, { recursive: true, force: true });
  console.log(`${internalDir} dihapus dari hasil build (lampiran internal AI Studio).`);
}

copyFileSync('dist/index.html', 'dist/404.html');
console.log('dist/404.html dibuat.');
