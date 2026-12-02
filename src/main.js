import ImageParser from './core/parser.js';
import { globalMatchers } from './core/matchers.js';
import {
    updateI18n,
    initTheme,
    initLanguage,
    initJsonToggle,
    initScrollToTop,
    initPhotoWall,
    addToPhotoWall
} from './ui/components.js';
import { initDragDrop } from './ui/drag-drop.js';
import { handleFile, displayMetadata, initCopyButtons, initResourceToggle, initPreviewLightbox, initComfyUILauncher } from './ui/display.js';
import { fetchImageFile, MAX_IMAGE_BYTES } from './ui/image-source.js';
import { announceUploadStatus, showToast } from './ui/feedback.js';
import { t } from './i18n.js';

let latestTaskId = 0;
let activeController = null;

document.addEventListener('DOMContentLoaded', async () => {
    initTheme();
    initLanguage();
    updateI18n();
    initJsonToggle();
    initScrollToTop();
    initCopyButtons();
    initResourceToggle();
    initPreviewLightbox();
    initComfyUILauncher();
    initDragDrop(processImage);
    document.getElementById('newImageButton')?.addEventListener('click', () => {
        document.getElementById('fileInput')?.click();
    });

    try {
        await globalMatchers.initialize();
    } catch (error) {
        console.error('初始化失败:', error);
    }

    initPhotoWall();

    window.addEventListener('photowall:image-click', (e) => {
        processImage(e.detail.file || null, { sourceUrl: e.detail.url });
    });
});

async function processImage(inputFile, options = {}) {
    const taskId = ++latestTaskId;
    activeController?.abort();
    const controller = new AbortController();
    activeController = controller;
    const dropZone = document.getElementById('dropZone');
    dropZone?.setAttribute('aria-busy', 'true');
    announceUploadStatus(t('parsingStarted'));

    try {
        const file = inputFile || await fetchImageFile(options.sourceUrl, { signal: controller.signal });
        if (taskId !== latestTaskId) return;
        if (file.size > MAX_IMAGE_BYTES) {
            throw new Error('图片超过 25 MB 限制');
        }

        const parser = new ImageParser();
        const metadata = await parser.parse(file);
        if (taskId !== latestTaskId) return;
        if (!metadata) {
            throw new Error('解析失败，请检查图片格式或内容');
        }
        if (metadata.error) {
            throw new Error(metadata.error);
        }

        await handleFile(file, { signal: controller.signal });
        if (taskId !== latestTaskId) return;
        await addToPhotoWall(file, 'Uploaded image');
        if (taskId !== latestTaskId) return;
        displayMetadata(metadata, globalMatchers);
        announceUploadStatus(t('parsingComplete'));
    } catch (error) {
        if (taskId !== latestTaskId || error.name === 'AbortError') return;
        console.error('处理图片失败:', error);
        announceUploadStatus(error.message);
        showToast(error.message || t('upload_failed'), 'error', 6000);
    } finally {
        if (taskId === latestTaskId) {
            dropZone?.removeAttribute('aria-busy');
            activeController = null;
        }
    }
}
