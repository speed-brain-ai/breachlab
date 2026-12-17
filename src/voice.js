// Voice input (speech to text only): a microphone button next to the chat inputs of the AI desk and
// the project agent. Records 16 kHz mono in the window, Whisper transcribes it locally in the main
// process (main.js, stt:*), and the text goes into the input (optionally sent right away).
// Settings > Voice input: on / off, model (downloaded once), language (auto-detect or fixed).
'use strict';

(function () {
  const SB = window.SB = window.SB || {};
  const host = window.host || {};
  const T = (s, v) => (SB.i18n ? SB.i18n.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
  const toast = (m, k) => (SB.core && SB.core.toast ? SB.core.toast(m, k) : null);
  const available = !!(host.stt && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  const MAX_SECONDS = 120;
  let cfg = { voiceInput: false, sttAutoSend: false, sttLanguage: 'auto' };
  const mics = [];   // { btn, input, send }
  let rec = null;    // the running recording

  async function loadCfg() {
    if (!available) return;
    try { const s = await host.getSettings(); cfg = { voiceInput: s.voiceInput === true, sttAutoSend: s.sttAutoSend === true, sttLanguage: s.sttLanguage || 'auto' }; } catch (e) { /* keep */ }
    mics.forEach(m => { m.btn.hidden = !cfg.voiceInput; });
  }
  const MIC = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/></svg>';

  // a microphone button before the send button; Ctrl+M in the input starts and stops too
  function attach(input, sendBtn) {
    if (!available || !input || !sendBtn || input.dataset.voice) return;
    input.dataset.voice = '1';
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'mic-btn'; btn.hidden = !cfg.voiceInput;
    btn.title = T('Speak instead of typing (Ctrl+M). Click again to stop.');
    btn.innerHTML = MIC + '<span class="mic-t"></span>';
    sendBtn.before(btn);
    const m = { btn, input, send: sendBtn };
    mics.push(m);
    btn.addEventListener('click', () => toggle(m));
    input.addEventListener('keydown', ev => { if (ev.ctrlKey && ev.key.toLowerCase() === 'm' && cfg.voiceInput) { ev.preventDefault(); ev.stopPropagation(); toggle(m); } });
  }
  function toggle(m) { if (rec) { if (rec.m === m) stop(); return; } start(m); }

  function setBtn(m, state, text) {
    m.btn.classList.toggle('rec', state === 'rec');
    m.btn.classList.toggle('busy', state === 'busy');
    m.btn.querySelector('.mic-t').textContent = text || '';
  }

  async function start(m) {
    // the model first: the first use downloads it (progress in the button)
    try {
      const st = await host.stt.status();
      if (st.state !== 'ready') {
        setBtn(m, 'busy', st.downloaded ? T('loading…') : T('download…'));
        if (!st.downloaded) toast(T('The speech model is downloaded once (Settings › Voice input). Please wait…'));
        await host.stt.prepare();
        setBtn(m, '');
      }
    } catch (e) { setBtn(m, ''); toast(T('Speech model not available: {msg}', { msg: e.message }), 'err'); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
    catch (e) { toast(T('No access to the microphone: {msg}. On Windows check Settings › Privacy › Microphone.', { msg: e.message }), 'err'); return; }
    const ctx = new AudioContext({ sampleRate: 16000 });
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const chunks = []; let n = 0;
    proc.onaudioprocess = ev => {
      const d = ev.inputBuffer.getChannelData(0);
      chunks.push(new Float32Array(d)); n += d.length;
      let peak = 0; for (let i = 0; i < d.length; i += 16) peak = Math.max(peak, Math.abs(d[i]));
      m.btn.style.setProperty('--lvl', Math.min(1, peak * 3).toFixed(2));
      if (n / ctx.sampleRate >= MAX_SECONDS) stop();
    };
    src.connect(proc); proc.connect(ctx.destination);
    const t0 = Date.now();
    rec = { m, stream, ctx, src, proc, chunks, get n() { return n; }, timer: setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); setBtn(m, 'rec', `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); }, 250) };
    setBtn(m, 'rec', '0:00');
    m.input.focus();
  }

  async function stop() {
    const r = rec; if (!r) return;
    rec = null;
    clearInterval(r.timer);
    try { r.proc.disconnect(); r.src.disconnect(); } catch (e) { /* ignore */ }
    r.stream.getTracks().forEach(t => t.stop());
    const rate = r.ctx.sampleRate;
    try { await r.ctx.close(); } catch (e) { /* ignore */ }
    r.m.btn.style.removeProperty('--lvl');
    const audio = new Float32Array(r.chunks.reduce((a, c) => a + c.length, 0));
    let o = 0; r.chunks.forEach(c => { audio.set(c, o); o += c.length; });
    if (audio.length < rate * 0.4) { setBtn(r.m, ''); return; }
    setBtn(r.m, 'busy', T('writing…'));
    try {
      const res = await host.stt.transcribe(rate === 16000 ? audio : resample(audio, rate, 16000), cfg.sttLanguage);
      const text = (res && res.text || '').trim();
      setBtn(r.m, '');
      if (!text) { toast(T('Nothing was understood. Speak a little louder or closer to the microphone.')); return; }
      const cur = r.m.input.value;
      r.m.input.value = cur && !/\s$/.test(cur) ? cur + ' ' + text : cur + text;
      r.m.input.dispatchEvent(new Event('input', { bubbles: true }));
      r.m.input.focus();
      if (cfg.sttAutoSend) r.m.send.click();
    } catch (e) { setBtn(r.m, ''); toast(T('Speech recognition failed: {msg}', { msg: e.message }), 'err'); }
  }
  // linear resampling, in case the audio device does not honour the 16 kHz context
  function resample(a, from, to) {
    const out = new Float32Array(Math.round(a.length * to / from)), k = from / to;
    for (let i = 0; i < out.length; i++) { const x = i * k, j = Math.floor(x), f = x - j; out[i] = (a[j] || 0) * (1 - f) + (a[j + 1] || 0) * f; }
    return out;
  }

  SB.voice = { attach, available, reload: loadCfg, stop, isRecording: () => !!rec };
  loadCfg();
  if (SB.bus) SB.bus.on('settings:changed', loadCfg);
  window.addEventListener('keydown', ev => { if (ev.key === 'Escape' && rec) stop(); }, true);
})();
