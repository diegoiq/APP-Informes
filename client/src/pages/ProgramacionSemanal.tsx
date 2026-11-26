import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../services/api';
import { compressAndUploadImage } from '../services/imageCompressor';
import {
  CalendarDays,
  UploadCloud,
  RefreshCw,
  Plus,
  Trash2,
  Printer,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  Search,
  Building,
  Wrench,
  Save,
  Camera,
  MessageSquarePlus,
  FileText,
  ExternalLink,
  X,
  Upload,
  Sparkles,
  Database,
  Server,
  Download,
  FileSpreadsheet,
  AlertTriangle,
  Terminal
} from 'lucide-react';

const DIAS = [
  { key: 'mi', label: 'Miércoles', short: 'Mi', dayIndex: 0 },
  { key: 'ju', label: 'Jueves', short: 'Ju', dayIndex: 1 },
  { key: 'vi', label: 'Viernes', short: 'Vi', dayIndex: 2 },
  { key: 'sa', label: 'Sábado', short: 'Sa', dayIndex: 3 },
  { key: 'dom', label: 'Domingo', short: 'Do', dayIndex: 4 },
  { key: 'lu', label: 'Lunes', short: 'Lu', dayIndex: 5 },
  { key: 'ma', label: 'Martes', short: 'Ma', dayIndex: 6 }
];

interface FotoEvidenciaItem {
  url: string;
  etapa?: string;
  comentario: string;
  fecha?: string;
}

export const ProgramacionSemanal: React.FC = () => {
  const navigate = useNavigate();
  const [semana, setSemana] = useState<number>(() => {
    const saved = localStorage.getItem('ps_semana_activa');
    return saved ? parseInt(saved, 10) || 44 : 44;
  });
  const [anio, setAnio] = useState<number>(() => {
    const saved = localStorage.getItem('ps_anio_activo');
    return saved ? parseInt(saved, 10) || 2026 : 2026;
  });
  const [ptoTbjo] = useState('340CRR');
  const [data, setData] = useState<any | null>(null);
  const [sysStatus, setSysStatus] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [isTableDragging, setIsTableDragging] = useState(false);
  const [uploadSuccess, setUploadSuccess] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [syncingInforme, setSyncingInforme] = useState(false);
  const [showDeleteDocModal, setShowDeleteDocModal] = useState(false);
  const [deletingDoc, setDeletingDoc] = useState(false);
  const [uploadDebugLogs, setUploadDebugLogs] = useState<string[] | null>(null);
  const [showDebugModal, setShowDebugModal] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const formatBytes = (bytes?: number) => {
    if (!bytes || bytes <= 0) return '0 KB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  // Modal para agregar operación desde Backlog IW37N
  const [showAddModal, setShowAddModal] = useState(false);
  const [backlogOps, setBacklogOps] = useState<any[]>([]);
  const [searchBacklog, setSearchBacklog] = useState('');
  const [loadingBacklog, setLoadingBacklog] = useState(false);

  // Modal por línea del PS para subir fotos y comentarios hacia el Informe de la Semana
  const [selectedOpEvidencia, setSelectedOpEvidencia] = useState<any | null>(null);
  const [estadoEjecucion, setEstadoEjecucion] = useState('En Ejecución');
  const [comentariosEjecucion, setComentariosEjecucion] = useState('');
  const [fotosEjecucion, setFotosEjecucion] = useState<FotoEvidenciaItem[]>([]);
  const [savingEvidencia, setSavingEvidencia] = useState(false);

  // Edición rápida de dotación
  const [editDotacion, setEditDotacion] = useState(false);
  const [dotacionForm, setDotacionForm] = useState({
    opMiercoles: 4,
    opJueves: 6,
    opViernes: 8,
    opSabado: 0,
    opDomingo: 0,
    opLunes: 9,
    opMartes: 9,
    horasJornada: 7
  });

  const loadProgramacion = async () => {
    setLoading(true);
    try {
      const [res, statusRes] = await Promise.all([
        api.getProgramacionArauco(semana, anio, ptoTbjo),
        api.getSystemStatus().catch(() => null)
      ]);
      setData(res);
      if (statusRes) setSysStatus(statusRes);
      if (res.dotacion) {
        setDotacionForm({
          opMiercoles: res.dotacion.opMiercoles,
          opJueves: res.dotacion.opJueves,
          opViernes: res.dotacion.opViernes,
          opSabado: res.dotacion.opSabado,
          opDomingo: res.dotacion.opDomingo,
          opLunes: res.dotacion.opLunes,
          opMartes: res.dotacion.opMartes,
          horasJornada: res.dotacion.horasJornada || 7
        });
      }
    } catch (err: any) {
      console.error('Error al cargar programación Arauco:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    localStorage.setItem('ps_semana_activa', String(semana));
    localStorage.setItem('ps_anio_activo', String(anio));
    loadProgramacion();
  }, [semana, anio, ptoTbjo]);

  // Disparador seguro del selector de archivos (resetea el valor para permitir volver a elegir el mismo archivo)
  const triggerFileInput = () => {
    if (uploading) return;
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  // Subida de archivo PS...xlsm para la semana seleccionada
  const handleFileUpload = async (file: File) => {
    if (uploading) return;
    const ext = file.name.toLowerCase();
    if (!ext.endsWith('.xlsm') && !ext.endsWith('.xlsx') && !ext.endsWith('.xls')) {
      alert('Por favor arrastra o selecciona un archivo Excel de Programa Semanal (.xlsm o .xlsx)');
      return;
    }

    console.log('Subiendo archivo PS:', file.name, file.size, 'bytes. Semana:', semana, 'Año:', anio);
    setUploading(true);
    setUploadSuccess(null);
    setUploadError(null);
    try {
      const res = await api.uploadPSFile(file, semana, anio);
      const targetSem = res.summary?.semana || semana;
      const targetAn = res.summary?.anio || anio;
      const opsCount = res.summary?.totalOperaciones ?? 0;
      const opsGuardadas = res.summary?.operacionesGuardadasOk ?? opsCount;
      const opsErr = res.summary?.operacionesGuardadasErr ?? 0;
      const hhCount = res.summary?.hhProgramadas ?? 0;

      if (res.summary?.debugLogs && Array.isArray(res.summary.debugLogs)) {
        setUploadDebugLogs(res.summary.debugLogs);
      }

      setUploadSuccess(
        `Documento "${file.name}" importado en PS${targetSem}${targetAn}: ${opsCount} operaciones detectadas (${opsGuardadas} guardadas en BD | ${hhCount} HH).`
      );

      // Si se detectaron 0 operaciones o hubo errores de guardado, abrir diagnóstico automáticamente
      if (opsCount === 0 || opsErr > 0) {
        setShowDebugModal(true);
      }

      if (targetSem !== semana || targetAn !== anio) {
        setSemana(targetSem);
        setAnio(targetAn);
      } else {
        await loadProgramacion();
      }
      setTimeout(() => setUploadSuccess(null), 12000);
    } catch (err: any) {
      console.error('Error al subir PS:', err);
      const msg = err.response?.data?.message || err.message || 'Error al importar archivo de programación';
      setUploadError(msg);
      alert(`Error al cargar ${file.name}: ${msg}`);
      setTimeout(() => setUploadError(null), 15000);
    } finally {
      setUploading(false);
      setIsDragging(false);
      setIsTableDragging(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  // Eliminación del documento oficial de la PS para liberar almacenamiento en Render
  const handleDeleteDocumento = async (limpiarOps: boolean = false) => {
    setDeletingDoc(true);
    try {
      const res = await api.deleteDocumentoPS(semana, anio, ptoTbjo, limpiarOps);
      setUploadSuccess(res.message || `Documento de PS${semana}${anio} eliminado para liberar espacio en Render.`);
      setShowDeleteDocModal(false);
      await loadProgramacion();
      setTimeout(() => setUploadSuccess(null), 6000);
    } catch (err: any) {
      alert(err.message || 'Error al eliminar documento');
    } finally {
      setDeletingDoc(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  };

  // Guardar cambio de dotación
  const handleSaveDotacion = async () => {
    try {
      await api.updateDotacionArauco({
        semana,
        anio,
        ptoTbjo,
        ...dotacionForm
      });
      setEditDotacion(false);
      await loadProgramacion();
    } catch (err: any) {
      alert(err.message || 'Error al guardar dotación');
    }
  };

  // Guardar horas diarias de una operación
  const handleSaveOperacionHours = async (op: any, diaKey: string, horas: number) => {
    try {
      const payload = {
        id: op.id,
        semanaProg: semana,
        anioProg: anio,
        hhMiercoles: diaKey === 'mi' ? horas : op.hhMiercoles,
        hhJueves: diaKey === 'ju' ? horas : op.hhJueves,
        hhViernes: diaKey === 'vi' ? horas : op.hhViernes,
        hhSabado: diaKey === 'sa' ? horas : op.hhSabado,
        hhDomingo: diaKey === 'dom' ? horas : op.hhDomingo,
        hhLunes: diaKey === 'lu' ? horas : op.hhLunes,
        hhMartes: diaKey === 'ma' ? horas : op.hhMartes
      };

      await api.saveOperacionArauco(payload);
      await loadProgramacion();
    } catch (err: any) {
      console.error(err);
    }
  };

  // Quitar operación de la semana
  const handleRemoveOp = async (opId: string) => {
    if (!confirm('¿Quitar esta operación del programa semanal y devolver al backlog?')) return;
    try {
      await api.removeOperacionArauco(opId);
      await loadProgramacion();
    } catch (err: any) {
      alert(err.message || 'Error al remover operación');
    }
  };

  // Parsear fotos de una operación (sin duplicados por URL)
  const parseOpFotos = (op: any): FotoEvidenciaItem[] => {
    if (!op?.fotosEjecucion) return [];
    try {
      const parsed = JSON.parse(op.fotosEjecucion);
      if (Array.isArray(parsed)) {
        const seen = new Set<string>();
        const result: FotoEvidenciaItem[] = [];
        for (const item of parsed) {
          const url = typeof item === 'string' ? item : item?.url;
          if (!url || seen.has(url)) continue;
          seen.add(url);
          result.push(
            typeof item === 'string'
              ? { url: item, etapa: 'Comentario', comentario: '' }
              : {
                  url: item.url,
                  etapa: 'Comentario',
                  comentario: item.comentario || '',
                  fecha: item.fecha
                }
          );
        }
        return result;
      }
    } catch {
      // ignore
    }
    return [];
  };

  // Abrir modal de fotos y comentarios para una línea del PS
  const openEvidenciaModal = (op: any) => {
    setSelectedOpEvidencia(op);
    setEstadoEjecucion(op.estadoEjecucion || 'En Ejecución');
    setComentariosEjecucion(op.comentariosEjecucion || '');
    setFotosEjecucion(parseOpFotos(op));
  };

  // Subir fotos comprimidas a Base64 dentro del modal de la línea del PS (evitando duplicados y sobrecarga)
  const handleLinePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const compressedBase64 = await compressAndUploadImage(file, 'operaciones', 1024, 1024, 100 * 1024);
        if (compressedBase64) {
          setFotosEjecucion((prev) => {
            if (prev.some((f) => f.url === compressedBase64)) return prev;
            return [
              ...prev,
              {
                url: compressedBase64,
                etapa: 'Comentario',
                comentario: '',
                fecha: new Date().toISOString()
              }
            ];
          });
        }
      } catch (err) {
        console.error('Error procesando imagen de evidencia:', err);
      }
    }
    e.target.value = '';
  };

  const handleSaveEvidencia = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOpEvidencia) return;
    setSavingEvidencia(true);
    try {
      // Optimizar cualquier foto pendiente antes de enviar (asegurar máximo 100 KB por foto)
      const fotosOptimizadas = await Promise.all(
        fotosEjecucion.map(async (item) => {
          if (item.url && item.url.startsWith('data:image/') && item.url.length > 130000) {
            try {
              const comp = await compressAndUploadImage(item.url, 'operaciones', 1024, 1024, 100 * 1024);
              return { ...item, url: comp };
            } catch {
              return item;
            }
          }
          return item;
        })
      );

      const res = await api.guardarEvidenciaOperacionArauco(selectedOpEvidencia.id, {
        estadoEjecucion,
        comentariosEjecucion,
        fotosEjecucion: fotosOptimizadas
      });
      setUploadSuccess(res.message);
      setSelectedOpEvidencia(null);
      await loadProgramacion();
      setTimeout(() => setUploadSuccess(null), 5000);
    } catch (err: any) {
      alert(err.message || 'Error al guardar fotos y comentarios de la línea');
    } finally {
      setSavingEvidencia(false);
    }
  };

  // Sincronizar manualmente el Informe Semanal del PS en curso
  const handleSyncInformeSemanal = async () => {
    setSyncingInforme(true);
    try {
      const res = await api.syncInformeSemanalArauco(semana, anio, ptoTbjo);
      setUploadSuccess(res.message);
      await loadProgramacion();
      setTimeout(() => setUploadSuccess(null), 5000);
    } catch (err: any) {
      alert(err.message || 'Error al sincronizar el informe semanal');
    } finally {
      setSyncingInforme(false);
    }
  };

  // Buscar backlog para modal
  const openBacklogModal = async () => {
    setShowAddModal(true);
    setLoadingBacklog(true);
    try {
      const ops = await api.getBacklogOperaciones({
        sinSemana: 'true',
        ptoTbjo,
        search: searchBacklog
      });
      setBacklogOps(ops);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingBacklog(false);
    }
  };

  const handleSearchBacklog = async (q: string) => {
    setSearchBacklog(q);
    setLoadingBacklog(true);
    try {
      const ops = await api.getBacklogOperaciones({
        sinSemana: 'true',
        ptoTbjo,
        search: q
      });
      setBacklogOps(ops);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingBacklog(false);
    }
  };

  const handleAddOpFromBacklog = async (op: any) => {
    try {
      await api.saveOperacionArauco({
        id: op.id,
        semanaProg: semana,
        anioProg: anio,
        hhMiercoles: op.horasEstimadas || 7
      });
      setShowAddModal(false);
      await loadProgramacion();
    } catch (err: any) {
      alert(err.message || 'Error al agregar operación');
    }
  };

  // Fechas del período (calculadas para el Miércoles a Martes)
  const getPeriodoFechas = () => {
    if (!data?.dotacion?.fechaInicio) return '';
    const fIni = new Date(data.dotacion.fechaInicio);
    const fFin = new Date(data.dotacion.fechaFin);
    return `${fIni.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })} al ${fFin.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })}`;
  };

  // Obtener fecha exacta para cada día del ciclo (Miércoles a Martes)
  const getFechaDia = (dayIndex: number) => {
    let baseDate: Date;
    if (data?.dotacion?.fechaInicio) {
      const raw = data.dotacion.fechaInicio;
      if (typeof raw === 'string') {
        const parts = raw.split('T')[0].split('-');
        if (parts.length === 3) {
          baseDate = new Date(Date.UTC(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10)));
        } else {
          baseDate = new Date(raw);
        }
      } else {
        baseDate = new Date(raw);
      }
    } else {
      // Cálculo de respaldo para el miércoles de la semana 'semana'
      const jan4 = new Date(Date.UTC(anio, 0, 4));
      const dayOfWeekJan4 = jan4.getUTCDay() || 7;
      const primerLunes = new Date(jan4.getTime() - (dayOfWeekJan4 - 1) * 86400000);
      baseDate = new Date(primerLunes.getTime() + ((semana - 1) * 7 + 2) * 86400000);
    }

    const target = new Date(baseDate.getTime() + dayIndex * 86400000);
    const diaNum = target.getUTCDate().toString().padStart(2, '0');
    const mesNum = (target.getUTCMonth() + 1).toString().padStart(2, '0');
    const anioNum = target.getUTCFullYear();

    return {
      diaNum,
      mesNum,
      fechaCorta: `${diaNum}/${mesNum}`, // ej: "11/11"
      fechaCompleta: `${diaNum}/${mesNum}/${anioNum}` // ej: "11/11/2026"
    };
  };

  const codigoPSActual = `PS${semana}${anio} ${ptoTbjo}`;
  const opsConEvidenciaCount = (data?.operaciones || []).filter(
    (op: any) =>
      (op.comentariosEjecucion && op.comentariosEjecucion.trim() !== '') ||
      parseOpFotos(op).length > 0 ||
      (op.estadoEjecucion && op.estadoEjecucion !== 'Pendiente')
  ).length;
  const totalFotosSemana = (data?.operaciones || []).reduce(
    (acc: number, op: any) => acc + parseOpFotos(op).length,
    0
  );

  return (
    <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-8 space-y-5 sm:space-y-6">
      
      {/* Input Único Global para Subida de Planillas PS */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsm,.xlsx,.xls,application/vnd.ms-excel.sheet.macroEnabled.12,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFileUpload(file);
        }}
        className="hidden"
      />

      {/* Overlay Modal de Carga en Pantalla Completa */}
      {uploading && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 p-6 sm:p-8 rounded-2xl shadow-2xl flex flex-col items-center gap-4 max-w-sm text-center">
            <RefreshCw className="w-12 h-12 text-sky-400 animate-spin" />
            <div>
              <h3 className="font-extrabold text-base sm:text-lg text-white">
                Procesando Programa Semanal
              </h3>
              <p className="text-xs text-slate-300 mt-1">
                Leyendo archivo y guardando operaciones en el servidor para <strong>PS{semana}{anio}</strong>...
              </p>
            </div>
            <div className="text-[11px] text-sky-300 bg-sky-950/60 border border-sky-800 px-3 py-1.5 rounded-lg animate-pulse">
              Espere unos segundos por favor...
            </div>
          </div>
        </div>
      )}

      {/* Encabezado Oficial Arauco Responsivo */}
      <div className="bg-slate-900 text-white rounded-2xl p-4 sm:p-6 shadow-xl border border-slate-800">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sky-400 text-[11px] sm:text-xs font-bold uppercase tracking-wider flex-wrap">
              <Building className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="break-words">PC01 Planta Celulosa Puerto Esperanza | Mantenimiento Industrial</span>
            </div>
            <h1 className="text-lg sm:text-2xl lg:text-3xl font-extrabold text-white tracking-tight mt-1.5 break-words">
              Programa Diario Semanal — <span className="text-sky-400">{codigoPSActual}</span>
            </h1>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs text-slate-300 mt-2">
              <span>Puesto Ejecutor: <strong className="text-sky-300">{ptoTbjo}</strong></span>
              <span className="hidden sm:inline">•</span>
              <span>Grupo Planificación: <strong className="text-sky-300">{data?.dotacion?.grupoPlanif || 'TA1'}</strong></span>
              <span className="hidden sm:inline">•</span>
              <span>Período Oficial: <strong className="text-emerald-300">{getPeriodoFechas() || 'Ciclo Miércoles a Martes'}</strong></span>
            </div>
          </div>

          {/* Selectores de Semana y Botones de Acción */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 shrink-0">
            <div className="flex items-center bg-slate-800 border border-slate-700 rounded-xl p-1 text-xs font-bold">
              <button
                type="button"
                onClick={() => setSemana((s) => Math.max(1, s - 1))}
                className="p-1.5 hover:bg-slate-700 rounded-lg transition cursor-pointer"
                title="Semana anterior"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={semana}
                onChange={(e) => setSemana(Number(e.target.value))}
                className="bg-slate-800 text-sky-300 font-extrabold px-2 py-1 rounded-lg focus:outline-none cursor-pointer text-xs"
                title="Seleccionar semana del Programa Semanal"
              >
                {Array.from({ length: 52 }, (_, i) => i + 1).map((semNum) => {
                  const semInfo = (data?.semanasDisponibles || []).find(
                    (s: any) => s.semana === semNum && s.anio === anio
                  );
                  const hasDoc = Boolean(semInfo?.archivoNombre);
                  const isCurrent = semNum === semana;
                  const currentHasDoc = isCurrent && Boolean(data?.dotacion?.archivoNombre);
                  const showDoc = hasDoc || currentHasDoc;
                  return (
                    <option key={semNum} value={semNum}>
                      PS{semNum}{anio} (Sem. {semNum}){showDoc ? ' 📎 Doc' : semInfo ? ' ✓' : ''}
                    </option>
                  );
                })}
              </select>
              <button
                type="button"
                onClick={() => setSemana((s) => Math.min(52, s + 1))}
                className="p-1.5 hover:bg-slate-700 rounded-lg transition cursor-pointer"
                title="Semana siguiente"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold transition shadow-sm cursor-pointer"
            >
              <Printer className="w-4 h-4 text-sky-400" />
              <span className="hidden sm:inline">Imprimir Planilla</span>
            </button>

            <button
              type="button"
              onClick={loadProgramacion}
              className="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition cursor-pointer"
              title="Actualizar datos"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Acceso rápido a semanas PS cargadas */}
        {data?.semanasDisponibles && data.semanasDisponibles.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-800 flex items-center gap-2 flex-wrap text-[11px]">
            <span className="text-slate-400 font-semibold">Semanas PS en servidor:</span>
            {data.semanasDisponibles.map((s: any) => {
              const active = s.semana === semana && s.anio === anio;
              const hasDoc = Boolean(s.archivoNombre || (active && data?.dotacion?.archivoNombre));
              return (
                <button
                  key={`${s.semana}-${s.anio}`}
                  type="button"
                  onClick={() => {
                    setSemana(s.semana);
                    setAnio(s.anio);
                  }}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                    active
                      ? 'bg-sky-500 text-white shadow-sm ring-1 ring-white/30'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700 border border-slate-700'
                  }`}
                  title={hasDoc ? `PS${s.semana}${s.anio}: Documento cargado (${s.archivoNombre || 'Excel guardado'})` : `PS${s.semana}${s.anio}`}
                >
                  <span>PS{s.semana}{s.anio}</span>
                  {hasDoc && <span className="text-[10px] text-emerald-400">📎</span>}
                </button>
              );
            })}
          </div>
        )}

        {/* Notificación de carga o guardado exitoso / error */}
        {uploadSuccess && (
          <div className="mt-4 p-3 bg-emerald-950 border border-emerald-700 rounded-xl text-xs text-emerald-200 flex items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{uploadSuccess}</span>
            </div>
            <button
              type="button"
              onClick={() => setUploadSuccess(null)}
              className="text-emerald-400 hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {uploadError && (
          <div className="mt-4 p-3 bg-red-950 border border-red-700 rounded-xl text-xs text-red-200 flex items-center justify-between gap-2 shadow-sm">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              <span>{uploadError}</span>
            </div>
            <button
              type="button"
              onClick={() => setUploadError(null)}
              className="text-red-400 hover:text-white p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {uploading && (
          <div className="mt-4 p-3 bg-sky-950 border border-sky-700 rounded-xl text-xs text-sky-200 flex items-center gap-2 animate-pulse">
            <RefreshCw className="w-4 h-4 text-sky-400 animate-spin shrink-0" />
            <span>Cargando y procesando archivo PS{semana}{anio} 340CRR... Espere un momento.</span>
          </div>
        )}
      </div>

      {/* BARRA DE INFORME SEMANAL EN CURSO (AUTO-ARMADO) + ESTADO DE RENDER Y ESPACIOS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Tarjeta Informe Semanal en Curso */}
        <div className="lg:col-span-2 bg-gradient-to-r from-sky-950 via-slate-900 to-slate-900 text-white rounded-2xl p-4 sm:p-5 border border-sky-800/60 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-extrabold uppercase">
                Informe Semanal Auto-Almacenado
              </span>
              <span className="font-mono text-xs font-extrabold text-sky-300">
                {codigoPSActual}
              </span>
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-white">
              Informe de Trabajos de la Semana: {codigoPSActual}
            </h3>
            <p className="text-xs text-slate-300">
              Las fotos y comentarios cargados en cada línea del PS se unen y guardan automáticamente en este informe (
              <strong className="text-emerald-300">{opsConEvidenciaCount} líneas con avance</strong> •{' '}
              <strong className="text-sky-300">{totalFotosSemana} fotos</strong>).
            </p>
          </div>

          <div className="flex flex-wrap sm:flex-col items-stretch gap-2 shrink-0">
            {data?.informeSemanal ? (
              <a
                href={`/api/informes/${data.informeSemanal.id}/export-html`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-extrabold shadow transition"
              >
                <FileText className="w-4 h-4" />
                <span>Ver / Descargar Informe {codigoPSActual}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={handleSyncInformeSemanal}
                disabled={syncingInforme}
                className="flex items-center justify-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-extrabold shadow transition cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>{syncingInforme ? 'Generando...' : `Inicializar Informe ${codigoPSActual}`}</span>
              </button>
            )}

            {data?.informeMensual ? (
              <a
                href={`/api/informes/${data.informeMensual.id}/export-html`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-2 px-4 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-extrabold shadow transition"
              >
                <Printer className="w-4 h-4" />
                <span>Descargar Informe Consolidado del Mes ({data.codigoMensual})</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            ) : (
              <button
                type="button"
                onClick={handleSyncInformeSemanal}
                disabled={syncingInforme}
                className="flex items-center justify-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-sky-300 border border-sky-700 rounded-xl text-[11px] font-bold transition cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Generar Informe Consolidado del Mes</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('/informes')}
              className="flex items-center justify-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-[11px] font-bold transition cursor-pointer"
            >
              <span>Ver todos en Informes CRR ({sysStatus?.registros?.informesCRR ?? 1})</span>
            </button>
          </div>
        </div>

        {/* Tarjeta Resumen Estado Render & Espacios Disponibles */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Server className="w-4 h-4 text-sky-600" />
              <span className="font-extrabold text-xs text-slate-900 uppercase tracking-wider">
                Estado Render & Almacenamiento
              </span>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              ONLINE
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[10px] text-slate-500 font-semibold flex items-center gap-1">
                <Database className="w-3 h-3 text-sky-600" />
                <span>Espacio Libre BD</span>
              </div>
              <div className="text-sm font-black text-slate-900 mt-0.5">
                {sysStatus?.storage?.database?.availableMb ?? 1015} MB
              </div>
              <div className="text-[10px] text-emerald-700 font-bold">
                Usado: {sysStatus?.storage?.database?.usedMb ?? 8.5} MB / 1024 MB
              </div>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-[10px] text-slate-500 font-semibold">RAM Libre Render</div>
              <div className="text-sm font-black text-slate-900 mt-0.5">
                {sysStatus?.storage?.memory?.availableMb ?? 415} MB
              </div>
              <div className="text-[10px] text-sky-700 font-bold">
                Cupos Usuario: {sysStatus?.usuarios?.registrados ?? 1}/{sysStatus?.usuarios?.maximo ?? 5}
              </div>
            </div>
          </div>

          <div className="text-[10px] text-slate-500 flex items-center justify-between pt-1 border-t border-slate-100">
            <span>Límite Payload Fotos: <strong>50 MB</strong></span>
            <span>Región: <strong className="text-slate-700">{sysStatus?.render?.region || 'oregon'}</strong></span>
          </div>
        </div>
      </div>

      {/* GESTIÓN Y VISUALIZACIÓN DE DOCUMENTO OFICIAL CARGADO EN LA PS (CON BORRADO PARA RENDER) */}
      {data?.dotacion?.archivoNombre ? (
        <div className="bg-white border-2 border-emerald-500/80 rounded-2xl p-4 sm:p-5 shadow-sm space-y-3 relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-start sm:items-center gap-3">
              <div className="p-3 bg-emerald-100 text-emerald-800 rounded-xl shadow-sm shrink-0">
                <FileSpreadsheet className="w-6 h-6 text-emerald-700" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-300">
                    DOCUMENTO GUARDADO EN PS{semana}{anio}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {data.dotacion.archivoFecha
                      ? `Cargado: ${new Date(data.dotacion.archivoFecha).toLocaleDateString('es-CL')} ${new Date(data.dotacion.archivoFecha).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' })}`
                      : 'Activo en base de datos'}
                  </span>
                </div>
                <h4 className="font-extrabold text-sm sm:text-base text-slate-900 break-words mt-1" title={data.dotacion.archivoNombre}>
                  {data.dotacion.archivoNombre}
                </h4>
                <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5 flex-wrap">
                  <span>Tamaño: <strong className="text-slate-700">{formatBytes(data.dotacion.archivoTamano)}</strong></span>
                  <span>•</span>
                  <span>Operaciones de la semana: <strong className="text-emerald-700 font-bold">{data?.operaciones?.length || 0} OTs</strong></span>
                  <span>•</span>
                  <span>HH Programadas: <strong className="text-sky-700 font-bold">{data?.horasProgramadas?.total || 0} HH</strong></span>
                </div>
              </div>
            </div>

            {/* Botones de acción: Descargar, Reemplazar y Borrar Documento */}
            <div className="flex items-center gap-2 flex-wrap self-start sm:self-auto shrink-0">
              <a
                href={api.getDocumentoPSDownloadUrl(semana, anio, ptoTbjo)}
                download
                className="flex items-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition shadow-sm cursor-pointer"
                title="Descargar archivo original .xlsm de esta semana"
              >
                <Download className="w-4 h-4" />
                <span>Descargar</span>
              </a>

              <button
                type="button"
                onClick={triggerFileInput}
                disabled={uploading}
                className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
                title="Cargar un nuevo archivo para actualizar esta semana"
              >
                <UploadCloud className="w-4 h-4 text-sky-600" />
                <span>{uploading ? 'Importando...' : 'Reemplazar'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowDeleteDocModal(true)}
                disabled={deletingDoc}
                className="flex items-center gap-1.5 px-3 py-2 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-xl text-xs font-bold transition cursor-pointer"
                title="Eliminar documento para liberar espacio si suben los niveles de Render"
              >
                <Trash2 className="w-4 h-4 text-red-600" />
                <span>Borrar Doc (Render)</span>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>El documento está guardado en el servidor para <strong>PS{semana}{anio}</strong>. Si en el futuro suben los niveles de Render, puedes borrar el archivo con el botón rojo para liberar almacenamiento.</span>
            </span>
            <span className="text-slate-400 font-mono text-[10px] hidden sm:inline">Puesto: {ptoTbjo}</span>
          </div>
        </div>
      ) : (
        /* Zona Drag & Drop para cuando no hay documento cargado en esta PS */
        <div
          onClick={triggerFileInput}
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!isDragging) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`bg-white border-2 border-dashed rounded-2xl p-4 sm:p-5 transition shadow-sm relative group cursor-pointer ${
            isDragging
              ? 'border-emerald-500 bg-emerald-50/60 ring-2 ring-emerald-300'
              : 'border-sky-300 hover:border-sky-500'
          }`}
        >
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pointer-events-none">
            <div className="flex flex-col sm:flex-row items-center gap-3 text-center sm:text-left">
              <div className="p-2.5 bg-sky-600 text-white rounded-xl shadow-md group-hover:scale-105 transition shrink-0">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div>
                <h4 className="font-bold text-xs sm:text-sm text-slate-800">
                  No hay documento cargado para <span className="text-sky-700">PS{semana}{anio}</span>. Arrastra aquí la planilla oficial
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Selecciona el archivo Excel <span className="font-semibold text-slate-700">PS{semana}{anio} 340CRR.xlsm</span> de esta semana para importarlo y guardarlo en el sistema.
                </p>
              </div>
            </div>
            {uploading ? (
              <div className="flex items-center gap-1.5 text-xs font-bold text-sky-700 bg-sky-100 px-3 py-1.5 rounded-full animate-pulse shrink-0">
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Importando y guardando planilla PS{semana}...</span>
              </div>
            ) : (
              <span className="px-3 py-1.5 bg-sky-50 text-sky-700 border border-sky-200 rounded-xl text-xs font-bold shrink-0">
                Adjuntar archivo .xlsm / .xlsx
              </span>
            )}
          </div>
        </div>
      )}

      {/* Panel de Control de Dotación y Capacidad Neta Semanal */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-3 gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <CalendarDays className="w-4 h-4 text-sky-600 shrink-0" />
            <h3 className="font-extrabold text-sm text-slate-900">
              Dotación Diaria & Capacidad Neta de Horas Hombre ({getPeriodoFechas()})
            </h3>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
              (data?.dotacion?.horasJornada || dotacionForm.horasJornada || 7) === 10
                ? 'bg-purple-100 text-purple-800 border border-purple-200'
                : 'bg-sky-100 text-sky-800 border border-sky-200'
            }`}>
              {(data?.dotacion?.horasJornada || dotacionForm.horasJornada || 7) === 10
                ? 'Turno 12h: 10 hs efectivas'
                : 'Turno 9h: 7 hs corridas normales'}
            </span>
          </div>
          <button
            onClick={() => {
              if (editDotacion) handleSaveDotacion();
              else setEditDotacion(true);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition shadow-sm cursor-pointer self-start sm:self-auto ${
              editDotacion
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300'
            }`}
          >
            {editDotacion ? <Save className="w-3.5 h-3.5" /> : <Wrench className="w-3.5 h-3.5" />}
            <span>{editDotacion ? 'Guardar Dotación' : 'Modificar Dotación'}</span>
          </button>
        </div>

        {/* Selector de Régimen de Jornada al Modificar Dotación */}
        {editDotacion && (
          <div className="bg-sky-50/80 border border-sky-200 rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs animate-in fade-in duration-150">
            <div>
              <span className="font-extrabold text-sky-950 block">Régimen Horario de la Dotación:</span>
              <span className="text-[11px] text-sky-800">
                Arauco 340CRR: Turno normal de 9h computa 7h corridas normales. Turno de 12h computa 10h efectivas.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setDotacionForm({ ...dotacionForm, horasJornada: 7 })}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer ${
                  (dotacionForm.horasJornada || 7) === 7
                    ? 'bg-sky-700 text-white shadow'
                    : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
                }`}
              >
                7 hs corridas (Turno 9h normal)
              </button>
              <button
                type="button"
                onClick={() => setDotacionForm({ ...dotacionForm, horasJornada: 10 })}
                className={`px-3 py-1.5 rounded-lg font-bold text-xs transition cursor-pointer ${
                  (dotacionForm.horasJornada || 7) === 10
                    ? 'bg-purple-700 text-white shadow'
                    : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50'
                }`}
              >
                10 hs efectivas (Turno 12h extendido)
              </button>
            </div>
          </div>
        )}

        {/* Cajas Diarias de Dotación (Ciclo Miércoles a Martes) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-7 gap-2.5 sm:gap-3">
          {DIAS.map((d) => {
            const formKey = d.key === 'mi' ? 'opMiercoles' :
                            d.key === 'ju' ? 'opJueves' :
                            d.key === 'vi' ? 'opViernes' :
                            d.key === 'sa' ? 'opSabado' :
                            d.key === 'dom' ? 'opDomingo' :
                            d.key === 'lu' ? 'opLunes' : 'opMartes';

            const numOperarios = (dotacionForm as any)[formKey] ?? 0;
            const jornadaActiva = editDotacion ? (dotacionForm.horasJornada || 7) : (data?.dotacion?.horasJornada || dotacionForm.horasJornada || 7);
            const hhDisp = data?.horasDisponibles?.[d.key] ?? (numOperarios * jornadaActiva);
            const hhProg = data?.horasProgramadas?.[d.key] ?? 0;
            const isFinDeSemana = d.key === 'sa' || d.key === 'dom';

            return (
              <div
                key={d.key}
                className={`p-3 rounded-xl border transition min-w-0 ${
                  isFinDeSemana
                    ? 'bg-slate-50 border-slate-200 opacity-60'
                    : 'bg-gradient-to-b from-sky-50/50 to-white border-sky-200 shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                  <span className="truncate">{d.label}</span>
                  <span
                    className="text-[10px] font-mono font-extrabold bg-sky-100 text-sky-800 px-1.5 py-0.5 rounded shrink-0 shadow-2xs"
                    title={`Fecha oficial: ${getFechaDia(d.dayIndex).fechaCompleta}`}
                  >
                    {getFechaDia(d.dayIndex).fechaCorta}
                  </span>
                </div>

                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-medium">Operarios:</span>
                  {editDotacion ? (
                    <input
                      type="number"
                      min="0"
                      max="20"
                      value={numOperarios}
                      onChange={(e) =>
                        setDotacionForm({ ...dotacionForm, [formKey]: Number(e.target.value) })
                      }
                      className="w-14 px-1.5 py-0.5 border border-sky-400 rounded text-center text-xs font-bold"
                    />
                  ) : (
                    <span className="font-extrabold text-sm text-slate-900">{numOperarios} op</span>
                  )}
                </div>

                <div className="mt-1 pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="text-[10px] text-slate-500 font-semibold">Disponible:</span>
                  <span className="font-extrabold text-sky-700">{hhDisp} HH</span>
                </div>
                <div className="flex items-center justify-between text-xs mt-0.5">
                  <span className="text-[10px] text-slate-500 font-semibold">Programado:</span>
                  <span className={`font-extrabold ${hhProg > hhDisp ? 'text-red-600' : 'text-emerald-700'}`}>
                    {hhProg} HH
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Resumen Global de Carga y Densidad Semanal */}
        <div className="bg-slate-900 text-white rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <div className="text-[11px] text-slate-400 font-medium">Capacidad Total Semana</div>
              <div className="text-xl font-extrabold text-white mt-0.5">
                {data?.horasDisponibles?.total || 252} <span className="text-xs font-normal text-slate-300">HH Objetivo</span>
              </div>
            </div>
            <div className="border-l border-slate-700 pl-6">
              <div className="text-[11px] text-slate-400 font-medium">Total Programado en OMs</div>
              <div className="text-xl font-extrabold text-sky-400 mt-0.5">
                {data?.horasProgramadas?.total || 0} <span className="text-xs font-normal text-slate-300">HH Reales</span>
              </div>
            </div>
          </div>

          {/* Semáforo de Densidad (% de Uso de Recurso) */}
          <div className="flex items-center gap-3">
            <div className="text-right">
              <div className="text-[11px] text-slate-400 font-medium">Densidad Semanal (Arauco)</div>
              <div className="text-xs text-slate-300">Nivelación de Recurso</div>
            </div>
            <div className={`px-4 py-2 rounded-xl text-lg font-extrabold border ${
              (data?.densidad?.total || 0) >= 90 && (data?.densidad?.total || 0) <= 105
                ? 'bg-emerald-950 text-emerald-400 border-emerald-600'
                : (data?.densidad?.total || 0) < 90
                ? 'bg-amber-950 text-amber-400 border-amber-600'
                : 'bg-red-950 text-red-400 border-red-600'
            }`}>
              {data?.densidad?.total || 0}%
            </div>
          </div>
        </div>
      </div>

      {/* Grilla Oficial de Operaciones Programadas (Tarjetas en Móvil + Tabla en Escritorio) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden space-y-0">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50">
          <div>
            <h3 className="font-extrabold text-sm text-slate-900">
              Operaciones Programadas en Semana {semana} — {codigoPSActual}
            </h3>
            <p className="text-[11px] text-slate-500">
              Haz clic en <strong className="text-sky-700">"Fotos y Comentarios"</strong> en cualquier línea para cargar evidencias que se unen al Informe Semanal <strong>{codigoPSActual}</strong>.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={triggerFileInput}
              disabled={uploading}
              className="flex items-center justify-center gap-1.5 px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
              title={`Cargar archivo Excel PS${semana}${anio} 340CRR.xlsm`}
            >
              <UploadCloud className="w-4 h-4" />
              <span>{uploading ? 'Cargando...' : `Cargar Planilla PS${semana}`}</span>
            </button>
            <button
              type="button"
              onClick={openBacklogModal}
              className="flex items-center justify-center gap-1.5 px-3 py-2 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold transition shadow-sm cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>+ Añadir Operación desde IW37N</span>
            </button>
          </div>
        </div>

        {/* VISTA MÓVIL (TARJETAS INTERACTIVAS < 768px) */}
        <div className="md:hidden divide-y divide-slate-200">
          {(!data?.operaciones || data.operaciones.length === 0) ? (
            <div
              onClick={triggerFileInput}
              className="p-6 text-center transition cursor-pointer flex flex-col items-center justify-center gap-3 bg-slate-50 border-2 border-dashed border-slate-300 m-3 rounded-2xl hover:border-sky-500 hover:bg-sky-50/50"
            >
              <div className="p-3 bg-sky-100 text-sky-700 rounded-xl">
                <FileSpreadsheet className="w-6 h-6" />
              </div>
              <div>
                <h4 className="font-extrabold text-xs text-slate-900">
                  Sin operaciones en Semana {semana}
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Toca aquí para seleccionar <strong className="text-slate-800">PS{semana}{anio} 340CRR.xlsm</strong>
                </p>
              </div>
              <span className="px-3.5 py-2 bg-sky-600 text-white rounded-xl text-xs font-bold shadow-sm">
                {uploading ? 'Cargando y procesando...' : `Cargar Archivo PS${semana}`}
              </span>
            </div>
          ) : (
            data.operaciones.map((op: any) => {
              const opFotos = parseOpFotos(op);
              const tieneEvidencia =
                opFotos.length > 0 ||
                (op.comentariosEjecucion && op.comentariosEjecucion.trim() !== '');

              return (
                <div key={op.id} className="p-3.5 space-y-2.5 bg-white">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono font-extrabold text-xs text-sky-800 bg-sky-100 px-2 py-0.5 rounded">
                        OT {op.numeroOrden}
                      </span>
                      {(op.statusSistema?.includes('CREADA_TERRENO') || op.numeroOrden?.startsWith('TERR-')) && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-900 border border-amber-300 flex items-center gap-1">
                          👷 Terreno
                        </span>
                      )}
                      <span className="font-mono font-bold text-[11px] text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                        Op. {op.numeroOperacion}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500 truncate max-w-[140px]">
                        {op.ubicacionTecnica || '340CRR'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-extrabold text-[11px]">
                        {op.hhTotalProgramado} HH
                      </span>
                      <button
                        type="button"
                        onClick={() => handleRemoveOp(op.id)}
                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                        title="Quitar operación"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="text-xs font-bold text-slate-900">
                    {op.textoOperacion}
                  </div>

                  {op.comentariosEjecucion && (
                    <div className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 font-medium">
                      💬 {op.comentariosEjecucion}
                    </div>
                  )}

                  {/* Mini-grilla de 7 días en móvil */}
                  <div className="grid grid-cols-7 gap-1 pt-1">
                    {DIAS.map((d) => {
                      const propKey = d.key === 'mi' ? 'hhMiercoles' :
                                      d.key === 'ju' ? 'hhJueves' :
                                      d.key === 'vi' ? 'hhViernes' :
                                      d.key === 'sa' ? 'hhSabado' :
                                      d.key === 'dom' ? 'hhDomingo' :
                                      d.key === 'lu' ? 'hhLunes' : 'hhMartes';
                      const val = op[propKey] || 0;
                      return (
                        <div key={d.key} className="text-center">
                          <div className="text-[9px] font-bold text-slate-500 uppercase leading-none">
                            {d.short}
                            <span className="block text-[8px] font-mono font-extrabold text-sky-700 mt-0.5">
                              {getFechaDia(d.dayIndex).fechaCorta}
                            </span>
                          </div>
                          <input
                            type="number"
                            step="0.5"
                            min="0"
                            max="30"
                            defaultValue={val > 0 ? val : ''}
                            placeholder="-"
                            onBlur={(e) => {
                              const newH = parseFloat(e.target.value) || 0;
                              if (newH !== val) handleSaveOperacionHours(op, d.key, newH);
                            }}
                            className={`w-full py-1 text-center rounded border text-[11px] font-bold ${
                              val > 0
                                ? 'bg-sky-50 border-sky-400 text-sky-900 font-extrabold'
                                : 'bg-slate-50 border-slate-200 text-slate-400'
                            }`}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    onClick={() => openEvidenciaModal(op)}
                    className={`w-full flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-bold transition shadow-sm cursor-pointer ${
                      tieneEvidencia
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200'
                    }`}
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    {tieneEvidencia ? (
                      <span>
                        Editar Fotos y Comentarios ({opFotos.length} foto{opFotos.length === 1 ? '' : 's'})
                      </span>
                    ) : (
                      <span>+ Subir Fotos y Comentarios</span>
                    )}
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* VISTA TABLET / ESCRITORIO (TABLA COMPLETA >= 768px) */}
        <div className="hidden md:block overflow-x-auto overflow-y-auto max-h-[72vh] relative select-text border-t border-slate-200">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-20 shadow-xs">
              <tr className="bg-slate-100 text-slate-700 font-extrabold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-3 sticky top-0 z-20 bg-slate-100 border-b-2 border-slate-300">Orden (OT)</th>
                <th className="py-3 px-2 text-center sticky top-0 z-20 bg-slate-100 border-b-2 border-slate-300">Op.</th>
                <th className="py-3 px-3 sticky top-0 z-20 bg-slate-100 border-b-2 border-slate-300">Ubicación Técnica</th>
                <th className="py-3 px-4 sticky top-0 z-20 bg-slate-100 border-b-2 border-slate-300">Descripción Operación & Avance</th>
                {DIAS.map((d) => {
                  const f = getFechaDia(d.dayIndex);
                  const isFinDeSemana = d.key === 'sa' || d.key === 'dom';
                  return (
                    <th
                      key={d.key}
                      className={`py-2 px-1 text-center border-x border-slate-300 border-b-2 border-slate-300 select-none sticky top-0 z-20 ${
                        isFinDeSemana ? 'bg-slate-200 text-slate-800' : 'bg-sky-100 text-sky-950'
                      }`}
                    >
                      <div className="font-black text-[11px] uppercase tracking-wider">{d.short}</div>
                      <div
                        className={`text-[10px] font-mono font-extrabold mt-0.5 px-1 py-0.5 rounded inline-block tracking-tighter shadow-2xs ${
                          isFinDeSemana
                            ? 'bg-slate-300 text-slate-800'
                            : 'bg-sky-700 text-white'
                        }`}
                        title={`${d.label} ${f.fechaCompleta}`}
                      >
                        {f.fechaCorta}
                      </div>
                    </th>
                  );
                })}
                <th className="py-3 px-3 text-center sticky top-0 z-20 bg-slate-200 text-slate-900 border-b-2 border-slate-300 font-bold">Total HH</th>
                <th className="py-3 px-3 text-center sticky top-0 z-20 bg-emerald-100 text-emerald-950 border-b-2 border-slate-300">Evidencia Informe PS</th>
                <th className="py-3 px-2 text-center sticky top-0 z-20 bg-slate-100 border-b-2 border-slate-300">Quitar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {(!data?.operaciones || data.operaciones.length === 0) ? (
                <tr>
                  <td colSpan={14} className="p-4">
                    <div
                      onDragEnter={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIsTableDragging(true);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!isTableDragging) setIsTableDragging(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIsTableDragging(false);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setIsTableDragging(false);
                        if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                          handleFileUpload(e.dataTransfer.files[0]);
                        }
                      }}
                      onClick={triggerFileInput}
                      className={`p-8 sm:p-12 text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-3 border-2 border-dashed rounded-2xl ${
                        isTableDragging
                          ? 'border-emerald-500 bg-emerald-50/80 ring-4 ring-emerald-200'
                          : 'border-slate-300 hover:border-sky-500 hover:bg-sky-50/40 bg-slate-50/70'
                      }`}
                    >
                      {uploading ? (
                        <div className="flex flex-col items-center gap-3 py-4">
                          <RefreshCw className="w-10 h-10 text-sky-600 animate-spin" />
                          <div className="font-extrabold text-sm text-slate-800">
                            Cargando y procesando archivo PS{semana}{anio}...
                          </div>
                          <div className="text-xs text-slate-500">
                            Extrayendo dotación, operaciones y guardando documento en el servidor...
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="p-4 bg-sky-100 text-sky-700 rounded-2xl shadow-sm">
                            <FileSpreadsheet className="w-8 h-8" />
                          </div>
                          <div className="max-w-md">
                            <h4 className="font-extrabold text-sm sm:text-base text-slate-900">
                              No hay operaciones programadas para Semana {semana} ({codigoPSActual})
                            </h4>
                            <p className="text-xs text-slate-500 mt-1">
                              Arrastra y suelta aquí el archivo oficial <strong className="text-slate-800">PS{semana}{anio} 340CRR.xlsm</strong> o haz clic para seleccionarlo.
                            </p>
                          </div>
                          <div className="flex items-center gap-3 mt-2">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                triggerFileInput();
                              }}
                              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-extrabold shadow-sm transition flex items-center gap-2 cursor-pointer"
                            >
                              <UploadCloud className="w-4 h-4" />
                              <span>Cargar archivo PS{semana}{anio} 340CRR.xlsm</span>
                            </button>
                            <span className="text-xs text-slate-400 font-medium">o</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openBacklogModal();
                              }}
                              className="px-3.5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                            >
                              + Añadir desde IW37N
                            </button>
                          </div>
                          {data?.dotacion?.archivoNombre && (
                            <div className="mt-3 flex flex-col items-center gap-2">
                              <div className="text-[11px] text-emerald-900 bg-emerald-50 border border-emerald-300 px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 shadow-sm">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>Archivo oficial guardado en servidor: <strong>{data.dotacion.archivoNombre}</strong>.</span>
                              </div>
                              <div className="flex items-center gap-3 text-xs">
                                <button
                                  type="button"
                                  onClick={triggerFileInput}
                                  className="text-sky-700 hover:text-sky-900 font-bold underline cursor-pointer"
                                >
                                  Volver a cargar archivo
                                </button>
                                {uploadDebugLogs && uploadDebugLogs.length > 0 && (
                                  <>
                                    <span className="text-slate-300">•</span>
                                    <button
                                      type="button"
                                      onClick={() => setShowDebugModal(true)}
                                      className="text-amber-700 hover:text-amber-900 font-bold underline cursor-pointer flex items-center gap-1"
                                    >
                                      🔍 Ver diagnóstico de importación ({uploadDebugLogs.length} puntos)
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                data.operaciones.map((op: any) => {
                  const opFotos = parseOpFotos(op);
                  const tieneEvidencia =
                    opFotos.length > 0 ||
                    (op.comentariosEjecucion && op.comentariosEjecucion.trim() !== '');

                  return (
                    <tr key={op.id} className="hover:bg-slate-50 transition">
                      <td className="py-2.5 px-3 font-extrabold text-sky-700 font-mono">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span>{op.numeroOrden}</span>
                          {(op.statusSistema?.includes('CREADA_TERRENO') || op.numeroOrden?.startsWith('TERR-')) && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-900 border border-amber-300">
                              👷 Terreno
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-center font-bold text-slate-500 font-mono">
                        {op.numeroOperacion}
                      </td>
                      <td className="py-2.5 px-3 text-[11px] font-mono text-slate-700 truncate max-w-[140px]" title={op.ubicacionTecnica}>
                        {op.ubicacionTecnica || 'AR-PLANTA-CRR'}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 max-w-xs">
                        <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                          {(() => {
                            const txt = (op.textoOperacion || '').toLowerCase();
                            const esSol =
                              /^(sol|sold)[-_\s:]/i.test(op.textoOperacion) ||
                              op.statusSistema?.includes('SOLDAD') ||
                              op.aviso?.rubro?.toLowerCase().includes('sold') ||
                              /\b(estruct|soldadura|cañer|piping|calder|plancha|viga|metal|baranda)\b/i.test(txt);
                            return esSol ? (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-amber-100 text-amber-900 border border-amber-300">
                                ⚡ SOL
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-black bg-sky-100 text-sky-900 border border-sky-300">
                                🏗️ CIV
                              </span>
                            );
                          })()}
                        </div>
                        <div className="truncate font-semibold" title={op.textoOperacion}>
                          {op.textoOperacion}
                        </div>
                        {op.comentariosEjecucion && (
                          <div
                            className="text-[11px] text-emerald-700 font-medium truncate mt-0.5"
                            title={op.comentariosEjecucion}
                          >
                            💬 {op.comentariosEjecucion}
                          </div>
                        )}
                      </td>

                      {/* Inputs de Horas Diarias */}
                      {DIAS.map((d) => {
                        const propKey = d.key === 'mi' ? 'hhMiercoles' :
                                        d.key === 'ju' ? 'hhJueves' :
                                        d.key === 'vi' ? 'hhViernes' :
                                        d.key === 'sa' ? 'hhSabado' :
                                        d.key === 'dom' ? 'hhDomingo' :
                                        d.key === 'lu' ? 'hhLunes' : 'hhMartes';
                        const val = op[propKey] || 0;
                        const f = getFechaDia(d.dayIndex);
                        const isFinDeSemana = d.key === 'sa' || d.key === 'dom';

                        return (
                          <td
                            key={d.key}
                            className={`py-2 px-1 text-center border-x border-slate-200 transition-colors ${
                              isFinDeSemana ? 'bg-slate-50/50' : 'bg-sky-50/20'
                            }`}
                          >
                            <input
                              type="number"
                              step="0.5"
                              min="0"
                              max="30"
                              defaultValue={val > 0 ? val : ''}
                              placeholder="-"
                              title={`${d.label} ${f.fechaCompleta}: Cargar horas para OT ${op.numeroOrden} Op ${op.numeroOperacion}`}
                              onBlur={(e) => {
                                const newH = parseFloat(e.target.value) || 0;
                                if (newH !== val) handleSaveOperacionHours(op, d.key, newH);
                              }}
                              className={`w-12 py-1 text-center rounded border font-bold text-xs transition ${
                                val > 0
                                  ? 'bg-sky-50 border-sky-400 text-sky-900 font-extrabold shadow-2xs'
                                  : 'bg-transparent border-transparent hover:border-slate-300 text-slate-400 focus:bg-white focus:border-sky-500'
                              }`}
                            />
                          </td>
                        );
                      })}

                      <td className="py-2.5 px-3 text-center font-extrabold text-slate-900 bg-slate-50">
                        {op.hhTotalProgramado}
                      </td>

                      {/* Botón por línea para subir fotos o comentarios que se unen al Informe Semanal */}
                      <td className="py-2 px-2.5 text-center">
                        <button
                          type="button"
                          onClick={() => openEvidenciaModal(op)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition shadow-sm cursor-pointer ${
                            tieneEvidencia
                              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              : 'bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200'
                          }`}
                          title="Subir fotos o comentarios de esta línea para el Informe Semanal del PS"
                        >
                          <Camera className="w-3.5 h-3.5 shrink-0" />
                          {tieneEvidencia ? (
                            <span>
                              {opFotos.length > 0 ? `${opFotos.length} foto(s)` : 'Con nota'}
                            </span>
                          ) : (
                            <span>+ Fotos / Nota</span>
                          )}
                        </button>
                      </td>

                      <td className="py-2.5 px-2 text-center">
                        <button
                          onClick={() => handleRemoveOp(op.id)}
                          className="p-1 hover:bg-red-50 text-slate-400 hover:text-red-600 rounded transition cursor-pointer"
                          title="Quitar operación"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>

            {/* Filas Oficiales de Nivelación y Densidad al Pie */}
            <tfoot className="sticky bottom-0 z-20 border-t-2 border-slate-300 bg-slate-100 font-extrabold text-xs shadow-md">
              <tr className="border-b border-slate-200">
                <td colSpan={4} className="py-2.5 px-4 text-right text-slate-700 uppercase tracking-wider text-[11px] bg-slate-100">
                  Total HH disponibles por día
                </td>
                {DIAS.map((d) => (
                  <td key={d.key} className="py-2.5 px-1 text-center text-slate-800 bg-slate-100 border-x border-slate-200">
                    {data?.horasDisponibles?.[d.key] ?? 0}
                  </td>
                ))}
                <td className="py-2.5 px-3 text-center text-slate-900 bg-slate-200">
                  {data?.horasDisponibles?.total ?? 252}
                </td>
                <td colSpan={2} className="bg-slate-100"></td>
              </tr>

              <tr className="border-b border-slate-200">
                <td colSpan={4} className="py-2.5 px-4 text-right text-sky-800 uppercase tracking-wider text-[11px] bg-sky-50">
                  Total HH programadas por día
                </td>
                {DIAS.map((d) => (
                  <td key={d.key} className="py-2.5 px-1 text-center text-sky-800 bg-sky-50 border-x border-sky-100">
                    {data?.horasProgramadas?.[d.key] ?? 0}
                  </td>
                ))}
                <td className="py-2.5 px-3 text-center text-sky-950 bg-sky-200">
                  {data?.horasProgramadas?.total ?? 0}
                </td>
                <td colSpan={2} className="bg-sky-50"></td>
              </tr>

              <tr className="bg-slate-900 text-white">
                <td colSpan={4} className="py-2.5 px-4 text-right text-emerald-400 uppercase tracking-wider text-[11px] bg-slate-900">
                  Densidad (% de uso del recurso)
                </td>
                {DIAS.map((d) => {
                  const dens = data?.densidad?.[d.key];
                  return (
                    <td key={d.key} className="py-2.5 px-1 text-center font-extrabold text-emerald-400 bg-slate-900 border-x border-slate-800">
                      {dens !== undefined && dens > 0 ? `${dens}%` : '-'}
                    </td>
                  );
                })}
                <td className="py-2.5 px-3 text-center text-emerald-400 bg-slate-950 font-extrabold text-sm">
                  {data?.densidad?.total ?? 0}%
                </td>
                <td colSpan={2} className="bg-slate-900"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* =====================================================================
          MODAL POR LÍNEA DE PS: SUBIR FOTOS Y COMENTARIOS AL INFORME SEMANAL
      ===================================================================== */}
      {selectedOpEvidencia && (
        <div
          className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setSelectedOpEvidencia(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera */}
            <div className="bg-slate-900 text-white p-4 sm:p-5 flex items-start justify-between gap-3 shrink-0">
              <div>
                <div className="flex items-center gap-2 flex-wrap mb-1">
                  <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10px] font-extrabold uppercase">
                    Unión Automática a Informe {codigoPSActual}
                  </span>
                  <span className="text-xs font-mono text-sky-400 font-bold">
                    OT #{selectedOpEvidencia.numeroOrden} • Op. {selectedOpEvidencia.numeroOperacion}
                  </span>
                </div>
                <h3 className="font-extrabold text-base sm:text-lg text-white">
                  {selectedOpEvidencia.textoOperacion}
                </h3>
                <p className="text-xs text-slate-300 mt-0.5">
                  📍 Ubicación: <strong>{selectedOpEvidencia.ubicacionTecnica || '340CRR'}</strong> • Trabajo Programado: <strong>{selectedOpEvidencia.hhTotalProgramado} HH</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOpEvidencia(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Formulario */}
            <form onSubmit={handleSaveEvidencia} className="p-4 sm:p-6 overflow-y-auto space-y-4 text-xs flex-1">
              {/* Estado de Ejecución de la línea */}
              <div>
                <label className="block font-extrabold text-slate-800 uppercase tracking-wider mb-1.5">
                  Estado de Ejecución en la Semana
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {['Pendiente', 'En Ejecución', 'Completado', 'Observado'].map((est) => (
                    <button
                      key={est}
                      type="button"
                      onClick={() => setEstadoEjecucion(est)}
                      className={`py-2 px-3 rounded-xl font-bold text-xs border transition cursor-pointer ${
                        estadoEjecucion === est
                          ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {est}
                    </button>
                  ))}
                </div>
              </div>

              {/* Comentarios de la Línea */}
              <div>
                <label className="block font-extrabold text-slate-800 uppercase tracking-wider mb-1.5">
                  <MessageSquarePlus className="w-3.5 h-3.5 inline mr-1 text-sky-600" />
                  Comentarios de Terreno / Detalle del Trabajo Realizado
                </label>
                <textarea
                  rows={3}
                  value={comentariosEjecucion}
                  onChange={(e) => setComentariosEjecucion(e.target.value)}
                  placeholder="Describe los trabajos realizados en esta línea, avances, hallazgos o pendientes para el informe semanal..."
                  className="w-full p-3 border border-slate-300 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500 bg-slate-50/50"
                />
              </div>

              {/* Subida de Fotos y Comentarios */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-extrabold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                    <Camera className="w-4 h-4 text-emerald-600" />
                    <span>Fotos y Comentarios ({fotosEjecucion.length})</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="border-2 border-dashed border-sky-300 hover:border-sky-500 bg-sky-50/40 p-3.5 rounded-xl flex items-center justify-center gap-2.5 cursor-pointer transition">
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={handleLinePhotoUpload}
                      className="hidden"
                    />
                    <div className="p-2 bg-sky-600 text-white rounded-lg">
                      <Upload className="w-4 h-4" />
                    </div>
                    <div className="text-left">
                      <span className="font-bold text-sky-800 block">Subir desde Galería / PC</span>
                      <span className="text-[10px] text-slate-500">JPG, PNG o WEBP (Fotos y Comentarios)</span>
                    </div>
                  </label>

                  <label className="border-2 border-dashed border-emerald-300 hover:border-emerald-500 bg-emerald-50/40 p-3.5 rounded-xl flex items-center justify-center gap-2.5 cursor-pointer transition">
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleLinePhotoUpload}
                      className="hidden"
                    />
                    <div className="p-2 bg-emerald-600 text-white rounded-lg">
                      <Camera className="w-4 h-4" />
                    </div>
                    <div className="text-left">
                      <span className="font-bold text-emerald-900 block">Tomar Foto con Celular</span>
                      <span className="text-[10px] text-slate-500">Captura directa en terreno</span>
                    </div>
                  </label>
                </div>

                {/* Lista de fotos cargadas en esta línea */}
                {fotosEjecucion.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                    {fotosEjecucion.map((item, idx) => (
                      <div
                        key={idx}
                        className="border border-slate-200 rounded-xl overflow-hidden bg-slate-50 flex flex-col"
                      >
                        <div className="relative h-36 bg-slate-200">
                          <img
                            src={item.url}
                            alt={`Evidencia ${idx + 1}`}
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-slate-900/80 text-white text-[10px] font-bold">
                            Foto #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setFotosEjecucion((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="absolute top-2 right-2 p-1.5 bg-red-600 text-white rounded-lg hover:bg-red-700 transition cursor-pointer"
                            title="Eliminar foto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="p-2">
                          <input
                            type="text"
                            value={item.comentario}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFotosEjecucion((prev) =>
                                prev.map((f, i) => (i === idx ? { ...f, comentario: val } : f))
                              );
                            }}
                            placeholder="Comentario de la foto (opcional)..."
                            className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 text-[11px] text-sky-900 flex items-start gap-2">
                <Sparkles className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                <span>
                  Al guardar, los comentarios y fotos de esta línea se almacenan y se unen automáticamente al informe semanal{' '}
                  <strong>{codigoPSActual}</strong> en la sección <strong>Informes CRR</strong>.
                </span>
              </div>

              <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setSelectedOpEvidencia(null)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl font-bold transition cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEvidencia}
                  className="px-5 py-2.5 bg-gradient-to-r from-emerald-600 to-sky-600 hover:from-emerald-500 hover:to-sky-500 text-white rounded-xl font-bold shadow-md transition flex items-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {savingEvidencia
                      ? 'Uniendo al Informe Semanal...'
                      : `Guardar y Unir a Informe ${codigoPSActual}`}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal para agregar operaciones desde Backlog IW37N */}
      {showAddModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-base text-slate-900">
                  Seleccionar Operación desde Backlog IW37N
                </h3>
                <p className="text-xs text-slate-500">
                  Operaciones disponibles en el puesto {ptoTbjo} con HH estimadas en SAP
                </p>
              </div>
              <button
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Buscador */}
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchBacklog}
                onChange={(e) => handleSearchBacklog(e.target.value)}
                placeholder="Buscar por N° Orden, Operación o Descripción..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* Lista de operaciones en backlog */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1 divide-y divide-slate-100">
              {loadingBacklog ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Cargando operaciones del backlog...
                </div>
              ) : backlogOps.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  No se encontraron operaciones pendientes en el backlog.
                </div>
              ) : (
                backlogOps.map((op) => (
                  <div
                    key={op.id}
                    className="pt-2 flex items-center justify-between gap-3 hover:bg-slate-50 p-2 rounded-lg transition"
                  >
                    <div className="text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-sky-700">OT: {op.numeroOrden}</span>
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                          Op: {op.numeroOperacion}
                        </span>
                        {op.revision && (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-purple-100 text-purple-800">
                            {op.revision}
                          </span>
                        )}
                      </div>
                      <div className="font-medium text-slate-900 mt-0.5">{op.textoOperacion}</div>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {op.ubicacionTecnica} | Trabajo SAP: <strong>{op.horasEstimadas} HH</strong>
                      </div>
                    </div>

                    <button
                      onClick={() => handleAddOpFromBacklog(op)}
                      className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-bold transition flex-shrink-0 cursor-pointer"
                    >
                      + Programar
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 border-t border-slate-100 flex justify-end">
              <button
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de confirmación para borrar documento de la PS y liberar espacio en Render */}
      {showDeleteDocModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4 border border-slate-200 animate-in fade-in duration-150">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5 text-red-600 font-extrabold text-base">
                <AlertTriangle className="w-5 h-5" />
                <span>Gestión de Almacenamiento en Render</span>
              </div>
              <button
                type="button"
                onClick={() => setShowDeleteDocModal(false)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              El documento <strong className="text-slate-800">{data?.dotacion?.archivoNombre}</strong> está guardado de forma permanente en la base de datos de <strong>PS{semana}{anio}</strong>. Si en el futuro suben los niveles de uso de Render o deseas liberar espacio, elige cómo proceder:
            </p>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => handleDeleteDocumento(false)}
                disabled={deletingDoc}
                className="w-full text-left p-3.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 transition cursor-pointer group"
              >
                <div className="flex items-center justify-between font-bold text-xs text-amber-900">
                  <span>1. Solo borrar archivo Excel guardado</span>
                  <span className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded-full font-extrabold">Recomendado</span>
                </div>
                <p className="text-[11px] text-amber-800 mt-1">
                  Elimina los bytes del archivo Excel de la base de datos para liberar espacio en Render inmediatamente. <strong>Las operaciones cargadas e informes de esta semana se conservan intactos.</strong>
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleDeleteDocumento(true)}
                disabled={deletingDoc}
                className="w-full text-left p-3.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 transition cursor-pointer group"
              >
                <div className="font-bold text-xs text-red-900">
                  2. Borrar documento Y limpiar operaciones de la semana
                </div>
                <p className="text-[11px] text-red-800 mt-1">
                  Elimina el archivo Excel y desvincula las operaciones de PS{semana}{anio}, dejando la semana vacía para volver a cargarla desde cero.
                </p>
              </button>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowDeleteDocModal(false)}
                disabled={deletingDoc}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Diagnóstico Técnico de Importación */}
      {showDebugModal && uploadDebugLogs && (
        <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full p-6 space-y-4 border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-amber-100 text-amber-800 rounded-xl">
                  <Terminal className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-base">
                    Diagnóstico Técnico de Importación PS
                  </h3>
                  <p className="text-xs text-slate-500">
                    Traza paso a paso del procesamiento en el servidor
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDebugModal(false)}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="bg-slate-950 text-emerald-400 font-mono text-xs p-4 rounded-xl max-h-96 overflow-y-auto space-y-1.5 shadow-inner border border-slate-800 select-text">
              {uploadDebugLogs.map((log, index) => {
                const isError = log.includes('error') || log.includes('Error') || log.includes('0 operaciones');
                const isWarning = log.includes('respaldo') || log.includes('Fin de tabla');
                return (
                  <div
                    key={index}
                    className={`leading-relaxed ${
                      isError ? 'text-red-400 font-semibold' : isWarning ? 'text-amber-300' : 'text-emerald-400'
                    }`}
                  >
                    {log}
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(uploadDebugLogs.join('\n'));
                  alert('Traza de diagnóstico copiada al portapapeles');
                }}
                className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer flex items-center gap-1.5"
              >
                📋 Copiar Traza
              </button>
              <button
                type="button"
                onClick={() => setShowDebugModal(false)}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default ProgramacionSemanal;
