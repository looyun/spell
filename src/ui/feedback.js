import { t } from '../i18n.js';

const activeToasts = new Set();

function createIcon(symbol) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#icon-${symbol}`);
    svg.append(use);
    return svg;
}

export function showToast(message, type = 'info', duration = 4000) {
    const region = document.getElementById('toastRegion');
    if (!region || !message) return null;

    while (activeToasts.size >= 3) dismissToast(activeToasts.values().next().value);

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const text = document.createElement('span');
    text.className = 'toast-message';
    text.textContent = message;

    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', t('dismissNotification'));
    close.append(createIcon('close'));
    close.addEventListener('click', () => dismissToast(toast));

    toast.append(createIcon(type === 'error' ? 'info' : 'check'), text, close);
    region.append(toast);
    activeToasts.add(toast);
    toast.dismissTimer = window.setTimeout(() => dismissToast(toast), duration);
    return toast;
}

export function dismissToast(toast) {
    if (!toast || !activeToasts.has(toast)) return;
    activeToasts.delete(toast);
    window.clearTimeout(toast.dismissTimer);
    toast.classList.add('is-leaving');
    window.setTimeout(() => toast.remove(), 150);
}

export function announceUploadStatus(message) {
    const status = document.getElementById('uploadStatus');
    if (status) status.textContent = message || '';
}

export function prefersReducedMotion() {
    return typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function getScrollBehavior() {
    return prefersReducedMotion() ? 'auto' : 'smooth';
}
