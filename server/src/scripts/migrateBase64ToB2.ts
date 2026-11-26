import 'dotenv/config';
import prisma from '../database/db';
import b2Storage from '../services/b2Storage.service';

/**
 * Script de migración única:
 * Convierte todas las fotos Base64 almacenadas en PostgreSQL (Supabase) a objetos en Backblaze B2 (`b2://...`),
 * reduciendo drásticamente el tamaño de la base de datos y el egress.
 *
 * Uso:
 *   npm run migrate:b2 --workspace=server
 */
async function main() {
  if (!b2Storage.isConfigured()) {
    console.error('❌ Backblaze B2 no está configurado. Define B2_ENDPOINT, B2_BUCKET, B2_KEY_ID y B2_APP_KEY en server/.env');
    process.exit(1);
  }

  console.log('🚀 Iniciando migración de imágenes Base64 a Backblaze B2...\n');

  let migratedCount = 0;

  // 1. FotoInformeCRR
  const fotosInforme = await prisma.fotoInformeCRR.findMany({
    where: { url: { startsWith: 'data:' } },
    select: { id: true, url: true }
  });
  console.log(`📸 FotoInformeCRR pendientes: ${fotosInforme.length}`);
  for (const f of fotosInforme) {
    const b2Url = await b2Storage.normalizeAndUpload(f.url, 'informes/fotos');
    if (b2Url !== f.url) {
      await prisma.fotoInformeCRR.update({ where: { id: f.id }, data: { url: b2Url } });
      migratedCount++;
    }
  }

  // 2. InformeCRR (lugarObraFotoUrl, anexosFotos, firmaElaboroUrl, firmaAproboUrl)
  const informes = await prisma.informeCRR.findMany({
    select: {
      id: true,
      lugarObraFotoUrl: true,
      anexosFotos: true,
      firmaElaboroUrl: true,
      firmaAproboUrl: true
    }
  });
  console.log(`📄 InformesCRR a revisar: ${informes.length}`);
  for (const inf of informes) {
    const updates: Record<string, string> = {};
    if (inf.lugarObraFotoUrl?.startsWith('data:')) {
      updates.lugarObraFotoUrl = await b2Storage.normalizeAndUpload(inf.lugarObraFotoUrl, 'informes/lugar-obra');
      migratedCount++;
    }
    if (inf.firmaElaboroUrl?.startsWith('data:')) {
      updates.firmaElaboroUrl = await b2Storage.normalizeAndUpload(inf.firmaElaboroUrl, 'informes/firmas');
      migratedCount++;
    }
    if (inf.firmaAproboUrl?.startsWith('data:')) {
      updates.firmaAproboUrl = await b2Storage.normalizeAndUpload(inf.firmaAproboUrl, 'informes/firmas');
      migratedCount++;
    }
    if (inf.anexosFotos && inf.anexosFotos.includes('data:')) {
      try {
        const parsed = JSON.parse(inf.anexosFotos);
        if (Array.isArray(parsed)) {
          const normalized = await b2Storage.normalizeFotosList(parsed, 'informes/anexos');
          updates.anexosFotos = JSON.stringify(normalized);
          migratedCount += parsed.length;
        }
      } catch {
        if (inf.anexosFotos.startsWith('data:')) {
          updates.anexosFotos = await b2Storage.normalizeAndUpload(inf.anexosFotos, 'informes/anexos');
          migratedCount++;
        }
      }
    }
    if (Object.keys(updates).length > 0) {
      await prisma.informeCRR.update({ where: { id: inf.id }, data: updates });
    }
  }

  // 3. OperacionOM.fotosEjecucion
  const ops = await prisma.operacionOM.findMany({
    where: { fotosEjecucion: { contains: 'data:' } },
    select: { id: true, fotosEjecucion: true }
  });
  console.log(`🛠️  OperacionOM con fotos Base64: ${ops.length}`);
  for (const op of ops) {
    if (!op.fotosEjecucion) continue;
    try {
      const parsed = JSON.parse(op.fotosEjecucion);
      if (Array.isArray(parsed)) {
        const normalized = await b2Storage.normalizeFotosList(parsed, 'operaciones');
        await prisma.operacionOM.update({
          where: { id: op.id },
          data: { fotosEjecucion: JSON.stringify(normalized) }
        });
        migratedCount += parsed.length;
      }
    } catch {
      // Ignorar JSON inválido
    }
  }

  // 4. FotoBitacora y LibroDiario
  const fotosBitacora = await prisma.fotoBitacora.findMany({
    where: { url: { startsWith: 'data:' } },
    select: { id: true, url: true }
  });
  console.log(`📓 FotoBitacora pendientes: ${fotosBitacora.length}`);
  for (const fb of fotosBitacora) {
    const b2Url = await b2Storage.normalizeAndUpload(fb.url, 'obras/fotos');
    if (b2Url !== fb.url) {
      await prisma.fotoBitacora.update({ where: { id: fb.id }, data: { url: b2Url } });
      migratedCount++;
    }
  }

  console.log(`\n✅ Migración completada. Total de elementos subidos/convertidos a B2: ${migratedCount}`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('❌ Error en migración a B2:', err);
  await prisma.$disconnect();
  process.exit(1);
});
