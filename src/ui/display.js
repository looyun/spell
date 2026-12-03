import { t } from '../i18n.js';
import { getScrollBehavior, showToast } from './feedback.js';

let previewUrl = null;
let currentWorkflow = null;
let currentWorkflowFilename = 'comfyui-workflow.json';
let pendingRawTags = null;
let renderedRawTags;

function isJsonViewerExpanded() {
    const viewer = document.getElementById('jsonViewer');
    return Boolean(viewer && !viewer.classList.contains('collapsed'));
}

// Raw metadata can embed a full ComfyUI workflow, so stringify it only when the
// JSON panel is actually visible rather than on every parse.
export function renderJsonMetadata() {
    const jsonContent = document.getElementById('jsonContent');
    if (!jsonContent || pendingRawTags === renderedRawTags) return;
    jsonContent.textContent = pendingRawTags == null
        ? ''
        : JSON.stringify(pendingRawTags, null, 2);
    jsonContent.classList.remove('whitespace-pre');
    renderedRawTags = pendingRawTags;
}

function releasePreview() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
}

window.addEventListener('pagehide', releasePreview);

export function initCopyButtons() {
    document.querySelectorAll('.copy-btn').forEach(btn => {
        let resetTimer;
        btn.addEventListener('click', async () => {
            const content = btn.dataset.content;
            if (!content) return;

            try {
                await navigator.clipboard.writeText(content);
                showCopySuccess(btn);
                clearTimeout(resetTimer);
                resetTimer = setTimeout(() => resetCopyButton(btn), 2000);
            } catch (error) {
                console.error('复制失败:', error);
                showToast(t('copyFailed'), 'error');
            }
        });
    });
}

export async function handleFile(file, options = {}) {
    const resultDiv = document.getElementById('result');
    const previewImage = document.getElementById('previewImage');
    if (!previewImage) return;
    const lightbox = document.getElementById('imageLightbox');
    if (lightbox?.hasAttribute('open')) {
        if (typeof lightbox.close === 'function') lightbox.close();
        else lightbox.removeAttribute('open');
        document.documentElement.classList.remove('lightbox-open');
    }

    const objectUrl = URL.createObjectURL(file);
    const signal = options.signal;
    let onAbort;

    try {
        await new Promise((resolve, reject) => {
            onAbort = () => {
                previewImage.onload = null;
                previewImage.onerror = null;
                reject(new DOMException('预览已取消', 'AbortError'));
            };
            signal?.addEventListener('abort', onAbort, { once: true });
            if (signal?.aborted) {
                onAbort();
                return;
            }

            previewImage.onload = () => resolve();
            previewImage.onerror = () => reject(new Error('无法加载图片预览'));
            previewImage.src = objectUrl;
        });

        if (signal?.aborted) throw new DOMException('预览已取消', 'AbortError');
        releasePreview();
        previewUrl = objectUrl;
        resultDiv?.classList.remove('hidden');
        resultDiv?.scrollIntoView({ behavior: getScrollBehavior(), block: 'start' });
    } catch (error) {
        if (objectUrl !== previewUrl) URL.revokeObjectURL(objectUrl);
        throw error;
    } finally {
        previewImage.onload = null;
        previewImage.onerror = null;
        signal?.removeEventListener('abort', onAbort);
    }
}

export function initResourceToggle() {
    const toggle = document.getElementById('resourcesToggle');
    const viewer = document.getElementById('resourcesViewer');
    if (!toggle || !viewer) return;

    toggle.addEventListener('click', () => {
        const expanded = toggle.getAttribute('aria-expanded') !== 'true';
        toggle.setAttribute('aria-expanded', String(expanded));
        viewer.classList.toggle('hidden', !expanded);
        viewer.setAttribute('aria-hidden', String(!expanded));
        viewer.inert = !expanded;
    });
}

export function initPreviewLightbox() {
    const dialog = document.getElementById('imageLightbox');
    const trigger = document.getElementById('previewFullscreen');
    const preview = document.getElementById('previewImage');
    const image = document.getElementById('lightboxImage');
    const stage = document.getElementById('lightboxStage');
    const closeButton = document.getElementById('lightboxClose');
    const dimensions = document.getElementById('lightboxDimensions');
    if (!dialog || !trigger || !preview || !image || !stage) return;

    const isOpen = () => dialog.hasAttribute('open');

    const cleanup = () => {
        document.documentElement.classList.remove('lightbox-open');
        dialog.classList.remove('is-zoomed');
    };

    const open = () => {
        if (!preview.getAttribute('src')) return;
        image.src = preview.currentSrc || preview.src;
        image.alt = preview.alt || '';
        const dimensionsText = document.getElementById('dimensions-content')?.textContent?.trim() || '';
        if (dimensions) {
            dimensions.textContent = dimensionsText;
            dimensions.hidden = !dimensionsText;
        }
        dialog.classList.remove('is-zoomed');
        document.documentElement.classList.add('lightbox-open');
        if (!isOpen()) {
            if (typeof dialog.showModal === 'function') {
                dialog.showModal();
            } else {
                dialog.setAttribute('open', '');
            }
        }
    };

    const close = () => {
        if (isOpen()) {
            if (typeof dialog.close === 'function') {
                dialog.close();
            } else {
                dialog.removeAttribute('open');
            }
        }
        cleanup();
    };

    trigger.addEventListener('click', open);
    preview.addEventListener('click', open);
    closeButton?.addEventListener('click', close);
    stage.addEventListener('click', event => {
        if (event.target === stage) close();
    });
    image.addEventListener('click', () => dialog.classList.toggle('is-zoomed'));
    dialog.addEventListener('close', cleanup);
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        close();
    });
}

function readComfyWorkflow(metadata) {
    const raw = metadata?.rawTags?.workflow;
    const value = raw && typeof raw === 'object' && 'value' in raw ? raw.value : raw;
    if (!value) return null;
    try {
        const workflow = typeof value === 'string' ? JSON.parse(value) : value;
        return workflow && Array.isArray(workflow.nodes) ? workflow : null;
    } catch {
        return null;
    }
}

function getWorkflowFilename(model) {
    const base = typeof model === 'string'
        ? model.trim().split(/[\\/]/).pop()
            .replace(/\.(safetensors|ckpt|pt|pth)$/i, '')
            .replace(/[^\w.-]+/g, '-')
            .replace(/^-+|-+$/g, '')
        : '';
    return `${base || 'comfyui'}-workflow.json`;
}

function downloadWorkflowFile() {
    if (!currentWorkflow) return;
    const blob = new Blob([JSON.stringify(currentWorkflow, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = currentWorkflowFilename;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function normalizeComfyUrl(value) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!trimmed) return null;
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    try {
        const url = new URL(candidate);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
        return url.href;
    } catch {
        return null;
    }
}

const COMFYUI_URL_KEY = 'comfyui-url';
const DEFAULT_COMFYUI_URL = 'http://127.0.0.1:8188/';

function loadComfyUrl() {
    try {
        return normalizeComfyUrl(localStorage.getItem(COMFYUI_URL_KEY)) || DEFAULT_COMFYUI_URL;
    } catch {
        return DEFAULT_COMFYUI_URL;
    }
}

function saveComfyUrl(url) {
    try {
        localStorage.setItem(COMFYUI_URL_KEY, url);
    } catch {
        // The address still works for this visit when storage is blocked.
    }
}

export function initComfyUILauncher() {
    const launcher = document.getElementById('comfyui-launcher');
    const dialog = document.getElementById('comfyuiDialog');
    const form = document.getElementById('comfyuiForm');
    const input = document.getElementById('comfyuiAddress');
    const closeButton = document.getElementById('comfyuiClose');
    const hint = document.getElementById('comfyuiCopyHint');
    const addressError = document.getElementById('comfyuiAddressError');
    const downloadButton = document.getElementById('download-workflow');
    if (!launcher || !dialog || !form || !input) return;

    const isOpen = () => dialog.hasAttribute('open');

    const setHint = (message, isError = false) => {
        if (!hint) return;
        hint.textContent = message;
        hint.classList.toggle('is-error', isError);
    };

    const setAddressError = (message) => {
        if (!addressError) return;
        addressError.textContent = message || '';
        addressError.hidden = !message;
        input.setAttribute('aria-invalid', String(Boolean(message)));
    };

    const closeDialog = () => {
        if (isOpen()) {
            if (typeof dialog.close === 'function') dialog.close();
            else dialog.removeAttribute('open');
        }
    };

    const openDialog = () => {
        input.value = loadComfyUrl();
        setAddressError('');
        if (!isOpen()) {
            if (typeof dialog.showModal === 'function') dialog.showModal();
            else dialog.setAttribute('open', '');
        }
        dialog.focus();
    };

    launcher.addEventListener('click', async () => {
        if (!currentWorkflow) return;
        try {
            await navigator.clipboard.writeText(JSON.stringify(currentWorkflow, null, 2));
            setHint(t('workflowCopied'));
        } catch (error) {
            console.error('复制工作流失败:', error);
            downloadWorkflowFile();
            setHint(t('workflowCopyFailed'), true);
        }
        openDialog();
    });

    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const url = normalizeComfyUrl(input.value);
        if (!url) {
            setAddressError(t('invalidComfyuiAddress'));
            input.focus();
            return;
        }
        input.value = url;
        saveComfyUrl(url);
        setAddressError('');
        window.open(url, '_blank', 'noopener');
        closeDialog();
    });

    input.addEventListener('input', () => {
        const url = normalizeComfyUrl(input.value);
        if (!url) return;
        saveComfyUrl(url);
        if (addressError && !addressError.hidden) setAddressError('');
    });

    closeButton?.addEventListener('click', closeDialog);
    dialog.addEventListener('click', event => {
        if (event.target === dialog) closeDialog();
    });
    dialog.addEventListener('cancel', event => {
        event.preventDefault();
        closeDialog();
    });
    dialog.addEventListener('close', () => setAddressError(''));

    downloadButton?.addEventListener('click', () => {
        if (!currentWorkflow) return;
        downloadWorkflowFile();
        setHint(t('workflowDownloaded'));
    });
}

export function displayMetadata(metadata, _matchers) {
    updateSection('generator', metadata.generator);
    updateSection('dimensions', metadata.dimensions
        ? `${metadata.dimensions.width} × ${metadata.dimensions.height}`
        : '');
    updateSection('model', metadata.model);

    if (hasValue(metadata.model)) {
        let keyword = metadata.model.trim().split('.')[0];
        keyword = keyword.replace(/([vV])([0-9])/g, ' $1$2');
        keyword = keyword.replace(/([a-z])([A-Z])/g, '$1 $2');
        keyword = keyword.replace(/_/g, ' ');
        const modelLink = document.getElementById('model-link');
        if (modelLink) {
            modelLink.href = `https://civitai.com/search/models?modelType=Checkpoint&query=${encodeURIComponent(keyword)}`;
        }
    }
    currentWorkflow = readComfyWorkflow(metadata);
    currentWorkflowFilename = getWorkflowFilename(metadata.model);
    document.getElementById('comfyui-launcher')?.classList.toggle('hidden', !currentWorkflow);

    updateField('sampler', metadata.sampler);
    updateField('scheduler', metadata.scheduler);
    updateField('cfg', metadata.cfg);
    updateField('steps', metadata.steps);
    updateField('seed', metadata.seed);

    const hasGenerationSettings = [metadata.sampler, metadata.scheduler, metadata.cfg, metadata.steps, metadata.seed]
        .some(hasValue);
    document.getElementById('generation-section')?.classList.toggle('hidden', !hasGenerationSettings);

    const hasResources = renderResources(metadata);
    const hasModel = hasValue(metadata.model);
    document.getElementById('model-section')?.classList.toggle('hidden', !hasModel && !hasResources);
    document.getElementById('model-row')?.classList.toggle('hidden', !hasModel);
    document.getElementById('model-link')?.classList.toggle('hidden', !hasModel);

    if (hasValue(metadata.positivePrompt)) {
        document.getElementById('prompt-section')?.classList.remove('hidden');
        const promptContainer = document.getElementById('prompt-content');
        if (promptContainer) {
            renderHighlightedPrompt(
                promptContainer,
                metadata.positivePrompt,
                metadata.charaterMatches,
                metadata.artistMatches
            );
        }

        const copyPromptBtn = document.getElementById('copy-prompt');
        if (copyPromptBtn) {
            copyPromptBtn.dataset.content = metadata.positivePrompt;
        }
    } else {
        document.getElementById('prompt-section')?.classList.add('hidden');
        document.getElementById('prompt-content')?.replaceChildren();
        delete document.getElementById('copy-prompt')?.dataset.content;
    }

    if (hasValue(metadata.negativePrompt)) {
        document.getElementById('negative-prompt-section')?.classList.remove('hidden');
        const negContent = document.getElementById('negative-prompt-content');
        if (negContent) {
            negContent.textContent = metadata.negativePrompt;
        }
        const copyNegBtn = document.getElementById('copy-negative-prompt');
        if (copyNegBtn) {
            copyNegBtn.dataset.content = metadata.negativePrompt;
        }
    } else {
        document.getElementById('negative-prompt-section')?.classList.add('hidden');
        document.getElementById('negative-prompt-content')?.replaceChildren();
        delete document.getElementById('copy-negative-prompt')?.dataset.content;
    }

    const jsonContent = document.getElementById('jsonContent');
    pendingRawTags = metadata.rawTags ?? null;
    if (jsonContent && isJsonViewerExpanded()) renderJsonMetadata();
}

function updateField(name, value) {
    const container = document.getElementById(`${name}-content`);
    const content = document.getElementById(`${name}-value`);
    const visible = hasValue(value);

    container?.classList.toggle('hidden', !visible);
    if (content) content.textContent = visible ? value : '';
}

function hasValue(value) {
    return value !== undefined && value !== null && value !== '';
}

function updateSection(id, content) {
    const section = document.getElementById(`${id}-section`);
    const contentEl = document.getElementById(`${id}-content`);
    const visible = hasValue(content);

    if (section) section.classList.toggle('hidden', !visible);
    if (contentEl) contentEl.textContent = visible ? content : '';
}

function renderResources(metadata) {
    const section = document.getElementById('resources-section');
    const container = document.getElementById('resources-content');
    const toggle = document.getElementById('resourcesToggle');
    const viewer = document.getElementById('resourcesViewer');
    const count = document.getElementById('resources-count');
    if (!section || !container) return false;

    const models = Array.isArray(metadata.models) ? metadata.models : [];
    const loras = Array.isArray(metadata.loras) ? metadata.loras : [];
    const mainModel = typeof metadata.model === 'string' ? metadata.model.toLowerCase() : '';
    const resources = [
        ...models.filter(model => !(
            model.type === 'checkpoint' && String(model.name).toLowerCase() === mainModel
        )),
        ...loras
    ].filter(resource => resource && hasValue(resource.name));
    const typeOrder = { checkpoint: 0, unet: 1, vae: 2, controlnet: 3, ipadapter: 4, clip_vision: 5, upscale: 6 };
    resources.sort((a, b) => {
        const order = (typeOrder[a.type] ?? 7) - (typeOrder[b.type] ?? 7);
        return order || String(a.name).localeCompare(String(b.name));
    });

    if (resources.length === 0) {
        section.classList.add('hidden');
        container.replaceChildren();
        if (count) count.textContent = '';
        return false;
    }

    const fragment = document.createDocumentFragment();
    for (const resource of resources) {
        const item = document.createElement('li');
        item.className = 'resource-item';

        const type = document.createElement('span');
        const resourceType = resource.type === 'lora' ? t('lora') : String(resource.type || 'model').toUpperCase();
        type.className = 'resource-type';
        type.textContent = resourceType;

        const name = document.createElement('span');
        name.className = 'resource-name';
        name.textContent = resource.name;

        const meta = document.createElement('span');
        meta.className = 'resource-meta';
        const details = [];
        if (Number.isFinite(Number(resource.weight)) && resource.weight !== null && resource.weight !== '') {
            details.push(`${t('weight')}: ${Number(resource.weight)}`);
        }
        if (resource.enabled === false) details.push(t('disabled'));
        meta.textContent = details.join(' · ');
        item.setAttribute('aria-label', [resourceType, resource.name, ...details].join(' '));
        if (resource.enabled === false) item.classList.add('is-disabled');

        item.append(type, name);
        if (meta.textContent) item.append(meta);
        fragment.append(item);
    }

    container.replaceChildren(fragment);
    section.classList.remove('hidden');
    if (count) count.textContent = String(resources.length);
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
    if (viewer) {
        viewer.classList.add('hidden');
        viewer.setAttribute('aria-hidden', 'true');
        viewer.inert = true;
    }
    return true;
}

export function renderHighlightedPrompt(container, text, characterMatches = [], artistMatches = []) {
    const ranges = [
        ...characterMatches.map(match => ({ ...match, type: 'character' })),
        ...artistMatches.map(match => ({ ...match, type: 'artist' }))
    ].filter(match => {
        return Number.isInteger(match.start) && Number.isInteger(match.end) &&
            match.start >= 0 && match.end > match.start && match.end <= text.length;
    }).sort((a, b) => a.start - b.start || b.end - a.end ||
        (a.type === b.type ? 0 : a.type === 'character' ? -1 : 1));

    const fragment = document.createDocumentFragment();
    let cursor = 0;

    for (const match of ranges) {
        if (match.start < cursor) continue;
        fragment.append(document.createTextNode(text.slice(cursor, match.start)));
        const highlight = document.createElement('span');
        highlight.className = `highlight-${match.type}`;
        highlight.textContent = text.slice(match.start, match.end);
        fragment.append(highlight);
        cursor = match.end;
    }

    fragment.append(document.createTextNode(text.slice(cursor)));
    container.replaceChildren(fragment);
}

function showCopySuccess(btn) {
    btn.classList.add('is-copied');
    btn.querySelector('.copy-default')?.classList.add('hidden');
    btn.querySelector('.copy-success')?.classList.remove('hidden');
}

function resetCopyButton(btn) {
    btn.classList.remove('is-copied');
    btn.querySelector('.copy-default')?.classList.remove('hidden');
    btn.querySelector('.copy-success')?.classList.add('hidden');
}
