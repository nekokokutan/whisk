/* Removes comments and extra whitespace. Tokens never change: the result is parsed again and compared, or the build stops. */
'use strict';
const acorn = require('acorn');

/* credits and license notices stay */
const KEEP = /@license|@preserve|copyright|licen[cs]e|licen[cç]a|creative commons|\bCC[ -]BY|\bMIT\b|\bApache\b|\bBSD\b|\bMPL\b|PolyForm|derivad|based on|baseado|adapted from|adaptad[oa] d|\(c\)|\u00a9|sourceMappingURL/i;

/* a kept comment keeps only the sentences that carry the credit */
function credit(t) {
    if (!KEEP.test(t)) return '';
    if (/@license|@preserve|sourceMappingURL/i.test(t)) return t;
    const body = t.replace(/^\/\*+!?|\*+\/$|^\/\/+|^<!--|-->$/g, '').replace(/^\s*\*(?!\/)/gm, '').replace(/\s+/g, ' ').trim();
    const text = body.split(/(?<=[.;!?:])\s+(?=\S)/).filter((x) => KEEP.test(x)).join(' ').replace(/\*\/|-->/g, '');
    return t.startsWith('<!--') ? `<!-- ${text} -->` : `/* ${text} */`;
}

function parseJs(src, name) {
    const types = /\.mjs$/i.test(name) ? ['module'] : ['script', 'module'];
    let err;
    for (const sourceType of types) {
        const tokens = [], comments = [];
        try {
            acorn.parse(src, { ecmaVersion: 'latest', sourceType, allowHashBang: true, allowReturnOutsideFunction: true, onToken: tokens,
                onComment: (block, text, start, end) => comments.push({ start, end }) });
            return { tokens, comments };
        } catch (e) { err = e; }
    }
    throw new Error(name + ': ' + err.message);
}

function js(src, name) {
    const { tokens, comments } = parseJs(src, name);
    let out = '', pos = 0, c = 0;
    const gap = (end) => {
        let s = src.slice(pos, end), kept = '';
        for (; c < comments.length && comments[c].start < end; c++) {
            const t = src.slice(comments[c].start, comments[c].end);
            if (KEEP.test(t)) kept += credit(t) + '\n';
        }
        if (kept) return '\n' + kept;
        return /[\n\r\u2028\u2029]/.test(s) ? '\n' : s ? ' ' : '';
    };
    for (const t of tokens) {
        out += gap(t.start) + src.slice(t.start, t.end);
        pos = t.end;
    }
    out = (out + gap(src.length)).replace(/^\n+/, '');
    const a = tokens, b = parseJs(out, name).tokens;
    if (a.length !== b.length) throw new Error(name + ': token count changed');
    for (let i = 0; i < a.length; i++) {
        if (a[i].type !== b[i].type || src.slice(a[i].start, a[i].end) !== out.slice(b[i].start, b[i].end)) throw new Error(name + ': token changed at ' + a[i].start);
    }
    return out;
}

/* splits CSS into strings, comments and the rest */
function pieces(src, lang) {
    const re = lang === 'css'
        ? /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\(\s*[^"'\s)][^)]*\)/gi
        : /\/\*[\s\S]*?\*\/|\/\/[^\n]*|@"(?:""|[^"])*"|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g;
    const list = [];
    let last = 0, m;
    while ((m = re.exec(src))) {
        list.push(['code', src.slice(last, m.index)], [/^\/[*/]/.test(m[0]) ? 'comment' : 'text', m[0]]);
        last = re.lastIndex;
    }
    list.push(['code', src.slice(last)]);
    return list;
}

function clike(src, name, lang) {
    const list = pieces(src, lang);
    const plain = (l) => l.filter((p) => p[0] !== 'comment').map((p) => (p[0] === 'text' ? p[1] : p[1].replace(/\s+/g, ' '))).join('').replace(/ +/g, ' ').trim();
    let out = '';
    list.forEach((p, i) => {
        if (p[0] !== 'comment') { out += p[1]; return; }
        const before = out.slice(-1), after = (list[i + 1] || ['', ''])[1].charAt(0);
        const loose = (ch) => !ch || /[\s{};,]/.test(ch);
        if (KEEP.test(p[1])) out += credit(p[1]);
        else if (!(loose(before) || loose(after))) out += '/**/';
    });
    out = pieces(out, lang).map((p) => (p[0] === 'code' ? p[1].replace(/[ \t\r]*\n\s*/g, '\n').replace(/[ \t]+/g, ' ') : p[1])).join('').replace(/^\n/, '');
    if (plain(pieces(out, lang)) !== plain(list)) throw new Error(name + ': content changed');
    return out;
}
const css = (src, name) => clike(src, name, 'css');

function html(src, name) {
    return src.replace(/<!--[\s\S]*?-->|<(script|style)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi, (all, tag, attrs, body) => {
        if (!tag) return credit(all);
        if (!body.trim()) return all;
        const type = (/\btype\s*=\s*["']?([^"'\s>]+)/i.exec(attrs) || [])[1] || '';
        if (/^style$/i.test(tag)) return `<${tag}${attrs}>${css(body, name)}</${tag}>`;
        if (type && !/^(module|text\/javascript|application\/javascript)$/i.test(type)) return all;
        return `<${tag}${attrs}>${js(body, type === 'module' ? name + '.mjs' : name)}</${tag}>`;
    });
}

module.exports = { js, css, html };
