class TrieNode {
    constructor() {
        this.children = new Map();
        this.isEndOfWord = false;
        this.fullWord = '';
    }
}

class Trie {
    constructor(maxMatches = 10000) {
        this.root = new TrieNode();
        this.maxMatches = maxMatches;
    }

    insert(word) {
        let node = this.root;
        word = word.toLowerCase(); // 不区分大小写匹配
        for (const char of word) {
            if (!node.children.has(char)) {
                node.children.set(char, new TrieNode());
            }
            node = node.children.get(char);
        }
        node.isEndOfWord = true;
        node.fullWord = word;
    }

    findAllMatches(text, maxMatches = this.maxMatches) {
        const matches = [];
        if (maxMatches <= 0) return matches;
        // 按 code point 遍历，同时保留 UTF-16 偏移供调用方切片。
        const characters = [];
        let offset = 0;
        for (const char of text) {
            characters.push({
                char: char.toLowerCase(),
                start: offset,
                end: offset + char.length
            });
            offset += char.length;
        }
        const len = characters.length;
        const isWordChar = char => /[\p{L}\p{N}_]/u.test(char);

        for (let i = 0; i < len; i++) {
            // 不能从另一个单词中间开始匹配（art 不应命中 cart）。
            if (i > 0 && isWordChar(characters[i - 1].char) && isWordChar(characters[i].char)) {
                continue;
            }

            let node = this.root;
            for (let j = i; j < len; j++) {
                const { char, end } = characters[j];
                if (!node.children.has(char)) break;
                node = node.children.get(char);
                if (node.isEndOfWord && (j + 1 === len ||
                    !isWordChar(char) || !isWordChar(characters[j + 1].char))) {
                    matches.push({
                        word: node.fullWord,
                        start: characters[i].start,
                        end
                    });
                    if (matches.length >= maxMatches) return matches;
                }
            }
        }
        return matches;
    }
}
export default Trie;
