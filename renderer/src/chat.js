// Text chat in a match (every mode): Enter or T opens it for everyone, Y for your team only. Tab in the box flips
// All / Team, Enter sends, Esc cancels. The mouse is released while you type (so Esc doesn't also drop pointer
// lock into the pause menu) and captured again when the box closes. Lines fade after FADE s; opening the box shows
// the history. The server cleans, clamps and rate-limits ('chat' / 'chatlimit' in server.js) and relays to everyone.
import { escapeHtml } from './hud.js';

const FADE = 9;          // seconds a line stays on screen with the box closed
const HISTORY = 40;      // lines kept (the box shows the newest that fit)
const MAX_LEN = 120;     // = CHAT_MAX in server.js
const OPEN_ALL = new Set(['Enter', 'NumpadEnter', 'KeyT']);
const OPEN_TEAM = 'KeyY';

export class Chat {
  constructor(game) {
    this.game = game;
    this.open = false;
    this.team = false;
    this.el = document.getElementById('chat');
    this.log = document.getElementById('chat-log');
    this.input = document.getElementById('chat-input');
    this.modeEl = document.getElementById('chat-mode');
    this.input.maxLength = MAX_LEN;
    this.input.addEventListener('keydown', (e) => this.onKey(e));
    this.input.addEventListener('blur', () => { if (this.open) this.close(false); });   // alt-tab, a menu took focus...
  }

  // the game's keydown (before anything else): open the box? Returns true when it took the key.
  tryOpen(e) {
    const g = this.game;
    if (this.open || e.repeat || g.mode !== 'mp' || !g.net || g.uiOpen || g.paused || g.editor?.active) return false;
    if (!g.locked && !g.forceInput) return false;        // (the "click to play" prompt is up)
    const team = e.code === OPEN_TEAM;
    if (!team && !OPEN_ALL.has(e.code)) return false;
    e.preventDefault();                                   // (so the T / Y doesn't land in the box)
    this.show(team);
    return true;
  }

  show(team) {
    const g = this.game;
    this.open = true;
    this.setTeam(team);
    g.keys.clear(); g.pressed.clear();                    // stop walking / firing with whatever was held
    g.mouse.left = g.mouse.right = false;
    this.el.classList.add('open');
    this.input.value = '';
    this.input.focus();
    g.unlock();                                           // (game.js skips the pause menu while chat is open)
    this.scroll();
  }

  // send: Enter (true) or cancel: Esc / lost focus (false)
  close(send) {
    if (!this.open) return;
    const text = this.input.value.trim();
    this.open = false;
    this.el.classList.remove('open');
    this.input.value = '';
    if (document.activeElement === this.input) this.input.blur();
    const g = this.game;
    if (send && text && g.net) g.net.send({ t: 'chat', text: text.slice(0, MAX_LEN), ...(this.team ? { team: 1 } : {}) });
    // back to the game: take the mouse again (a key press counts as the gesture the browser wants)
    if (g.mode && !g.uiOpen && !g.paused && document.hasFocus()) g.lock();
  }

  setTeam(team) {
    this.team = team;
    this.modeEl.textContent = team ? 'Team' : 'All';
    this.el.classList.toggle('team', team);
  }

  onKey(e) {
    e.stopPropagation();                                  // nothing else sees keys typed in the box
    if (e.code === 'Escape') { e.preventDefault(); this.close(false); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') { e.preventDefault(); this.close(true); }
    else if (e.code === 'Tab') { e.preventDefault(); this.setTeam(!this.team); }
  }

  // a relayed message: {id, name, tm (sender's team), team (1 = team only), text}
  onMessage(m) {
    const g = this.game;
    const cls = g.zmode ? 'tz' : (m.tm | 0) === 1 ? 't1' : 't0';
    const me = m.id === g.myId ? ' me' : '';
    this.add(`${m.team ? '<span class="ct">[Team]</span> ' : ''}<span class="cn ${cls}${me}">${escapeHtml(m.name)}</span>: <span class="cx">${escapeHtml(m.text)}</span>`);
  }

  // a grey line from the game (joined / left / slow down)
  system(text) { this.add(`<span class="cs">${escapeHtml(text)}</span>`); }

  add(html) {
    const d = document.createElement('div');
    d.className = 'cl'; d.innerHTML = html;
    this.log.appendChild(d);
    while (this.log.children.length > HISTORY) this.log.firstChild.remove();
    setTimeout(() => d.classList.add('old'), FADE * 1000);
    this.scroll();
  }

  scroll() { this.log.scrollTop = this.log.scrollHeight; }

  // leaving a match: close the box (without taking the mouse) and forget the history
  reset() {
    if (this.open) { this.open = false; this.el.classList.remove('open'); this.input.value = ''; this.input.blur(); }
    this.log.textContent = '';
  }
}
