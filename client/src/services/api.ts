import { edgeCache } from '../utils/edgeCache';

const API_URL = import.meta.env.VITE_API_URL || (
  typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? '/api'
    : 'http://localhost:4000/api'
);

const CACHEABLE_PREFIXES = [
  '/programacion/arauco',
  '/operarios/',
  '/informes',
  '/avisos',
  '/obras',
  '/personal',
  '/operaciones/backlog'
];

function getModulePrefix(endpoint: string): string | null {
  const clean = endpoint.split('?')[0];
  return CACHEABLE_PREFIXES.find((p) => clean.startsWith(p)) || null;
}

class ApiService {
  private getToken(): string | null {
    return localStorage.getItem('token');
  }

  private async request(endpoint: string, options: RequestInit = {}, retries: number = 2): Promise<any> {
    const method = (options.method || 'GET').toUpperCase();
    const cachePrefix = getModulePrefix(endpoint);
    const isCacheableGet = method === 'GET' && Boolean(cachePrefix);

    if (isCacheableGet) {
      const cached = await edgeCache.get(endpoint, false);
      if (cached !== null) {
        return cached;
      }
    }

    const token = this.getToken();
    const headers: Record<string, string> = {
      ...(options.headers as Record<string, string>),
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    if (!(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    try {
      const res = await fetch(`${API_URL}${endpoint}`, {
        ...options,
        headers
      });

      // Blindaje Render: Si la instancia se encuentra despertando (502, 503, 504), reintentar automáticamente
      if ((res.status === 502 || res.status === 503 || res.status === 504) && retries > 0) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        return this.request(endpoint, options, retries - 1);
      }

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        let errorMsg = `Error ${res.status}: ${res.statusText}`;
        if (data?.message && data?.error && data.message !== data.error) {
          errorMsg = `${data.message} (${data.error})`;
        } else if (data?.message) {
          errorMsg = data.message;
        } else if (data?.error) {
          errorMsg = data.error;
        }
        throw new Error(errorMsg);
      }

      if (isCacheableGet) {
        await edgeCache.set(endpoint, data, 180_000); // 3 minutos en IndexedDB del dispositivo
      } else if (method !== 'GET' && cachePrefix) {
        await edgeCache.invalidatePrefix(cachePrefix);
        // Si se modifican operaciones desde Portal Operarios, invalidar también Programación Arauco y viceversa
        if (cachePrefix === '/operarios/') {
          await edgeCache.invalidatePrefix('/programacion/arauco');
        } else if (cachePrefix === '/programacion/arauco') {
          await edgeCache.invalidatePrefix('/operarios/');
          await edgeCache.invalidatePrefix('/informes');
        }
      }

      return data;
    } catch (err: any) {
      // Reintento ante fallos de conexión por suspensión de Render
      if (retries > 0 && (err.name === 'TypeError' || String(err.message).includes('Failed to fetch'))) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        return this.request(endpoint, options, retries - 1);
      }
      // Fallback de borde: si falló la red o Supabase está restringido, intentar devolver copia local de IndexedDB
      if (isCacheableGet) {
        const stale = await edgeCache.get(endpoint, true);
        if (stale !== null) {
          return stale;
        }
      }
      throw err;
    }
  }

  public clearEdgeCache() {
    return edgeCache.clear();
  }

  public presignUpload(mimeType: string, folder: string, hash?: string) {
    return this.request('/storage/presign-upload', {
      method: 'POST',
      body: JSON.stringify({ mimeType, folder, hash })
    }, 0);
  }

  // Auth
  public getAuthStats() {
    return this.request('/auth/stats');
  }

  public register(payload: any) {
    return this.request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  public login(credentials: any) {
    return this.request('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials)
    });
  }

  public resetPassword(payload: { email: string; newPassword: string }) {
    return this.request('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  public getMe() {
    return this.request('/auth/me');
  }

  public getUsers() {
    return this.request('/auth/users');
  }

  // SAP Ingestion & Avisos
  public uploadSapExcel(file: File) {
    const formData = new FormData();
    formData.append('file', file);
    return this.request('/sap/upload', {
      method: 'POST',
      body: formData
    });
  }

  public clearSapData(payload?: { fullReset?: boolean; includeObras?: boolean; includeInformes?: boolean; includePersonal?: boolean }) {
    return this.request('/sap/clear', {
      method: 'POST',
      body: payload ? JSON.stringify(payload) : undefined
    });
  }

  public getAvisosStats() {
    return this.request('/avisos/stats');
  }

  public getRevisiones() {
    return this.request('/avisos/revisiones');
  }

  public getAvisos(params?: Record<string, string>) {
    const query = params ? `?${new URLSearchParams(params).toString()}` : '';
    return this.request(`/avisos${query}`);
  }

  public getAvisoById(id: string) {
    return this.request(`/avisos/${id}`);
  }

  public updateAvisoField(id: string, data: any) {
    return this.request(`/avisos/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    });
  }

  public guardarRelevamiento(id: string, data: any) {
    return this.request(`/avisos/${id}/relevamiento`, {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public deleteAviso(id: string) {
    return this.request(`/avisos/${id}`, {
      method: 'DELETE'
    });
  }

  // Triaje
  public registrarContactoTriaje(avisoId: string, data: any) {
    return this.request(`/triaje/${avisoId}/contacto`, {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public getPlantillaRespuesta(avisoId: string) {
    return this.request(`/triaje/${avisoId}/plantilla-respuesta`);
  }

  // Personal y Programación
  public getPersonal(params?: Record<string, string>) {
    const query = params ? `?${new URLSearchParams(params).toString()}` : '';
    return this.request(`/personal${query}`);
  }

  public createPersonal(data: any) {
    return this.request('/personal', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public bulkCreatePersonal(operarios: any[]) {
    return this.request('/personal/bulk', {
      method: 'POST',
      body: JSON.stringify({ operarios })
    });
  }

  public updatePersonal(id: string, data: any) {
    return this.request(`/personal/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    });
  }

  public deletePersonal(id: string) {
    return this.request(`/personal/${id}`, {
      method: 'DELETE'
    });
  }

  public registrarAusencia(personalId: string, data: any) {
    return this.request(`/personal/${personalId}/ausencias`, {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public eliminarAusencia(id: string) {
    return this.request(`/personal/ausencias/${id}`, {
      method: 'DELETE'
    });
  }

  // Administración y Limpieza
  public cleanDemoData(options?: any) {
    return this.request('/admin/clean-demo', {
      method: 'POST',
      body: JSON.stringify(options || {})
    });
  }

  public getProgramacionSemanal(semana: number, anio: number, rubro?: string) {
    const query = new URLSearchParams({ semana: String(semana), anio: String(anio) });
    if (rubro) query.append('rubro', rubro);
    return this.request(`/programacion?${query.toString()}`);
  }

  public guardarAsignacion(data: any) {
    return this.request('/programacion/asignacion', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public eliminarAsignacion(id: string) {
    return this.request(`/programacion/asignacion/${id}`, {
      method: 'DELETE'
    });
  }

  // Programa Diario Semanal Oficial Arauco (PS432026 / IW37N)
  public getProgramacionArauco(semana: number, anio: number, ptoTbjo: string = '340CRR') {
    return this.request(`/programacion/arauco?semana=${semana}&anio=${anio}&ptoTbjo=${ptoTbjo}`);
  }

  public uploadPSFile(file: File, semana?: number, anio?: number) {
    const formData = new FormData();
    formData.append('file', file);
    if (semana !== undefined) formData.append('semana', String(semana));
    if (anio !== undefined) formData.append('anio', String(anio));
    return this.request('/programacion/arauco/upload', {
      method: 'POST',
      body: formData
    });
  }

  public getDocumentoPSDownloadUrl(semana: number, anio: number, ptoTbjo: string = '340CRR') {
    return `/api/programacion/arauco/documento/download?semana=${semana}&anio=${anio}&ptoTbjo=${encodeURIComponent(ptoTbjo)}`;
  }

  public deleteDocumentoPS(semana: number, anio: number, ptoTbjo: string = '340CRR', limpiarOperaciones: boolean = false) {
    return this.request(`/programacion/arauco/documento?semana=${semana}&anio=${anio}&ptoTbjo=${encodeURIComponent(ptoTbjo)}&limpiarOperaciones=${limpiarOperaciones}`, {
      method: 'DELETE'
    });
  }

  public updateDotacionArauco(data: any) {
    return this.request('/programacion/arauco/dotacion', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public saveOperacionArauco(data: any) {
    return this.request('/programacion/arauco/operacion', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public guardarEvidenciaOperacionArauco(
    id: string,
    data: { estadoEjecucion: string; comentariosEjecucion: string; fotosEjecucion: any[] }
  ) {
    return this.request(`/programacion/arauco/operacion/${id}/evidencia`, {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public syncInformeSemanalArauco(semana: number, anio: number, ptoTbjo: string = '340CRR') {
    return this.request('/programacion/arauco/sync-informe', {
      method: 'POST',
      body: JSON.stringify({ semana, anio, ptoTbjo })
    });
  }

  public getSystemStatus() {
    return this.request('/system/status');
  }

  public removeOperacionArauco(id: string) {
    return this.request(`/programacion/arauco/operacion/${id}`, {
      method: 'DELETE'
    });
  }

  public getBacklogOperaciones(params?: Record<string, string>) {
    const query = params ? `?${new URLSearchParams(params).toString()}` : '';
    return this.request(`/operaciones/backlog${query}`);
  }

  // Obras y Libro Diario
  public getObras() {
    return this.request('/obras');
  }

  public createObra(data: any) {
    return this.request('/obras', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public getLibroDiario(obraId: string) {
    return this.request(`/obras/${obraId}/libro-diario`);
  }

  public createLibroDiario(obraId: string, data: any) {
    return this.request(`/obras/${obraId}/libro-diario`, {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  // Informes CRR
  public getInformes() {
    return this.request('/informes');
  }

  public getInformeById(id: string) {
    return this.request(`/informes/${id}`);
  }

  public createInforme(data: any) {
    return this.request('/informes', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public updateInforme(id: string, data: any) {
    return this.request(`/informes/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    });
  }

  public deleteInforme(id: string) {
    return this.request(`/informes/${id}`, {
      method: 'DELETE'
    });
  }

  public deleteInformesBatch(ids: string[]) {
    return this.request('/informes/delete-batch', {
      method: 'POST',
      body: JSON.stringify({ ids })
    });
  }

  // ==========================================
  // PORTAL OPERARIOS (TERRENO ARAUCO)
  // ==========================================
  public getOperariosInfoSemana(ptoTbjo: string = '340CRR') {
    return this.request(`/operarios/info-semana?ptoTbjo=${encodeURIComponent(ptoTbjo)}`);
  }

  public getOperariosTareas(params: {
    especialidad?: string;
    search?: string;
    semana?: number;
    anio?: number;
    ptoTbjo?: string;
  } = {}) {
    const query = new URLSearchParams();
    if (params.especialidad) query.append('especialidad', params.especialidad);
    if (params.search) query.append('search', params.search);
    if (params.semana) query.append('semana', String(params.semana));
    if (params.anio) query.append('anio', String(params.anio));
    if (params.ptoTbjo) query.append('ptoTbjo', params.ptoTbjo);
    return this.request(`/operarios/tareas?${query.toString()}`);
  }

  public guardarOperarioEvidencia(id: string, data: {
    etapa: 'Antes' | 'Durante' | 'Después';
    fotoUrl: string;
    comentario?: string;
    operarioNombre?: string;
    estadoEjecucion?: string;
  }) {
    return this.request(`/operarios/tareas/${id}/evidencia`, {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public crearOperarioTareaNueva(data: {
    especialidad: 'Civil' | 'Soldador';
    textoOperacion: string;
    ubicacionTecnica?: string;
    numeroOrden?: string;
    operarioNombre: string;
    comentario?: string;
    fotoInicial?: string;
    semana?: number;
    anio?: number;
  }) {
    return this.request('/operarios/tareas/nueva', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  }

  public cambiarCuadrillaTarea(id: string, nuevaEspecialidad: 'civil' | 'soldador', operarioNombre?: string) {
    return this.request(`/operarios/tareas/${id}/cambiar-cuadrilla`, {
      method: 'POST',
      body: JSON.stringify({ nuevaEspecialidad, operarioNombre })
    });
  }

  public getOperariosPersonal(especialidad?: string) {
    const q = especialidad ? `?especialidad=${encodeURIComponent(especialidad)}` : '';
    return this.request(`/operarios/personal${q}`);
  }
}

export const api = new ApiService();
export default api;
