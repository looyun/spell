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
        <div id="globalDropZone"></div>`;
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
