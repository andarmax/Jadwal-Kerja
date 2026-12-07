const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const SHIFTS = {
  P: { name: 'Pagi', hours: '08:00 - 16:00', color: [219, 234, 254] },
  S: { name: 'Siang', hours: '14:00 - 22:00', color: [254, 243, 199] },
  SP: { name: 'Split', hours: '10:00 - 14:00 & 17:00 - 22:00', color: [243, 232, 255] },
  OFF: { name: 'Libur', hours: 'Libur', color: [255, 228, 230] },
  UNKNOWN: { name: 'Perlu verifikasi', hours: 'Belum pasti', color: [255, 224, 216] }
};

function pdfSafeText(value) {
  return String(value ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ');
}

export function exportSchedulePdf(record, identity = {}) {
  const Pdf = globalThis.jspdf?.jsPDF;
  if (!Pdf) throw new Error('jsPDF tidak tersedia. Periksa koneksi internet lalu muat ulang halaman.');
  const pdf = new Pdf({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = pdf.internal.pageSize.getWidth();
  pdf.setFillColor(12, 82, 48);
  pdf.rect(0, 0, pageWidth, 43, 'F');
  pdf.setTextColor(255, 250, 231);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(19);
  pdf.text('JADWAL KERJA', 15, 17);
  pdf.setFontSize(10);
  pdf.text(`ANDAR - ${pdfSafeText(identity.role || 'WAITER/S')}`, 15, 25);
  pdf.setFont('helvetica', 'normal');
  pdf.text(`${MONTHS[record.month - 1]} ${record.year}`, 15, 33);
  if (identity.profile && /^data:image\/(jpeg|png|webp);base64,/i.test(identity.profile)) {
    pdf.addImage(identity.profile, undefined, pageWidth - 37, 7, 25, 25, undefined, 'FAST');
  }

  pdf.setTextColor(27, 52, 35);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.text('RINGKASAN KERJA', 15, 55);
  const statList = [
    ['Hari kerja', record.stats.workDays], ['Hari libur', record.stats.daysOff],
    ['Shift pagi', record.stats.morning], ['Shift siang', record.stats.evening],
    ['Shift split', record.stats.split], ['Estimasi jam kerja', `${record.stats.hours} jam`]
  ];
  statList.forEach(([label, value], index) => {
    const col = index % 3;
    const row = Math.floor(index / 3);
    const x = 15 + col * 61;
    const y = 61 + row * 17;
    pdf.setDrawColor(224, 232, 223);
    pdf.setFillColor(249, 251, 248);
    pdf.roundedRect(x, y, 56, 14, 2, 2, 'FD');
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(105, 121, 108);
    pdf.text(pdfSafeText(label), x + 3, y + 5);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(30, 73, 42);
    pdf.text(pdfSafeText(value), x + 3, y + 11);
  });

  pdf.setFontSize(11);
  pdf.setTextColor(27, 52, 35);
  pdf.setFont('helvetica', 'bold');
  pdf.text('KALENDER SHIFT', 15, 105);
  const left = 15;
  const tableWidth = pageWidth - 30;
  const gap = 0.8;
  const cellWidth = (tableWidth - gap * 6) / 7;
  const headerY = 110;
  const cellHeight = 15;
  const weekDays = ['SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB', 'MIN'];
  weekDays.forEach((day, index) => {
    const x = left + index * (cellWidth + gap);
    pdf.setFillColor(12, 82, 48);
    pdf.roundedRect(x, headerY, cellWidth, 8, 1, 1, 'F');
    pdf.setTextColor(255, 255, 255);
    pdf.setFontSize(6.5);
    pdf.text(day, x + cellWidth / 2, headerY + 5.3, { align: 'center' });
  });
  const offset = (new Date(record.year, record.month - 1, 1).getDay() + 6) % 7;
  const total = Math.ceil((offset + record.expectedDays) / 7) * 7;
  for (let index = 0; index < total; index++) {
    const date = index - offset + 1;
    if (date < 1 || date > record.expectedDays) continue;
    const col = index % 7;
    const row = Math.floor(index / 7);
    const x = left + col * (cellWidth + gap);
    const y = headerY + 10 + row * (cellHeight + gap);
    const shift = record.days.find(item => item.date === date)?.shift || 'UNKNOWN';
    const color = SHIFTS[shift].color;
    pdf.setFillColor(...color);
    pdf.setDrawColor(225, 228, 221);
    pdf.roundedRect(x, y, cellWidth, cellHeight, 1.4, 1.4, 'FD');
    pdf.setTextColor(67, 82, 69);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.text(String(date), x + 2, y + 4);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text(shift === 'UNKNOWN' ? '?' : shift, x + cellWidth - 2, y + 12, { align: 'right' });
  }
  const finalWeekRows = total / 7;
  const legendY = headerY + 12 + finalWeekRows * (cellHeight + gap);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(27, 52, 35);
  pdf.text('RINGKASAN KODE SHIFT', 15, legendY);
  let legendLine = legendY + 6;
  for (const code of ['P', 'S', 'SP', 'OFF']) {
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(34, 65, 42);
    pdf.text(code, 16, legendLine);
    pdf.setFont('helvetica', 'normal');
    pdf.text(`${SHIFTS[code].name}  ·  ${SHIFTS[code].hours}`, 28, legendLine);
    legendLine += 5;
  }
  const validation = record.validation || { status: 'REVIEW', errors: [], warnings: [] };
  const noteY = legendLine + 4;
  pdf.setDrawColor(225, 202, 143);
  pdf.setFillColor(255, 249, 232);
  pdf.roundedRect(15, noteY, pageWidth - 30, 25, 2, 2, 'FD');
  pdf.setFont('helvetica', 'bold');
  pdf.setTextColor(109, 82, 26);
  pdf.setFontSize(8);
  pdf.text(`VALIDASI OCR: ${pdfSafeText(validation.status)}`, 19, noteY + 6);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(7);
  pdf.setTextColor(95, 86, 62);
  const messages = [...(validation.errors || []), ...(validation.warnings || [])];
  const message = messages.length ? messages.join(' ') : `Tidak ada peringatan. Diproses dengan ${record.engine || 'OCR'}.`;
  pdf.text(pdf.splitTextToSize(pdfSafeText(message), pageWidth - 38).slice(0, 2), 19, noteY + 12);
  pdf.setTextColor(130, 143, 132);
  pdf.setFontSize(7);
  pdf.text(`ANDAR SCHEDULE SCANNER  ·  ${new Date().toLocaleDateString('id-ID')}`, 15, 287);
  pdf.save(`Jadwal_ANDAR_${record.year}-${String(record.month).padStart(2, '0')}.pdf`);
}
