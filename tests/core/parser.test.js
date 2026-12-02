import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ImageParser from '../../src/core/parser.js';
import { globalMatchers } from '../../src/core/matchers.js';

const artistMatches = [{ word: 'artist', start: 0, end: 6 }];
const characterMatches = [{ word: 'hero', start: 7, end: 11 }];

test('merges ComfyUI workflow resources while keeping API prompt settings', async t => {
    stubMatches(t);
    const ExifReader = (await import('exifreader')).default;
    const buffer = await readFile(new URL('../../src/assets/images/webp/a0.webp', import.meta.url));
    const tags = ExifReader.load(buffer);
    const result = await new ImageParser().parseComfyUI(tags);

    assert.equal(result.model, 'NAIXL_MMMMix_v6.0.safetensors');
    assert.match(result.positivePrompt, /^Jougasaki_Mika/);
    assert.match(result.negativePrompt, /^lowres, bad anatomy/);
    assert.equal(result.steps, 20);
    assert.ok(result.models.some(model => model.type === 'vae' && model.name === 'sdxl_vae.safetensors'));
    assert.equal(result.loras.length, 8);
});

function stubMatches(t) {
    const calls = [];
    t.mock.method(globalMatchers, 'findMatches', async text => {
        calls.push(text);
        return { artist: artistMatches, character: characterMatches };
    });
    return calls;
}

function workflowWithLinks(positive, negative) {
    return {
        nodes: [
            { id: 1, type: 'CLIPTextEncode', inputs: { text: 'cat' }, outputs: [{ links: [0] }], widgets_values: ['cat'] },
            { id: 2, type: 'CLIPTextEncode', inputs: { text: 'bad' }, outputs: [{ links: [1] }], widgets_values: ['bad'] },
            {
                id: 3,
                type: 'KSampler',
                inputs: [
                    { name: 'positive', link: positive },
                    { name: 'negative', link: negative }
                ],
                widgets_values: [0, 0, 0, 'euler', 'normal']
            }
        ]
    };
}

test('Illustrious scans once and preserves zero-valued parameters', async t => {
    const calls = stubMatches(t);
    const parser = new ImageParser();
    const result = await parser.parseIllustriousXL({
        generate_info: {
            value: JSON.stringify({
                checkpoint: 'model.safetensors', prompt: 'artist hero', negativePrompt: 'bad',
                seed: 0, steps: 0, cfgScale: 0, samplerName: 'euler', scheduler: 'normal'
            })
        }
    });
    assert.deepEqual(calls, ['artist hero']);
    assert.equal(result.seed, 0);
    assert.equal(result.steps, 0);
    assert.equal(result.cfg, 0);
    assert.deepEqual(result.artistMatches, artistMatches);
    assert.deepEqual(result.charaterMatches, characterMatches);
    assert.deepEqual(result.characterMatches, characterMatches);
});

test('NovelAI and generation_data also preserve zero and scan once', async t => {
    const calls = stubMatches(t);
    const parser = new ImageParser();
    const novel = await parser.parseNovelAI({
        Source: { value: 'model' },
        Comment: { value: JSON.stringify({ prompt: 'artist hero', uc: 'bad', seed: 0, steps: 0, scale: 0 }) }
    });
    assert.equal(novel.seed, 0);
    assert.equal(novel.steps, 0);
    assert.equal(novel.cfg, 0);
    assert.equal(calls.length, 1);

    const generation = await parser.parseComfyUIGenerationData({
        generation_data: {
            value: JSON.stringify({ prompt: 'artist hero', seed: 0, steps: 0, cfgScale: 0 }) + '\u0000'
        }
    });
    assert.equal(generation.seed, 0);
    assert.equal(generation.steps, 0);
    assert.equal(generation.cfg, 0);
    assert.equal(calls.length, 2);
});

test('generic parser joins positive prompt lines into displayable text', () => {
    const parser = new ImageParser();
    const result = parser.parseLines(['first line', 'second line', 'Steps: 0, Seed: 0, CFG scale: 0']);
    assert.equal(result.positivePrompt, 'first line');
    assert.equal(typeof result.positivePrompt, 'string');
    assert.equal(result.negativePrompt, 'second line');
    assert.equal(result.steps, '0');
    assert.equal(result.seed, '0');
    assert.equal(result.cfg, '0');
});

test('JSON Stable Diffusion parameters keep zero values', () => {
    const parser = new ImageParser();
    const result = parser.parseJsonParameters(JSON.stringify({
        prompt: 'cat', negative_prompt: 'bad', seed: 0, num_inference_steps: 0, guidance_scale: 0
    }));
    assert.equal(result.seed, 0);
    assert.equal(result.steps, 0);
    assert.equal(result.cfg, 0);
});

test('ComfyUI prompt parser handles cyclic graphs without recursion', async t => {
    const calls = stubMatches(t);
    const parser = new ImageParser();
    const data = {
        1: { class_type: 'KSampler', inputs: { seed: 0, cfg: 0, positive: ['2', 0], negative: ['3', 0] } },
        2: { class_type: 'Conditioning', inputs: { conditioning: ['4', 0] } },
        3: { class_type: 'CLIPTextEncode', inputs: { text: 'bad' } },
        4: { class_type: 'Conditioning', inputs: { conditioning: ['2', 0] } }
    };
    const result = await parser.parseComfyUIPrompts({ prompt: { value: JSON.stringify(data) } });
    assert.equal(result.seed, 0);
    assert.equal(result.cfg, 0);
    assert.equal(result.positivePrompt, '');
    assert.equal(result.negativePrompt, 'bad');
    assert.equal(calls.length, 1);
});

test('ComfyUI prompt parser follows valid nested links and keeps zero scheduler steps', async t => {
    stubMatches(t);
    const parser = new ImageParser();
    const data = {
        1: { class_type: 'KSampler', inputs: { seed: 0, cfg: 0, positive: ['2', 0], negative: ['4', 0] } },
        2: { class_type: 'Conditioning', inputs: { conditioning: ['3', 0] } },
        3: { class_type: 'CLIPTextEncode', inputs: { text: 'artist hero' } },
        4: { class_type: 'CLIPTextEncode', inputs: { text: 'bad' } },
        5: { class_type: 'BasicScheduler', inputs: { steps: 0, scheduler: 'normal' } }
    };
    const result = await parser.parseComfyUIPrompts({ prompt: { value: JSON.stringify(data) } });
    assert.equal(result.positivePrompt, 'artist hero');
    assert.equal(result.steps, 0);
    assert.equal(result.seed, 0);
    assert.equal(result.cfg, 0);
});

test('workflow uses one async scan and accepts link id zero and zero widgets', async t => {
    const calls = stubMatches(t);
    const result = await ImageParser.parseWorkflow(JSON.stringify(workflowWithLinks(0, 1)));
    assert.deepEqual(calls, ['cat']);
    assert.equal(result.positivePrompt, 'cat');
    assert.equal(result.negativePrompt, 'bad');
    assert.equal(result.seed, 0);
    assert.equal(result.steps, 0);
    assert.equal(result.cfg, 0);
    assert.deepEqual(result.artistMatches, artistMatches);
    assert.deepEqual(result.charaterMatches, characterMatches);
});

test('worker imports shared matcher implementations instead of duplicating them', async () => {
    const source = await readFile(new URL('../../src/core/matchers-worker.js', import.meta.url), 'utf8');
    assert.match(source, /import TagMatcher from '\.\/tag-matcher\.js'/);
    assert.doesNotMatch(source, /class (Trie|TagMatcher)/);
});
