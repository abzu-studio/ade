import { type DocumentTemplate, RuleError, newID } from '../core/domain';

export const PLACEHOLDERS = [
  'space.name', 'space.timeZone', 'event.name', 'event.date', 'event.time', 'event.status',
  'event.component', 'event.category', 'person.name', 'person.email', 'period.name',
  'attendance.present', 'attendance.absent', 'attendance.percentage', 'revision.id',
];

export function interpolate(text: string, values: Record<string, string>): string {
  return text.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_m, raw: string) => {
    const key = raw.trim();
    if (!(key in values)) throw new RuleError(`Variable desconocida: ${key}`);
    return values[key];
  });
}

export function defaultTemplate(): DocumentTemplate {
  return {
    id: newID(), name: 'Informe de participación', marginTop: 48, marginBottom: 48, backgroundPDF: null,
    blocks: [
      { id: newID(), type: 'text', text: '{{space.name}}\n{{event.name}}', size: 24 },
      { id: newID(), type: 'columns', left: 'Fecha: {{event.date}}\nHora: {{event.time}}\nZona: {{space.timeZone}}', right: 'Componente: {{event.component}}\nCategoría: {{event.category}}\nEstado: {{event.status}}' },
      { id: newID(), type: 'text', text: 'Porcentaje = presentes / (presentes + ausentes). Se excluyen pendientes, excusados, cancelados, borradores, eventos que no cuentan y personas fuera de la lista. Sin denominador: sin datos.', size: 10 },
      { id: newID(), type: 'participants' },
    ],
  };
}
