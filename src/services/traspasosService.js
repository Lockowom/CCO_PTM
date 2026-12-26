import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../supabase';
import { exportToExcel } from '../lib/exportExcel';

const SYNC_SPACE = 'default';

export const ESTADOS_TRASPASO = ['PENDIENTE', 'REVISAR', 'ENVIADO'];

export const ESTADO_TRASPASO_META = {
  PENDIENTE: {
    label: 'Pendiente',
    cls: 'bg-amber-50 text-amber-700 border-amber-200',
    dot: 'bg-amber-500'
  },
  REVISAR: {
    label: 'Revisar',
    cls: 'bg-sky-50 text-sky-700 border-sky-200',
    dot: 'bg-sky-500'
  },
  ENVIADO: {
    label: 'Enviado',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500'
  }
};

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

export function lotesOf(it) {
  if (Array.isArray(it?.lotes) && it.lotes.length > 0) return it.lotes;
  return [{ cantidad: it?.cantidad ?? '', partida: it?.partida ?? '', serie: it?.serie ?? '' }];
}

export function totalCantidad(it) {
  return lotesOf(it).reduce((acc, l) => acc + (Number(l.cantidad) || 0), 0);
}

// ── Agrupación por Día / Semana / Carpeta ────────────────────────────────────
function startOfLocalDay(ts) {
  const d = new Date(ts || Date.now());
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function startOfIsoWeek(ts) {
  const d = startOfLocalDay(ts);
  const day = d.getDay(); // 0=Dom..6=Sab
  const diff = day === 0 ? -6 : 1 - day; // Lunes
  d.setDate(d.getDate() + diff);
  return d;
}

function fmtShortDay(d) {
  return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace('.', '');
}

function fmtFullDay(d) {
  const txt = d.toLocaleDateString('es-CL', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
  return txt.charAt(0).toUpperCase() + txt.slice(1);
}

export function groupRecordsByPeriod(records, mode = 'dia', dateField = 'createdAt') {
  const list = Array.isArray(records) ? records : [];
  if (mode === 'carpeta') {
    const map = new Map();
    for (const r of list) {
      const key = (r.folder || '').trim() || 'Sin carpeta';
      if (!map.has(key)) {
        map.set(key, { key, label: key, sublabel: 'Carpeta operativa', sortKey: key, items: [] });
      }
      map.get(key).items.push(r);
    }
    return [...map.values()].sort((a, b) => {
      if (a.key === 'Sin carpeta') return 1;
      if (b.key === 'Sin carpeta') return -1;
      return a.key.localeCompare(b.key, 'es');
    });
  }

  const today = startOfLocalDay(Date.now());
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const thisWeek = startOfIsoWeek(Date.now());
  const lastWeek = new Date(thisWeek);
  lastWeek.setDate(thisWeek.getDate() - 7);

  const map = new Map();
  for (const r of list) {
    const ts = Number(r[dateField] || r.createdAt || Date.now());
    if (mode === 'semana') {
      const ws = startOfIsoWeek(ts);
      const we = new Date(ws);
      we.setDate(ws.getDate() + 6);
      const key = `W-${ws.getFullYear()}-${String(ws.getMonth() + 1).padStart(2, '0')}-${String(ws.getDate()).padStart(2, '0')}`;
      if (!map.has(key)) {
        let label = `Semana del ${fmtShortDay(ws)} al ${fmtShortDay(we)}`;
        if (ws.getTime() === thisWeek.getTime()) label = 'Esta semana';
        else if (ws.getTime() === lastWeek.getTime()) label = 'Semana pasada';
        map.set(key, {
          key,
          label,
          sublabel: `${fmtShortDay(ws)} – ${fmtShortDay(we)} ${we.getFullYear()}`,
          sortKey: ws.getTime(),
          items: []
        });
      }
      map.get(key).items.push(r);
    } else {
      // mode === 'dia'
      const ds = startOfLocalDay(ts);
      const key = `D-${ds.getFullYear()}-${String(ds.getMonth() + 1).padStart(2, '0')}-${String(ds.getDate()).padStart(2, '0')}`;
      if (!map.has(key)) {
        let label = fmtFullDay(ds);
        if (ds.getTime() === today.getTime()) label = 'Hoy';
        else if (ds.getTime() === yesterday.getTime()) label = 'Ayer';
        map.set(key, {
          key,
          label,
          sublabel:
            ds.getTime() === today.getTime() || ds.getTime() === yesterday.getTime()
              ? fmtFullDay(ds)
              : '',
          sortKey: ds.getTime(),
          items: []
        });
      }
      map.get(key).items.push(r);
    }
  }

  return [...map.values()].sort((a, b) => b.sortKey - a.sortKey);
}

// ── Generador de correo (compatible con formato PTM Outlook/Gmail) ──────────
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const fmtVenc = (iso) => {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
};

export function buildTraspasoEmail(rows, moduleType = 'traspasos') {
  const sorted = [...rows].sort((a, b) =>
    String(a.sku || '').localeCompare(String(b.sku || ''), 'es')
  );
  const isTras = moduleType === 'traspasos';

  const erows = sorted.flatMap((r) =>
    lotesOf(r).map((l) => ({
      sku: r.sku,
      descripcion: r.descripcion,
      um: r.um,
      cantidad: l.cantidad,
      partida: l.partida,
      serie: l.serie,
      accion: r.accion
    }))
  );
  const anySerie = erows.some((e) => e.serie);
  const anyPartida = erows.some((e) => e.partida);

  const acciones = [...new Set(sorted.map((r) => r.accion || 'SUMAR'))];
  const accionUnica = !isTras && acciones.length === 1 ? acciones[0] : null;
  const mixedAccion = !isTras && acciones.length > 1;
  const obsList = isTras ? [] : sorted.filter((r) => r.obs);
  const destList = isTras ? [] : sorted.filter((r) => r.destSku);

  const destBits = (r) => {
    const b = [];
    if (r.destPartida) b.push(`Partida: ${r.destPartida}`);
    if (r.destVenc) b.push(`Vence: ${fmtVenc(r.destVenc)}`);
    if (r.destSerie) b.push(`Serie: ${r.destSerie}`);
    return b;
  };

  const dirPairs = [];
  if (isTras) {
    const seen = new Set();
    for (const r of sorted) {
      if (r.origen || r.destino) {
        const k = `${r.origen || ''}||${r.destino || ''}`;
        if (!seen.has(k)) {
          seen.add(k);
          dirPairs.push({ o: r.origen || '', d: r.destino || '' });
        }
      }
    }
  }

  const uniqueCodes = [...new Set(sorted.map((r) => r.sku).filter(Boolean))];
  const codes = uniqueCodes.join(', ');
  const folders = [...new Set(sorted.map((r) => r.folder || ''))];
  const folderName = folders.length === 1 && folders[0] ? folders[0] : '';
  const defBase = isTras ? 'Traspaso de existencias' : 'Ajuste de inventario';
  const base = (sorted.find((r) => r.asunto)?.asunto || defBase).trim();

  let subject;
  if (uniqueCodes.length <= 3) {
    subject = codes && !base.includes(codes) ? `${base} ${codes}` : base;
  } else {
    subject = folderName
      ? `${base} · ${folderName} (${uniqueCodes.length} SKU)`
      : `${base} (${uniqueCodes.length} SKU)`;
  }

  const intro = isTras
    ? 'Favor hacer el siguiente traspaso'
    : accionUnica
      ? `Favor aprobar el siguiente ajuste (${accionUnica === 'SUMAR' ? 'sumar' : 'descontar'} stock)`
      : 'Favor aprobar el siguiente ajuste';

  const headCells = ['CODIGO', 'DESCRIPCION', 'U.M', 'CANTIDAD'];
  if (anyPartida) headCells.push('PARTIDA');
  if (anySerie) headCells.push('SERIE');
  if (mixedAccion) headCells.push('AJUSTE');

  const thead = headCells
    .map(
      (h) => `<th style="background:#404040;color:#fff;padding:6px 12px;text-align:left;">${h}</th>`
    )
    .join('');

  const tbody = erows
    .map((r) => {
      const cells = [
        r.sku,
        r.descripcion,
        r.um,
        r.cantidad,
        ...(anyPartida ? [r.partida || ''] : []),
        ...(anySerie ? [r.serie || ''] : []),
        ...(mixedAccion ? [r.accion || 'SUMAR'] : [])
      ];
      return (
        '<tr>' +
        cells
          .map((c) => `<td style="padding:6px 12px;border-bottom:1px solid #ddd;">${esc(c)}</td>`)
          .join('') +
        '</tr>'
      );
    })
    .join('');

  let dirHtml = '';
  if (dirPairs.length) {
    const thCell = (t) =>
      `<th style="background:#c0504d;color:#fff;border:1px solid #8a3733;padding:6px 16px;text-align:center;font-weight:bold;">${t}</th>`;
    const tdCell = (v) =>
      `<td style="border:1px solid #b0b0b0;padding:6px 16px;text-align:center;">${esc(v)}</td>`;
    const dirRows = dirPairs
      .map((p) => `<tr>${tdCell(p.o || '—')}${tdCell(p.d || '—')}</tr>`)
      .join('');
    dirHtml =
      `<table style="border-collapse:collapse;margin:14px 0 4px;">` +
      `<thead><tr>${thCell('ORIGEN')}${thCell('DESTINO')}</tr></thead>` +
      `<tbody>${dirRows}</tbody></table>`;
  }

  const obsHtml = obsList.length
    ? obsList.map((r) => `<p style="margin:4px 0;color:#444;">${esc(r.obs)}</p>`).join('')
    : '';

  const destHtml = destList.length
    ? destList
        .map((r) => {
          const bits = destBits(r);
          const extra = bits.length ? ` — ${bits.join(' · ')}` : '';
          return `<p style="margin:4px 0;">Ajustar al SKU <b>${esc(r.destSku)}</b> ${esc(r.destDesc || '')}${esc(extra)}</p>`;
        })
        .join('')
    : '';

  const html =
    `<p>Buen Día,</p><p>${intro}</p>` +
    `<table style="border-collapse:collapse;"><thead><tr>${thead}</tr></thead><tbody>${tbody}</tbody></table>` +
    dirHtml +
    obsHtml +
    destHtml +
    `<p>Saludos.</p>`;

  const textRows = erows
    .map((r) => {
      const parts = [r.sku, r.descripcion, r.um, r.cantidad];
      if (anyPartida) parts.push(`Partida: ${r.partida || '-'}`);
      if (anySerie) parts.push(`Serie: ${r.serie || '-'}`);
      if (mixedAccion) parts.push(r.accion || 'SUMAR');
      return `- ${parts.join('  |  ')}`;
    })
    .join('\n');

  const dirText = dirPairs.length
    ? '\n\nORIGEN  →  DESTINO\n' +
      dirPairs.map((p) => `${p.o || '-'}  →  ${p.d || '-'}`).join('\n')
    : '';
  const obsText = obsList.length ? '\n\n' + obsList.map((r) => r.obs).join('\n') : '';
  const destText = destList.length
    ? '\n\n' +
      destList
        .map((r) => {
          const bits = destBits(r);
          return `Ajustar al SKU ${r.destSku} ${r.destDesc || ''}${bits.length ? ' — ' + bits.join(' · ') : ''}`;
        })
        .join('\n')
    : '';

  const text = `Buen Día,\n\n${intro}\n\n${textRows}${dirText}${obsText}${destText}\n\nSaludos.`;

  return { ids: sorted.map((r) => r.id), subject, html, text, module: moduleType };
}

export function exportTraspasosExcel(rows, moduleType = 'traspasos') {
  const isTras = moduleType === 'traspasos';
  const flat = rows.flatMap((r) =>
    lotesOf(r).map((l) => {
      const base = {
        Fecha: r.createdAt ? new Date(r.createdAt).toLocaleString('es-CL') : '',
        Estado: r.estado || 'PENDIENTE',
        Carpeta: r.folder || '',
        SKU: r.sku || '',
        Descripción: r.descripcion || '',
        'U.M': r.um || '',
        Cantidad: Number(l.cantidad) || 0,
        Partida: l.partida || '',
        Serie: l.serie || ''
      };
      if (isTras) {
        return {
          ...base,
          Origen: r.origen || '',
          Destino: r.destino || '',
          Asunto: r.asunto || ''
        };
      }
      return {
        ...base,
        Acción: r.accion || 'SUMAR',
        Observaciones: r.obs || '',
        'SKU Destino': r.destSku || '',
        'Partida Destino': r.destPartida || '',
        Asunto: r.asunto || ''
      };
    })
  );
  exportToExcel({
    rows: flat,
    sheetName: isTras ? 'Traspasos' : 'Ajustes',
    filename: isTras ? 'traspasos_cco' : 'ajustes_cco'
  });
}

// ── Hooks Supabase (tms_emil_sync, tms_emil_catalogo, Postventa Calidad) ────
export function useTraspasosSync() {
  return useQuery({
    queryKey: ['traspasos_sync'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tms_emil_sync')
        .select('rev, data')
        .eq('space', SYNC_SPACE)
        .maybeSingle();
      if (error) throw error;
      const payload = data?.data || {};
      return {
        rev: data?.rev || 0,
        traspasos: Array.isArray(payload.traspasos) ? payload.traspasos : [],
        ajustes: Array.isArray(payload.ajustes) ? payload.ajustes : []
      };
    },
    staleTime: 15_000
  });
}

export function useSaveTraspasosSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ traspasos, ajustes }) => {
      const rev = Date.now();
      const { error } = await supabase
        .from('tms_emil_sync')
        .upsert(
          { space: SYNC_SPACE, rev, data: { traspasos, ajustes } },
          { onConflict: 'space' }
        );
      if (error) throw error;
      return { rev, traspasos, ajustes };
    },
    onSuccess: (next) => {
      qc.setQueryData(['traspasos_sync'], next);
    }
  });
}

export function useTraspasosCatalogo() {
  return useQuery({
    queryKey: ['traspasos_catalogo'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tms_emil_catalogo')
        .select('data')
        .eq('id', 'master')
        .maybeSingle();
      if (error) throw error;
      return Array.isArray(data?.data) ? data.data : [];
    },
    staleTime: 10 * 60_000
  });
}

export function usePostventaCalidadResueltos() {
  return useQuery({
    queryKey: ['postventa_calidad_resueltos_traspaso'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tms_postventa_tickets')
        .select(
          'id, numero, folio_tipo, estado, cliente, equipo_modelo, accion_folio, informe_numero, diagnostico, fecha_cierre, updated_at'
        )
        .in('estado', ['Cerrado', 'Resuelto'])
        .or('accion_folio.not.is.null,informe_numero.not.is.null,folio_tipo.ilike.CAL%')
        .order('updated_at', { ascending: false })
        .limit(40);
      if (error) throw error;
      return data || [];
    },
    staleTime: 30_000
  });
}
