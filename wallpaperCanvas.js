const COLORS = {
  deep: '#031e11', green: '#0c5230', gold: '#d4af37', lightGold: '#f3d06b',
  P: '#dbeafe', S: '#fef3c7', SP: '#f3e8ff', OFF: '#ffe4e6', UNKNOWN: '#ffe0d8'
};
const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

function roundedRect(ctx, x, y, width, height, radius, fill, stroke, lineWidth = 1) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.lineWidth = lineWidth; ctx.strokeStyle = stroke; ctx.stroke(); }
}

function drawImageContain(ctx, image, x, y, width, height) {
  const scale = Math.min(width / image.width, height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  ctx.drawImage(image, x + (width - w) / 2, y + (height - h) / 2, w, h);
}

async function loadImage(source) {
  if (!source) return null;
  const image = new Image();
  image.src = source;
  try { await image.decode(); return image; } catch { return null; }
}

export async function renderWallpaper(canvas, record, identity = {}) {
  const ctx = canvas.getContext('2d');
  const width = 1080;
  const height = 1920;
  canvas.width = width;
  canvas.height = height;
  const gradient = ctx.createLinearGradient(0, 0, width * 0.75, height);
  gradient.addColorStop(0, COLORS.green);
  gradient.addColorStop(1, COLORS.deep);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 3;
  ctx.strokeRect(27, 27, width - 54, height - 54);
  ctx.strokeStyle = `${COLORS.lightGold}88`;
  ctx.lineWidth = 1;
  ctx.strokeRect(39, 39, width - 78, height - 78);

  const logo = await loadImage(identity.companyLogo || 'logo-lombok-idjo.svg');
  if (logo) {
    roundedRect(ctx, 474, 58, 132, 132, 66, '#fff');
    ctx.save();
    ctx.beginPath(); ctx.arc(540, 124, 56, 0, Math.PI * 2); ctx.clip();
    drawImageContain(ctx, logo, 490, 74, 100, 100);
    ctx.restore();
    ctx.strokeStyle = COLORS.gold; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(540, 124, 65, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff9e6';
  ctx.font = '600 67px Georgia, serif';
  ctx.fillText('JADWAL KERJA', 540, 257);
  ctx.fillStyle = COLORS.lightGold;
  ctx.font = '600 27px "DM Sans", sans-serif';
  ctx.letterSpacing = '3px';
  ctx.fillText(`ANDAR — ${identity.role || 'WAITER/S'}`, 540, 304);
  ctx.letterSpacing = '0px';
  ctx.fillStyle = '#e2eddc';
  ctx.font = '500 29px "DM Sans", sans-serif';
  ctx.fillText(`${MONTH_NAMES[record.month - 1].toUpperCase()} ${record.year}`, 540, 363);
  ctx.strokeStyle = COLORS.gold; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(320, 391); ctx.lineTo(760, 391); ctx.stroke();

  const stats = record.stats;
  const statItems = [
    [`${stats.workDays}`, 'HARI KERJA'], [`${stats.daysOff}`, 'HARI LIBUR'],
    [`${stats.split}`, 'SHIFT SPLIT'], [`${stats.hours}`, 'JAM KERJA']
  ];
  const cardY = 418;
  const cardWidth = 226;
  const cardGap = 18;
  const cardsStart = (width - (cardWidth * 4 + cardGap * 3)) / 2;
  statItems.forEach(([value, label], index) => {
    const x = cardsStart + index * (cardWidth + cardGap);
    roundedRect(ctx, x, cardY, cardWidth, 95, 14, '#07351f88', COLORS.gold, 2);
    ctx.fillStyle = COLORS.lightGold; ctx.font = '600 37px Georgia, serif';
    ctx.fillText(value, x + cardWidth / 2, cardY + 47);
    ctx.fillStyle = '#d7e4d6'; ctx.font = '600 13px "DM Sans", sans-serif';
    ctx.fillText(label, x + cardWidth / 2, cardY + 75);
  });

  const left = 73;
  const gridWidth = 934;
  const gap = 10;
  const cellWidth = (gridWidth - gap * 6) / 7;
  const headerY = 553;
  const headerHeight = 48;
  const weekdays = ['SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB', 'MIN'];
  weekdays.forEach((day, index) => {
    const x = left + index * (cellWidth + gap);
    roundedRect(ctx, x, headerY, cellWidth, headerHeight, 9, '#092e1d', COLORS.gold, 2);
    ctx.fillStyle = COLORS.lightGold; ctx.font = '700 17px "DM Sans", sans-serif';
    ctx.fillText(day, x + cellWidth / 2, headerY + 30);
  });
  const offset = (new Date(record.year, record.month - 1, 1).getDay() + 6) % 7;
  const totalCells = Math.ceil((offset + record.expectedDays) / 7) * 7;
  const rows = totalCells / 7;
  const cellHeight = Math.min(115, Math.floor(700 / rows));
  const gridY = headerY + headerHeight + 13;
  for (let index = 0; index < totalCells; index++) {
    const date = index - offset + 1;
    if (date < 1 || date > record.expectedDays) continue;
    const col = index % 7;
    const row = Math.floor(index / 7);
    const x = left + col * (cellWidth + gap);
    const y = gridY + row * (cellHeight + gap);
    const shift = record.days.find(item => item.date === date)?.shift || 'UNKNOWN';
    roundedRect(ctx, x, y, cellWidth, cellHeight, 11, COLORS[shift] || COLORS.UNKNOWN, COLORS.lightGold, 1);
    ctx.textAlign = 'left'; ctx.fillStyle = '#25402e'; ctx.font = '600 16px "DM Sans", sans-serif';
    ctx.fillText(String(date).padStart(2, '0'), x + 12, y + 24);
    ctx.textAlign = 'center'; ctx.fillStyle = '#22382b'; ctx.font = `700 ${shift === 'OFF' ? 23 : 29}px "DM Sans", sans-serif`;
    ctx.fillText(shift === 'UNKNOWN' ? '?' : shift, x + cellWidth / 2, y + cellHeight * 0.67);
  }

  const footerY = 1438;
  ctx.strokeStyle = COLORS.gold; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(73, footerY); ctx.lineTo(1007, footerY); ctx.stroke();
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.lightGold; ctx.font = '700 20px "DM Sans", sans-serif';
  ctx.fillText('KETERANGAN SHIFT', 78, footerY + 45);
  const legend = [['P', '08:00 - 16:00'], ['S', '14:00 - 22:00'], ['SP', '10:00 - 14:00'], ['OFF', 'Libur']];
  legend.forEach(([code, time], index) => {
    const y = footerY + 88 + index * 46;
    roundedRect(ctx, 80, y - 22, 42, 30, 7, COLORS[code], COLORS.lightGold, 1);
    ctx.fillStyle = '#203b2a'; ctx.font = '700 14px "DM Sans", sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(code, 101, y - 2);
    ctx.textAlign = 'left'; ctx.fillStyle = '#e2eadf'; ctx.font = '500 16px "DM Sans", sans-serif';
    ctx.fillText(code === 'SP' ? `${time}  &  17:00 - 22:00` : time, 137, y);
  });
  ctx.fillStyle = '#b7c9b8'; ctx.font = 'italic 13px "DM Sans", sans-serif';
  ctx.fillText('* Waktu istirahat mengikuti ketentuan perusahaan.', 80, footerY + 285);

  const profile = await loadImage(identity.profile);
  const avatarX = 790;
  const avatarY = 1586;
  ctx.strokeStyle = COLORS.lightGold; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.arc(avatarX, avatarY, 113, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = COLORS.gold; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(avatarX, avatarY, 123, 0, Math.PI * 2); ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.arc(avatarX, avatarY, 106, 0, Math.PI * 2); ctx.clip();
  if (profile) {
    const size = Math.max(212 / profile.width, 212 / profile.height);
    const w = profile.width * size; const h = profile.height * size;
    ctx.drawImage(profile, avatarX - w / 2, avatarY - h / 2, w, h);
  } else {
    ctx.fillStyle = '#dbe8d9'; ctx.fillRect(avatarX - 106, avatarY - 106, 212, 212);
    ctx.fillStyle = COLORS.green; ctx.font = '700 82px Georgia, serif'; ctx.textAlign = 'center';
    ctx.fillText('A', avatarX, avatarY + 29);
  }
  ctx.restore();
  ctx.textAlign = 'center'; ctx.fillStyle = COLORS.lightGold; ctx.font = '700 26px "DM Sans", sans-serif';
  ctx.fillText('ANDAR', avatarX, avatarY + 160);
  ctx.fillStyle = '#b7c9b8'; ctx.font = '500 14px "DM Sans", sans-serif';
  ctx.fillText(identity.role || 'WAITER/S', avatarX, avatarY + 187);
  ctx.textAlign = 'center'; ctx.fillStyle = '#91aa93'; ctx.font = '500 12px "DM Sans", sans-serif';
  ctx.fillText('LOMBOK IDJO  ·  JADWAL KERJA', 540, 1854);
  return canvas;
}

export async function downloadWallpaper(canvas, filename) {
  const dataUrl = canvas.toDataURL('image/png');
  const binary = atob(dataUrl.split(',')[1]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  const blob = new Blob([bytes], { type: 'image/png' });
  const file = new File([blob], filename, { type: 'image/png' });

  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  const container = canvas.closest('dialog') || document.body;
  container.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}
