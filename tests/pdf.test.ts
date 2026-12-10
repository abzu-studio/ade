import { describe, expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { inflateSync } from 'node:zlib';
import type { Space } from '../src/core/domain';
import { defaultTemplate, generate, interpolate } from '../src/web/pdf';

const space: Space = {
  id: 'space', name: 'Prueba Adê', timeZone: 'America/Puerto_Rico',
  people: [{ id: 'ana', name: 'Ana Pérez', email: '', active: true, notes: '' }, { id: 'bea', name: 'Beatriz', email: '', active: true, notes: '' }],
  components: [{ id: 'service', name: 'Servicio' }], categories: [], groups: [], memberships: [], periods: [],
  events: [{ id: 'event', name: 'Feria de salud', date: '2026-03-10', time: '09:00', componentId: 'service', categoryId: null, status: 'scheduled', capacity: 3, countsForAttendance: true, participantIds: ['ana', 'bea'], notes: '' }],
  attendance: [{ id: 'a1', eventId: 'event', personId: 'ana', status: 'present', notes: '' }], volunteering: [], volunteers: [], templates: [],
};
const text = async (bytes: Uint8Array) => {
  // Content streams are Flate-compressed; inflate every stream and join the hex/text operands.
  const raw = Buffer.from(bytes).toString('latin1');
  let out = '';
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) {
    try { out += inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { /* not flate */ }
  }
  return out.replace(/<([0-9A-Fa-f]+)>/g, (_s, h: string) => Buffer.from(h, 'hex').toString('latin1'));
};

describe('PDF', () => {
  it('prints real data and the revision', async () => {
    const bytes = await generate(space, defaultTemplate(), { eventId: 'event', personId: 'ana', revisionId: 'rev-123' });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBeGreaterThanOrEqual(1);
    const s = await text(bytes);
    expect(s).toContain('Ana P');
    expect(s).toContain('rev-123');
    expect(s).not.toContain('Beatriz');
  });
  it('flows long columns over pages and keeps an explicit break', async () => {
    const tpl = defaultTemplate();
    tpl.blocks = [
      { id: 'c', type: 'columns', left: 'Texto largo áéíóú y palabras sin pérdida.\n'.repeat(180), right: 'Columna derecha.\n'.repeat(220) },
      { id: 'b', type: 'pageBreak' },
      { id: 't', type: 'text', text: 'FINAL ÚNICO', size: 18 },
    ];
    const bytes = await generate(space, tpl, { eventId: 'event', revisionId: 'r' });
    expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(4);
    const bg = defaultTemplate();
    bg.backgroundPDF = Buffer.from(bytes).toString('base64');
    expect((await PDFDocument.load(await generate(space, bg, { eventId: 'event', revisionId: 'r' }))).getPageCount()).toBeGreaterThanOrEqual(5);
  });
  it('rejects unknown variables', () => expect(() => interpolate('{{unknown.value}}', {})).toThrow());
});
