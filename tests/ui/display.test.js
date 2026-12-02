// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { displayMetadata, handleFile, initComfyUILauncher, initCopyButtons, initPreviewLightbox, initResourceToggle, renderHighlightedPrompt } from '../../src/ui/display.js';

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
    let comfyDialog;
    const originalOpen = window.open;
    const originalCreateObjectURL = URL.createObjectURL;
    const originalRevokeObjectURL = URL.revokeObjectURL;

    beforeEach(() => {
        localStorage.removeItem('comfyui-url');
        document.body.innerHTML = `
            <div id="generator-section"><div id="generator-content"></div></div>
            <div id="dimensions-section"><div id="dimensions-content"></div></div>
            <div id="model-section">
                <a id="model-link"></a>
                <div id="model-row" class="hidden"><div id="model-content"></div></div>
                <div id="resources-section" class="hidden">
                    <button id="resourcesToggle" aria-expanded="false" aria-controls="resourcesViewer"><span id="resources-count"></span></button>
                    <div id="resourcesViewer" class="hidden" aria-hidden="true"><ul id="resources-content"></ul></div>
                </div>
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
            <button id="comfyui-launcher" class="hidden"></button>
            <dialog id="comfyuiDialog" tabindex="-1">
                <form id="comfyuiForm">
                    <p id="comfyuiCopyHint"></p>
                    <input id="comfyuiAddress">
                    <p id="comfyuiAddressError" hidden></p>
                    <button id="comfyuiClose" type="button"></button>
                    <button id="download-workflow" type="button"></button>
                </form>
            </dialog>
            <div id="toastRegion"></div>
            <code id="jsonContent"></code>`;
        comfyDialog = document.getElementById('comfyuiDialog');
        comfyDialog.showModal = vi.fn(() => comfyDialog.setAttribute('open', ''));
        comfyDialog.close = vi.fn(() => {
            comfyDialog.removeAttribute('open');
            comfyDialog.dispatchEvent(new Event('close'));
        });
    });

    afterEach(() => {
        window.open = originalOpen;
        URL.createObjectURL = originalCreateObjectURL;
        URL.revokeObjectURL = originalRevokeObjectURL;
        localStorage.removeItem('comfyui-url');
        vi.restoreAllMocks();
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
        expect(document.getElementById('resourcesViewer').classList.contains('hidden')).toBe(true);
        expect(document.getElementById('resourcesToggle').getAttribute('aria-expanded')).toBe('false');
        expect(document.getElementById('resources-count').textContent).toBe('3');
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

    it('keeps auxiliary resources collapsed until requested and resets for the next image', () => {
        initResourceToggle();
        displayMetadata({ models: [{ name: 'vae.safetensors', type: 'vae' }] });
        const toggle = document.getElementById('resourcesToggle');
        const viewer = document.getElementById('resourcesViewer');
        expect(viewer.classList.contains('hidden')).toBe(true);
        expect(viewer.inert).toBe(true);

        toggle.click();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(viewer.classList.contains('hidden')).toBe(false);
        expect(viewer.inert).toBe(false);

        displayMetadata({ loras: [{ name: 'style.safetensors', type: 'lora' }] });
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(viewer.classList.contains('hidden')).toBe(true);
        expect(document.getElementById('resources-count').textContent).toBe('1');
    });

    it('shows the ComfyUI launcher only when an embedded workflow exists', () => {
        const workflow = { nodes: [{ id: 1, type: 'KSampler' }], links: [] };
        displayMetadata({ model: 'test.safetensors', rawTags: { workflow: { value: JSON.stringify(workflow) } } });
        expect(document.getElementById('comfyui-launcher').classList.contains('hidden')).toBe(false);

        displayMetadata({ rawTags: { prompt: { value: '{}' } } });
        expect(document.getElementById('comfyui-launcher').classList.contains('hidden')).toBe(true);
    });

    it('copies the workflow and opens the address dialog', async () => {
        const writeText = vi.fn().mockResolvedValue();
        Object.assign(navigator, { clipboard: { writeText } });
        window.open = vi.fn();
        initComfyUILauncher();
        const workflow = { nodes: [{ id: 1, type: 'KSampler' }], links: [] };
        displayMetadata({ model: 'test.safetensors', rawTags: { workflow: { value: JSON.stringify(workflow) } } });

        document.getElementById('comfyui-launcher').click();
        await Promise.resolve();
        await Promise.resolve();

        expect(writeText).toHaveBeenCalledWith(expect.stringContaining('KSampler'));
        expect(comfyDialog.hasAttribute('open')).toBe(true);
        expect(document.getElementById('comfyuiAddress').value).toBe('http://127.0.0.1:8188/');
        expect(document.getElementById('comfyuiCopyHint').textContent).toMatch(/复制|copied|コピー|복사/i);
        expect(window.open).not.toHaveBeenCalled();
    });

    it('does not focus the input and caches valid edits immediately', async () => {
        Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } });
        window.open = vi.fn();
        initComfyUILauncher();
        const workflow = { nodes: [{ id: 1, type: 'KSampler' }], links: [] };
        displayMetadata({ model: 'test.safetensors', rawTags: { workflow: { value: JSON.stringify(workflow) } } });
        document.getElementById('comfyui-launcher').click();
        await Promise.resolve();
        await Promise.resolve();

        const input = document.getElementById('comfyuiAddress');
        expect(document.activeElement).toBe(comfyDialog);

        input.value = '192.168.1.20:8188';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        expect(localStorage.getItem('comfyui-url')).toBe('http://192.168.1.20:8188/');

        comfyDialog.close();
        document.getElementById('comfyui-launcher').click();
        await Promise.resolve();
        await Promise.resolve();
        expect(input.value).toBe('http://192.168.1.20:8188/');
    });

    it('uses the cached address and opens a normalized URL', async () => {
        localStorage.setItem('comfyui-url', 'http://192.168.1.5:8188/');
        Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } });
        window.open = vi.fn();
        initComfyUILauncher();
        const workflow = { nodes: [{ id: 1, type: 'KSampler' }], links: [] };
        displayMetadata({ model: 'test.safetensors', rawTags: { workflow: { value: JSON.stringify(workflow) } } });
        document.getElementById('comfyui-launcher').click();
        await Promise.resolve();
        await Promise.resolve();

        const input = document.getElementById('comfyuiAddress');
        expect(input.value).toBe('http://192.168.1.5:8188/');

        input.value = '192.168.1.6:8188';
        document.getElementById('comfyuiForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        expect(window.open).toHaveBeenCalledWith('http://192.168.1.6:8188/', '_blank', 'noopener');
        expect(localStorage.getItem('comfyui-url')).toBe('http://192.168.1.6:8188/');
        expect(comfyDialog.hasAttribute('open')).toBe(false);
    });

    it('rejects an invalid ComfyUI address without opening a page', async () => {
        Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } });
        window.open = vi.fn();
        initComfyUILauncher();
        const workflow = { nodes: [{ id: 1, type: 'KSampler' }], links: [] };
        displayMetadata({ model: 'test.safetensors', rawTags: { workflow: { value: JSON.stringify(workflow) } } });
        document.getElementById('comfyui-launcher').click();
        await Promise.resolve();
        await Promise.resolve();

        const input = document.getElementById('comfyuiAddress');
        input.value = 'ftp://example.com';
        document.getElementById('comfyuiForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

        expect(window.open).not.toHaveBeenCalled();
        expect(input.getAttribute('aria-invalid')).toBe('true');
        expect(document.getElementById('comfyuiAddressError').hidden).toBe(false);
        expect(comfyDialog.hasAttribute('open')).toBe(true);
    });

    it('falls back to downloading when the workflow cannot be copied', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
        URL.createObjectURL = vi.fn(() => 'blob:workflow');
        URL.revokeObjectURL = vi.fn();
        const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
        initComfyUILauncher();
        const workflow = { nodes: [{ id: 1, type: 'KSampler' }], links: [] };
        displayMetadata({ model: 'test.safetensors', rawTags: { workflow: { value: JSON.stringify(workflow) } } });

        document.getElementById('comfyui-launcher').click();
        await Promise.resolve();
        await Promise.resolve();

        expect(clickSpy).toHaveBeenCalled();
        expect(document.getElementById('comfyuiCopyHint').classList.contains('is-error')).toBe(true);
        expect(comfyDialog.hasAttribute('open')).toBe(true);
    });
});

describe('preview lightbox', () => {
    let dialog;

    beforeEach(() => {
        document.body.innerHTML = `
            <div class="preview-stage">
                <img id="previewImage" src="blob:preview-image" alt="Uploaded image preview">
                <button id="previewFullscreen"></button>
            </div>
            <span id="dimensions-content">1024 × 1536</span>
            <dialog id="imageLightbox">
                <div id="lightboxStage"><img id="lightboxImage" alt=""></div>
                <span id="lightboxDimensions"></span>
                <button id="lightboxClose"></button>
            </dialog>`;
        dialog = document.getElementById('imageLightbox');
        dialog.showModal = vi.fn(() => dialog.setAttribute('open', ''));
        dialog.close = vi.fn(() => {
            dialog.removeAttribute('open');
            dialog.dispatchEvent(new Event('close'));
        });
    });

    it('opens with the current preview and reports its dimensions', () => {
        initPreviewLightbox();
        document.getElementById('previewFullscreen').click();

        expect(dialog.showModal).toHaveBeenCalledOnce();
        expect(dialog.hasAttribute('open')).toBe(true);
        expect(document.documentElement.classList.contains('lightbox-open')).toBe(true);
        expect(document.getElementById('lightboxImage').getAttribute('src')).toBe('blob:preview-image');
        expect(document.getElementById('lightboxImage').alt).toBe('Uploaded image preview');
        expect(document.getElementById('lightboxDimensions').textContent).toBe('1024 × 1536');
    });

    it('toggles zoom when the fullscreen image is clicked', () => {
        initPreviewLightbox();
        document.getElementById('previewImage').click();
        const image = document.getElementById('lightboxImage');

        image.click();
        expect(dialog.classList.contains('is-zoomed')).toBe(true);
        image.click();
        expect(dialog.classList.contains('is-zoomed')).toBe(false);
    });

    it('closes from the button, backdrop click and cancel event', () => {
        initPreviewLightbox();
        const trigger = document.getElementById('previewFullscreen');
        const stage = document.getElementById('lightboxStage');

        trigger.click();
        document.getElementById('lightboxClose').click();
        expect(dialog.hasAttribute('open')).toBe(false);
        expect(document.documentElement.classList.contains('lightbox-open')).toBe(false);

        trigger.click();
        stage.click();
        expect(dialog.hasAttribute('open')).toBe(false);

        trigger.click();
        const cancel = new Event('cancel', { cancelable: true });
        dialog.dispatchEvent(cancel);
        expect(cancel.defaultPrevented).toBe(true);
        expect(dialog.hasAttribute('open')).toBe(false);
    });
});

describe('copy feedback', () => {
    beforeEach(() => {
        vi.useFakeTimers();
        document.body.innerHTML = `
            <button class="copy-btn" data-content="prompt text">
                <span class="copy-default">Copy</span><span class="copy-success hidden">Copied</span>
            </button>
            <div id="toastRegion"></div>`;
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('shows success feedback and restores the button after two seconds', async () => {
        Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue() } });
        initCopyButtons();
        const button = document.querySelector('.copy-btn');
        button.click();
        await Promise.resolve();

        expect(navigator.clipboard.writeText).toHaveBeenCalledWith('prompt text');
        expect(button.classList.contains('is-copied')).toBe(true);
        expect(button.querySelector('.copy-success').classList.contains('hidden')).toBe(false);
        vi.advanceTimersByTime(2000);
        expect(button.classList.contains('is-copied')).toBe(false);
    });

    it('shows a visible error when clipboard access fails', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } });
        initCopyButtons();
        document.querySelector('.copy-btn').click();
        await Promise.resolve();
        await Promise.resolve();

        expect(document.querySelector('.toast-error').textContent).toMatch(/复制|copy|コピー|복사/);
    });
});
