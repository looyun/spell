import { t, getCurrentLang, setLanguage } from '../i18n.js';
import sampleImages from '../assets/data/sample-images.json';
import { renderJsonMetadata } from './display.js';
import { getScrollBehavior, prefersReducedMotion, showToast } from './feedback.js';

const GAP = 0;
const ROW_HEIGHT = 167.5;
const DEFAULT_UPLOAD_WIDTH = 200;
const MAX_UPLOADED_IMAGES = 30;
const MAX_PHOTO_ITEM_WIDTH = 600;
const MIN_PHOTO_ITEM_WIDTH = 80;
const DRAG_THRESHOLD = 3;

const uploadedItems = [];
const uploadedFiles = new WeakSet();
let photoObserver = null;
let photoObserverRoot = null;

export function updateI18n() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
        const key = el.getAttribute('data-i18n');
        el.textContent = t(key);
    });

    document.querySelectorAll('[data-i18n-aria-label]').forEach(el => {
        const key = el.getAttribute('data-i18n-aria-label');
        el.setAttribute('aria-label', t(key));
    });

    document.querySelectorAll('[data-i18n-alt]').forEach(el => {
        el.setAttribute('alt', t(el.getAttribute('data-i18n-alt')));
    });

    document.querySelectorAll('[data-i18n-title]').forEach(el => {
        el.setAttribute('title', t(el.getAttribute('data-i18n-title')));
    });

    syncThemeControl();
}

function syncThemeControl() {
    const themeToggle = document.getElementById('themeToggle');
    if (!themeToggle) return;
    const isDark = document.documentElement.classList.contains('dark');
    themeToggle.setAttribute('aria-pressed', String(isDark));
    themeToggle.title = t(isDark ? 'switchToLight' : 'switchToDark');
    themeToggle.setAttribute('aria-label', t(isDark ? 'switchToLight' : 'switchToDark'));
    themeToggle.dataset.i18nAriaLabel = isDark ? 'switchToLight' : 'switchToDark';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#14151d' : '#f7f8fc');
}

export function initTheme() {
    const themeToggle = document.getElementById('themeToggle');
    if (!themeToggle) return;
    syncThemeControl();

    themeToggle.addEventListener('click', () => {
        const isDark = document.documentElement.classList.toggle('dark');
        try {
            localStorage.setItem('theme', isDark ? 'dark' : 'light');
        } catch {
            // The selected theme still applies for this page view.
        }
        syncThemeControl();
    });
}

export function initLanguage() {
    const lang = getCurrentLang();
    document.documentElement.lang = lang;

    const langSelect = document.getElementById('langSelect');
    if (!langSelect) return;

    langSelect.value = lang;
    langSelect.addEventListener('change', (e) => {
        setLanguage(e.target.value);
        updateI18n();
    });
}

export function initJsonToggle() {
    const jsonToggle = document.getElementById('jsonToggle');
    const jsonViewer = document.getElementById('jsonViewer');
    const resultDiv = document.getElementById('result');

    if (!jsonToggle || !jsonViewer) return;

    const syncExpandedState = () => {
        const expanded = !jsonToggle.classList.contains('collapsed');
        jsonToggle.setAttribute('aria-controls', jsonViewer.id || 'jsonViewer');
        jsonToggle.setAttribute('aria-expanded', String(expanded));
        jsonViewer.setAttribute('aria-hidden', String(!expanded));
        jsonViewer.inert = !expanded;
    };

    syncExpandedState();

    jsonToggle.addEventListener('click', () => {
        const wasExpanded = !jsonToggle.classList.contains('collapsed');
        jsonToggle.classList.toggle('collapsed');
        jsonViewer.classList.toggle('collapsed');
        syncExpandedState();

        if (!wasExpanded) renderJsonMetadata();

        const behavior = getScrollBehavior();
        if (wasExpanded) {
            resultDiv?.scrollIntoView({ behavior, block: 'start' });
        } else {
            jsonToggle.scrollIntoView({ behavior, block: 'nearest' });
        }
    });
}

export function initScrollToTop() {
    const scrollToTopBtn = document.getElementById('scrollToTop');
    if (!scrollToTopBtn) return;

    let frame = null;
    const syncVisibility = () => {
        frame = null;
        const visible = window.scrollY > 480;
        scrollToTopBtn.classList.toggle('hidden', !visible);
        scrollToTopBtn.classList.toggle('visible', visible);
    };
    const scheduleSync = () => {
        if (frame !== null) return;
        frame = window.requestAnimationFrame(syncVisibility);
    };

    window.addEventListener('scroll', scheduleSync, { passive: true });
    syncVisibility();
    scrollToTopBtn.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: getScrollBehavior() });
    });
}

function getPhotoItemWidth(aspectRatio) {
    const width = (Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1) * ROW_HEIGHT;
    return Math.min(MAX_PHOTO_ITEM_WIDTH, Math.max(MIN_PHOTO_ITEM_WIDTH, width));
}

function getRowWidth(row) {
    let width = 0;
    Array.from(row.children).forEach(item => {
        if (item.classList.contains('photo-item-clone')) return;
        width += (parseFloat(item.dataset.width) || item.offsetWidth || DEFAULT_UPLOAD_WIDTH) + GAP;
    });
    return width;
}

function appendImageToShorterRow(itemElement) {
    const row1 = document.getElementById('photoRow1');
    const row2 = document.getElementById('photoRow2');
    if (!row1 || !row2) return;

    const targetRow = getRowWidth(row1) <= getRowWidth(row2) ? row1 : row2;
    targetRow.appendChild(itemElement);
}

function createPhotoItem(width, imgUrl, altText = 'Image', { srcSet = '', sizes = '', originalUrl = imgUrl, objectUrl = false, file = null } = {}) {
    const item = document.createElement('div');
    item.className = 'photo-item';
    item.style.width = `${width}px`;
    item.style.height = `${ROW_HEIGHT}px`;
    item.dataset.width = width;
    item.dataset.loadState = 'idle';
    if (objectUrl) item.dataset.objectUrl = 'true';

    const accessibleLabel = (file && file.name) || altText || 'Image';
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.setAttribute('aria-label', accessibleLabel);

    const skeleton = document.createElement('div');
    skeleton.className = 'skeleton';
    skeleton.setAttribute('aria-hidden', 'true');

    const img = document.createElement('img');
    img.className = 'photo-img';
    img.alt = accessibleLabel;
    img.decoding = 'async';
    img.draggable = false;
    // Keep the real source out of the DOM until the item enters the viewport.
    img.dataset.src = imgUrl;
    img.dataset.originalUrl = originalUrl;
    if (srcSet) img.setAttribute('data-srcset', srcSet);
    if (sizes) img.setAttribute('data-sizes', sizes);

    const activate = () => {
        window.dispatchEvent(new CustomEvent('photowall:image-click', {
            detail: { url: img.dataset.originalUrl, file }
        }));
    };

    img.addEventListener('click', activate);
    item.addEventListener('click', event => {
        if (event.target === item || event.target === skeleton) activate();
    });

    item.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
        event.preventDefault();
        if (event.repeat) return;
        activate();
    });

    item.appendChild(skeleton);
    item.appendChild(img);
    item._photoAction = { url: originalUrl, file };
    return item;
}

function loadImageIntoItem(item) {
    const img = item.querySelector('.photo-img');
    const skeleton = item.querySelector('.skeleton');
    if (!img || item.dataset.loadState !== 'idle') return;

    item.dataset.loadState = 'loading';
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');

    const onLoad = () => {
        item.dataset.loadState = 'loaded';
        img.classList.add('loaded');
        img.classList.remove('error');
        skeleton?.classList.add('hidden');

        // Uploaded files do not carry dimensions in the File API. Resize from
        // the single lazy image request rather than preloading another copy.
        if (item.dataset.objectUrl === 'true' && img.naturalWidth > 0 && img.naturalHeight > 0) {
            const width = getPhotoItemWidth(img.naturalWidth / img.naturalHeight);
            item.style.width = `${width}px`;
            item.dataset.width = width;
            appendImageToShorterRow(item);
            scheduleMarqueeRefresh();
        }
    };

    const onError = () => {
        item.dataset.loadState = 'error';
        img.classList.add('error');
        skeleton?.classList.add('hidden');
        console.error('Failed to load image:', img.dataset.src);
        if (item.dataset.clone !== 'true') showToast(t('imageLoadFailed'), 'error');
    };

    img.addEventListener('load', onLoad, { once: true });
    img.addEventListener('error', onError, { once: true });

    // Assign srcset first so src remains the responsive image's fallback.
    if (img.dataset.srcset) img.srcset = img.dataset.srcset;
    if (img.dataset.sizes) img.sizes = img.dataset.sizes;
    img.src = img.dataset.src;

    if (img.complete && img.naturalWidth > 0) onLoad();
}

function loadVisiblePhotoItems() {
    const root = document.getElementById('photoWallScroller');
    if (!root || root.clientWidth === 0 || root.clientHeight === 0) return;
    const bounds = root.getBoundingClientRect();

    root.querySelectorAll('.photo-item[data-load-state="idle"]').forEach(item => {
        const rect = item.getBoundingClientRect();
        const horizontallyVisible = rect.right > bounds.left - 100 && rect.left < bounds.right + 100;
        const verticallyVisible = rect.bottom > 0 && rect.top < window.innerHeight;
        if (horizontallyVisible && verticallyVisible) loadImageIntoItem(item);
    });
}

let idleLoadTimer = null;

function hasIdlePhotoItems() {
    return document.querySelector('.photo-item[data-load-state="idle"]') !== null;
}

function stopIdlePhotoPolling() {
    if (idleLoadTimer === null) return;
    window.clearInterval(idleLoadTimer);
    idleLoadTimer = null;
}

// The marquee moves items with a composited transform, which browsers do not
// always report to IntersectionObserver. Poll the visible edge while idle
// thumbnails remain so moving items never stay on their skeleton.
function startIdlePhotoPolling() {
    if (idleLoadTimer !== null || !hasIdlePhotoItems()) return;
    if (marqueeWall && !marqueeWall.classList.contains('is-visible')) return;
    idleLoadTimer = window.setInterval(() => {
        loadVisiblePhotoItems();
        if (!hasIdlePhotoItems() || (marqueeWall && !marqueeWall.classList.contains('is-visible'))) {
            stopIdlePhotoPolling();
        }
    }, 500);
}

function observePhotoItem(item) {
    if (typeof IntersectionObserver === 'undefined') {
        loadImageIntoItem(item);
        return;
    }

    const root = document.getElementById('photoWallScroller');
    if (!photoObserver || photoObserverRoot !== root) {
        photoObserver?.disconnect();
        photoObserverRoot = root;
        photoObserver = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                loadImageIntoItem(entry.target);
                photoObserver.unobserve(entry.target);
            });
        }, { root, rootMargin: '100px' });
    }
    photoObserver.observe(item);
}

export async function addToPhotoWall(file, altText = 'Image') {
    if (!(file instanceof File) || !file.type.startsWith('image/')) return false;
    if (uploadedFiles.has(file)) return false;

    let objectUrl;
    try {
        objectUrl = URL.createObjectURL(file);
    } catch (error) {
        console.error('Failed to create object URL:', error);
        return false;
    }

    uploadedFiles.add(file);
    const item = createPhotoItem(DEFAULT_UPLOAD_WIDTH, objectUrl, altText, {
        originalUrl: objectUrl,
        objectUrl: true,
        file
    });

    while (uploadedItems.length >= MAX_UPLOADED_IMAGES) {
        const oldest = uploadedItems.shift();
        if (photoObserver) photoObserver.unobserve(oldest);
        const oldestImage = oldest.querySelector('.photo-img');
        const oldestUrl = oldestImage?.getAttribute('data-src');
        oldest.remove();
        if (oldestUrl) URL.revokeObjectURL(oldestUrl);
    }

    uploadedItems.push(item);
    appendImageToShorterRow(item);
    observePhotoItem(item);
    loadVisiblePhotoItems();
    startIdlePhotoPolling();
    scheduleMarqueeRefresh();
    return true;
}

function getImageSortKey(image) {
    return [
        image?.filename || image?.url || '',
        image?.srcSet || '',
        image?.width ?? '',
        image?.height ?? ''
    ].join('\u0000');
}

function compareImageKeys(a, b) {
    if (a.key < b.key) return -1;
    if (a.key > b.key) return 1;
    return 0;
}

// Arrange a row from widest to narrowest while alternating extremes, so seams
// between the two rows never fall into a predictable staircase.
function arrangeRow(items) {
    const sorted = [...items].sort((a, b) => b.width - a.width || compareImageKeys(a, b));
    const arranged = [];
    let left = 0;
    let right = sorted.length - 1;
    while (left <= right) {
        arranged.push(sorted[left]);
        left += 1;
        if (left <= right) {
            arranged.push(sorted[right]);
            right -= 1;
        }
    }
    return arranged.map(item => item.image);
}

export function distributeImages(images) {
    // Canonicalize first: the manifest order may change between builds or
    // browsers, but the visual layout must not.
    const normalized = images.map(image => {
        const ratio = Number.isFinite(image?.aspectRatio) && image.aspectRatio > 0
            ? image.aspectRatio
            : 1;
        return {
            image,
            width: getPhotoItemWidth(ratio),
            key: getImageSortKey(image)
        };
    }).sort(compareImageKeys);

    // Alternating the canonical order keeps the two rows visually staggered.
    // It is deterministic and normally keeps the row widths within one item of
    // each other; fall back to longest-first balancing for unusual ratios.
    const alternating = [[], []];
    normalized.forEach((item, index) => alternating[index % 2].push(item));
    const alternatingDiff = Math.abs(
        alternating[0].reduce((sum, item) => sum + item.width, 0) -
        alternating[1].reduce((sum, item) => sum + item.width, 0)
    );
    const maxWidth = normalized.reduce((max, item) => Math.max(max, item.width), 0);
    if (alternatingDiff <= maxWidth) {
        return {
            row1: alternating[0].map(item => item.image),
            row2: alternating[1].map(item => item.image)
        };
    }

    // Longest-processing-time balancing: place the widest remaining image into
    // the currently shorter row. Ties resolve to row one by canonical key.
    const balanceOrder = [...normalized].sort((a, b) =>
        b.width - a.width || compareImageKeys(a, b));
    const rows = [[], []];
    const totals = [0, 0];

    for (const item of balanceOrder) {
        const target = totals[0] <= totals[1] ? 0 : 1;
        rows[target].push(item);
        totals[target] += item.width;
    }

    return {
        row1: arrangeRow(rows[0]),
        row2: arrangeRow(rows[1])
    };
}

let marqueeWall = null;
let marqueeRefreshFrame = null;

function createPhotoClone(item) {
    const clone = item.cloneNode(true);
    clone.classList.add('photo-item-clone');
    clone.dataset.clone = 'true';
    clone.dataset.objectUrl = 'false';
    clone.setAttribute('aria-hidden', 'true');
    clone.removeAttribute('role');
    clone.tabIndex = -1;

    const img = clone.querySelector('.photo-img');
    if (img) {
        img.alt = '';
        img.draggable = false;
    }
    if (clone.dataset.loadState !== 'loaded') {
        clone.dataset.loadState = 'idle';
        loadImageIntoItem(clone);
    }

    const action = item._photoAction;
    clone.addEventListener('click', () => {
        if (!action) return;
        window.dispatchEvent(new CustomEvent('photowall:image-click', {
            detail: { url: action.url, file: action.file }
        }));
    });
    return clone;
}

function getRowGap(row) {
    const styles = window.getComputedStyle(row);
    return parseFloat(styles.columnGap || styles.gap) || 0;
}

function refreshPhotoMarquee() {
    marqueeRefreshFrame = null;
    const scroller = document.getElementById('photoWallScroller');
    const rows = [document.getElementById('photoRow1'), document.getElementById('photoRow2')]
        .filter(Boolean);
    if (!scroller || rows.length === 0) return;

    rows.forEach(row => {
        row.querySelectorAll('.photo-item-clone').forEach(clone => clone.remove());
    });

    if (prefersReducedMotion()) {
        rows.forEach(row => {
            row.style.removeProperty('--marquee-distance');
            row.style.removeProperty('--marquee-duration');
        });
        return;
    }

    const viewportWidth = scroller.clientWidth;
    rows.forEach(row => {
        const originals = Array.from(row.querySelectorAll('.photo-item'));
        if (originals.length === 0) {
            row.style.removeProperty('--marquee-distance');
            row.style.removeProperty('--marquee-duration');
            return;
        }

        const gap = getRowGap(row);
        // Keep sub-pixel widths so the loop seam stays aligned with the
        // responsive inline sizes set by syncRowHeight.
        const setWidth = originals.reduce((sum, item) =>
            sum + item.getBoundingClientRect().width, 0) + gap * (originals.length - 1);
        // Include the flex gap that sits between the original set and its clone.
        const distance = setWidth + gap;
        const copies = Math.max(1, Math.ceil(viewportWidth / Math.max(distance, 1)));

        const fragment = document.createDocumentFragment();
        for (let copy = 0; copy < copies; copy += 1) {
            originals.forEach(item => fragment.appendChild(createPhotoClone(item)));
        }
        row.appendChild(fragment);

        row.style.setProperty('--marquee-distance', `${-distance}px`);
        row.style.setProperty('--marquee-duration', `${Math.max(12, distance / 28).toFixed(2)}s`);
    });
}

function scheduleMarqueeRefresh() {
    if (marqueeRefreshFrame !== null) return;
    const requestFrame = window.requestAnimationFrame || (callback => window.setTimeout(callback, 0));
    marqueeRefreshFrame = requestFrame(refreshPhotoMarquee);
}

function isElementInViewport(element) {
    const rect = element.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth || 0;
    const visibleWidth = Math.min(rect.right, viewportWidth) - Math.max(rect.left, 0);
    const visibleHeight = Math.min(rect.bottom, viewportHeight) - Math.max(rect.top, 0);
    if (visibleWidth <= 0 || visibleHeight <= 0) return false;
    // A sliver at the edge of the viewport is not worth compositing a moving
    // wall for; start once a meaningful part of it can actually be seen.
    return visibleHeight >= Math.min(rect.height, viewportHeight) * 0.1;
}

function syncMarqueeVisibility() {
    if (!marqueeWall) return;
    const visible = !document.hidden && isElementInViewport(marqueeWall);
    marqueeWall.classList.toggle('is-visible', visible);
    if (visible) startIdlePhotoPolling();
    else stopIdlePhotoPolling();
}

function setupPhotoMarquee() {
    const wall = document.getElementById('photoWall');
    if (!wall) return;

    if (!marqueeWall) {
        marqueeWall = wall;
        window.addEventListener('scroll', syncMarqueeVisibility, { passive: true });
        window.addEventListener('resize', syncMarqueeVisibility, { passive: true });
        document.addEventListener('visibilitychange', syncMarqueeVisibility);
        syncMarqueeVisibility();
    }

    refreshPhotoMarquee();
}

function setupPhotoWallNavigation() {
    if (document.getElementById('photoWall')?.classList.contains('photo-wall-marquee')) return;
    try {
        const scroller = document.getElementById('photoWallScroller');
        const wall = document.getElementById('photoWall');
        const scrollLeftBtn = document.getElementById('scrollLeftBtn');
        const scrollRightBtn = document.getElementById('scrollRightBtn');

        if (!scroller || !scrollLeftBtn || !scrollRightBtn || !wall) {
            throw new Error('Required DOM elements not found');
        }

        const scrollStep = scroller.clientWidth * 0.8;

        scrollLeftBtn.addEventListener('click', () => {
            scroller.scrollBy({ left: -scrollStep, behavior: getScrollBehavior() });
        });

        scrollRightBtn.addEventListener('click', () => {
            scroller.scrollBy({ left: scrollStep, behavior: getScrollBehavior() });
        });

        let activePointerId = null;
        let startX = 0;
        let scrollLeft = 0;
        let suppressClick = false;
        let resetClickTimer = null;

        // Preserve native vertical touch scrolling; horizontal movement is
        // handled by pointer events for mouse, pen and touch alike.
        wall.style.touchAction = 'pan-y';

        const finishDrag = (event) => {
            if (activePointerId === null || event.pointerId !== activePointerId) return;
            activePointerId = null;
            wall.style.cursor = '';
            scroller.style.cursor = '';
            if (wall.hasPointerCapture(event.pointerId)) {
                wall.releasePointerCapture(event.pointerId);
            }
            // The synthetic click follows pointerup. Suppress that one click,
            // then restore normal clicks even when no click is generated.
            clearTimeout(resetClickTimer);
            resetClickTimer = setTimeout(() => { suppressClick = false; }, 0);
        };

        wall.addEventListener('pointerdown', (e) => {
            if (!e.isPrimary || e.button !== 0 || activePointerId !== null) return;
            clearTimeout(resetClickTimer);
            activePointerId = e.pointerId;
            suppressClick = false;
            startX = e.clientX;
            scrollLeft = scroller.scrollLeft;
            wall.style.cursor = 'grabbing';
            scroller.style.cursor = 'grabbing';
        });

        wall.addEventListener('pointermove', (e) => {
            if (e.pointerId !== activePointerId) return;
            const dx = e.clientX - startX;
            if (Math.abs(dx) > DRAG_THRESHOLD) {
                if (!suppressClick) {
                    try {
                        wall.setPointerCapture(e.pointerId);
                    } catch {
                        // Pointer capture is optional (e.g. older embedded browsers).
                    }
                }
                suppressClick = true;
                e.preventDefault();
            }
            scroller.scrollLeft = scrollLeft - dx * 1.2;
        });

        wall.addEventListener('pointerup', finishDrag);
        wall.addEventListener('pointercancel', (e) => {
            suppressClick = false;
            finishDrag(e);
        });

        wall.addEventListener('click', (e) => {
            if (!suppressClick) return;
            suppressClick = false;
            e.preventDefault();
            e.stopImmediatePropagation();
        }, true);
    } catch (error) {
        console.error('Photo wall navigation setup failed:', error);
    }
}

export function initPhotoWall() {
    setupPhotoWallNavigation();

    const scroller = document.getElementById('photoWallScroller');
    if (scroller) {
        let lastCompact = null;
        const syncRowHeight = () => {
            const compact = typeof window.matchMedia === 'function' &&
                window.matchMedia('(max-width: 767px)').matches;
            // Resizing within one breakpoint does not change the row height;
            // skip the DOM writes and marquee rebuild in that case.
            if (compact === lastCompact) return;
            lastCompact = compact;

            const rowHeight = compact ? 133.5 : 167.5;
            scroller.querySelectorAll('.photo-item:not(.photo-item-clone)').forEach(item => {
                const ratio = Number(item.dataset.width) / ROW_HEIGHT;
                item.style.height = `${rowHeight}px`;
                item.style.width = `${Math.min(MAX_PHOTO_ITEM_WIDTH, Math.max(MIN_PHOTO_ITEM_WIDTH, ratio * rowHeight))}px`;
            });
            scheduleMarqueeRefresh();
        };
        syncRowHeight();
        window.addEventListener('resize', syncRowHeight, { passive: true });

        let frame = null;
        const scheduleVisibleLoad = () => {
            if (frame !== null) return;
            frame = window.requestAnimationFrame(() => {
                frame = null;
                loadVisiblePhotoItems();
            });
        };
        scroller.addEventListener('scroll', scheduleVisibleLoad, { passive: true });
        window.addEventListener('resize', scheduleVisibleLoad, { passive: true });
    }

    // 延迟到浏览器空闲时加载照片墙，避免阻塞首屏关键路径。
    // The manifest is static: no per-image imports or eager network requests.
    const schedule = window.requestIdleCallback || ((cb) => setTimeout(cb, 1));
    schedule(() => {
        try {
            const row1El = document.getElementById('photoRow1');
            const row2El = document.getElementById('photoRow2');
            if (!row1El || !row2El) return;

            const { row1, row2 } = distributeImages(sampleImages);
            const frag1 = document.createDocumentFragment();
            const frag2 = document.createDocumentFragment();

            for (const image of row1) {
                frag1.appendChild(createPhotoItem(
                    getPhotoItemWidth(image.aspectRatio),
                    image.url,
                    image.filename || 'Initial image',
                    { srcSet: image.srcSet, sizes: image.sizes, originalUrl: image.url }
                ));
            }
            for (const image of row2) {
                frag2.appendChild(createPhotoItem(
                    getPhotoItemWidth(image.aspectRatio),
                    image.url,
                    image.filename || 'Initial image',
                    { srcSet: image.srcSet, sizes: image.sizes, originalUrl: image.url }
                ));
            }

            row1El.appendChild(frag1);
            row2El.appendChild(frag2);
            row1El.querySelectorAll('.photo-item').forEach(observePhotoItem);
            row2El.querySelectorAll('.photo-item').forEach(observePhotoItem);
            loadVisiblePhotoItems();
            setupPhotoMarquee();
        } catch (error) {
            console.error('初始化照片墙失败:', error);
        }
    }, { timeout: 1000 });
}
