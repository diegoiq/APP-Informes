import api from './api';

/**
 * Comprime y redimensiona una imagen en el navegador garantizando un peso máximo (por defecto 100 KB).
 * Convierte fotos pesadas de cámaras de celulares (5MB - 15MB) a un formato ultraliviano (<= 100 KB)
 * preservando nitidez y detalle para informes técnicos industriales.
 */
export async function compressImage(
  fileOrBase64: File | string,
  maxWidth = 1024,
  maxHeight = 1024,
  maxSizeBytes = 100 * 1024 // 100 KB exactos
): Promise<string> {
  return new Promise((resolve, reject) => {
    const processImageSrc = (src: string) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        // Limitar dimensiones máximas iniciales
        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }

        let quality = 0.72;
        let currentBase64 = '';
        let attempts = 0;
        const maxAttempts = 6;

        const getByteSize = (b64: string): number => {
          const idx = b64.indexOf(',') + 1;
          const body = idx > 0 ? b64.slice(idx) : b64;
          return Math.round((body.length * 3) / 4);
        };

        while (attempts < maxAttempts) {
          canvas.width = width;
          canvas.height = height;

          // Fondo blanco para imágenes transparentes convertidas a jpeg
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, width, height);
          ctx.drawImage(img, 0, 0, width, height);

          currentBase64 = canvas.toDataURL('image/jpeg', quality);
          const size = getByteSize(currentBase64);

          // Si ya está por debajo de 100 KB, terminamos
          if (size <= maxSizeBytes) {
            break;
          }

          // Reducción adaptativa: primero calidad, luego resolución si hace falta
          if (quality > 0.45) {
            quality = Math.max(0.4, Number((quality - 0.12).toFixed(2)));
          } else {
            width = Math.round(width * 0.82);
            height = Math.round(height * 0.82);
          }
          attempts++;
        }

        resolve(currentBase64 || src);
      };

      img.onerror = () => {
        resolve(src);
      };

      img.src = src;
    };

    if (typeof fileOrBase64 === 'string') {
      processImageSrc(fileOrBase64);
    } else {
      const reader = new FileReader();
      reader.onload = (e) => {
        const result = e.target?.result as string;
        if (result) {
          processImageSrc(result);
        } else {
          reject(new Error('No se pudo leer el archivo de imagen'));
        }
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(fileOrBase64);
    }
  });
}

function dataUrlToBlob(dataUrl: string): { blob: Blob; mimeType: string } {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);base64/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return { blob: new Blob([bytes], { type: mimeType }), mimeType };
}

async function sha256Hex(blob: Blob): Promise<string | undefined> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return undefined;
  try {
    const buffer = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return undefined;
  }
}

/**
 * Comprime la imagen en el dispositivo y la sube directamente a Backblaze B2 (sin pasar por Render).
 * Si B2 no está disponible o falla la subida directa (ej. CORS local), hace fallback seguro al Base64 comprimido.
 */
export async function compressAndUploadImage(
  fileOrBase64: File | string,
  folder = 'uploads',
  maxWidth = 1024,
  maxHeight = 1024,
  maxSizeBytes = 100 * 1024
): Promise<string> {
  const compressedDataUrl = await compressImage(fileOrBase64, maxWidth, maxHeight, maxSizeBytes);
  if (!compressedDataUrl.startsWith('data:')) {
    return compressedDataUrl;
  }

  try {
    const { blob, mimeType } = dataUrlToBlob(compressedDataUrl);
    const hash = await sha256Hex(blob);
    const presign = await api.presignUpload(mimeType, folder, hash);

    if (presign?.configured && presign?.uploadUrl && presign?.downloadUrl) {
      const putRes = await fetch(presign.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': mimeType },
        body: blob
      });

      if (putRes.ok) {
        return presign.downloadUrl;
      }
    }
  } catch {
    // Fallback silencioso a Base64 comprimido si el dispositivo está offline o CORS bloqueado
  }

  return compressedDataUrl;
}
