// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let i18n;

async function loadModules() {
    vi.resetModules();
    i18n = await import('../../src/i18n.js');
    return import('../../src/ui/components.js');
}

function setUrl(search = '') {
    window.history.replaceState({}, '', `/${search}`);
}

function setBrowserLanguage(language) {
    Object.defineProperty(window.navigator, 'language', {
        configurable: true,
        get: () => language
    });
}

beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '';
    document.documentElement.lang = 'zh';
    setUrl();
    setBrowserLanguage('en-US');
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('getCurrentLang', () => {
    it('prefers a supported URL language on first resolution', async () => {
        setUrl('?lang=ja');
        localStorage.setItem('language', 'ko');
        await loadModules();

        expect(i18n.getCurrentLang()).toBe('ja');
    });

    it('falls back to localStorage, then the browser language, then the default', async () => {
        localStorage.setItem('language', 'ko');
        await loadModules();
        expect(i18n.getCurrentLang()).toBe('ko');

        localStorage.clear();
        await loadModules();
        expect(i18n.getCurrentLang()).toBe('en');

        setBrowserLanguage('fr-FR');
        await loadModules();
        expect(i18n.getCurrentLang()).toBe('zh');
    });

    it('resolves the URL only once instead of on every call', async () => {
        setUrl('?lang=en');
        await loadModules();
        expect(i18n.getCurrentLang()).toBe('en');

        setUrl('?lang=ja');
        expect(i18n.getCurrentLang()).toBe('en');
    });

    it('keeps an explicit user choice over a later URL change', async () => {
        setUrl('?lang=en');
        await loadModules();
        i18n.getCurrentLang();

        i18n.setLanguage('zh');
        setUrl('?lang=ja');

        expect(i18n.getCurrentLang()).toBe('zh');
        expect(i18n.t('title')).toBe('魔法咒语解析');
    });
});

describe('language synchronization', () => {
    it('syncs html lang, storage and the selector when the language changes', async () => {
        setUrl('?lang=en');
        const components = await loadModules();
        document.body.innerHTML = `
            <select id="langSelect">
                <option value="zh">中文</option>
                <option value="en">English</option>
                <option value="ja">日本語</option>
                <option value="ko">한국어</option>
            </select>`;

        components.initLanguage();
        const langSelect = document.getElementById('langSelect');
        expect(document.documentElement.lang).toBe('en');
        expect(langSelect.value).toBe('en');

        i18n.setLanguage('ko');
        expect(i18n.getCurrentLang()).toBe('ko');
        expect(localStorage.getItem('language')).toBe('ko');
        expect(document.documentElement.lang).toBe('ko');
        expect(langSelect.value).toBe('ko');

        langSelect.value = 'ja';
        langSelect.dispatchEvent(new Event('change', { bubbles: true }));
        expect(i18n.getCurrentLang()).toBe('ja');
        expect(localStorage.getItem('language')).toBe('ja');
        expect(document.documentElement.lang).toBe('ja');
        expect(langSelect.value).toBe('ja');
        expect(i18n.t('title')).toBe('AI画像メタデータ解析');
    });

    it('updates translated aria-label attributes together with visible text', async () => {
        setUrl('?lang=en');
        const components = await loadModules();
        document.body.innerHTML = `
            <button id="themeToggle" data-i18n-aria-label="toggleTheme"></button>
            <h1 data-i18n="title"></h1>`;

        components.updateI18n();

        expect(document.getElementById('themeToggle').getAttribute('aria-label')).toBe('Switch to dark theme');
        expect(document.querySelector('h1').textContent).toBe('AI Image Spell Parser');
    });
});
