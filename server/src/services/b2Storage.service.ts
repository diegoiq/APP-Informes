import crypto from 'crypto';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const B2_PREFIX = 'b2://';
const DEFAULT_SIGNED_TTL_SECONDS = 60 * 60 * 24; // 24 horas

interface CachedSignedUrl {
  url: string;
  expiresAtMs: number;
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'application/pdf': 'pdf',
  'application/vnd.ms-excel.sheet.macroEnabled.12': 'xlsm',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx'
};

class B2StorageService {
  private client: S3Client | null = null;
  private signedUrlCache = new Map<string, CachedSignedUrl>();

  private getConfig() {
    const endpointRaw = (process.env.B2_ENDPOINT || '').trim();
    const endpoint = endpointRaw && !endpointRaw.startsWith('http') ? `https://${endpointRaw}` : endpointRaw;
    const region = (process.env.B2_REGION || 'us-east-005').trim();
    const bucket = (process.env.B2_BUCKET || '').trim();
    const keyId = (process.env.B2_KEY_ID || '').trim();
    const appKey = (process.env.B2_APP_KEY || '').trim();

    return { endpoint, region, bucket, keyId, appKey };
  }

  public isConfigured(): boolean {
    const { endpoint, bucket, keyId, appKey } = this.getConfig();
    return Boolean(endpoint && bucket && keyId && appKey);
  }

  private getClient(): S3Client {
    if (this.client) return this.client;
    const { endpoint, region, keyId, appKey } = this.getConfig();
    this.client = new S3Client({
      endpoint,
      region,
      credentials: {
        accessKeyId: keyId,
        secretAccessKey: appKey
      },
      forcePathStyle: true
    });
    return this.client;
  }

  /**
   * Extrae la clave B2 si la URL ya es un enlace firmado de nuestro bucket.
   */
  public extractB2KeyFromUrl(url: string): string | null {
    if (!url) return null;
    if (url.startsWith(B2_PREFIX)) {
      return url.slice(B2_PREFIX.length);
    }

    const { endpoint, bucket } = this.getConfig();
    if (!endpoint || !bucket) return null;

    try {
      const parsed = new URL(url);
      const endpointHost = new URL(endpoint).host;
      if (parsed.host === endpointHost) {
        const prefix = `/${bucket}/`;
        if (parsed.pathname.startsWith(prefix)) {
          return decodeURIComponent(parsed.pathname.slice(prefix.length));
        }
      }
      if (parsed.host === `${bucket}.${endpointHost}`) {
        return decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));
      }
    } catch {
      return null;
    }

    return null;
  }

  /**
   * Sube un Buffer arbitrario a B2 y devuelve `b2://<key>`.
   */
  public async uploadBuffer(buffer: Buffer, mimeType: string, folder: string, explicitKey?: string): Promise<string> {
    const { bucket } = this.getConfig();
    if (!this.isConfigured()) {
      throw new Error('Backblaze B2 no está configurado en las variables de entorno.');
    }

    const ext = MIME_TO_EXT[mimeType] || 'bin';
    const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 32);
    const cleanFolder = folder.replace(/^\/+|\/+$/g, '');
    const key = explicitKey || `${cleanFolder}/${hash}.${ext}`;

    await this.getClient().send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: buffer,
        ContentType: mimeType
      })
    );

    return `${B2_PREFIX}${key}`;
  }

  /**
   * Si recibe un Data URL (`data:image/...;base64,...`) y B2 está configurado, lo sube a B2 y devuelve `b2://<key>`.
   * Si recibe una URL firmada de B2, la normaliza de vuelta a `b2://<key>`.
   * Si B2 no está configurado, devuelve el string original (fallback seguro).
   */
  public async normalizeAndUpload(value: string, folder: string): Promise<string> {
    if (!value || typeof value !== 'string') return value;
    const trimmed = value.trim();
    if (!trimmed) return trimmed;

    // Si ya es b2://..., mantenerlo
    if (trimmed.startsWith(B2_PREFIX)) {
      return trimmed;
    }

    // Si el frontend devolvió una URL firmada temporal de B2, revertirla a b2://key antes de guardar en BD
    const existingKey = this.extractB2KeyFromUrl(trimmed);
    if (existingKey) {
      return `${B2_PREFIX}${existingKey}`;
    }

    // Si no es Data URL o B2 no está configurado, devolver tal cual
    if (!trimmed.startsWith('data:') || !this.isConfigured()) {
      return trimmed;
    }

    const match = trimmed.match(/^data:([^;]+);base64,(.+)$/s);
    if (!match) return trimmed;

    const mimeType = match[1].trim();
    const buffer = Buffer.from(match[2], 'base64');
    return this.uploadBuffer(buffer, mimeType, folder);
  }

  /**
   * Convierte `b2://<key>` en una URL firmada temporal de descarga directa desde B2.
   * Mantiene intactos los Data URLs antiguos o URLs HTTP externas.
   */
  public async resolveUrl(value: string | null | undefined, expiresInSeconds = DEFAULT_SIGNED_TTL_SECONDS): Promise<string> {
    if (!value || typeof value !== 'string') return '';
    const trimmed = value.trim();
    if (!trimmed.startsWith(B2_PREFIX) || !this.isConfigured()) {
      return trimmed;
    }

    const key = trimmed.slice(B2_PREFIX.length);
    const now = Date.now();
    const cached = this.signedUrlCache.get(key);
    if (cached && cached.expiresAtMs - now > 5 * 60 * 1000) {
      return cached.url;
    }

    const { bucket } = this.getConfig();
    const command = new GetObjectCommand({
      Bucket: bucket,
      Key: key
    });

    const signedUrl = await getSignedUrl(this.getClient(), command, { expiresIn: expiresInSeconds });
    this.signedUrlCache.set(key, {
      url: signedUrl,
      expiresAtMs: now + expiresInSeconds * 1000
    });

    return signedUrl;
  }

  /**
   * Normaliza y sube un arreglo de objetos/strings de fotos antes de guardar en BD.
   */
  public async normalizeFotosList(fotos: any[], folder: string): Promise<any[]> {
    if (!Array.isArray(fotos) || fotos.length === 0) return [];
    return Promise.all(
      fotos.map(async (item) => {
        if (typeof item === 'string') {
          return this.normalizeAndUpload(item, folder);
        }
        if (item && typeof item === 'object' && typeof item.url === 'string') {
          return {
            ...item,
            url: await this.normalizeAndUpload(item.url, folder)
          };
        }
        return item;
      })
    );
  }

  /**
   * Resuelve todas las URLs `b2://` dentro de un arreglo de fotos (objetos con `.url` o strings).
   */
  public async resolveFotosList(fotos: any[]): Promise<any[]> {
    if (!Array.isArray(fotos) || fotos.length === 0) return [];
    return Promise.all(
      fotos.map(async (item) => {
        if (typeof item === 'string') {
          return this.resolveUrl(item);
        }
        if (item && typeof item === 'object' && typeof item.url === 'string') {
          return {
            ...item,
            url: await this.resolveUrl(item.url)
          };
        }
        return item;
      })
    );
  }

  /**
   * Resuelve un campo JSON stringificado de fotos (ej. `fotosEjecucion`, `anexosFotos`, `fotosInspeccion`).
   */
  public async resolveFotosJson(rawJson: string | null | undefined): Promise<string | null | undefined> {
    if (!rawJson || typeof rawJson !== 'string') return rawJson;
    const trimmed = rawJson.trim();
    if (!trimmed.includes(B2_PREFIX)) return rawJson;

    if (trimmed.startsWith(B2_PREFIX)) {
      return this.resolveUrl(trimmed);
    }

    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        const resolved = await this.resolveFotosList(parsed);
        return JSON.stringify(resolved);
      }
    } catch {
      // Si no es JSON válido, devolver original
    }
    return rawJson;
  }

  /**
   * Genera una URL firmada PUT para que el dispositivo suba directamente a B2 sin pasar por Render.
   */
  public async getPresignedUpload(
    mimeType: string,
    folder: string,
    fileHash?: string
  ): Promise<{ uploadUrl: string; downloadUrl: string; b2Uri: string; key: string } | null> {
    if (!this.isConfigured()) return null;

    const { bucket } = this.getConfig();
    const ext = MIME_TO_EXT[mimeType] || 'jpg';
    const cleanFolder = folder.replace(/^\/+|\/+$/g, '');
    const id = fileHash && /^[a-f0-9]{16,64}$/i.test(fileHash)
      ? fileHash.slice(0, 32)
      : crypto.randomUUID().replace(/-/g, '');
    const key = `${cleanFolder}/${id}.${ext}`;

    const putCmd = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: mimeType
    });
    const uploadUrl = await getSignedUrl(this.getClient(), putCmd, { expiresIn: 900 });
    const b2Uri = `${B2_PREFIX}${key}`;
    const downloadUrl = await this.resolveUrl(b2Uri);

    return { uploadUrl, downloadUrl, b2Uri, key };
  }

  /**
   * Elimina un objeto en B2 si su URI empieza con `b2://`.
   */
  public async deleteIfB2(value: string | null | undefined): Promise<void> {
    if (!value || !value.startsWith(B2_PREFIX) || !this.isConfigured()) return;
    const key = value.slice(B2_PREFIX.length);
    const { bucket } = this.getConfig();
    await this.getClient().send(
      new DeleteObjectCommand({
        Bucket: bucket,
        Key: key
      })
    );
    this.signedUrlCache.delete(key);
  }
}

export const b2Storage = new B2StorageService();
export default b2Storage;
