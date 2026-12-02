// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchImageFile, MAX_IMAGE_BYTES } from '../../src/ui/image-source.js';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('fetchImageFile', () => {
    it('loads a validated image file', async () => {
        const blob = new Blob(['image'], { type: 'image/webp' });
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(blob, {
            status: 200,
            headers: { 'content-type': 'image/webp', 'content-length': String(blob.size) }
        })));

        const file = await fetchImageFile('https://example.com/image.webp');
        expect(file).toBeInstanceOf(File);
        expect(file.name).toBe('image.webp');
        expect(file.type).toBe('image/webp');
    });

    it('rejects unsuccessful and non-image responses', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('', { status: 404 })));
        await expect(fetchImageFile('https://example.com/missing.webp')).rejects.toThrow('HTTP 404');

        vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response('<html></html>', {
            headers: { 'content-type': 'text/html' }
        })));
        await expect(fetchImageFile('https://example.com/page')).rejects.toThrow('不是图片');
    });

    it('rejects unsafe protocols and oversized images', async () => {
        await expect(fetchImageFile('file:///tmp/image.png')).rejects.toThrow('仅支持');

        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(new Blob(['x']), {
            headers: { 'content-type': 'image/png', 'content-length': String(MAX_IMAGE_BYTES + 1) }
        })));
        await expect(fetchImageFile('https://example.com/large.png')).rejects.toThrow('25 MB');
    });

    it('aborts an in-flight request', async () => {
        vi.stubGlobal('fetch', vi.fn((_url, { signal }) => new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        })));
        const controller = new AbortController();
        const request = fetchImageFile('https://example.com/image.png', { signal: controller.signal });
        controller.abort();
        await expect(request).rejects.toThrow('已取消');
    });
});
