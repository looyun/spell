import test from 'node:test';
import assert from 'node:assert/strict';
import Trie from '../../src/core/trie.js';
import TagMatcher from '../../src/core/tag-matcher.js';

function createTrie(words) {
    const trie = new Trie();
    words.forEach(word => trie.insert(word));
    return trie;
}

test('Trie matches across surrogate pairs and returns UTF-16 offsets', () => {
    const trie = createTrie(['cat', '😀cat', 'café', '猫咪']);
    assert.deepEqual(trie.findAllMatches('😀cat'), [
        { word: '😀cat', start: 0, end: 5 },
        { word: 'cat', start: 2, end: 5 }
    ]);
    assert.deepEqual(trie.findAllMatches('a😀cat!'), [
        { word: '😀cat', start: 1, end: 6 },
        { word: 'cat', start: 3, end: 6 }
    ]);
    assert.deepEqual(trie.findAllMatches('CAFÉ 猫咪'), [
        { word: 'café', start: 0, end: 4 },
        { word: '猫咪', start: 5, end: 7 }
    ]);
});

test('Trie does not report partial matches inside words', () => {
    const trie = createTrie(['art', 'cat']);
    assert.deepEqual(trie.findAllMatches('cart'), []);
    assert.deepEqual(trie.findAllMatches('artwork'), []);
    assert.deepEqual(trie.findAllMatches('cat_cart'), []);
    assert.deepEqual(trie.findAllMatches('cart art'), [{ word: 'art', start: 5, end: 8 }]);
    assert.deepEqual(trie.findAllMatches('(cat),artist:art'), [
        { word: 'cat', start: 1, end: 4 },
        { word: 'art', start: 13, end: 16 }
    ]);
});

test('Trie keeps case-insensitive and longest matching behavior', () => {
    const trie = createTrie(['hair', 'long hair', 'blue hair']);
    assert.deepEqual(trie.findAllMatches('LONG HAIR'), [
        { word: 'long hair', start: 0, end: 9 },
        { word: 'hair', start: 5, end: 9 }
    ]);
});

test('Trie caps match output with a configurable limit', () => {
    const trie = createTrie(['a', 'b', 'c']);
    assert.equal(trie.maxMatches, 10000);
    assert.equal(trie.findAllMatches('a b c d').length, 3);
    const limited = createTrie(['a', 'b', 'c']);
    limited.maxMatches = 2;
    assert.equal(limited.findAllMatches('a b c d').length, 2);
    assert.deepEqual(limited.findAllMatches('a', 0), []);
});

test('TagMatcher shares matching rules and keeps escaped/underscore aliases', async () => {
    const matcher = new TagMatcher();
    await matcher.loadTags('artist_name, artist\\ name,猫咪');
    assert.deepEqual(matcher.findMatches('😀ARTIST_NAME cart'), [
        { word: 'artist_name', start: 2, end: 13 }
    ]);
    assert.deepEqual(matcher.findMatches('artist name'), [
        { word: 'artist name', start: 0, end: 11 }
    ]);
    assert.deepEqual(matcher.findMatches('猫咪'), [{ word: '猫咪', start: 0, end: 2 }]);
});

test('TagMatcher reports failed downloads instead of marking tags loaded', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, status: 404, statusText: 'Not Found' });
    try {
        const matcher = new TagMatcher();
        await assert.rejects(matcher.loadTags('https://example.test/tags.txt'), /404/);
        assert.equal(matcher.tagsLoaded, false);
    } finally {
        globalThis.fetch = originalFetch;
    }
});
