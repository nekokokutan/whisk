const test = require('node:test'), assert = require('node:assert/strict');
const G = require('../src/core/game');
test('game: Windows list and store folders, never launchers or tools', () => {
  const known = new Set(['d:\\jogos\\meu.exe', 'd:\\x\\df_launcher.exe']), is = (p) => G.isGame(p, known);
  for (const p of ['D:\\Jogos\\Meu.exe', 'E:\\SteamLibrary\\steamapps\\common\\Hades II\\Ship\\Hades2.exe', 'C:\\Riot Games\\VALORANT\\live\\ShooterGame\\Binaries\\Win64\\VALORANT-Win64-Shipping.exe', 'C:\\Riot Games\\League of Legends\\Game\\League of Legends.exe', 'C:\\Program Files\\Epic Games\\Fortnite\\FortniteClient-Win64-Shipping.exe']) assert.ok(is(p), p);
  for (const p of ['', 'C:\\Program Files\\Google\\Chrome\\chrome.exe', 'D:\\x\\df_launcher.exe', 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe', 'C:\\Riot Games\\League of Legends\\LeagueClientUx.exe', 'C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\EpicGamesLauncher.exe', 'E:\\steamapps\\common\\wallpaper_engine\\wallpaper64.exe', 'E:\\steamapps\\common\\Blender\\blender.exe', 'E:\\steamapps\\common\\Jogo\\UnityCrashHandler64.exe']) assert.ok(!is(p), p);
});
test('follow: starts once, ends when the game closes, a quick reopen is not a new start', () => {
  let fg = { pid: 1, path: 'C:\\a\\chrome.exe' }, t = 0, on = new Set([7, 8]), wide = true, reads = 0; const P = 'D:\\Jogos\\Meu.exe';
  const f = G.follow({ foreground: () => fg, big: () => wide, list: () => { reads++; return new Set([P.toLowerCase()]); }, live: (p) => on.has(p), now: () => t }), go = () => { t += 5000; return f.see(); };
  assert.equal(go(), ''); assert.equal(go(), ''); fg = { pid: 7, path: P }; wide = false; t += 60e3; assert.equal(go(), ''); assert.equal(go(), ''); wide = true;
  assert.equal(go(), ''); assert.equal(go(), 'start'); assert.equal(f.game().name, 'Meu'); fg = { pid: 1, path: 'C:\\a\\chrome.exe' }; assert.equal(go(), '', 'alt-tab'); assert.ok(f.game());
  on.delete(7); assert.equal(go(), 'end'); assert.equal(f.game(), null); fg = { pid: 8, path: P }; assert.equal(go(), ''); assert.equal(go(), 'again'); on.delete(8); assert.equal(go(), 'end');
  t += 200e3; on.add(9); fg = { pid: 9, path: P }; go(); assert.equal(go(), 'start'); assert.ok(reads <= 4, 'the list is read at most once a minute');
});
test('Windows list: only read, only full paths', () => { for (const p of G.windowsList()) assert.match(p, /\.exe$/); assert.equal(G.alive(process.pid), true); });
