// Whisk with the 7ZONE account.
const { ligarApp, newer } = require('./cliente/app');
const URL_CONTA = 'https://play.7zone.com.br/conta', FORMAT = 1;
const TRAVELS = ['lang', 'auto', 'autoAt', 'closeOn', 'game', 'closeList', 'hang', 'usage', 'hot', 'hotCpu', 'hotGpu', 'hotMem', 'disk', 'flash', 'never', 'autoUpdate'], LISTS = ['closeList', 'never']; // the rest belongs to this PC: start with Windows, aggressive mode (it asks first on each PC), skipped version, notices already seen

function ligar({ app, win, data, defaults, lang, save, changed, log, test }) {
  const pick = (c) => Object.fromEntries(TRAVELS.map((k) => [k, c[k]]));
  const read = () => ({ format: FORMAT, version: app.getVersion(), config: { ...pick(data().config), ...Object.fromEntries(LISTS.map((k) => [k, data().config[k].map(({ path, name }) => ({ path, name }))])) } });
  const empty = () => { const a = pick(data().config), b = pick(defaults().config); return TRAVELS.every((k) => k === 'lang' || JSON.stringify(a[k]) === JSON.stringify(b[k])); };
  const OK = { lang: (v) => ['pt', 'en'].includes(v), auto: (v) => typeof v === 'boolean', autoAt: (v) => [75, 85, 90].includes(v), closeOn: (v) => typeof v === 'boolean', game: (v) => typeof v === 'boolean', autoUpdate: (v) => typeof v === 'boolean', hang: (v) => typeof v === 'boolean', usage: (v) => typeof v === 'boolean', hot: (v) => typeof v === 'boolean', hotCpu: (v) => typeof v === 'boolean', hotGpu: (v) => typeof v === 'boolean', hotMem: (v) => typeof v === 'boolean', disk: (v) => typeof v === 'boolean', flash: (v) => typeof v === 'boolean', closeList: Array.isArray, never: Array.isArray };
  function apply(d) {
    const c = data().config; for (const k of TRAVELS) if (OK[k](d.config?.[k])) c[k] = d.config[k];
    for (const k of LISTS) c[k] = c[k].filter((a) => a && typeof a.path === 'string' && typeof a.name === 'string').slice(0, 30).map(({ path, name }) => ({ path, name })); save(); changed();
  }
  return ligarApp({ id: 'whisk', url: URL_CONTA, win, lang, letras: require('./letras.json'), koffi: require('koffi'), read, apply, empty, check: (d) => (newer(d?.format, FORMAT) || newer(d?.version, app.getVersion()) ? 'update' : ''), log, test });
}
module.exports = { ligar };
