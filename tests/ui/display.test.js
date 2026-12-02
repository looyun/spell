// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { displayMetadata, handleFile, renderHighlightedPrompt } from '../../src/ui/display.js';

describe('renderHighlightedPrompt', () => {
    let container;

    beforeEach(() => {
        container = document.createElement('p');
    });

    it('renders untrusted prompt markup as text instead of executing it', () => {
        const prompt = '<img src=x onerror="window.spellXss=true"> cat';

        renderHighlightedPrompt(container, prompt, [{ start: prompt.indexOf('cat'), end: prompt.length, word: 'cat' }]);

        expect(container.querySelector('img')).toBeNull();
        expect(container.textContent).toBe(prompt);
        expect(container.querySelectorAll('.highlight-character')).toHaveLength(1);
        expect(container.querySelector('.highlight-character').textContent).toBe('cat');
    });

    it('preserves emoji offsets supplied by the matcher', () => {
        const prompt = '😀cat';
        renderHighlightedPrompt(container, prompt, [{ start: 2, end: 5, word: 'cat' }]);

        expect(container.textContent).toBe(prompt);
        expect(container.querySelector('.highlight-character').textContent).toBe('cat');
    });

    it('does not render overlapping matches twice', () => {
        const prompt = 'artist name';
        renderHighlightedPrompt(container, prompt, [
            { start: 0, end: 12, word: 'artist name' },
            { start: 7, end: 11, word: 'name' }
        ]);

        expect(container.textContent).toBe(prompt);
        expect(container.querySelectorAll('span')).toHaveLength(1);
    });

    it('ignores invalid match ranges', () => {
        const prompt = 'cat';
        renderHighlightedPrompt(container, prompt, [
            { start: -1, end: 2 },
            { start: 0, end: 99 }
        ]);

        expect(container.textContent).toBe(prompt);
        expect(container.querySelector('span')).toBeNull();
    });
});

describe('handleFile', () => {
    let objectUrlIndex = 0;

    beforeEach(() => {
        document.body.innerHTML = '<div id="result" class="hidden"><img id="previewImage"></div>';
        Element.prototype.scrollIntoView = vi.fn();
        URL.createObjectURL = vi.fn(() => `blob:spell-preview-${++objectUrlIndex}`);
        URL.revokeObjectURL = vi.fn();
    });

    it('uses an object URL instead of a Base64 data URL', async () => {
        const file = new File(['image'], 'image.webp', { type: 'image/webp' });
        const preview = document.getElementById('previewImage');
        const pending = handleFile(file);
        await Promise.resolve();
        preview.dispatchEvent(new Event('load'));
        await pending;

        expect(URL.createObjectURL).toHaveBeenCalledWith(file);
        expect(preview.src).toBe('blob:spell-preview-1');
        expect(document.getElementById('result').classList.contains('hidden')).toBe(false);
    });

    it('releases the object URL when a stale preview is aborted', async () => {
        const controller = new AbortController();
        controller.abort();
        const file = new File(['image'], 'image.webp', { type: 'image/webp' });

        await expect(handleFile(file, { signal: controller.signal })).rejects.toThrow('预览已取消');
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:spell-preview-2');
    });
});

describe('displayMetadata', () => {
    beforeEach(() => {
        document.body.innerHTML = `
            <div id="generator-section"><div id="generator-content"></div></div>
            <div id="dimensions-section"><div id="dimensions-content"></div></div>
            <div id="model-section">
                <a id="model-link"></a>
                <div id="model-row" class="hidden"><div id="model-content"></div></div>
                <div id="resources-section" class="hidden"><ul id="resources-content"></ul></div>
            </div>
            <div id="generation-section">
                <div id="sampler-content"><span id="sampler-value"></span></div>
                <div id="scheduler-content"><span id="scheduler-value"></span></div>
                <div id="cfg-content"><span id="cfg-value"></span></div>
                <div id="steps-content"><span id="steps-value"></span></div>
                <div id="seed-content"><span id="seed-value"></span></div>
            </div>
            <div id="prompt-section"><p id="prompt-content"></p><button id="copy-prompt"></button></div>
            <div id="negative-prompt-section"><p id="negative-prompt-content"></p><button id="copy-negative-prompt"></button></div>
            <code id="jsonContent"></code>`;
    });

    it('shows sampler-only settings and clears stale sections on the next render', () => {
        displayMetadata({ sampler: 'euler', seed: 0, cfg: 0, steps: 0, positivePrompt: 'first' });
        expect(document.getElementById('generation-section').classList.contains('hidden')).toBe(false);
        expect(document.getElementById('seed-value').textContent).toBe('0');
        expect(document.getElementById('cfg-value').textContent).toBe('0');
        expect(document.getElementById('steps-value').textContent).toBe('0');

        displayMetadata({ scheduler: 'normal', positivePrompt: 'second' });
        expect(document.getElementById('sampler-content').classList.contains('hidden')).toBe(true);
        expect(document.getElementById('scheduler-content').classList.contains('hidden')).toBe(false);
        expect(document.getElementById('seed-content').classList.contains('hidden')).toBe(true);
        expect(document.getElementById('prompt-content').textContent).toBe('second');

        displayMetadata({});
        expect(document.getElementById('generation-section').classList.contains('hidden')).toBe(true);
        expect(document.getElementById('prompt-section').classList.contains('hidden')).toBe(true);
        expect(document.getElementById('copy-prompt').dataset.content).toBeUndefined();
    });

    it('renders workflow models and LoRA metadata without duplicating the checkpoint', () => {
        displayMetadata({
            model: 'base.safetensors',
            models: [
                { name: 'base.safetensors', type: 'checkpoint' },
                { name: 'vae.safetensors', type: 'vae' }
            ],
            loras: [
                { name: 'style.safetensors', type: 'lora', weight: 0.4, enabled: true },
                { name: 'disabled.safetensors', type: 'lora', weight: 1, enabled: false }
            ]
        });

        const section = document.getElementById('resources-section');
        const items = [...document.querySelectorAll('#resources-content li')];
        expect(section.classList.contains('hidden')).toBe(false);
        expect(document.getElementById('model-row').classList.contains('hidden')).toBe(false);
        expect(document.getElementById('model-link').classList.contains('hidden')).toBe(false);
        expect(items).toHaveLength(3);
        expect(items[0].textContent).toContain('VAE');
        expect(items[0].textContent).toContain('vae.safetensors');
        const style = items.find(item => item.textContent.includes('style.safetensors'));
        const disabled = items.find(item => item.textContent.includes('disabled.safetensors'));
        expect(style.textContent).toContain('0.4');
        expect(disabled.textContent).toMatch(/未启用|Disabled/);
        expect(document.getElementById('resources-content').textContent).not.toContain('base.safetensors');
    });

    it('shows the unified model section when only auxiliary resources exist', () => {
        displayMetadata({ models: [{ name: 'vae.safetensors', type: 'vae' }] });

        expect(document.getElementById('model-section').classList.contains('hidden')).toBe(false);
        expect(document.getElementById('model-row').classList.contains('hidden')).toBe(true);
        expect(document.getElementById('model-link').classList.contains('hidden')).toBe(true);
        expect(document.querySelector('#resources-content li').textContent).toContain('vae.safetensors');
    });
});
