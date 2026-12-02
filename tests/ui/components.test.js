// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { manifest } = vi.hoisted(() => ({
    manifest: Array.from({ length: 128 }, (_, index) => ({
        filename: `a${index}.webp`,
        url: `samples/a${index}.webp`,
        srcSet: `samples/a${index}-320.webp 320w, samples/a${index}-640.webp 640w`,
        sizes: '200px',
        width: index % 2 ? 640 : 320,
        height: 320,
        aspectRatio: index % 2 ? 2 : 1
    }))
}));

vi.mock('../../src/assets/data/sample-images.json', () => ({ default: manifest }));

let components;
let observers;

function setupDom() {
    document.body.innerHTML = `
        <div id="photoWall" class="photo-wall photo-wall-marquee">
            <div id="photoWallScroller">
                <div id="photoRow1"></div>
                <div id="photoRow2"></div>
            </div>
        </div>
        <button id="scrollLeftBtn"></button>
        <button id="scrollRightBtn"></button>`;
    window.requestIdleCallback = vi.fn(callback => callback());
    document.getElementById('photoWall').setPointerCapture = vi.fn();
    document.getElementById('photoWall').releasePointerCapture = vi.fn();
    document.getElementById('photoWall').hasPointerCapture = vi.fn(() => false);
    observers = [];
    vi.stubGlobal('IntersectionObserver', class {
        constructor(callback, options) {
            this.callback = callback;
            this.options = options;
            this.observe = vi.fn();
            this.unobserve = vi.fn();
            this.disconnect = vi.fn();
            observers.push(this);
        }
    });
}

async function initWall() {
    const { initPhotoWall } = await import('../../src/ui/components.js');
    initPhotoWall();
}

beforeEach(async () => {
    vi.resetModules();
    setupDom();
    let nextUrl = 0;
    const NativeURL = URL;
    vi.stubGlobal('URL', class extends NativeURL {
        static createObjectURL = vi.fn(() => `blob:upload-${++nextUrl}`);
        static revokeObjectURL = vi.fn();
    });
    components = await import('../../src/ui/components.js');
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('initPhotoWall', () => {
    it('balances a large manifest across both rows', async () => {
        await initWall();

        const row1 = document.getElementById('photoRow1');
        const row2 = document.getElementById('photoRow2');
        const originals = [...row1.children, ...row2.children]
            .filter(item => !item.classList.contains('photo-item-clone'));
        expect(originals).toHaveLength(manifest.length);
        expect(row1.children.length).toBeGreaterThan(0);
        expect(row2.children.length).toBeGreaterThan(0);

        const widths = originals.map(item => Number(item.dataset.width));
        const sumWidths = (row) => Array.from(row.children)
            .filter(item => !item.classList.contains('photo-item-clone'))
            .reduce((sum, item) => sum + Number(item.dataset.width), 0);
        expect(Math.abs(sumWidths(row1) - sumWidths(row2))).toBeLessThanOrEqual(Math.max(...widths));
        expect(observers[0].observe).toHaveBeenCalledTimes(manifest.length);
    });

    it('duplicates each row for a seamless loop and tracks viewport visibility', async () => {
        await initWall();
        const wall = document.getElementById('photoWall');
        const row1 = document.getElementById('photoRow1');
        const clones = row1.querySelectorAll('.photo-item-clone');

        expect(clones.length).toBeGreaterThan(0);
        expect(row1.style.getPropertyValue('--marquee-distance')).not.toBe('');
        expect(clones[0].getAttribute('aria-hidden')).toBe('true');
        expect(clones[0].tabIndex).toBe(-1);

        const listener = vi.fn();
        window.addEventListener('photowall:image-click', listener);
        clones[0].click();
        expect(listener).toHaveBeenCalledOnce();

        wall.getBoundingClientRect = vi.fn(() => ({
            top: 100, bottom: 300, left: 0, right: 600, width: 600, height: 200
        }));
        window.dispatchEvent(new Event('scroll'));
        await new Promise(resolve => setTimeout(resolve, 40));
        expect(wall.classList.contains('is-visible')).toBe(true);

        wall.getBoundingClientRect = vi.fn(() => ({
            top: -500, bottom: -300, left: 0, right: 600, width: 600, height: 200
        }));
        window.dispatchEvent(new Event('scroll'));
        await new Promise(resolve => setTimeout(resolve, 40));
        expect(wall.classList.contains('is-visible')).toBe(false);
    });

    it('skips loop clones when reduced motion is preferred', async () => {
        vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
        await initWall();
        expect(document.querySelectorAll('.photo-item-clone')).toHaveLength(0);
    });

    it('produces the same layout regardless of manifest order', () => {
        const forward = components.distributeImages(manifest);
        const reversed = components.distributeImages([...manifest].reverse());
        const shuffled = components.distributeImages(
            [...manifest].sort((a, b) => b.filename.localeCompare(a.filename))
        );

        const names = (rows) => [rows.row1, rows.row2]
            .map(row => row.map(image => image.filename));
        expect(names(reversed)).toEqual(names(forward));
        expect(names(shuffled)).toEqual(names(forward));
        expect([...names(forward)[0], ...names(forward)[1]].sort())
            .toEqual(manifest.map(image => image.filename).sort());
    });

    it('bounds idle scheduling so the photo wall cannot starve', async () => {
        await initWall();
        expect(window.requestIdleCallback).toHaveBeenCalledWith(expect.any(Function), { timeout: 1000 });
    });

    it('creates items without requesting images until observed', async () => {
        await initWall();

        const img = document.querySelector('.photo-img');
        const expectedSrc = img.dataset.src;
        const expectedSrcset = img.dataset.srcset;
        expect(img.hasAttribute('src')).toBe(false);
        expect(img.hasAttribute('srcset')).toBe(false);
        expect(img.hasAttribute('sizes')).toBe(false);
        expect(expectedSrc).toMatch(/^samples\/a\d+\.webp$/);
        expect(expectedSrcset).toMatch(/samples\/a\d+-320\.webp 320w/);
        expect(img.dataset.sizes).toBe('200px');
        expect(img.draggable).toBe(false);

        observers[0].callback([{ target: img.closest('.photo-item'), isIntersecting: true }]);

        expect(img.src).toContain(expectedSrc);
        expect(img.srcset).toBe(expectedSrcset);
        expect(img.sizes).toBe('200px');
        expect(observers[0].unobserve).toHaveBeenCalledWith(img.closest('.photo-item'));
    });

    it('dispatches the original manifest URL when a sample is clicked', async () => {
        await initWall();
        const listener = vi.fn();
        window.addEventListener('photowall:image-click', listener);
        const image = document.querySelector('.photo-img');
        const expectedUrl = image.dataset.originalUrl;

        image.click();
        document.querySelector('.photo-item').click();

        expect(listener).toHaveBeenCalledTimes(2);
        expect(listener.mock.calls[0][0].detail.url).toBe(expectedUrl);
        expect(listener.mock.calls[1][0].detail.url).toBe(expectedUrl);
    });

    it('marks an image as failed when loading emits an error', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        await initWall();
        const item = document.querySelector('.photo-item');
        const img = item.querySelector('.photo-img');
        observers[0].callback([{ target: item, isIntersecting: true }]);

        img.dispatchEvent(new Event('error'));

        expect(item.dataset.loadState).toBe('error');
        expect(img.classList.contains('error')).toBe(true);
        expect(item.querySelector('.skeleton').classList.contains('hidden')).toBe(true);
    });
});

describe('addToPhotoWall', () => {
    it('accepts a File, creates an object URL and observes the item', async () => {
        const file = new File(['image'], 'upload.png', { type: 'image/png' });

        await expect(components.addToPhotoWall(file, 'Uploaded image')).resolves.toBe(true);

        expect(URL.createObjectURL).toHaveBeenCalledWith(file);
        const item = document.querySelector('.photo-item');
        expect(item.querySelector('img').dataset.src).toBe('blob:upload-1');
        expect(item.querySelector('img').hasAttribute('src')).toBe(false);
        expect(item.getAttribute('role')).toBe('button');
        expect(item.getAttribute('aria-label')).toBe('upload.png');
        expect(observers[0].observe).toHaveBeenCalledWith(item);

        const listener = vi.fn();
        window.addEventListener('photowall:image-click', listener);
        item.querySelector('img').click();
        expect(listener.mock.calls[0][0].detail.file).toBe(file);
    });

    it('keeps only 30 uploads and revokes the oldest object URL', async () => {
        const files = Array.from({ length: 31 }, (_, index) =>
            new File(['image'], `${index}.png`, { type: 'image/png' }));

        for (const file of files) {
            await expect(components.addToPhotoWall(file)).resolves.toBe(true);
        }

        expect(document.querySelectorAll('.photo-item')).toHaveLength(30);
        expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:upload-1');
        const remainingUrls = Array.from(document.querySelectorAll('.photo-img'), (img) => img.dataset.src);
        expect(remainingUrls).toContain('blob:upload-2');
        expect(remainingUrls).toContain('blob:upload-31');
        expect(remainingUrls).not.toContain('blob:upload-1');
    });

    it('caps ultra-wide uploads so they cannot break the photo wall layout', async () => {
        const file = new File(['image'], 'panorama.png', { type: 'image/png' });
        await components.addToPhotoWall(file);
        const item = document.querySelector('.photo-item');
        const img = item.querySelector('.photo-img');

        Object.defineProperty(img, 'naturalWidth', { configurable: true, value: 4000 });
        Object.defineProperty(img, 'naturalHeight', { configurable: true, value: 200 });
        observers[0].callback([{ target: item, isIntersecting: true }]);
        img.dispatchEvent(new Event('load'));

        expect(Number(item.dataset.width)).toBe(600);
        expect(item.style.width).toBe('600px');
    });

    it('rejects non-File values without creating an object URL', async () => {
        await expect(components.addToPhotoWall('samples/a0.webp')).resolves.toBe(false);
        expect(URL.createObjectURL).not.toHaveBeenCalled();
        expect(document.querySelectorAll('.photo-item')).toHaveLength(0);
    });
});

describe('photo wall keyboard access', () => {
    it('makes each photo item a focusable button labelled by its filename', async () => {
        await initWall();
        const item = document.querySelector('.photo-item');
        const expectedLabel = item.getAttribute('aria-label');

        expect(item.getAttribute('role')).toBe('button');
        expect(item.tabIndex).toBe(0);
        expect(expectedLabel).toMatch(/^a\d+\.webp$/);
        expect(item.querySelector('.photo-img').alt).toBe(expectedLabel);

        item.focus();
        expect(document.activeElement).toBe(item);
    });

    it('dispatches the same image click event on Enter and Space', async () => {
        await initWall();
        const listener = vi.fn();
        window.addEventListener('photowall:image-click', listener);
        const item = document.querySelector('.photo-item');
        const expectedUrl = item.querySelector('.photo-img').dataset.originalUrl;

        const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
        item.dispatchEvent(enter);
        expect(enter.defaultPrevented).toBe(true);
        expect(listener).toHaveBeenCalledOnce();
        expect(listener.mock.calls[0][0].detail.url).toBe(expectedUrl);

        const space = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
        item.dispatchEvent(space);
        expect(space.defaultPrevented).toBe(true);
        expect(listener).toHaveBeenCalledTimes(2);
        expect(listener.mock.calls[1][0].detail.url).toBe(expectedUrl);
    });
});

describe('photo wall marquee mode', () => {
    it('leaves scrolling to the marquee and keeps normal clicks working', async () => {
        await initWall();
        const scroller = document.getElementById('photoWallScroller');
        const img = document.querySelector('.photo-img');
        const listener = vi.fn();
        window.addEventListener('photowall:image-click', listener);
        scroller.scrollLeft = 100;

        const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10 });
        Object.defineProperties(event, {
            pointerId: { value: 1 },
            isPrimary: { value: true }
        });
        img.dispatchEvent(event);
        img.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));

        expect(scroller.scrollLeft).toBe(100);
        expect(listener).toHaveBeenCalledOnce();
    });
});

describe('initJsonToggle', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <div id="result">
                <button id="jsonToggle" aria-expanded="true" aria-controls="jsonViewer">
                    <span>Full Metadata</span>
                </button>
                <div id="jsonViewer"></div>
            </div>
            <button id="scrollToTop" class="hidden"></button>`;
        Element.prototype.scrollIntoView = vi.fn();
    });

    it('uses the same collapsed initial state in development and production', () => {
        document.getElementById('jsonToggle').classList.add('collapsed');
        document.getElementById('jsonViewer').classList.add('collapsed');
        components.initJsonToggle();

        expect(document.getElementById('jsonToggle').getAttribute('aria-expanded')).toBe('false');
        expect(document.getElementById('jsonViewer').getAttribute('aria-hidden')).toBe('true');
    });

    it('keeps aria-expanded and aria-hidden in sync with the collapsed state', () => {
        components.initJsonToggle();

        const toggle = document.getElementById('jsonToggle');
        const viewer = document.getElementById('jsonViewer');

        expect(toggle.getAttribute('aria-controls')).toBe('jsonViewer');
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(viewer.getAttribute('aria-hidden')).toBe('false');

        toggle.click();

        expect(toggle.classList.contains('collapsed')).toBe(true);
        expect(viewer.classList.contains('collapsed')).toBe(true);
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(viewer.getAttribute('aria-hidden')).toBe('true');

        toggle.click();

        expect(toggle.classList.contains('collapsed')).toBe(false);
        expect(viewer.classList.contains('collapsed')).toBe(false);
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(viewer.getAttribute('aria-hidden')).toBe('false');
    });
});

describe('theme and page navigation', () => {
    beforeEach(() => {
        document.documentElement.classList.remove('dark');
        document.body.innerHTML = `
            <meta name="theme-color" content="#f7f8fc">
            <button id="themeToggle" data-i18n-aria-label="toggleTheme"></button>
            <button id="scrollToTop" class="hidden"></button>`;
        window.scrollTo = vi.fn();
        window.requestAnimationFrame = vi.fn(callback => { callback(); return 1; });
    });

    it('persists the theme and exposes the current state accessibly', () => {
        components.initTheme();
        const toggle = document.getElementById('themeToggle');
        expect(toggle.getAttribute('aria-pressed')).toBe('false');

        toggle.click();

        expect(document.documentElement.classList.contains('dark')).toBe(true);
        expect(localStorage.getItem('theme')).toBe('dark');
        expect(toggle.getAttribute('aria-pressed')).toBe('true');
        expect(toggle.getAttribute('aria-label')).toMatch(/浅色|light|ライト|라이트/);
    });

    it('shows the back-to-top control by scroll position and scrolls to the real top', () => {
        components.initScrollToTop();
        const button = document.getElementById('scrollToTop');
        Object.defineProperty(window, 'scrollY', { configurable: true, value: 700 });
        window.dispatchEvent(new Event('scroll'));

        expect(button.classList.contains('hidden')).toBe(false);
        expect(button.classList.contains('visible')).toBe(true);
        button.click();
        expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
    });
});
