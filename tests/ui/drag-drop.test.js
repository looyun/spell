// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initDragDrop } from '../../src/ui/drag-drop.js';

function keydown(key) {
    return new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
}

beforeEach(() => {
    document.body.innerHTML = `
        <div id="dropZone" role="button" tabindex="0">
            <label for="fileInput">Choose an image</label>
            <input type="file" id="fileInput">
        </div>
        <div id="globalDropZone"></div>
        <div id="toastRegion"></div>`;
});

describe('initDragDrop keyboard support', () => {
    it('opens the file picker with Enter and Space', () => {
        const onFileSelect = vi.fn();
        initDragDrop(onFileSelect);

        const dropZone = document.getElementById('dropZone');
        const fileInput = document.getElementById('fileInput');
        const clickSpy = vi.spyOn(fileInput, 'click').mockImplementation(() => {});

        const enter = keydown('Enter');
        dropZone.dispatchEvent(enter);
        expect(enter.defaultPrevented).toBe(true);
        expect(clickSpy).toHaveBeenCalledTimes(1);

        const space = keydown(' ');
        dropZone.dispatchEvent(space);
        expect(space.defaultPrevented).toBe(true);
        expect(clickSpy).toHaveBeenCalledTimes(2);
    });

    it('ignores unrelated keys and keyboard events bubbling from descendants', () => {
        const onFileSelect = vi.fn();
        initDragDrop(onFileSelect);

        const dropZone = document.getElementById('dropZone');
        const fileInput = document.getElementById('fileInput');
        const clickSpy = vi.spyOn(fileInput, 'click').mockImplementation(() => {});

        const tab = keydown('Tab');
        dropZone.dispatchEvent(tab);
        expect(tab.defaultPrevented).toBe(false);
        expect(clickSpy).not.toHaveBeenCalled();

        const label = document.querySelector('label');
        label.dispatchEvent(keydown('Enter'));
        expect(clickSpy).not.toHaveBeenCalled();
    });
});

describe('drag and drop feedback', () => {
    function dropEvent(file) {
        const event = new Event('drop', { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'dataTransfer', {
            value: {
                types: ['Files'],
                files: file ? [file] : [],
                items: [],
                getData: vi.fn(() => '')
            }
        });
        return event;
    }

    it('accepts an image file even when a descendant stops event propagation', async () => {
        const onFileSelect = vi.fn();
        initDragDrop(onFileSelect);
        const file = new File(['image'], 'image.webp', { type: 'image/webp' });
        document.getElementById('dropZone').addEventListener('drop', event => event.stopPropagation());

        document.getElementById('dropZone').dispatchEvent(dropEvent(file));
        await Promise.resolve();

        expect(onFileSelect).toHaveBeenCalledWith(file);
    });

    it('accepts a file exposed only through dataTransfer.items', async () => {
        const onFileSelect = vi.fn();
        initDragDrop(onFileSelect);
        const file = new File(['image'], 'image.webp', { type: 'image/webp' });
        const event = dropEvent(null);
        event.dataTransfer.items = [{ kind: 'file', getAsFile: () => file }];

        document.body.dispatchEvent(event);
        await Promise.resolve();

        expect(onFileSelect).toHaveBeenCalledWith(file);
    });

    it('accepts an image file and resets the drag overlay', async () => {
        const onFileSelect = vi.fn();
        initDragDrop(onFileSelect);
        const file = new File(['image'], 'image.webp', { type: 'image/webp' });
        const enter = new Event('dragenter', { bubbles: true, cancelable: true });
        Object.defineProperty(enter, 'dataTransfer', { value: { types: ['Files'] } });
        document.body.dispatchEvent(enter);
        expect(document.getElementById('globalDropZone').classList.contains('active')).toBe(true);
        expect(document.getElementById('dropZone').classList.contains('dragover')).toBe(true);

        document.body.dispatchEvent(dropEvent(file));
        await Promise.resolve();

        expect(onFileSelect).toHaveBeenCalledWith(file);
        expect(document.getElementById('globalDropZone').classList.contains('active')).toBe(false);
        expect(document.getElementById('dropZone').classList.contains('dragover')).toBe(false);
    });

    it('shows a non-blocking error for a non-image drop', async () => {
        const onFileSelect = vi.fn();
        initDragDrop(onFileSelect);
        const file = new File(['text'], 'notes.txt', { type: 'text/plain' });

        document.body.dispatchEvent(dropEvent(file));
        await Promise.resolve();

        expect(onFileSelect).not.toHaveBeenCalled();
        expect(document.querySelector('.toast-error').textContent).toMatch(/图片|image|画像|이미지/);
    });

    it('rejects a non-image file selected from the picker', async () => {
        const onFileSelect = vi.fn();
        initDragDrop(onFileSelect);
        const input = document.getElementById('fileInput');
        Object.defineProperty(input, 'files', {
            configurable: true,
            value: [new File(['text'], 'notes.txt', { type: 'text/plain' })]
        });

        input.dispatchEvent(new Event('change', { bubbles: true }));
        await Promise.resolve();

        expect(onFileSelect).not.toHaveBeenCalled();
        expect(document.querySelector('.toast-error')).not.toBeNull();
    });
});
