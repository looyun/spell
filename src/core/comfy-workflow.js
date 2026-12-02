const MODEL_EXTENSION = /\.(safetensors|ckpt|pt|pth|bin|gguf)$/i;

const MODEL_NODE_TYPES = {
    CheckpointLoaderSimple: { type: 'checkpoint', fields: ['ckpt_name'] },
    CheckpointLoader: { type: 'checkpoint', fields: ['ckpt_name'] },
    ImageOnlyCheckpointLoader: { type: 'checkpoint', fields: ['ckpt_name'] },
    'easy a1111Loader': { type: 'checkpoint', fields: ['ckpt_name'] },
    UNETLoader: { type: 'unet', fields: ['unet_name'] },
    VAELoader: { type: 'vae', fields: ['vae_name'] },
    ControlNetLoader: { type: 'controlnet', fields: ['control_net_name'] },
    UpscaleModelLoader: { type: 'upscale', fields: ['model_name'] },
    CLIPVisionLoader: { type: 'clip_vision', fields: ['clip_name'] },
    IPAdapterModelLoader: { type: 'ipadapter', fields: ['ipadapter_file'] }
};

function toStringValue(value) {
    if (Array.isArray(value)) return value.filter(line => typeof line === 'string').join('\n');
    return typeof value === 'string' ? value : '';
}

function pickFilename(values) {
    if (!Array.isArray(values)) return '';
    return values.find(value => typeof value === 'string' && MODEL_EXTENSION.test(value.trim())) || '';
}

function getNodeResources(node) {
    const models = [];
    const loras = [];

    const modelDefinition = MODEL_NODE_TYPES[node?.type];
    if (modelDefinition) {
        let name = '';
        if (Array.isArray(node.widgets_values)) {
            for (const field of modelDefinition.fields) {
                const index = node.widgets_values.findIndex(value => typeof value === 'string' && value.endsWith(field));
                if (index !== -1) name = node.widgets_values[index + 1] || '';
            }
            name = name || pickFilename(node.widgets_values);
        }
        if (name) models.push({ name, type: modelDefinition.type });
    }

    if (typeof node?.type === 'string' && /lora/i.test(node.type)) {
        const values = node.widgets_values;
        if (Array.isArray(values)) {
            for (const value of values) {
                if (typeof value === 'string' && MODEL_EXTENSION.test(value)) {
                    const index = values.indexOf(value);
                    const weight = Number(values[index + 1]);
                    loras.push({
                        name: value,
                        type: 'lora',
                        weight: Number.isFinite(weight) ? weight : null,
                        enabled: true
                    });
                } else if (value && typeof value === 'object' && typeof value.lora === 'string') {
                    const weight = Number(value.strength);
                    loras.push({
                        name: value.lora,
                        type: 'lora',
                        weight: Number.isFinite(weight) ? weight : null,
                        enabled: value.on !== false
                    });
                }
            }
        } else if (values && typeof values === 'object') {
            for (const [key, value] of Object.entries(values)) {
                if (MODEL_EXTENSION.test(key)) {
                    loras.push({
                        name: key,
                        type: 'lora',
                        weight: Number.isFinite(Number(value)) ? Number(value) : null,
                        enabled: true
                    });
                }
            }
        }
    }

    return { models, loras };
}

function buildLinkMap(workflow) {
    const links = new Map();
    if (!Array.isArray(workflow?.links)) return links;

    for (const link of workflow.links) {
        if (Array.isArray(link) && link.length >= 5) {
            links.set(link[0], {
                id: link[0],
                sourceNodeId: link[1],
                sourceSlot: link[2],
                targetNodeId: link[3],
                targetSlot: link[4],
                type: link[5]
            });
        } else if (link && typeof link === 'object') {
            links.set(link.id, {
                id: link.id,
                sourceNodeId: link.origin_id ?? link.source_id,
                sourceSlot: link.origin_slot ?? link.source_slot,
                targetNodeId: link.target_id,
                targetSlot: link.target_slot,
                type: link.type
            });
        }
    }
    return links;
}

function findPromptSource(startLinkId, nodesById, linkMap) {
    const visited = new Set();
    let linkId = startLinkId;

    for (let depth = 0; depth < 100 && linkId != null; depth++) {
        if (visited.has(linkId)) return '';
        visited.add(linkId);

        const link = linkMap.get(linkId);
        const sourceNode = link ? nodesById.get(link.sourceNodeId) : null;
        if (!sourceNode) return '';

        const nodeType = sourceNode.type || sourceNode.class_type || '';
        if (/CLIPTextEncode/i.test(nodeType)) {
            const text = toStringValue(sourceNode.widgets_values?.[0] ?? sourceNode.inputs?.text);
            if (text) return text;
        }
        if (nodeType === 'PrimitiveNode') {
            const text = toStringValue(sourceNode.widgets_values?.[0]);
            if (text) return text;
        }

        const inputs = Array.isArray(sourceNode.inputs) ? sourceNode.inputs : [];
        const linkedInputs = inputs.filter(input => input && input.link != null);
        const outputName = sourceNode.outputs?.[link.sourceSlot]?.name || '';
        const outputMatchingInput = linkedInputs.find(input => {
            if (/negative|conditioning-/i.test(outputName)) return /negative/i.test(input.name || '');
            if (/positive|conditioning\+/i.test(outputName)) return /positive/i.test(input.name || '');
            return false;
        });
        const preferred = outputMatchingInput || linkedInputs.find(input =>
            /conditioning|text|prompt|positive|negative|tags/i.test(input.name || '') ||
            /CONDITIONING|STRING/i.test(input.type || '')
        );
        linkId = preferred?.link ?? linkedInputs[0]?.link ?? null;
    }

    return '';
}

function findSampler(nodes) {
    return nodes.find(node => node?.type === 'KSampler (Efficient)') ||
        nodes.find(node => node?.type === 'KSampler (Advanced)') ||
        nodes.find(node => node?.type === 'KSampler') ||
        null;
}

function readSamplerValues(sampler, widgetIdxMap) {
    const widgets = Array.isArray(sampler?.widgets_values) ? sampler.widgets_values : [];
    const indexes = widgetIdxMap?.[String(sampler?.id)] || {};
    const fallback = sampler?.type === 'KSampler (Advanced)'
        ? { seed: 0, steps: 3, cfg: 4, sampler: 5, scheduler: 6 }
        : { seed: 0, steps: 2, cfg: 3, sampler: 4, scheduler: 5 };
    const read = (name, fallbackIndex) => {
        const index = Number.isInteger(indexes[name]) ? indexes[name] : fallbackIndex;
        return widgets[index] ?? null;
    };

    return {
        seed: read('seed', fallback.seed),
        steps: read('steps', fallback.steps),
        cfg: read('cfg', fallback.cfg),
        sampler: read('sampler_name', fallback.sampler) ?? '',
        scheduler: read('scheduler', fallback.scheduler) ?? ''
    };
}

export function mergeResourceLists(...lists) {
    const merged = new Map();
    for (const list of lists) {
        if (!Array.isArray(list)) continue;
        for (const resource of list) {
            if (!resource || typeof resource.name !== 'string' || !resource.name) continue;
            const key = `${resource.type || 'model'}:${resource.name.toLowerCase()}`;
            const existing = merged.get(key);
            if (!existing) {
                merged.set(key, { ...resource });
            } else if (existing.enabled === false && resource.enabled !== false) {
                merged.set(key, { ...existing, ...resource, enabled: true });
            }
        }
    }
    return [...merged.values()];
}

export function extractUiWorkflow(workflowData) {
    let workflow = workflowData;
    try {
        if (typeof workflow === 'string') workflow = JSON.parse(workflow);
    } catch {
        workflow = null;
    }
    if (!workflow || !Array.isArray(workflow.nodes)) return null;

    const nodes = workflow.nodes;
    const nodesById = new Map(nodes.filter(node => node && node.id != null).map(node => [node.id, node]));
    const linkMap = buildLinkMap(workflow);
    const sampler = findSampler(nodes);
    const models = [];
    const loras = [];

    for (const node of nodes) {
        const resources = getNodeResources(node);
        models.push(...resources.models);
        loras.push(...resources.loras);
    }

    let positivePrompt = '';
    let negativePrompt = '';
    if (sampler) {
        const positiveLink = sampler.inputs?.find(input => input.name === 'positive')?.link;
        const negativeLink = sampler.inputs?.find(input => input.name === 'negative')?.link;
        if (positiveLink != null) positivePrompt = findPromptSource(positiveLink, nodesById, linkMap);
        if (negativeLink != null) negativePrompt = findPromptSource(negativeLink, nodesById, linkMap);
    }

    if (!positivePrompt) {
        const textNodes = nodes.filter(node =>
            /CLIPTextEncode/i.test(node.type || '') && toStringValue(node.widgets_values?.[0])
        );
        positivePrompt = toStringValue(textNodes[0]?.widgets_values?.[0]);
        negativePrompt ||= toStringValue(textNodes[1]?.widgets_values?.[0]);
    }

    const uniqueModels = mergeResourceLists(models);
    const uniqueLoras = mergeResourceLists(loras);
    const samplerValues = sampler ? readSamplerValues(sampler, workflow.widget_idx_map) : {};

    return {
        positivePrompt,
        negativePrompt,
        model: uniqueModels.find(model => model.type === 'checkpoint')?.name || '',
        ...samplerValues,
        models: uniqueModels,
        loras: uniqueLoras
    };
}

const API_MODEL_TYPES = {
    CheckpointLoaderSimple: { type: 'checkpoint', field: 'ckpt_name' },
    CheckpointLoader: { type: 'checkpoint', field: 'ckpt_name' },
    ImageOnlyCheckpointLoader: { type: 'checkpoint', field: 'ckpt_name' },
    UNETLoader: { type: 'unet', field: 'unet_name' },
    VAELoader: { type: 'vae', field: 'vae_name' },
    ControlNetLoader: { type: 'controlnet', field: 'control_net_name' },
    UpscaleModelLoader: { type: 'upscale', field: 'model_name' },
    CLIPVisionLoader: { type: 'clip_vision', field: 'clip_name' },
    IPAdapterModelLoader: { type: 'ipadapter', field: 'ipadapter_file' }
};

export function extractApiPrompt(promptGraph) {
    let graph = promptGraph;
    try {
        if (typeof graph === 'string') graph = JSON.parse(graph);
    } catch {
        graph = null;
    }
    if (!graph || typeof graph !== 'object') return { models: [], loras: [] };

    const models = [];
    const loras = [];
    for (const node of Object.values(graph)) {
        const classType = node?.class_type;
        const inputs = node?.inputs || {};
        const definition = API_MODEL_TYPES[classType];
        if (definition && typeof inputs[definition.field] === 'string') {
            models.push({ name: inputs[definition.field], type: definition.type });
        }
        if (/LoraLoader/i.test(classType || '') && typeof inputs.lora_name === 'string') {
            const weight = Number(inputs.strength_model);
            loras.push({
                name: inputs.lora_name,
                type: 'lora',
                weight: Number.isFinite(weight) ? weight : null,
                enabled: true
            });
        }
        if (/lora/i.test(classType || '')) {
            for (const value of Object.values(inputs)) {
                if (!value || typeof value !== 'object' || typeof value.lora !== 'string') continue;
                const weight = Number(value.strength);
                loras.push({
                    name: value.lora,
                    type: 'lora',
                    weight: Number.isFinite(weight) ? weight : null,
                    enabled: value.on !== false
                });
            }
        }
    }

    return {
        models: mergeResourceLists(models),
        loras: mergeResourceLists(loras)
    };
}
