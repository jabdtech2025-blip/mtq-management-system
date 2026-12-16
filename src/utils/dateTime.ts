/**
 * Helper pemformatan tanggal dan waktu standar Indonesia (WIB - Waktu Indonesia Barat).
 * Standar format: "10 Nov 2026, 20.14 WIB"
 */
export function formatDateTimeWIB(input: string | Date | null | undefined): string {
  if (!input) return '-';
  const date = typeof input === 'string' ? new Date(input) : input;
  if (isNaN(date.getTime())) return '-';

  try {
    const formatter = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });

    const parts = formatter.formatToParts(date);
    let day = '';
    let month = '';
    let year = '';
    let hour = '';
    let minute = '';

    for (const part of parts) {
      if (part.type === 'day') day = part.value;
      else if (part.type === 'month') month = part.value;
      else if (part.type === 'year') year = part.value;
      else if (part.type === 'hour') hour = part.value;
      else if (part.type === 'minute') minute = part.value;
    }

    if (!day || !month || !year) {
      return date.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }) + ' WIB';
    }

    return `${day} ${month} ${year}, ${hour}.${minute} WIB`;
  } catch {
    return date.toLocaleString('id-ID') + ' WIB';
  }
}

/**
 * Menampilkan stempel waktu apa pun secara aman:
 * - ISO dari database ("2026-12-15T07:07:00Z") → "15 Des 2026, 14.07 WIB"
 * - Teks lama "2026-12-15 14:07:00 WIB" (tanpa zona) dibaca sebagai waktu Jakarta (+07:00)
 * - Teks yang sudah terformat (mis. "15 Des 2026, 14.07 WIB") ditampilkan apa adanya.
 */
export function formatTimestampDisplay(value: string | null | undefined): string {
  if (!value) return '-';
  const v = value.trim();
  const m = v.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(WIB)?$/i);
  if (m) return formatDateTimeWIB(`${m[1]}T${m[2]}+07:00`);
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(v)) {
    const formatted = formatDateTimeWIB(v.replace(' ', 'T'));
    return formatted === '-' ? v : formatted;
  }
  return v;
}

/** Waktu sekarang dalam format tampilan WIB lengkap dengan tanggal, mis. "15 Des 2026, 14.07 WIB". */
export function nowWibLabel(): string {
  return formatDateTimeWIB(new Date());
}
