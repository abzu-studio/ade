// PDF documents, a port of macos/Ade/NativePDF.swift: same variables, layout, pages, and footer.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { type DocumentTemplate, type Space, RuleError, require } from '../core/domain';
import { interpolate } from './templates';

export { PLACEHOLDERS, defaultTemplate, interpolate } from './templates';
import { ParticipationIndex, type ReportFilter, denominator, formatPercentage, percentage, validateSpace } from '../core/rules';

export interface DocumentOptions { eventId: string; personId?: string; periodId?: string; revisionId: string }

// Helvetica in a PDF uses WinAnsi; characters outside it become "?", as on the Mac.
const winAnsi = /[^ -~\u00A0-ÿ–—‘’“”•…€\n]/g;
const safe = (s: string) => s.replace(winAnsi, '?');

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const out: string[] = [];
  for (const paragraph of safe(text || ' ').split('\n')) {
    let line = '';
    for (const word of paragraph.split(/(\s+)/)) {
      const next = line + word;
      if (font.widthOfTextAtSize(next, size) <= width || line === '') {
        if (font.widthOfTextAtSize(next, size) <= width) { line = next; continue; }
        // A single word wider than the column is cut by characters.
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) > width && chunk) { out.push(chunk); chunk = ''; }
          chunk += ch;
        }
        line = chunk;
      } else {
        out.push(line.trimEnd());
        line = word.trimStart();
      }
    }
    out.push(line.trimEnd() || ' ');
  }
  return out;
}

type Draw = { kind: 'text'; text: string; x: number; top: number; size: number } | { kind: 'image'; data: Uint8Array; png: boolean; x: number; y: number; w: number; h: number };

function decodeBase64(text: string): Uint8Array {
  const bin = atob(text);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function imageSize(bytes: Uint8Array, png: boolean): Promise<{ w: number; h: number }> {
  const blob = new Blob([bytes as BlobPart], { type: png ? 'image/png' : 'image/jpeg' });
  const bitmap = await createImageBitmap(blob);
  return { w: bitmap.width, h: bitmap.height };
}

export async function generate(space: Space, template: DocumentTemplate, o: DocumentOptions): Promise<Uint8Array> {
  validateSpace(space);
  const event = space.events.find((e) => e.id === o.eventId);
  if (!event) throw new RuleError('Selecciona un evento');
  const person = o.personId ? space.people.find((p) => p.id === o.personId) : undefined;
  const period = o.periodId ? space.periods.find((p) => p.id === o.periodId) : undefined;
  require(!o.personId || (person && event.participantIds.includes(o.personId)), 'La persona debe estar en el evento');
  require(!o.periodId || period, 'Período inexistente');
  const filter: ReportFilter = o.periodId ? { periodId: o.periodId } : { eventId: event.id };
  const index = new ParticipationIndex(space);
  const result = person ? index.participation(person.id, filter) : undefined;
  const values: Record<string, string> = {
    'space.name': space.name, 'space.timeZone': space.timeZone, 'event.name': event.name,
    'event.date': event.date, 'event.time': event.time, 'event.status': event.status,
    'event.component': space.components.find((c) => c.id === event.componentId)?.name ?? '',
    'event.category': space.categories.find((c) => c.id === event.categoryId)?.name ?? '',
    'person.name': person?.name ?? '', 'person.email': person?.email ?? '', 'period.name': period?.name ?? '',
    'attendance.present': result ? String(result.present) : '',
    'attendance.absent': result ? String(result.absent) : '',
    'attendance.percentage': result ? (percentage(result) === null ? 'Sin datos / No data' : formatPercentage(result)) : '',
    'revision.id': o.revisionId,
  };

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const top = template.marginTop;
  const bottom = 792 - template.marginBottom;
  require(top >= 24 && top <= 240 && template.marginBottom >= 40 && template.marginBottom <= 240, 'Márgenes inválidos');
  const pages: Draw[][] = [[]];
  let y = top;
  const newPage = () => { pages.push([]); y = top; };
  const room = (h: number) => { if (y + h > bottom) newPage(); };
  const text = (s: string, size = 11) => {
    for (const line of wrap(s, font, size, 516)) {
      room(size * 1.45);
      pages.at(-1)!.push({ kind: 'text', text: line, x: 48, top: y, size });
      y += size * 1.45;
    }
    y += 10;
  };
  const columns = (left: string, right: string) => {
    const a = wrap(left, font, 11, 248);
    const b = wrap(right, font, 11, 248);
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      room(16);
      if (i < a.length) pages.at(-1)!.push({ kind: 'text', text: a[i], x: 48, top: y, size: 11 });
      if (i < b.length) pages.at(-1)!.push({ kind: 'text', text: b[i], x: 316, top: y, size: 11 });
      y += 16;
    }
    y += 10;
  };
  for (const block of template.blocks) {
    switch (block.type) {
      case 'text': text(interpolate(block.text, values), block.size); break;
      case 'columns': columns(interpolate(block.left, values), interpolate(block.right, values)); break;
      case 'pageBreak': newPage(); break;
      case 'participants':
        text('Participantes / Participants', 15);
        for (const id of person ? [person.id] : event.participantIds) {
          const p = space.people.find((x) => x.id === id);
          if (!p) continue;
          const r = index.participation(id, filter);
          const mark = space.attendance.find((a) => a.eventId === event.id && a.personId === id)?.status ?? 'pending';
          columns(p.name + (p.email ? '\n' + p.email : ''), `${mark} · ${r.present}/${denominator(r)} · ${formatPercentage(r)}`);
        }
        break;
      case 'image': {
        const comma = block.data.indexOf(',');
        if (comma < 0) throw new RuleError('No se pudo leer la imagen');
        const png = block.data.startsWith('data:image/png');
        const bytes = decodeBase64(block.data.slice(comma + 1));
        let size;
        try { size = await imageSize(bytes, png); } catch { throw new RuleError('No se pudo leer la imagen'); }
        const w = Math.min(516, block.width);
        const ratio = size.h / size.w;
        const scale = Math.min(1, (bottom - top) / (w * ratio));
        const width = w * scale;
        const height = w * ratio * scale;
        room(height);
        pages.at(-1)!.push({ kind: 'image', data: bytes, png, x: 48, y: 792 - y - height, w: width, h: height });
        y += height + 10;
        break;
      }
    }
  }

  let background: PDFDocument | null = null;
  if (template.backgroundPDF) {
    try {
      background = await PDFDocument.load(decodeBase64(template.backgroundPDF));
    } catch {
      throw new RuleError('PDF de fondo inválido o protegido');
    }
    require(background.getPageCount() > 0, 'PDF de fondo inválido o protegido');
    while (pages.length < background.getPageCount()) pages.push([]);
  }
  doc.setTitle(template.name);
  doc.setCreator('Adê Web');
  doc.setSubject(`Revision ${o.revisionId}`);
  const backgrounds = background ? await doc.embedPdf(background, background.getPageIndices()) : [];
  const ink = rgb(0.1, 0.1, 0.1);
  for (const [i, draws] of pages.entries()) {
    const page: PDFPage = doc.addPage([612, 792]);
    const bg = backgrounds[Math.min(i, backgrounds.length - 1)];
    if (bg) {
      const s = Math.min(612 / bg.width, 792 / bg.height);
      page.drawPage(bg, { x: (612 - bg.width * s) / 2, y: (792 - bg.height * s) / 2, xScale: s, yScale: s });
    }
    for (const d of draws) {
      if (d.kind === 'text') page.drawText(d.text, { x: d.x, y: 792 - d.top - d.size, size: d.size, font, color: ink });
      else {
        const img = d.png ? await doc.embedPng(d.data) : await doc.embedJpg(d.data);
        page.drawImage(img, { x: d.x, y: d.y, width: d.w, height: d.h });
      }
    }
    page.drawText(safe(`Adê · ${o.revisionId} · ${i + 1} / ${pages.length}`), { x: 48, y: 22, size: 8, font, color: ink });
  }
  return doc.save();
}
