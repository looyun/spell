import TagMatcher from './tag-matcher.js';

const artistMatcher = new TagMatcher();
const characterMatcher = new TagMatcher();
let initialized = false;
let initPromise = null;

function getDataUrl(filename, baseUrl) {
    const base = baseUrl.replace(/\/$/, '');
    return `${base}/data/${filename}`;
}

function initialize(baseUrl) {
    // 重复 init 只启动一次加载，失败后允许重试。
    if (initialized) return Promise.resolve();
    if (initPromise) return initPromise;

    initPromise = (async () => {
        try {
            const [artistRes, characterRes] = await Promise.all([
                fetch(getDataUrl('artist.txt', baseUrl)),
                fetch(getDataUrl('character.txt', baseUrl))
            ]);
            if (!artistRes.ok || !characterRes.ok) {
                throw new Error('Failed to load matcher tag files');
            }

            const [artistText, characterText] = await Promise.all([
                artistRes.text(),
                characterRes.text()
            ]);

            await Promise.all([
                artistMatcher.loadTags(artistText),
                characterMatcher.loadTags(characterText)
            ]);

            initialized = true;
            self.postMessage({ type: 'ready' });
        } catch (error) {
            console.error('Worker initialization failed:', error);
            self.postMessage({ type: 'error', error: error.message });
            throw error;
        } finally {
            initPromise = null;
        }
    })();

    return initPromise;
}

self.onmessage = function (e) {
    const { type, text, id, baseUrl } = e.data;

    if (type === 'init') {
        initialize(baseUrl).catch(() => {
            // 错误已通过 error 消息上报，主线程会清理并允许重试。
        });
    } else if (type === 'match') {
        if (!initialized) {
            self.postMessage({ type: 'error', id, error: 'Matcher worker is not ready' });
            return;
        }
        try {
            const matches = {
                artist: artistMatcher.findMatches(text),
                character: characterMatcher.findMatches(text)
            };
            self.postMessage({ type: 'result', matches, id });
        } catch (error) {
            self.postMessage({ type: 'error', id, error: error.message });
        }
    }
};
