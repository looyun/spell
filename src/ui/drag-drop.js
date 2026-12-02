import { t } from '../i18n.js';
import { fetchImageFile } from './image-source.js';
import { showToast } from './feedback.js';

function hasDragContent(event) {
    const types = Array.from(event.dataTransfer?.types || []);
    return types.some(type => ['files', 'text/uri-list', 'text/html', 'text/plain'].includes(type.toLowerCase()));
}

function getDroppedFile(dataTransfer) {
    const files = Array.from(dataTransfer.files || []);
    const items = Array.from(dataTransfer.items || []);
    return files[0] || items.find(item => item.kind === 'file')?.getAsFile() || null;
}

export function initDragDrop(onFileSelect) {
    const dropZone = document.getElementById('dropZone');
    const fileInput = document.getElementById('fileInput');
    const globalDropZone = document.getElementById('globalDropZone');

    const setDragging = (active) => {
        globalDropZone?.classList.toggle('active', active);
        globalDropZone?.classList.toggle('hidden', !active);
        globalDropZone?.setAttribute('aria-hidden', String(!active));
        dropZone?.classList.toggle('dragover', active);
    };

    // Listen in the capture phase so embedded viewers and page controls cannot
    // stop a file drop before the application has a chance to accept it.
    const listenForDrag = (type, handler) => {
        document.addEventListener(type, handler, true);
    };

    const resetDragging = () => {
        setDragging(false);
    };

    if (dropZone) {
        dropZone.addEventListener('click', () => {
            fileInput?.click();
        });

        dropZone.addEventListener('keydown', (event) => {
            if (event.target !== dropZone) return;
            if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
            event.preventDefault();
            fileInput?.click();
        });
    }

    if (fileInput) {
        fileInput.addEventListener('change', async (event) => {
            const file = event.target.files[0];
            event.target.value = '';
            if (!file) return;
            if (!file.type.startsWith('image/')) {
                showToast(t('invalidImage'), 'error');
                return;
            }
            await onFileSelect(file);
        });
    }

    listenForDrag('dragenter', (event) => {
        if (!hasDragContent(event)) return;
        event.preventDefault();
        setDragging(true);
    });

    listenForDrag('dragover', (event) => {
        if (!hasDragContent(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });

    listenForDrag('dragleave', (event) => {
        if (event.relatedTarget) return;
        resetDragging();
    });

    listenForDrag('drop', async (event) => {
        event.preventDefault();
        resetDragging();

        try {
            let file = getDroppedFile(event.dataTransfer);

            if (!file) {
                let url = event.dataTransfer.getData('text/uri-list');
                if (!url) {
                    const html = event.dataTransfer.getData('text/html');
                    const match = html.match(/src=["']([^"']+)["']/);
                    if (match) url = match[1];
                }

                if (url) {
                    file = await fetchImageFile(url);
                } else if (navigator.userAgent.toLowerCase().includes('firefox')) {
                    showToast(t('firefox_cross_tab_drag_not_supported'), 'error', 6000);
                    return;
                } else {
                    showToast(t('emptyDrop'), 'error');
                    return;
                }
            }

            if (!file.type.startsWith('image/')) {
                showToast(t('invalidImage'), 'error');
                return;
            }

            await onFileSelect(file);
        } catch (error) {
            console.error('Error handling global drop:', error);
            showToast(error.message || t('upload_failed'), 'error');
        }
    });

    window.addEventListener('blur', resetDragging);
    document.addEventListener('dragend', resetDragging, true);
}
