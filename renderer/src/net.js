// WebSocket client for LAN play.
import { BUILD } from './build.js';
const r2 = (v) => Math.round(v * 100) / 100;

export class Net {
  constructor(onMessage, onClose) {
    this.ws = null;
    this.onMessage = onMessage;
    this.onClose = onClose;
    this.id = -1;
    this.rtt = 0;
    this.pingTimer = null;
  }

  connect(host, port, name, extra = {}) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(`ws://${host}:${port}`);
      this.ws = ws;
      let to = setTimeout(() => { if (!settled) { settled = true; reject(new Error('Connection timed out')); try { ws.close(); } catch (_) {} } }, 5000);
      ws.onopen = () => {
        // connected: give the welcome longer (a custom level with imported models can be tens of MB over Wi-Fi)
        clearTimeout(to);
        to = setTimeout(() => { if (!settled) { settled = true; reject(new Error('The host took too long to send the game')); try { ws.close(); } catch (_) {} } }, 60000);
        ws.send(JSON.stringify({ t: 'join', name, build: BUILD, ...extra }));
      };
      ws.onmessage = (ev) => {
        let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
        if (m.t === 'reject' && !settled) {
          // the host runs a different build of the game
          settled = true; clearTimeout(to);
          const e = new Error(`The host is running build ${m.build | 0} and you have build ${BUILD}. You both need the same ClankWar.exe: get the host's copy`);
          e.version = true;
          reject(e);
          return;
        }
        if (m.t === 'welcome' && !settled) {
          settled = true; clearTimeout(to);
          this.id = m.id;
          this.pingTimer = setInterval(() => this.send({ t: 'ping', c: performance.now(), rtt: Math.round(this.rtt) }), 2000);
          resolve(m);
        }
        if (m.t === 'pong') { this.rtt = performance.now() - m.c; return; }
        this.onMessage(m);
      };
      ws.onerror = () => { if (!settled) { settled = true; clearTimeout(to); reject(new Error('Could not connect')); } };
      ws.onclose = () => { clearInterval(this.pingTimer); if (settled) this.onClose(); };
    });
  }

  get open() { return this.ws && this.ws.readyState === 1; }

  send(o) {
    // your own shots / throws / knife swings end your spawn protection (the server does the same)
    if ((o.t === 'shot' || o.t === 'proj' || o.t === 'knife') && o.bot === undefined && !o.ks) this.onFire?.();
    if (this.open) this.ws.send(JSON.stringify(o));
  }

  // rl/rd: reloading (1 tactical, 2 empty, 3 shell by shell) and how long it (or one shell) takes, for other players' view
  // Nothing changed (standing still, not aiming...): skip it, but repeat it once a second anyway.
  sendState(player, weaponId, ads, primaryId = '', att = '', rl = 0, rd = 0) {
    const stances = { stand: 0, crouch: 1, slide: 2, prone: 3, mantle: 4 };
    const m = {
      t: 'state', p: [r2(player.pos.x), r2(player.pos.y), r2(player.pos.z)], yaw: r2(player.yaw), pitch: r2(player.pitch),
      stance: stances[player.stance] ?? 0, w: weaponId, pr: primaryId, at: att || undefined, ads: ads > 0.5 ? 1 : 0, sprint: player.sprinting ? 1 : 0,
      rl: rl || undefined, rd: rl ? r2(rd) : undefined,
    };
    const s = JSON.stringify(m), t = performance.now();
    if (s === this.lastState && t - this.lastStateT < 1000) return;
    this.lastState = s; this.lastStateT = t;
    if (this.open) this.ws.send(s);
  }

  sendShot(w, origin, ends, lowProfile = false) {
    this.send({ t: 'shot', w, o: origin.toArray().map(r2), e: ends.slice(0, 9).map((e) => e.toArray().map(r2)), lp: lowProfile ? 1 : undefined });
  }

  close() {
    clearInterval(this.pingTimer);
    if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch (_) {} }
    this.ws = null;
  }
}
