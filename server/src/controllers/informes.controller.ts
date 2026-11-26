import { Request, Response } from 'express';
import prisma from '../database/db';
import { AuthenticatedRequest } from '../middlewares/auth.middleware';
import fs from 'fs';
import path from 'path';
import b2Storage from '../services/b2Storage.service';

async function normalizeAnexosFotosInput(anexosFotos: any): Promise<string | null | undefined> {
  if (anexosFotos === undefined) return undefined;
  if (anexosFotos === null) return null;

  if (Array.isArray(anexosFotos)) {
    const normalized = await b2Storage.normalizeFotosList(anexosFotos, 'informes/anexos');
    return JSON.stringify(normalized);
  }

  if (typeof anexosFotos === 'string') {
    const trimmed = anexosFotos.trim();
    if (!trimmed) return '';
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const normalized = await b2Storage.normalizeFotosList(parsed, 'informes/anexos');
        return JSON.stringify(normalized);
      }
    } catch {
      // No es JSON array, puede ser un Data URL o URI simple
    }
    return b2Storage.normalizeAndUpload(trimmed, 'informes/anexos');
  }

  return JSON.stringify(anexosFotos);
}

async function resolveInformeMedia(informe: any): Promise<any> {
  if (!informe) return informe;
  const [lugarObraFotoUrl, anexosFotos, firmaElaboroUrl, firmaAproboUrl, fotos] = await Promise.all([
    informe.lugarObraFotoUrl ? b2Storage.resolveUrl(informe.lugarObraFotoUrl) : Promise.resolve(informe.lugarObraFotoUrl),
    informe.anexosFotos ? b2Storage.resolveFotosJson(informe.anexosFotos) : Promise.resolve(informe.anexosFotos),
    informe.firmaElaboroUrl ? b2Storage.resolveUrl(informe.firmaElaboroUrl) : Promise.resolve(informe.firmaElaboroUrl),
    informe.firmaAproboUrl ? b2Storage.resolveUrl(informe.firmaAproboUrl) : Promise.resolve(informe.firmaAproboUrl),
    Array.isArray(informe.fotos) ? b2Storage.resolveFotosList(informe.fotos) : Promise.resolve(informe.fotos)
  ]);

  return {
    ...informe,
    lugarObraFotoUrl,
    anexosFotos,
    firmaElaboroUrl,
    firmaAproboUrl,
    fotos
  };
}

function deduplicateFotosInput(fotos: any[]): Array<{
  etapa: string;
  url: string;
  diagnosticoTecnico: string;
  pieDeFoto: string;
}> {
  if (!Array.isArray(fotos)) return [];
  const seenUrls = new Set<string>();
  const unique: Array<{
    etapa: string;
    url: string;
    diagnosticoTecnico: string;
    pieDeFoto: string;
  }> = [];

  for (const f of fotos) {
    const url = typeof f === 'string' ? f : f?.url;
    if (!url || typeof url !== 'string') continue;
    const key = url.trim();
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);

    unique.push({
      etapa: 'Comentario',
      url: key,
      diagnosticoTecnico: (f?.diagnosticoTecnico || f?.comentario || 'Comentario de registro').trim(),
      pieDeFoto: (f?.pieDeFoto || '').trim()
    });
  }
  return unique;
}

async function cleanDuplicateFotosInDB(informe: any) {
  if (!informe || !Array.isArray(informe.fotos) || informe.fotos.length <= 1) {
    return informe;
  }

  const seenUrls = new Set<string>();
  const uniqueFotos: any[] = [];
  const duplicateIds: string[] = [];

  for (const f of informe.fotos) {
    const key = (f.url || '').trim();
    if (!key || seenUrls.has(key)) {
      if (f.id) duplicateIds.push(f.id);
    } else {
      seenUrls.add(key);
      uniqueFotos.push(f);
    }
  }

  if (duplicateIds.length > 0) {
    try {
      await prisma.fotoInformeCRR.deleteMany({
        where: { id: { in: duplicateIds } }
      });
    } catch {
      // ignore cleanup error
    }
    informe.fotos = uniqueFotos;
  }

  return informe;
}

export class InformesController {
  /**
   * Listar todos los informes técnicos CRR (optimizado en memoria para Render/Cloud)
   */
  public static async list(req: Request, res: Response) {
    try {
      const informes = await prisma.informeCRR.findMany({
        orderBy: { fechaElaboracion: 'desc' },
        include: {
          responsable: {
            select: { id: true, nombre: true, email: true, rol: true }
          },
          fotos: {
            select: {
              id: true,
              etapa: true,
              diagnosticoTecnico: true,
              pieDeFoto: true
              // Se excluye 'url' (base64) del listado masivo para evitar saturar la memoria RAM (512MB) de Render.
              // El detalle completo con imágenes de alta resolución se entrega bajo demanda vía getById (/api/informes/:id).
            }
          }
        }
      });

      return res.json(informes);
    } catch (error: any) {
      return res.status(500).json({ message: 'Error al listar informes CRR', error: error.message });
    }
  }

  /**
   * Obtener detalle de informe CRR por ID o código
   */
  public static async getById(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const informe = await prisma.informeCRR.findFirst({
        where: {
          OR: [{ id }, { codigoInforme: id }]
        },
        include: {
          responsable: {
            select: { id: true, nombre: true, email: true, rol: true }
          },
          fotos: true
        }
      });

      if (!informe) {
        return res.status(404).json({ message: 'Informe CRR no encontrado' });
      }

      await cleanDuplicateFotosInDB(informe);

      const resolved = await resolveInformeMedia(informe);
      return res.json(resolved);
    } catch (error: any) {
      return res.status(500).json({ message: 'Error al obtener informe', error: error.message });
    }
  }

  /**
   * Crear informe técnico modelo CRR
   */
  public static async create(req: AuthenticatedRequest, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({ message: 'Usuario no autenticado' });
      }

      const count = await prisma.informeCRR.count();
      const correlativo = String(count + 1).padStart(5, '0');
      const anio = new Date().getFullYear();
      const defaultCodigo = `INF_ CRR – ${correlativo} - ${anio}`;

      const {
        codigoInforme = defaultCodigo,
        tipoInforme = 'INFORME PRELIMINAR',
        titulo,
        empresaContratista = 'A DEFINIR',
        observaciones = '',
        distribucion = 'Inspección Técnica Arauco / Operaciones 340CRR',
        copiaAsignada = 'Inspección Técnica Arauco',
        avisoNumero,
        ordenNumero,
        ubicacionTecnica,
        objetivo = 'Describir el objetivo de la obra o relevamiento.',
        lugarObraTexto = 'Captura de imagen de la zona de la obra o descripción.',
        lugarObraFotoUrl,
        anexosTexto = 'Agregar planos o elementos que complementen al informe.',
        anexosFotos,
        normativaArauco = 'Especificación Técnica Arauco ET-PINT-01 / Criterios HSE Mitigación de Riesgos Físicos.',
        computosMetricos,
        montajeAndamios,
        preparacionSuperficie,
        criterioReemplazoPerfiles,
        esquemaPintura,
        ordenAseoDossier,
        firmaElaboroUrl,
        fotos = []
      } = req.body;

      const fotosUnicas = await b2Storage.normalizeFotosList(deduplicateFotosInput(fotos), 'informes/fotos');
      const lugarObraStored = lugarObraFotoUrl
        ? await b2Storage.normalizeAndUpload(String(lugarObraFotoUrl), 'informes/lugar-obra')
        : lugarObraFotoUrl;
      const anexosStored = await normalizeAnexosFotosInput(anexosFotos);
      const firmaElaboroStored = firmaElaboroUrl
        ? await b2Storage.normalizeAndUpload(String(firmaElaboroUrl), 'informes/firmas')
        : firmaElaboroUrl;

      const nuevoInforme = await prisma.informeCRR.create({
        data: {
          codigoInforme,
          tipoInforme,
          titulo: titulo || `Informe Técnico Estructural ${avisoNumero || '340CRR'}`,
          empresaContratista,
          observaciones,
          distribucion,
          copiaAsignada,
          responsableId: req.user.id,
          avisoNumero,
          ordenNumero,
          ubicacionTecnica,
          objetivo,
          lugarObraTexto,
          lugarObraFotoUrl: lugarObraStored,
          anexosTexto,
          anexosFotos: anexosStored,
          normativaArauco,
          computosMetricos,
          montajeAndamios,
          preparacionSuperficie,
          criterioReemplazoPerfiles,
          esquemaPintura,
          ordenAseoDossier,
          firmaElaboroUrl: firmaElaboroStored,
          fotos: {
            create: fotosUnicas
          }
        },
        include: {
          fotos: true,
          responsable: {
            select: { id: true, nombre: true, email: true }
          }
        }
      });

      const resolvedNuevo = await resolveInformeMedia(nuevoInforme);
      return res.status(201).json(resolvedNuevo);
    } catch (error: any) {
      return res.status(500).json({ message: 'Error al generar informe CRR', error: error.message });
    }
  }

  /**
   * Actualizar / Editar un informe técnico existente sin duplicar fotos
   */
  public static async update(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      const existente = await prisma.informeCRR.findUnique({ where: { id } });

      if (!existente) {
        return res.status(404).json({ message: 'Informe CRR no encontrado para editar' });
      }

      const {
        codigoInforme,
        tipoInforme,
        titulo,
        empresaContratista,
        observaciones,
        distribucion,
        copiaAsignada,
        avisoNumero,
        ordenNumero,
        ubicacionTecnica,
        objetivo,
        lugarObraTexto,
        lugarObraFotoUrl,
        anexosTexto,
        anexosFotos,
        firmaElaboroUrl,
        fotos
      } = req.body;

      const fotosUnicas = Array.isArray(fotos)
        ? await b2Storage.normalizeFotosList(deduplicateFotosInput(fotos), 'informes/fotos')
        : null;
      const lugarObraStored =
        lugarObraFotoUrl !== undefined
          ? lugarObraFotoUrl
            ? await b2Storage.normalizeAndUpload(String(lugarObraFotoUrl), 'informes/lugar-obra')
            : null
          : undefined;
      const anexosStored = await normalizeAnexosFotosInput(anexosFotos);
      const firmaElaboroStored =
        firmaElaboroUrl !== undefined
          ? firmaElaboroUrl
            ? await b2Storage.normalizeAndUpload(String(firmaElaboroUrl), 'informes/firmas')
            : existente.firmaElaboroUrl
          : undefined;

      const actualizado = await prisma.$transaction(async (tx) => {
        if (fotosUnicas !== null) {
          await tx.fotoInformeCRR.deleteMany({
            where: { informeId: id }
          });
        }

        return await tx.informeCRR.update({
          where: { id },
          data: {
            ...(codigoInforme !== undefined && { codigoInforme: String(codigoInforme).trim() }),
            ...(tipoInforme !== undefined && { tipoInforme: String(tipoInforme) }),
            ...(titulo !== undefined && { titulo: String(titulo) }),
            ...(empresaContratista !== undefined && { empresaContratista: String(empresaContratista) }),
            ...(observaciones !== undefined && { observaciones: String(observaciones) }),
            ...(distribucion !== undefined && { distribucion: String(distribucion) }),
            ...(copiaAsignada !== undefined && { copiaAsignada: String(copiaAsignada) }),
            ...(avisoNumero !== undefined && { avisoNumero: avisoNumero ? String(avisoNumero) : null }),
            ...(ordenNumero !== undefined && { ordenNumero: ordenNumero ? String(ordenNumero) : null }),
            ...(ubicacionTecnica !== undefined && { ubicacionTecnica: ubicacionTecnica ? String(ubicacionTecnica) : null }),
            ...(objetivo !== undefined && { objetivo: String(objetivo) }),
            ...(lugarObraTexto !== undefined && { lugarObraTexto: String(lugarObraTexto) }),
            ...(lugarObraStored !== undefined && { lugarObraFotoUrl: lugarObraStored }),
            ...(anexosTexto !== undefined && { anexosTexto: String(anexosTexto) }),
            ...(anexosStored !== undefined && { anexosFotos: anexosStored }),
            ...(firmaElaboroStored !== undefined && { firmaElaboroUrl: firmaElaboroStored }),
            ...(fotosUnicas !== null && {
              fotos: {
                create: fotosUnicas
              }
            })
          },
          include: {
            fotos: true,
            responsable: {
              select: { id: true, nombre: true, email: true }
            }
          }
        });
      });

      const resolvedActualizado = await resolveInformeMedia(actualizado);
      return res.json(resolvedActualizado);
    } catch (error: any) {
      return res.status(500).json({ message: 'Error al actualizar el informe CRR', error: error.message });
    }
  }

  /**
   * Exportar vista HTML lista para imprimir / PDF
   */
  public static async exportHTML(req: Request, res: Response) {
    try {
      const { id } = req.params;
      const informe = await prisma.informeCRR.findFirst({
        where: { OR: [{ id }, { codigoInforme: id }] },
        include: {
          responsable: true,
          fotos: true
        }
      });

      if (!informe) {
        return res.status(404).send('Informe no encontrado');
      }

      await cleanDuplicateFotosInDB(informe);

      const resolvedInforme = await resolveInformeMedia(informe);
      Object.assign(informe, resolvedInforme);

      const templatePath = path.resolve(__dirname, '../../../templates/informe-crr-modelo.html');
      let html = fs.readFileSync(templatePath, 'utf8');

      // Cargar logo base64 si existe
      let logoDataUri = '/logo-arauco.png';
      try {
        const logoTxtPath = path.resolve(__dirname, '../../../templates/logo-base64.txt');
        if (fs.existsSync(logoTxtPath)) {
          const b64 = fs.readFileSync(logoTxtPath, 'utf8').trim();
          logoDataUri = `data:image/png;base64,${b64}`;
        }
      } catch (e) {
        // Fallback a ruta estática
      }

      // Reemplazar variables del encabezado y metadatos
      html = html
        .replace(/{{logoBase64}}/g, logoDataUri)
        .replace(/{{tipoInforme}}/g, informe.tipoInforme || 'INFORME PRELIMINAR')
        .replace(/{{codigoInforme}}/g, informe.codigoInforme)
        .replace(/{{titulo}}/g, informe.titulo)
        .replace(/{{empresaContratista}}/g, informe.empresaContratista || 'A DEFINIR')
        .replace(/{{observaciones}}/g, informe.observaciones || 'Sin observaciones registradas.')
        .replace(/{{fechaElaboracion}}/g, new Date(informe.fechaElaboracion).toLocaleDateString('es-CL'))
        .replace(/{{avisoNumero}}/g, informe.avisoNumero || 'N/A')
        .replace(/{{distribucion}}/g, informe.distribucion || 'Inspección Técnica Arauco / Operaciones 340CRR')
        .replace(/{{copiaAsignada}}/g, informe.copiaAsignada || 'Inspección Técnica Arauco')
        .replace(/{{ubicacionTecnica}}/g, informe.ubicacionTecnica || 'Planta Industrial Celulosa Puerto Esperanza')
        .replace(/{{responsableNombre}}/g, informe.responsable?.nombre || 'DAC.')
        .replace(/{{aprobadorNombre}}/g, informe.aprobadorNombre || 'Inspección Técnica Arauco');

      // Sección 1: Objetivo
      html = html.replace(/{{objetivo}}/g, informe.objetivo || 'Describir el objetivo de la obra o relevamiento.');

      // Sección 2: Lugar de la obra
      html = html.replace(/{{lugarObraTexto}}/g, informe.lugarObraTexto || 'Captura de imagen de la zona de la obra o descripción.');
      if (informe.lugarObraFotoUrl) {
        html = html
          .replace('{{#if lugarObraFotoUrl}}', '')
          .replace('{{/if}}', '')
          .replace(/{{lugarObraFotoUrl}}/g, informe.lugarObraFotoUrl);
      } else {
        html = html.replace(/{{#if lugarObraFotoUrl}}[\s\S]*?{{else}}/, '').replace('{{/if}}', '');
      }

      // Sección 3: Fotos y Comentarios (sin etiquetas de Antes/Durante/Después y sin duplicados)
      let fotosHtml = '';
      if (informe.fotos && informe.fotos.length > 0) {
        for (const foto of informe.fotos) {
          fotosHtml += `
            <div class="photo-card">
              <img src="${foto.url}" alt="Foto del Informe" class="photo-card-img" />
              <div class="photo-card-body">
                <div class="photo-diagnostico">${foto.diagnosticoTecnico || 'Comentario de trabajo'}</div>
                ${foto.pieDeFoto ? `<div class="photo-pie">${foto.pieDeFoto}</div>` : ''}
              </div>
            </div>
          `;
        }
      } else {
        fotosHtml = `
          <div style="grid-column: 1 / -1; padding: 18px; text-align: center; color: #94a3b8; font-size: 9pt; border: 1px dashed #cbd5e1; border-radius: 6px;">
            No se han registrado fotos y comentarios en este informe.
          </div>
        `;
      }
      html = html.replace('{{fotosHtml}}', fotosHtml);

      // Sección 4: Anexos
      html = html.replace(/{{anexosTexto}}/g, informe.anexosTexto || 'Agregar planos o elementos que complementen al informe.');
      let anexosFotosHtml = '';
      if (informe.anexosFotos) {
        try {
          const parsed = JSON.parse(informe.anexosFotos);
          if (Array.isArray(parsed) && parsed.length > 0) {
            anexosFotosHtml = '<div class="anexos-grid">';
            for (const item of parsed) {
              const url = typeof item === 'string' ? item : item.url;
              anexosFotosHtml += `<img src="${url}" alt="Anexo Plano o Elemento" class="anexo-item-img" />`;
            }
            anexosFotosHtml += '</div>';
          }
        } catch (e) {
          if (informe.anexosFotos.startsWith('data:') || informe.anexosFotos.startsWith('http')) {
            anexosFotosHtml = `<div class="anexos-grid"><img src="${informe.anexosFotos}" alt="Anexo Plano" class="anexo-item-img" /></div>`;
          }
        }
      }
      html = html.replace('{{anexosFotosHtml}}', anexosFotosHtml);

      // Firmas
      if (informe.firmaElaboroUrl) {
        html = html
          .replace('{{#if firmaElaboroUrl}}', '')
          .replace('{{/if}}', '')
          .replace('{{firmaElaboroUrl}}', informe.firmaElaboroUrl);
      } else {
        html = html.replace(/{{#if firmaElaboroUrl}}[\s\S]*?{{\/if}}/, '');
      }

      if (informe.firmaAproboUrl) {
        html = html
          .replace('{{#if firmaAproboUrl}}', '')
          .replace('{{/if}}', '')
          .replace('{{firmaAproboUrl}}', informe.firmaAproboUrl);
      } else {
        html = html.replace(/{{#if firmaAproboUrl}}[\s\S]*?{{\/if}}/, '');
      }

      res.setHeader('Content-Type', 'text/html');
      return res.send(html);
    } catch (error: any) {
      return res.status(500).send(`Error al renderizar HTML de informe: ${error.message}`);
    }
  }

  /**
   * Eliminar un informe técnico individual por ID (y sus fotos asociadas)
   */
  public static async deleteById(req: AuthenticatedRequest, res: Response) {
    try {
      const { id } = req.params;
      await prisma.fotoInformeCRR.deleteMany({ where: { informeId: id } });
      await prisma.informeCRR.delete({ where: { id } });
      return res.json({ message: 'Informe eliminado exitosamente' });
    } catch (error: any) {
      return res.status(500).json({ message: 'Error al eliminar el informe', error: error.message });
    }
  }

  /**
   * Eliminar múltiples informes seleccionados (borrado selectivo por lote)
   */
  public static async deleteBatch(req: AuthenticatedRequest, res: Response) {
    try {
      const { ids } = req.body;
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ message: 'Seleccione al menos un informe para eliminar.' });
      }

      await prisma.fotoInformeCRR.deleteMany({
        where: { informeId: { in: ids } }
      });

      const deleted = await prisma.informeCRR.deleteMany({
        where: { id: { in: ids } }
      });

      return res.json({
        message: `${deleted.count} informe(s) eliminado(s) correctamente.`,
        deletedCount: deleted.count
      });
    } catch (error: any) {
      return res.status(500).json({ message: 'Error al eliminar informes seleccionados', error: error.message });
    }
  }
}
