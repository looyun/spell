import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ExifReader from 'exifreader';
import { extractApiPrompt, extractUiWorkflow, mergeResourceLists } from '../../src/core/comfy-workflow.js';

const imagePath = new URL('../../src/assets/images/webp/a0.webp', import.meta.url);
const tags = ExifReader.load(fs.readFileSync(imagePath));

test('extracts prompts, settings, models and LoRA from a real ComfyUI workflow', () => {
    const result = extractUiWorkflow(tags.workflow.value);

    assert.match(result.positivePrompt, /^Jougasaki_Mika/);
    assert.match(result.negativePrompt, /^lowres, bad anatomy/);
    assert.notEqual(result.positivePrompt, result.negativePrompt);
    assert.equal(result.seed, 794356843639489);
    assert.equal(result.steps, 12);
    assert.equal(result.cfg, 5);
    assert.equal(result.sampler, 'euler_ancestral');
    assert.equal(result.scheduler, 'normal');
    assert.equal(result.model, 'NAIXL_MMMMix_v6.0.safetensors');
    assert.deepEqual(
        result.models.find(model => model.type === 'vae'),
        { name: 'sdxl_vae.safetensors', type: 'vae' }
    );
    assert.equal(result.loras.length, 8);
    assert.deepEqual(result.loras[0], {
        name: 'a31_style_koni-000010.safetensors',
        type: 'lora',
        weight: 0.4,
        enabled: false
    });
});

test('extracts resources from an API prompt graph including Power Lora Loader', () => {
    const result = extractApiPrompt(tags.prompt.value);

    assert.ok(result.models.some(model =>
        model.type === 'checkpoint' && model.name === 'NAIXL_MMMMix_v6.0.safetensors'));
    assert.ok(result.models.some(model =>
        model.type === 'vae' && model.name === 'sdxl_vae.safetensors'));
    assert.equal(result.loras.length, 8);
    assert.ok(result.loras.every(lora => lora.enabled === false));
});

test('survives cyclic conditioning links and falls back to text nodes', () => {
    const workflow = {
        nodes: [
            { id: 1, type: 'KSampler', widgets_values: [1, 'fixed', 20, 7, 'euler', 'normal'], inputs: [{ name: 'positive', link: 10 }] },
            { id: 2, type: 'Reroute', inputs: [{ name: 'conditioning', link: 11 }] },
            { id: 3, type: 'Reroute', inputs: [{ name: 'conditioning', link: 10 }] },
            { id: 4, type: 'CLIPTextEncode', widgets_values: ['fallback positive'] },
            { id: 5, type: 'CLIPTextEncode', widgets_values: ['fallback negative'] }
        ],
        links: [
            [10, 2, 0, 1, 0, 'CONDITIONING'],
            [11, 3, 0, 2, 0, 'CONDITIONING']
        ]
    };

    const result = extractUiWorkflow(workflow);
    assert.equal(result.positivePrompt, 'fallback positive');
    assert.equal(result.negativePrompt, 'fallback negative');
});

test('reads sampler widgets by name when widget_idx_map is available', () => {
    const workflow = {
        nodes: [{
            id: 7,
            type: 'KSampler (Advanced)',
            widgets_values: [123, 'fixed', 9, 30, 6.5, 'dpmpp_2m', 'karras', 1],
            inputs: []
        }],
        links: [],
        widget_idx_map: {
            7: { seed: 0, steps: 3, cfg: 4, sampler_name: 5, scheduler: 6 }
        }
    };

    const result = extractUiWorkflow(workflow);
    assert.equal(result.seed, 123);
    assert.equal(result.steps, 30);
    assert.equal(result.cfg, 6.5);
    assert.equal(result.sampler, 'dpmpp_2m');
    assert.equal(result.scheduler, 'karras');
});

test('merges duplicate resources and prefers enabled LoRA entries', () => {
    const merged = mergeResourceLists(
        [{ name: 'style.safetensors', type: 'lora', enabled: false, weight: 0.3 }],
        [{ name: 'STYLE.safetensors', type: 'lora', enabled: true, weight: 0.6 }]
    );

    assert.deepEqual(merged, [
        { name: 'STYLE.safetensors', type: 'lora', enabled: true, weight: 0.6 }
    ]);
});
