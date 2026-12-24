import { beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({ upload:vi.fn(), remove:vi.fn(), insert:vi.fn(), updateSingle:vi.fn(), deleteEq:vi.fn() }));
vi.mock('../supabase', () => ({ supabase: {
  from: () => ({
    insert: mock.insert,
    update: () => ({ eq: () => ({ select: () => ({ single: mock.updateSingle }) }) }),
    delete: () => ({ eq: mock.deleteEq })
  }),
  storage: { from: () => ({ upload:mock.upload, remove:mock.remove }) }
} }));
import { subirDocumentoPostventa } from '../services/postventaDocumentosService';

describe('subida privada de cotizaciones', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.insert.mockResolvedValue({ error:null }); mock.upload.mockResolvedValue({ error:null });
    mock.updateSingle.mockResolvedValue({ data:{id:'ok'}, error:null }); mock.remove.mockResolvedValue({ error:null }); mock.deleteEq.mockResolvedValue({ error:null });
  });
  it('registra el documento antes de subirlo y marca la subida terminada', async () => {
    await subirDocumentoPostventa('ticket-1',new File(['pdf'],'cotizacion.pdf'));
    expect(mock.insert).toHaveBeenCalledOnce(); expect(mock.upload).toHaveBeenCalledOnce(); expect(mock.updateSingle).toHaveBeenCalledOnce();
    expect(mock.insert.mock.invocationCallOrder[0]).toBeLessThan(mock.upload.mock.invocationCallOrder[0]);
    expect(mock.deleteEq).not.toHaveBeenCalled();
  });
  it('no informa éxito si falla Storage y limpia el registro pendiente', async () => {
    mock.upload.mockResolvedValue({ error:new Error('almacenamiento no disponible') });
    await expect(subirDocumentoPostventa('ticket-1',new File(['pdf'],'cotizacion.pdf'))).rejects.toThrow('almacenamiento no disponible');
    expect(mock.deleteEq).toHaveBeenCalledOnce(); expect(mock.updateSingle).not.toHaveBeenCalled();
  });
  it('conserva registro pendiente y avisa si tampoco puede limpiar el archivo', async () => {
    mock.updateSingle.mockResolvedValue({ error:new Error('no se pudo confirmar') });
    mock.remove.mockResolvedValue({ error:new Error('no se pudo limpiar') });
    await expect(subirDocumentoPostventa('ticket-1',new File(['pdf'],'cotizacion.pdf'))).rejects.toThrow('pendiente de revisión');
    expect(mock.deleteEq).not.toHaveBeenCalled();
  });
});
