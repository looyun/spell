export const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

export async function fetchImageFile(url, options = {}) {
    const parsed = new URL(url, window.location.href);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('仅支持 HTTP 或 HTTPS 图片链接');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15000);
    const onAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onAbort, { once: true });

    try {
        const response = await fetch(parsed.href, { signal: controller.signal });
        if (!response.ok) {
            throw new Error(`图片加载失败：HTTP ${response.status}`);
        }

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.startsWith('image/')) {
            throw new Error('链接返回的内容不是图片');
        }

        const contentLength = Number(response.headers.get('content-length'));
        if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) {
            throw new Error('图片超过 25 MB 限制');
        }

        const blob = await response.blob();
        if (blob.size > MAX_IMAGE_BYTES) {
            throw new Error('图片超过 25 MB 限制');
        }
        if (!blob.type.startsWith('image/')) {
            throw new Error('链接返回的内容不是图片');
        }

        let filename;
        try {
            filename = decodeURIComponent(parsed.pathname.split('/').pop()) || 'dropped-image.png';
        } catch {
            filename = 'dropped-image.png';
        }
        return new File([blob], filename, { type: blob.type });
    } catch (error) {
        if (error.name === 'AbortError') {
            throw new Error(options.signal?.aborted ? '图片加载已取消' : '图片加载超时', { cause: error });
        }
        throw error;
    } finally {
        clearTimeout(timeout);
        options.signal?.removeEventListener('abort', onAbort);
    }
}
